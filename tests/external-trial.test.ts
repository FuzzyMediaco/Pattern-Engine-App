import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingPaused, externalTrialAuthorized, externalTrialConfigured, reserveExternalTrial } from '../worker/externalTrial';

test('the billing pause applies only to the selected provider and fails closed on a misspelling', () => {
  assert.equal(billingPaused({EXTERNAL_AI_PAUSED_PROVIDER:'openai'},'anthropic'),false);
  assert.equal(billingPaused({EXTERNAL_AI_PAUSED_PROVIDER:'anthropic'},'anthropic'),true);
  for (const provider of ['openai','anthropic'] as const) {
    assert.equal(billingPaused({EXTERNAL_AI_PAUSED_PROVIDER:'typo'},provider),true);
    assert.equal(billingPaused({},provider),false);
  }
});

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

test('external hosted use requires a sealed receipt tied to the exact TLS origin',async()=>{
  const {trialOpening}=await import('../worker/trialTransfer');
  const local=new URL('http://localhost:8787');
  const hosted=new URL('https://pattern-engine-provider-trial.fuzzymedia.workers.dev/');
  const receipt={version:1,sourceSha256:'a'.repeat(64),target:hosted.hostname,
    calls:3,billedMicroUsd:100,heldMicroUsd:4222500,disputed:false};
  assert.equal(trialOpening(local),null);
  assert.deepEqual(trialOpening(hosted,JSON.stringify(receipt)),receipt);
  for(const invalid of [undefined,'broken',JSON.stringify({inspection:receipt}),
    JSON.stringify({...receipt,disputed:true}),JSON.stringify({...receipt,heldMicroUsd:-1})])
    assert.equal(trialOpening(hosted,invalid),undefined);
  assert.equal(trialOpening(new URL('https://example.com'),JSON.stringify(receipt)),undefined);
  assert.equal(trialOpening(new URL('https://'+hosted.hostname+':8443'),JSON.stringify(receipt)),undefined);
  assert.equal(trialOpening(local,JSON.stringify(receipt)),undefined);
});
