// Run on workerd with the actual public/private binding, SQLite sessions and
// budget reservations. Default fixtures make no provider network calls.
// Run ONLY with explicit permission. The --live-providers flag can incur costs.
// NODE_USE_ENV_PROXY=1 NODE_USE_SYSTEM_CA=1 node --import tsx scripts/stitch-provider.mjs --live-providers
// Reuses the workerd account / binding harness in atelier-worker-e2e.mjs.
// All auth inside workerd is synthetic. Real credentials exist only in
// native fetch headers for the designated model endpoints.
import {DOMParser,DOMImplementation,XMLSerializer} from '@xmldom/xmldom';
import {conceptSchema} from '../src/atelier/contract.ts';
import {construct} from '../src/atelier/construct.ts';
import {missingConstruction} from '../src/atelier/evidence.ts';
import {draftLocalPattern} from '../src/local/construction.ts';
import {exportBlockers} from '../src/utils/exportReadiness.ts';
import {readProjectJson} from '../src/local/libraryFormat.ts';
import {issueCode} from '../src/stitch/issue.ts';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions,Log,LogLevel} from 'miniflare';

const workshop=process.argv.includes('--workshop');
const live=process.argv.includes('--live-providers');
const replay=process.argv.includes('--replay');
const holdout=process.argv.includes('--holdout');
if(workshop&&(holdout||replay||process.argv.includes('--capture')))throw Error('Workshop tests use separate example briefs.');
if(holdout && replay)throw Error('Replay uses the four anchors only.');
// Leave room for the 31 earlier checks within the same 120-call window.
const ceiling=holdout?89:20;
const byBrief=new Map();
if(live&&replay)throw Error('Select either replay or live providers.');
const fixtureUrl=new URL('../docs/qa/stitch/provider-fixtures.json',import.meta.url);
const stored=replay?JSON.parse(await readFile(fixtureUrl,'utf8')):[];
const capture=live&&process.argv.includes('--capture');
const limit=Number(process.env.STITCH_TEST_MICRO_USD ?? 1_000_000);
if(!Number.isSafeInteger(limit)||limit<=0||limit>(holdout?2_000_000:1_000_000))throw Error('Invalid test budget.');
const subset=process.argv.find(x=>x.startsWith('--cases='))?.slice(8).split(',');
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
  OPENAI_API_KEY:'fake-openai',
  ANTHROPIC_API_KEY:'fake-claude',
};

