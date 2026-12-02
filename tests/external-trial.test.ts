import { test } from 'node:test';
import assert from 'node:assert/strict';
import { externalTrialAuthorized, externalTrialConfigured, reserveExternalTrial } from '../worker/externalTrial';

test('owner authorization requires an enabled trial, a strong configured pass and matching bearer header', async () => {
  const pass = 'fixture-token-held-only-by-the-owner-and-server';
  const env = {EXTERNAL_AI_TRIAL_ENABLED:'true', EXTERNAL_AI_TRIAL_TOKEN:pass};
  const request = (value?: string) => new Request('https://example.invalid/api/design',
    {headers:value ? {Authorization:value} : {}});
  assert.equal(externalTrialConfigured({...env,EXTERNAL_AI_TRIAL_TOKEN:'short'}),false);
  assert.equal(await externalTrialAuthorized(request(),env),false);
  assert.equal(await externalTrialAuthorized(request('Bearer '+pass.replace('owner','other')),env),false);
  assert.equal(await externalTrialAuthorized(request('Bearer '+pass),{...env,EXTERNAL_AI_TRIAL_ENABLED:'false'}),false);
  assert.equal(await externalTrialAuthorized(request('Bearer '+pass),env),true);
});

test('both providers reserve full priced contexts, and only provider usage can reduce a reservation', async () => {
  const reservations: number[] = [], settlements: [string,number][] = [];
  const ledger = {
    async reserveExternal(usd: number) { reservations.push(usd); return 'call-'+reservations.length; },
    async settleExternal(id: string, usd: number) { settlements.push([id,usd]); return true; },
  };
  const openai = await reserveExternalTrial(ledger,'gpt-6.2-sol',1000);
  const claude = await reserveExternalTrial(ledger,'claude-sonnet-5-5',1000);
  assert.deepEqual(reservations,[4_215_000,2_010_000]);
  await openai(4000,100);
  await assert.rejects(()=>claude(Number.NaN,100));
  assert.deepEqual(settlements,[['call-1',9000]]);
  await claude(12_000,3_000);
  assert.deepEqual(settlements,[['call-1',9000],['call-2',54_000]]);
  await assert.rejects(()=>reserveExternalTrial({...ledger,reserveExternal:async()=>null},'gpt-6.2-sol',1000),
    error=>error instanceof Error && /available budget/.test(error.message));
});
