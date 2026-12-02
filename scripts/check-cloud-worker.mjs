import assert from 'node:assert/strict';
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

  const separate = quota.get(quota.idFromName('isolated-concurrency-test'));
  const burst = await Promise.all(Array.from({length:12},()=>separate.reserveExternal(1000)));
  assert.equal(burst.filter(Boolean).length,4);
  assert.equal(await separate.settleExternal(burst.find(Boolean),1001),true);
  assert.equal(await separate.reserveExternal(1),null,'Out-of-bound billing must freeze further calls.');
} finally { await guarded.dispose(); }

console.log('Local Worker verified disabled access, consent, JPEG bounds, concurrent quota and single-use review tickets.');