const endpoints={openai:'https://api.openai.com/v1/responses',anthropic:'https://api.anthropic.com/v1/messages'};
let workspace=process.env.ANTHROPIC_WORKSPACE_ID;
if(live){
  if(!process.env.OPENAI_API_KEY || !process.env.ANTHROPIC_API_KEY)throw Error('Both provider keys are required.');
  if(!workspace){
    try {
      const response=await fetch('https://api.anthropic.com/v1/organizations/workspaces?include_default=true&limit=25',{
        redirect:'error',headers:{'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'},
        signal:AbortSignal.timeout(10000)});
      if(response.ok)workspace=(await response.json()).data?.find(w=>w.name==='Default')?.id;
    }catch{ /* A workspace-scoped key does not require this optional header. */ }
  }
}
let calls=0, spent=0,held=0,stopped=false;
const stoppedProviders=new Set();
const receipts=[];
const reject=(provider,reason)=>{
  stoppedProviders.add(provider);
  return Response.json({error:{code:reason}},{status:429});
};
async function inference(request){
 const provider=request.url===endpoints.openai?'openai':request.url===endpoints.anthropic?'anthropic':null;
 if(!provider || request.method!=='POST')return new Response(null,{status:403});
 const body=await request.json();
 if(stoppedProviders.has(provider)||stopped||calls>=ceiling)return reject(provider,'paused');
 const open=provider==='openai',max=open?body.max_output_tokens:body.max_tokens;
 const content=open?body.input:body.messages;
 const json=JSON.stringify(body),bytes=Buffer.byteLength(json);
 if(body.model!==models[provider]||!Number.isInteger(max)||max<=0||max>3000||
    body.tools||bytes>40000||content?.length!==1||content[0].content?.length!==1||
    !['input_text','text'].includes(content[0].content[0].type)||
    (open && (body.service_tier!=='default'||body.store!==false)))return reject(provider,'unbounded');
 // Extra per-run guard above the Worker's normal SQLite reservation. UTF-8
 // bytes bound ordinary text tokens. Allow 8192 more for model framing and
 // structured output. Reserve long-context rates and every output token.
 const cap=(bytes+8192)*(open?4:2)+max*(open?15:10);
 if(held+spent+cap>limit)return reject(provider,'hard-limit');
 if(!live){
   calls++;
   const text=JSON.stringify({action:'question',message:'Check the sample?',observed:[],inferred:[],concept:null});
   const usage={input_tokens:970,output_tokens:90};
   return Response.json(open?{model:body.model,status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text}]}]}:
      {model:body.model,stop_reason:'end_turn',usage,content:[{type:'text',text}]});
 }
 const receipt={provider,n:++calls,cap};
 const prompt=JSON.parse(content[0].content[0].text);
 byBrief.get(prompt.brief)?.push(receipt);
 receipts.push(receipt);
 held+=cap;
 try{
   const headers={'content-type':'application/json'};
   if(open)headers.authorization='Bearer '+process.env.OPENAI_API_KEY;
   else{
     headers['x-api-key']=process.env.ANTHROPIC_API_KEY;
     headers['anthropic-version']='2023-06-01';
     if(workspace)headers['anthropic-workspace-id']=workspace;
   }
   const response=await fetch(endpoints[provider],{method:'POST',headers,body:json,redirect:'error',signal:AbortSignal.timeout(65000)});
   receipt.status=response.status;
   const raw=await response.json();
   const usage=raw.usage, input=usage?.input_tokens+(usage?.cache_read_input_tokens??0),output=usage?.output_tokens;
   if(Number.isSafeInteger(input)&&input>=0&&Number.isSafeInteger(output)&&output>=0&&!usage.cache_creation_input_tokens){
      const charge=open&&input>16000?input*4+output*15:input*2+output*10;
      Object.assign(receipt,{input,output,charge});
      spent+=charge;
      held-=cap;
      if(charge>cap||output>max||input>bytes+8192)stopped=true;
   }else{
     stoppedProviders.add(provider);
     receipt.error=raw.error?.type==='authentication_error'?'authentication':response.status===429?'quota/rate':
       /too low|credit_balance/i.test(String(raw.error?.message))?'billing':
       /workspace/i.test(String(raw.error?.message))?'workspace':
       /schema/i.test(String(raw.error?.message))?'schema':'no receipt';
   }
   return Response.json(raw,{status:response.status});
 }catch{
   stoppedProviders.add(provider);
   receipt.error='transport failure';
   return Response.json({error:{code:'upstream'}},{status:502});
 }
}
const base={compatibilityDate:'2026-11-27',modules:true,script:bundle.outputFiles[0].text,
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}}};
const runtime=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),workers:[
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
  assert.equal(response.status,200);
  return response.headers.get('set-cookie').split(';')[0];
};
const query=(provider,brief,current,history=[])=>({stage:'atelier',provider,photos:[],photoConsent:false,
  state:{version:1,...(workshop?{engineering:1}:{}),brief,units:'in',history,observations:[],locks:{},current}});
