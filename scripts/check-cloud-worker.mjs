import assert from 'node:assert/strict';
import {checkProviderGateway} from './check-provider-gateway.mjs';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const bundle = process.argv[2];
if (!bundle) throw Error('Supply the bundle from wrangler deploy --dry-run.');

const local = {
  modules:true, script:readFileSync(bundle,'utf8').replace(/\n\/\/# sourceMappingURL=.*$/, ''), compatibilityDate:'2026-11-27',
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
};
const endpoint = 'http://localhost/api/design';
const request = (worker, origin, photos, photoConsent) => worker.dispatchFetch(endpoint, {
  method:'POST', headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({
    stage:'plan', context:{request:'test',history:[],locks:{},units:'mm'}, photos, photoConsent,
  }),
});

const disabled = new Miniflare(convertV4MiniflareOptions({ ...local, bindings:{AI_SPEND_CAP_ENABLED:'false'} }));
try {
  assert.deepEqual(await (await disabled.dispatchFetch(endpoint+'/status')).json(),{enabled:false});
  assert.equal((await request(disabled,'http://localhost',[],false)).status,503);
} finally { await disabled.dispose(); }

const ownerPass = 'mock-studio-pass-for-local-billing-pause-verification';
await checkProviderGateway(local,ownerPass);
const target='pattern-engine-provider-trial.fuzzymedia.workers.dev';
const carry={version:1,sourceSha256:'c'.repeat(64),target,calls:1,billedMicroUsd:1,heldMicroUsd:4222500,disputed:false};
const cold=new Miniflare(convertV4MiniflareOptions({...local,bindings:{EXTERNAL_AI_TRIAL_ENABLED:'false',
  EXTERNAL_AI_TRIAL_TOKEN:ownerPass,EXTERNAL_AI_TRIAL_CARRYOVER:JSON.stringify(carry),ANTHROPIC_API_KEY:'unused-test-key'}}));
try {
  const url='https://'+target+'/api/design/trial-budget';
  assert.equal((await cold.dispatchFetch(url)).status,404);
  const response=await cold.dispatchFetch(url,{headers:{Authorization:'Bearer '+ownerPass}});
  assert.equal(response.status,200);
  const record=await response.json();
  assert.equal(record.availableMicroUsd,45_777_499);
  assert.equal(record.inferenceEnabled,false);
  assert.equal(record.receiptPinned,false);
} finally {await cold.dispose();}
let upstreamCalls = 0;
const paused = new Miniflare(convertV4MiniflareOptions({
  ...local, bindings:{EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:ownerPass,
    OPENAI_API_KEY:'fixture-only',ANTHROPIC_API_KEY:'fixture-only',EXTERNAL_AI_PAUSED_PROVIDER:'openai'},
  outboundService:()=>{ upstreamCalls++; return new Response('Unexpected provider call',{status:500}); },
}));
try {
  const headers = {Authorization:'Bearer '+ownerPass};
  const publicStatus = await (await paused.dispatchFetch(endpoint+'/status')).json();
  assert.deepEqual(publicStatus,{enabled:false,providers:[],trialAvailable:true});
  const unlocked = await (await paused.dispatchFetch(endpoint+'/status',{headers})).json();
  assert.deepEqual(unlocked,{enabled:true,providers:['anthropic'],trialAvailable:true,pausedProviders:['openai']});
  const post = {method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},
    body:JSON.stringify({stage:'plan',provider:'openai',context:{request:'Draft a cover',history:[],locks:{},units:'mm'},photos:[],photoConsent:false})};
  assert.equal((await paused.dispatchFetch(endpoint,post)).status,403);
  const denied = await paused.dispatchFetch(endpoint,{...post,headers:{...post.headers,...headers}});
  assert.equal(denied.status,503);
  assert.match((await denied.json()).error,/OpenAI is paused for billing/);
  assert.equal(upstreamCalls,0);
  const quota = await paused.getDurableObjectNamespace('AI_BUDGET');
  const budget = quota.get(quota.idFromName('pattern-engine-inference'));
  assert.ok(await budget.reserveExternal(50_000_000),'A paused call leaves the entire original budget available.');
} finally { await paused.dispose(); }

