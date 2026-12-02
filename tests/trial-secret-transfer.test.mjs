import test from 'node:test';
import assert from 'node:assert/strict';
import {openCode,transferCode,wrapSecrets,trialHost} from '../scripts/trial-secret-transfer.mjs';

test('encrypted operator transfer updates only the chosen studio and erases its temporary key',async()=>{
  const namespace='a'.repeat(32);
  const requests=[];
  let title,stored;
  const fake={request:async req=>{
    requests.push(req);
    if (req.method==='POST') { title=req.body.title; return {result:{id:namespace}}; }
    if (req.method==='PUT') { assert.equal(req.query.expiration_ttl,300);stored=req.body;return {}; }
    if (req.method==='GET' && req.path.endsWith('/transfer')) return new TextEncoder().encode(stored);
    if (req.method==='GET') return {result:{title}};
    if (req.method==='DELETE') {stored=undefined;return {success:true};}
    assert.ok(req.path.endsWith('/workers/scripts/pattern-engine-provider-trial/secrets-bulk'));
    return {success:true};
  }};
  // Execute the same programs passed to the cloud connector. The fake store
  // and credentials below are isolated from all release accounts and networks.
  const execute=code=>Function('cloudflare','accountId','return ('+code+')()')(fake,'fixture-account');
  const meta=await execute(openCode(trialHost));
  const values={OPENAI_API_KEY:'fake-model-key-for-tests',EXTERNAL_AI_TRIAL_TOKEN:'the-owner-pass-held-only-by-the-test-host',
    EXTERNAL_AI_TRIAL_CARRYOVER:JSON.stringify({version:1,target:trialHost,sourceSha256:'1'.repeat(64),
      calls:2,billedMicroUsd:10000,heldMicroUsd:4222500,disputed:false})};
  const envelope=await wrapSecrets(meta,values);
  const program=transferCode(meta,envelope);
  assert.ok(!program.includes(values.OPENAI_API_KEY)&&!program.includes(values.EXTERNAL_AI_TRIAL_TOKEN));
  const fakeMeta={...meta,nonce:crypto.randomUUID()};
  await assert.rejects(execute(transferCode(fakeMeta,envelope,true)),/did not match/);
  await assert.rejects(execute(transferCode({...meta,target:'pattern-engine.fuzzymedia.workers.dev'},envelope)),/mismatched/);
  await assert.rejects(execute(transferCode(meta,{...envelope,iv:Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('base64')})));
  assert.equal(requests.filter(r=>r.method==='PATCH').length,0);
  const result=await execute(program);
  assert.equal(result.target,trialHost);assert.equal(result.cleaned,true);assert.equal(stored,undefined);
  const secrets=requests.find(r=>r.method==='PATCH').body.secrets;
  for(const [k,v] of Object.entries(values))assert.deepEqual(secrets[k],{name:k,type:'secret_text',text:v});
  assert.throws(()=>openCode('unrelated.example'),/Unknown/);
  await assert.rejects(wrapSecrets(meta,{...values,EXTERNAL_AI_TRIAL_CARRYOVER:'{"disputed":true}'}));
});