const request=query('openai','A padded lighthouse');
try {
  const member=await signup('ordinary@example.invalid');
  const session=await signup(owner,claim);
  const endpoint='/api/design';
  assert.equal((await call(endpoint,request,member)).status,403);
  assert.equal((await call(endpoint,request,session,'https://elsewhere.test')).status,403);
  assert.equal((await call(endpoint,{...request,photos:[{mimeType:'image/jpeg',base64:'a'.repeat(300)}]},session)).status,403);
  assert.equal(calls,0);
  if(holdout){
    await runHoldout(session);
  }else{
  const tasks=workshop?[
    ['program','Create a padded oval footrest with two identical curved faces 407 mm wide by 271 mm high joined by an 80 mm deep contrasting perimeter gusset. Leave a turning gap then stuff and close. I want the side piece to follow the entire curved edge if I resize it.','Make that side band 105 mm deep, keep the two flat panels unchanged.'],
    ['waist','I am a new sewer. Design flowing office maternity trousers with an adjustable hidden waist that can grow without replacing the band. Use sample measurements.','Change it to non-stretch buttoned side tabs, preserving the original leg length and hem width.'],
    ['wipes','Create a lined commuter tote with a dedicated removable wipes pack pocket. No insulation, bottle compartment or cable. Use a medium sample size.','Add a separate adjustable divider without removing the wipes pocket or adding a bottle sleeve.']
  ]:[
    ['waist','Make beginner-friendly soft, flowy office maternity pants with a flat front and a hidden adjustable waistband that can expand, not just stretchy fabric. Start with sample measurements.','Switch to nonelastic side tabs. Keep my trouser length and hem.'],
    ['jacket','Draft a tan canvas bomber jacket with a corduroy collar, silk lining, two front patch pockets and an inside zipper pocket. Use an editable sample size.','Make only the inside pocket opening half an inch shorter. Keep the jacket fit and the rest of the design.'],
    ['cable','Design a lined backpack with a protected USB-C cable exit on the right, a removable lead and a separate power bank holder. Use a sample plug and battery.','Move only the cable exit to the left, keeping the same bag body.'],
    ['bay','Make a lined diaper tote with a removable insulated bottle pocket, a wipes pocket and an adjustable divider. Use an example bottle.','Increase the insulation to 7 mm and keep the outer tote size.']
  ];
  const attempts=[];
  for(const [id,initial,edit] of tasks)for(const provider of ['openai','anthropic']){
    if(subset && !subset.includes(id))continue;
    if(stopped || stoppedProviders.has(provider))continue;
    const history=[];
    let current,prior;
    for(const brief of [initial,edit]){
      const started=Date.now(),cursor=receipts.length;
      const row={provider,id,stage:prior?'edit':'first'};
      const payload=query(provider,brief,current,history);
      if(prior)payload.state.program=prior.draftSpec?.stitch;
      let result;
      try{
        let reply;
        if(replay){
          const sample=stored.find(x=>x.id===id&&x.provider===provider&&x.stage===row.stage);
          if(!sample){row.outcome='no saved concept';break;}
          reply={model:models[provider],turn:{action:sample.action,concept:conceptSchema.parse(sample.concept),observed:[],inferred:[],message:''}};
        }else{
          result=await call(endpoint,payload,session);
          reply=await result.json();
          row.http=result.status;
        }
        const turn=reply.turn;
        row.call=receipts.slice(cursor);
        row.action=turn?.action;
        if(result?.ok===false||!turn?.concept){row.outcome=result.ok?'conversation only':'worker error';break;}
        const c=turn.concept;
        if(capture && ['fitted','block','carry'].includes(c.tool.method)){
          const safe=conceptSchema.parse({...c,title:'Trial '+id});
          stored.push({provider,id,stage:row.stage,action:turn.action,concept:safe});
        }
        row.tool=c.tool.method;
        row.style=c.tool.style;
        row.actions=c.operations?.map(x=>[x.op,x.mm]);
        row.fabric=c.material;
        row.outcome='construction error';
        const built=construct(c,{request:brief,units:'in',source:'prompt',provider,model:reply.model,
          locks:{},prior:prior?.draftSpec,observations:turn.observed,uncertainties:turn.inferred});
        const gap=missingConstruction(built.spec,brief)??missingConstruction(built.spec,c.title+' '+turn.message);
        if(gap)row.gaps=gap.missing;
        row.outcome='draft error';
        const p=draftLocalPattern(built.spec);
        row.outcome='checking';
        const blockers=exportBlockers(p);
        const job=p.draftSpec.stitch;
        const t=job?.trousers,w=job?.window,r=job?.route,b=job?.bays;
        const feature=id==='program'?c.tool.method==='program'&&[c.tool.panels.length,c.tool.joins?.length,c.depth]:id==='wipes'?b&&[b.divider,b.wipeWidthMm]:id==='waist'?t&&[t.adjuster,t.position,t.travel,t.hem,t.inseam]:
          id==='jacket'?w&&[job.collar,job.lining,w.widthMm,w.zipMm,p.pieces.some(x=>x.pieceKey==='bomber-pocket')]:
          id==='cable'?r&&[r.side,r.plugWidthMm,r.plugHeightMm]:b&&[b.insulationMm,b.bottleDiameterMm,b.divider];
        row.feature=feature;
        row.resolved=job;
        row.envelope=p.draftSpec.scaleMm;
        row.resolvedFabric=p.draftSpec.fabricType;
        row.cuts=p.pieces.reduce((n,x)=>n+x.cutQty,0);
        row.panels=p.pieces.length;
        row.joins=p.constructionGraph?.sizes[0]?.joins.length;
        row.steps=p.techPack.assemblySteps.length;
        if(prior){
          row.sameEnvelope=JSON.stringify(prior.draftSpec?.scaleMm)===JSON.stringify(p.draftSpec?.scaleMm);
          const before=new Map(prior.pieces.map(x=>[x.pieceKey,x]));
          row.outlines=p.pieces.filter(x=>before.get(x.pieceKey)?.pathD!==x.pathD).length+
            prior.pieces.filter(x=>!p.pieces.some(y=>x.pieceKey===y.pieceKey)).length;
          row.changedPanels=p.pieces.filter(x=>before.get(x.pieceKey)?.pathD!==x.pathD).map(x=>x.pieceKey);
          row.marks=p.pieces.filter(x=>JSON.stringify(x.constructionMarks)!==JSON.stringify(before.get(x.pieceKey)?.constructionMarks)).length;
        }
        row.outcome=blockers.length?'export blocked':gap?'intake warning':!feature?'missing feature':'checked';
        if(blockers.length){row.nBlocked=blockers.length;break;}
        const restored=readProjectJson(JSON.stringify(p));
        row.restore=exportBlockers(restored).length===0&&issueCode(restored)===issueCode(p);
        prior=p;
        current=built.concept;
        history.push('Maker '+brief,'Designer '+turn.message);
      }catch(e){
        row.outcome??='request failure';
        row.failure=/number only for a dimension/.test(e?.message??'')?'numeric action missing value':
          /at least 20 mm/.test(e?.message??'')?'tab pitch':
          /intervals/.test(e?.message??'')?'slot spacing':
          /clear|room|small|large|width|placement|overlap/i.test(e?.message??'')?'clearance':
          /too big|too small|invalid|unrecognized/i.test(e?.message??'')?'invalid spec':
          /stretch|fabric/i.test(e?.message??'')?'material':'other';
        break;
      }finally{
        row.ms=Date.now()-started;
        attempts.push(row);
        console.log(JSON.stringify(row));
      }
    }
  }
  if(capture)await writeFile(fixtureUrl,'[\n'+stored.map(item=>JSON.stringify(item)).join(',\n')+'\n]\n');
  console.log(JSON.stringify({calls,spent,held,live,turns:attempts.length,usdMax:limit/1_000_000}));
  }
} finally {await runtime.dispose()}

