// Upload real binary through the Worker and SQLite budget; upstream speech is a local fixture.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['worker/index.ts'],write:false,bundle:true,format:'esm',platform:'browser',external:['cloudflare:workers'],target:'es2022'});
const pass='fixture-only-pass-for-the-owner-voice-bridge',origin='http://localhost';
const canonicalHeader=Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000','hex');
const pcm=Buffer.alloc(32000);
const audio=Buffer.concat([canonicalHeader,pcm]);
audio.writeUInt32LE(audio.length-8,4);audio.writeUInt32LE(pcm.length,40);
let calls=0;
const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,
  compatibilityDate:'2026-11-27',bindings:{EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:pass,OPENAI_API_KEY:'fixture-key'},
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
  outboundService:async request=>{
    assert.equal(request.url,'https://api.openai.com/v1/audio/transcriptions');
    const form=await request.formData();assert.equal(form.get('model'),'gpt-transcribe');
    const file=form.get('file');assert.equal(file.name,'voice.wav');assert.deepEqual(Buffer.from(await file.arrayBuffer()),audio);
    calls++;return Response.json({text:'Make an arm thicker.',usage:{type:'duration',seconds:1}});
  }}));
const headers={origin,'content-type':'audio/wav','X-Pattern-Engine-Audio-Consent':'openai',authorization:'Bearer '+pass};
const send=h=>runtime.dispatchFetch(origin+'/api/design/transcribe',{method:'POST',headers:h,body:audio});
try {
  assert.equal((await send({...headers,authorization:'Bearer wrong'})).status,403);
  assert.equal((await send({...headers,origin:'https://elsewhere.example'})).status,403);
  assert.equal((await send({...headers,'X-Pattern-Engine-Audio-Consent':'false'})).status,403);
  assert.equal(calls,0);
  const response=await send(headers);assert.equal(response.status,200);
  assert.equal((await response.json()).text,'Make an arm thicker.');assert.equal(calls,1);
  const ns=await runtime.getDurableObjectNamespace('AI_BUDGET'),ledger=ns.get(ns.idFromName('pattern-engine-inference'));
  assert.equal(await ledger.reserveExternal(50000000-74),null);
  assert.ok(await ledger.reserveExternal(50000000-75));
  assert.equal((await send(headers)).status,429);assert.equal(calls,1);
  console.log('Voice Worker verified authentication, per-clip consent, multipart upstream, shared ledger charge and budget exhaustion.');
}finally{await runtime.dispose();}
