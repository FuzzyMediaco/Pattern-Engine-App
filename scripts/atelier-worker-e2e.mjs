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

let calls=0,invalid=false;
let billed=0;
async function inference(request) {
  const url=new URL(request.url);
  const provider=url.hostname==='api.openai.com'?'openai':'anthropic';
  assert.ok([ 'api.openai.com','api.anthropic.com' ].includes(url.hostname));
  const body=await request.json();
  assert.equal(body.model,models[provider]);
  calls++;
  if (live) {
    assert.ok(calls<=22 && billed<750000);
    const resp=await fetch(url,{method:'POST',headers:request.headers,body:JSON.stringify(body),signal:AbortSignal.timeout(65000)});
    const raw=await resp.json();
    if (raw.usage) billed+=raw.usage.input_tokens*2+raw.usage.output_tokens*10;
    if (raw.error) console.log('Upstream failure',provider,resp.status,raw.error.code,raw.error.type);
    return Response.json(raw,{status:resp.status});
  }
  const text=invalid?JSON.stringify({action:'create',concept:{}}):JSON.stringify({action:'create',message:'A tapered body with a stepped crown.',observed:[],inferred:[],concept:{
    title:'Lighthouse',material:'fleece',color:'#995445',width:245,height:500,depth:80,
    tool:{method:'outline',build:'gusset',smooth:false,details:[],contour:[[0,1],[.25,.28],[.12,.28],[.12,.15],[.5,0],[.88,.15],[.88,.28],[.75,.28],[1,1]]}
  }});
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
const query=(provider,brief,current,history=[])=>({stage:'atelier',provider,photos:[],photoConsent:false,
  state:{version:1,brief,units:'in',history,observations:[],locks:{},current}});
const request=query('openai','A padded lighthouse');
try {
  const member=await signup('ordinary@example.invalid');
  const session=await signup(owner,claim);
  const endpoint='/api/design';
  assert.equal((await call(endpoint,request,member)).status,403);
  assert.equal((await call(endpoint,request,session,'https://elsewhere.test')).status,403);
  assert.equal((await call(endpoint,{...request,photos:[{mimeType:'image/jpeg',base64:'a'.repeat(300)}]},session)).status,403);
  assert.equal(calls,0);
  const examples=process.argv.slice(2).filter(a=>!a.startsWith('--'));
  const tasks=examples.length?examples:['openai:A stuffed version of the Empire State Building, 18 inches tall','anthropic:A stuffed toy based on a vintage rotary phone, side silhouette, 15 inches wide'];
  const failed=[];
  for(const task of tasks){
    const [provider,conversation]=task.split(':');
    let current;
    const history=[];
    for(const brief of conversation.split('|')){
      const start=Date.now();
      const result=await call(endpoint,query(provider,brief,current,history),session);
      const reply=await result.json();
      console.log(JSON.stringify({brief,provider,elapsed:Date.now()-start,status:result.status,...reply}));
      if(!result.ok || !reply.turn?.concept) {failed.push(brief);break}
      current=reply.turn.concept;
      history.push('Maker '+brief,'Designer '+reply.turn.message);
    }
  }
  if(!live){
    const failedDraft=query('openai','A measured cloth object');
    failedDraft.state.billingKey=crypto.randomUUID();
    const before=calls;
    invalid=true;
    const failure=await call(endpoint,failedDraft,session);
    const rejected=await failure.json();
    assert.equal(failure.status,502);
    assert.equal(rejected.code,'incomplete-construction');
    assert.equal(calls,before+2,'One original call plus a bounded repair');
    invalid=false;
    const replay=await call(endpoint,failedDraft,session);
    assert.equal(replay.status,502);
    assert.deepEqual(await replay.json(),rejected);
    assert.equal(calls,before+2,'No extra provider call for a completed failure');
    failedDraft.state.feedback='Try another construction retaining all dimensions.';
    assert.equal((await call(endpoint,failedDraft,session)).status,409);
    assert.equal(calls,before+2);
    failedDraft.state.billingKey=crypto.randomUUID();
    assert.equal((await call(endpoint,failedDraft,session)).status,200);
    assert.equal(calls,before+3);
  }
  console.log({calls,estimatedMicroUSD:live?billed:0,failed});
  assert.equal(failed.length,0);
} finally {await runtime.dispose()}