async function runHoldout(session) {
  const prompts=JSON.parse(await readFile(new URL('../docs/qa/stitch/heldout.json',import.meta.url),'utf8'));
  assert.equal(prompts.length,60);
  assert.equal(new Set(prompts.flatMap(p=>[p.brief,p.revision])).size,120);
  const tests=prompts.map((p,i)=>({...p,provider:i%2?'anthropic':'openai'}));
  const rows=[],saved=new Map();
  const target=new URL('../docs/qa/stitch/provider-heldout.json',import.meta.url);
  function groups(data,key){
    return Object.fromEntries([...new Set(data.map(d=>d[key]))].map(k=>[k,data.filter(d=>d[key]===k).length]));
  }
  function summary(){
    return {mode:'Local authenticated Worker with real provider text planning. One provider per case, alternating by case number. No visual or human acceptance.',
      calls,limit,ceiling,spent,held,unit:'micro USD',initial:groups(rows.filter(r=>!r.edit),'outcome'),edits:groups(rows.filter(r=>r.edit),'outcome'),
      result:'Draft checks do not verify the intended object or requested mechanism. Use heldout.json proof fields to review. Follow-ups run only for drafts that cleared checks and reopened.',
      cases:rows.slice().sort((a,b)=>a.id.localeCompare(b.id)||Number(a.edit)-Number(b.edit))};
  }
  let pending=Promise.resolve();
  async function execute(p,edit) {
    const {provider,id}=p,brief=edit?p.revision:p.brief;
    const row={provider,id,edit,receipts:[]};
    const previous=saved.get(id);
    const payload=query(provider,brief,previous?.concept,previous?.history);
    if(previous)payload.state.program=previous.pattern.draftSpec?.stitch;
    byBrief.set(brief,row.receipts);
    const begin=Date.now();
    try{
      if(calls>=ceiling||stopped||stoppedProviders.has(provider)){row.outcome='budget or provider stop';return;}
      const response=await call('/api/design',payload,session);
      row.http=response.status;
      const reply=await response.json();
      if(!response.ok){row.outcome='worker error';return;}
      const turn=reply.turn;
      row.action=turn.action;
      if(!turn.concept||['question','limit','answer'].includes(turn.action)){row.outcome=turn.action;return;}
      const c=turn.concept;
      row.tool=c.tool.method;
      row.style=c.tool.style;
      row.actions=c.operations?.map(x=>x.op);
      row.outcome='construction error';
      const built=construct(c,{request:brief,units:'in',source:'prompt',provider,model:reply.model,
        locks:{},prior:previous?.pattern.draftSpec,observations:turn.observed,uncertainties:turn.inferred});
      const gap=missingConstruction(built.spec,brief)??missingConstruction(built.spec,c.title+' '+turn.message);
      if(gap)row.gaps=gap.missing;
      row.outcome='draft error';
      const pattern=draftLocalPattern(built.spec);
      row.panels=pattern.pieces.map(x=>x.pieceKey);
      row.cuts=pattern.pieces.reduce((n,x)=>n+x.cutQty,0);
      row.joins=pattern.constructionGraph?.sizes[0]?.joins.length;
      row.steps=pattern.techPack.assemblySteps.length;
      row.outcome='checking';
      const blockers=exportBlockers(pattern);
      if(blockers.length){row.outcome='export blocked';row.blockers=blockers.length;return;}
      if(gap){row.outcome='intake warning';return;}
      const restored=readProjectJson(JSON.stringify(pattern));
      row.restore=exportBlockers(restored).length===0&&issueCode(restored)===issueCode(pattern);
      if(!row.restore){row.outcome='restore discrepancy';return;}
      row.outcome='draft checks clear';
      if(previous){
        const before=previous.pattern;
        const signature=p=>p.pieces.map(x=>JSON.stringify([x.pathD,x.seamAllowancePathD,x.cutQty,x.mirror,x.cutOnFold])).sort().join('|');
        row.outlinesChanged=signature(pattern)!==signature(before);
        row.marksChanged=JSON.stringify(pattern.pieces.map(x=>x.constructionMarks))!==JSON.stringify(before.pieces.map(x=>x.constructionMarks));
        row.sameScale=JSON.stringify(pattern.draftSpec.scaleMm)===JSON.stringify(before.draftSpec.scaleMm);
        row.changedTool=previous.concept.tool.method!==c.tool.method||previous.concept.tool.style!==c.tool.style;
      }else saved.set(id,{pattern,concept:built.concept,history:['Maker '+brief,'Designer '+turn.message]});
    }catch(e){
      row.outcome??='transport error';
      const m=String(e?.message??'');
      row.error=/clear|room|small|large|width|placement|overlap|span|depth/i.test(m)?'clearance':
        /too big|too small|invalid|unrecognized|checks|expected/i.test(m)?'invalid spec':
        /seam|join|boundary|contour|segment|corner/i.test(m)?'geometry':
        /stretch|fabric/i.test(m)?'material':'other';
    }finally{
      row.ms=Date.now()-begin;
      rows.push(row);
      console.log(JSON.stringify({holdout:id,provider,edit,outcome:row.outcome,calls,spent,held}));
      if(live){
        pending=pending.then(()=>writeFile(target,JSON.stringify(summary())+'\n'));
        await pending;
      }
    }
  }
  // Queue at most three concurrent user requests. One Worker retry may run
  // inside each request and is charged separately against the same ceiling.
  async function batch(set,edit){
    let next=0;
    await Promise.all(Array.from({length:3},async()=>{
      while(next<set.length){
        if(edit&&(stopped||calls>=ceiling))break;
        const test=set[next++];
        await execute(test,edit);
      }
    }));
  }
  await batch(tests,false);
  await batch(tests.filter(r=>saved.has(r.id)),true);
  await pending;
  const {cases,...summaryOnly}=summary();
  console.log(JSON.stringify({calls,live,turns:rows.length,summaryOnly}));
}