// A text binding can enable the request guards but cannot perform inference.
const guarded = new Miniflare(convertV4MiniflareOptions({
  ...local, bindings:{AI_SPEND_CAP_ENABLED:'true', AI:'local gate fixture'},
}));
try {
  const invalid = [{mimeType:'image/jpeg',base64:'AAAAAAAAAAAAAAAAAAAAAAAA'}];
  assert.equal((await request(guarded,'https://elsewhere.invalid',[],false)).status,403);
  assert.equal((await request(guarded,'http://localhost',invalid,false)).status,403);
  assert.equal((await request(guarded,'http://localhost',invalid,true)).status,400);
  const quota = await guarded.getDurableObjectNamespace('AI_BUDGET');
  const entity = quota.get(quota.idFromName('local-gate'));
  const counts = await Promise.all(Array.from({length:30},()=>entity.reserve('first device',10)));
  assert.equal(counts.filter(Boolean).length,24);
  assert.equal(await entity.reserve('second device',49760),true);
  assert.equal(await entity.reserve('third device',1),false);
  const ticket = await entity.issue('second device','shape fingerprint');
  assert.equal(await entity.claim(ticket,'wrong device','shape fingerprint'),null);
  assert.equal(await entity.claim(ticket,'second device','other shape'),null);
  const claim = await entity.claim(ticket,'second device','shape fingerprint');
  assert.equal(await claim.round,0);
  assert.equal(await claim.checks,'{}');
  assert.equal(await entity.claim(ticket,'second device','shape fingerprint'),null);

  // External providers both use this one ledger. Race reservations whose
  // aggregate would exceed the $50 lifetime limit.
  const reservations = await Promise.all(Array.from({length:5},()=>entity.reserveExternal(15_000_000)));
  assert.equal(reservations.filter(Boolean).length,3);
  const first = reservations.find(Boolean);
  assert.equal(await entity.settleExternal(first,5_000_000),true);
  assert.equal(await entity.settleExternal(first,5_000_000),true);
  assert.equal(await entity.settleExternal(first,0),false);
  assert.ok(await entity.reserveExternal(15_000_000));
  assert.equal(await entity.reserveExternal(1),null);

  const moved=quota.get(quota.idFromName('one-way-transfer-test'));
  const opening={version:1,sourceSha256:'b'.repeat(64),target:'pattern-engine-provider-trial.fuzzymedia.workers.dev',
    calls:3,billedMicroUsd:1_000_000,heldMicroUsd:42_000_000,disputed:false};
  const inspected=await moved.inspectExternal(opening);
  const expected={sourceSha256:opening.sourceSha256,receiptPinned:false,
    frozen:false,billedMicroUsd:1_000_000,heldMicroUsd:42_000_000,availableMicroUsd:7_000_000,limitMicroUsd:50_000_000};
  for (const [key,value] of Object.entries(expected)) assert.equal(await inspected[key],value);
  const remaining=await moved.reserveExternal(7_000_000,opening);
  assert.ok(remaining);
  assert.equal(await moved.reserveExternal(1,opening),null);
  assert.equal(await moved.settleExternal(remaining,10),true);
  assert.equal(await moved.reserveExternal(100,null),null,'A rollback cannot clear the carried opening balance.');
  assert.equal(await moved.reserveExternal(100,{...opening,heldMicroUsd:0}),null,'Another seed cannot replace the first.');
  assert.equal(await moved.reserveExternal(6_999_991,opening),null);
  assert.ok(await moved.reserveExternal(6_999_990,opening),'The original receipt is idempotent.');
  assert.equal(await (await moved.inspectExternal(opening)).availableMicroUsd,0);
  assert.equal(await (await moved.inspectExternal({...opening,heldMicroUsd:0})).frozen,true);
  const separate = quota.get(quota.idFromName('isolated-concurrency-test'));
  const burst = await Promise.all(Array.from({length:12},()=>separate.reserveExternal(1000)));
  assert.equal(burst.filter(Boolean).length,4);
  assert.equal(await separate.settleExternal(burst.find(Boolean),1001),true);
  assert.equal(await separate.reserveExternal(1),null,'Out-of-bound billing must freeze further calls.');
} finally { await guarded.dispose(); }

console.log('Local Worker verified disabled access, the private provider billing pause, consent, JPEG bounds, concurrent quota and single-use review tickets.');
