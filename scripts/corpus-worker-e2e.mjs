// Run on workerd with the actual public/private binding, SQLite sessions and
// budget reservations. Default fixtures make no provider network calls.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const live=process.argv.includes('--live-providers');
const origin='https://studio.example';
const backend='pattern-engine-provider-trial.fuzzymedia.workers.dev';
const models={openai:'gpt-6.2-sol',anthropic:'claude-sonnet-5-5'};
const owner='corpus-qa-owner@example.invalid';
const claim='synthetic-corpus-owner-claim-0001';
const password='Local corpus QA test passphrase.';
const bundle=await build({entryPoints:['worker/index.ts'],bundle:true,write:false,format:'esm',platform:'browser',
  external:['cloudflare:workers'],logLevel:'silent'});
const bindings={
  ACCOUNT_SECRET:'corpus-worker-synthetic-test-secret-0000',ACCOUNT_OWNER_EMAIL:owner,ACCOUNT_OWNER_CLAIM:claim,
  EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:'corpus-local-only-ai-test-token-0001',
  EXTERNAL_AI_TRIAL_CARRYOVER:JSON.stringify({version:1,sourceSha256:'0'.repeat(64),target:backend,
    calls:0,billedMicroUsd:0,heldMicroUsd:0,disputed:false}),
  OPENAI_API_KEY:live ? process.env.OPENAI_API_KEY : 'fake-openai',
  ANTHROPIC_API_KEY:live ? process.env.ANTHROPIC_API_KEY : 'fake-claude',
};
if (live) {
  assert.ok(bindings.OPENAI_API_KEY && bindings.ANTHROPIC_API_KEY,'Configure both test provider keys.');
  let workspace=process.env.ANTHROPIC_WORKSPACE_ID;
  if (!workspace) {
    const r=await fetch('https://api.anthropic.com/v1/organizations/workspaces?include_default=true&limit=25',
      {headers:{'x-api-key':bindings.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'}});
    if (r.ok) workspace=(await r.json()).data?.find(w=>w.name==='Default')?.id;
  }
  if (workspace) bindings.ANTHROPIC_WORKSPACE_ID=workspace;
}

let calls=0;
let invalid=false;
async function inference(request) {
  const url=new URL(request.url);
  const provider=url.hostname==='api.openai.com'?'openai':'anthropic';
  assert.ok([ 'api.openai.com','api.anthropic.com' ].includes(url.hostname));
  const body=await request.json();
  const message=(provider==='openai'?body.input[0].content[0]:body.messages[0].content[0]).text;
  const packet=JSON.parse(message);
  assert.equal(packet.tool,'get_corpus_evidence');
  assert.ok(packet.records.length<=3 && packet.facts.length<25);
  assert.ok(message.length<10_500 && !message.includes('drive.google.com'));
  assert.equal(body.model,models[provider]);
  calls++;
  if (live) return fetch(url,{method:'POST',headers:request.headers,body:JSON.stringify(body),signal:AbortSignal.timeout(30_000)});
  const referenceId=packet.records[0].id;
  const citations=packet.facts.filter(f=>f.recordId===referenceId && ['relevance','pieces'].includes(f.kind)).map(f=>f.id);
  const text=JSON.stringify({status:'match',referenceId:invalid?'PE000':referenceId,citations});
  const usage={input_tokens:970,output_tokens:90};
  return Response.json(provider==='openai'
    ? {model:body.model,status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text}]}]}
    : {model:body.model,stop_reason:'end_turn',usage,content:[{type:'text',text}]});
}

const base={compatibilityDate:'2026-11-27',modules:true,script:bundle.outputFiles[0].text,
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}}};
const runtime=new Miniflare(convertV4MiniflareOptions({workers:[
  {...base,name:'studio',bindings:{ACCOUNT_REQUIRED:'true',STUDIO_CUSTOM_ORIGIN:origin},
    serviceBindings:{PRIVATE_DESIGN:'private-studio',ASSETS:async request=>{
      const path=new URL(request.url).pathname;
      if (!/^\/_pattern-corpus\/(?:index\.json|svg-\d{1,2}\.bin)$/.test(path)) return new Response('Missing',{status:404});
      return new Response(await readFile('public'+path));
    }}},
  {...base,name:'private-studio',bindings,outboundService:inference},
]}));
const call=(path,data,cookie,from=origin)=>runtime.dispatchFetch(origin+path,{
  method:data===undefined?'GET':'POST',headers:{'content-type':'application/json',origin:from,...(cookie&&{cookie})},
  ...(data!==undefined?{body:JSON.stringify(data)}:{}),
});
const signup=async (email,ownerClaim)=>{
  const response=await call('/api/account/signup',{email,password,...(ownerClaim&&{ownerClaim})});
  assert.equal(response.status,200,response.ok ? undefined : await response.text());
  return response.headers.get('set-cookie').split(';')[0];
};
const query={description:'A small handbag with a zipper and carry straps',measurements:''};

try {
  assert.equal((await call('/api/corpus/search',query)).status,401);
  assert.equal((await call('/api/corpus/reference/PE263')).status,401);
  assert.equal((await call('/%5Fpattern-corpus/index.json')).status,404);
  const member=await signup('corpus-qa-reader@example.invalid');
  assert.equal((await call('/api/corpus/search',query,member,'https://other.example')).status,403);
  const response=await call('/api/corpus/search',query,member);
  assert.equal(response.status,200);
  const hit=await response.json();
  assert.equal(hit.total,1000);
  assert.equal(hit.matches[0].id,'PE263');
  assert.equal((await call('/api/corpus/assist',{...query,provider:'openai'},member)).status,403);
  assert.equal(calls,0);

  const svg=await call('/api/corpus/reference/PE263',undefined,member);
  assert.equal(svg.status,200);
  assert.match(svg.headers.get('content-disposition'),/^attachment/);
  assert.match(await svg.text(),/<svg\b/);
  const result=await call('/api/corpus/draft',{...query,referenceId:'PE263',sizePercent:60},member);
  assert.equal(result.status,200);
  const candidate=await result.json();
  assert.equal(candidate.pieceCount,6);
  assert.ok(candidate.comparison.similarity>90 && candidate.comparison.coverage>0.7);
  assert.match(candidate.svg,/id="pe-print-scale"/);
  assert.equal((await call('/api/corpus/draft',{...query,referenceId:'PE001'},member)).status,422);

  const entitled=await signup(owner,claim);
  for (const provider of ['openai','anthropic']) {
    const r=await call('/api/corpus/assist',{...query,provider},entitled);
    const answer=await r.json();
    assert.equal(r.status,200,JSON.stringify(answer));
    assert.equal(answer.referenceId,'PE263',JSON.stringify(answer));
    assert.ok(answer.statements.some(t=>t.includes('6 printed templates')||t.includes('Construction evidence')));
    console.log(JSON.stringify({provider,...answer}));
  }
  if (!live) {
    invalid=true;
    const r=await call('/api/corpus/assist',{...query,provider:'openai'},entitled);
    assert.equal((await r.json()).status,'low_confidence');
  }
  console.log('Verified signed-in search, source download, checked draft, and both provider paths in workerd.');
} finally {
  await runtime.dispose();
}
