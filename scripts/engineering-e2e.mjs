// Default contract and privacy tests use fixtures. Only --atelier-pilot
// permits the separately metered synthetic session adapter. No production writes.
//    node --import tsx scripts/engineering-e2e.mjs
//    npm run build && python scripts/engineering-e2e.py dist
// The browser runner uses a pipe to this process. No test server is exposed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { resolve, extname } from 'node:path';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Log, LogLevel } from 'miniflare';
import { DOMParser, DOMImplementation, XMLSerializer } from '@xmldom/xmldom';

const pilot=process.argv[2]==='--atelier-pilot';
const bridge = pilot||process.argv[2] === '--bridge';
const repair = bridge && process.argv[4] === '--repair';
const slowFixture = !pilot && bridge && process.argv[4]==='--check-heartbeat';
assert(!process.argv.slice(2).length || bridge && process.argv.length === (repair||slowFixture?5:4));
const dist = resolve(process.argv[3] || 'dist');
const origin = 'https://studio.example';
const owner = 'owner@example.invalid';
const member = 'maker@example.invalid';
const claim = 'engineering-test-synthetic-claim-0123456789';
const password = 'Synthetic library QA !!';
const fake = {
  ACCOUNT_SECRET: 'engineering-test-synthetic-secret-0123456789',
  ACCOUNT_OWNER_EMAIL: owner, ACCOUNT_OWNER_CLAIM: claim, EXTERNAL_AI_TRIAL_ENABLED: 'true',
  EXTERNAL_AI_TRIAL_TOKEN: 'engineering-local-only-token-0123456789',
  EXTERNAL_AI_TRIAL_CARRYOVER: JSON.stringify({version:1,sourceSha256:'0'.repeat(64),
    target:'pattern-engine-provider-trial.fuzzymedia.workers.dev',calls:0,billedMicroUsd:0,heldMicroUsd:0,disputed:false}),
  OPENAI_API_KEY: 'synthetic-openai', ANTHROPIC_API_KEY: 'synthetic-anthropic',
};
const calls = [], external = [], failures = [];
const preview = {mimeType:'image/jpeg', base64:(await readFile('docs/qa/cloud-design/synthetic-reference.jpg')).toString('base64')};
const secret = 'PRIVATE4252';
const brief = 'Make an oval stuffed cushion with a contrast gusset. ' + secret;
const other = 'Make another oval gusseted pillow with a contrast side band.';
const documentation='https://freesewing.eu/docs/sewing/double-welt-pockets/';
const pageInjection='UNTRUSTED_PAGE_MARKER';
let fixture = 'program';
let verdict = 'consistent';
function plan(provider, request) {
  if(fixture==='question')return {action:'answer',message:'Clip diagonally toward the corners.',
    observed:[],inferred:[],concept:null,options:null,calls:null};
  const edit = request.includes('thicker by 25');
  const legacy = fixture === 'legacy';
  const title = !bridge && request.includes(secret) ? secret : 'Amber & jade cushion';
  const profile = {
    method:'program',contrastColor:'#D48845', panels:[
      {id:'surface',label:title+' face',form:'ellipse',size:['width','height'],copies:2,mirror:true},
      {id:'rim',label:'Gusset',form:'band',size:['depth'],profile:'surface',material:'Contrast'},
    ],
    joins:[
      {a:'rim.seamStart',b:'rim.seamEnd'},
      {a:'surface.1.all',b:'rim.near'},
      {a:'surface.2.all',b:'rim.far',gap:'width/4'},
    ], fill:true,
  };
  if (fixture === 'bad-formula') profile.panels[0].size[0] = 'globalThis.fetch("x")';
  // Optional browser scenario. Leave an open shell, then have the review
  // request greater depth. Only the corrected third plan should be learned.
  const attempt = repair ? calls.filter(c=>!c.review).length : 0;
  if (fixture === 'invalid-topology' || fixture==='probe' || attempt===1) profile.joins.pop();
  if (attempt===2) profile.panels[1].material='Main';
  let tool = legacy ? {
    method:'outline',build:'padded',smooth:false,details:[],contour:[[0,.2],[.5,0],[1,.2],[1,1],[0,1]],
  } : profile;
  const blank=JSON.parse(request).blind===true;
  if(legacy || fixture==='old-program'){
    if(provider==='anthropic')tool=JSON.stringify(tool);
    else if(!legacy){
      const {method,...definition}=tool;
      tool={method,definition:JSON.stringify(definition)};
    }
  } else {
    const settings=[{name:'contrastColor',json:JSON.stringify(profile.contrastColor)},
      {name:'fill',json:JSON.stringify(profile.fill)}];
    const common={finishes:[],features:[],settings};
    if(provider==='anthropic')tool={method:'program',encoding:'rows',construction:{...common,
      panels:profile.panels.map(({id,form,copies=1,...data})=>({id,form,copies,json:JSON.stringify(data)})),
      joins:profile.joins.map(({a,b,...data})=>({a,b,kind:'match',json:JSON.stringify(data)})),
    }};
    else tool={method:'program',construction:{...common,
      panels:profile.panels.map(({id,form,copies=1,profile=null,size,...data})=>
        ({id,form,size,profile,points:null,copies,extra:JSON.stringify(data)})),
      joins:profile.joins.map(({a,b,...params})=>({a,b,kind:'match',notches:[],
        fields:Object.entries(params).map(([name,value])=>({name,value}))})),
    }};
  }
  return {action:edit?'edit':'create',message:'A contrast band joins the two curved faces.',observed:[],inferred:[],
    options:null,calls:fixture==='probe'?[{op:'measure',group:'panels',id:'surface',value:'all'},
      {op:'measure',group:'panels',id:'rim',value:'near'}]:null,concept:{title,...(blank?{}:{operations:[]}),width:407,height:271,
      depth:edit?105:attempt===2?60:80,material:'cotton',color:'#146759',tool}};
}

// Check the actual strict subset emitted by the adapter. The old-program
// compatibility test deliberately replays a response in the retired format.
function matchesWire(node,value){
  if(node.anyOf)return node.anyOf.some(branch=>matchesWire(branch,value));
  if(node.enum&&!node.enum.includes(value))return false;
  if(node.type==='null')return value===null;
  if(node.type==='array')return Array.isArray(value)&&value.every(item=>matchesWire(node.items,item));
  if(node.type==='integer')return Number.isInteger(value);
  if(node.type==='object')return !!value&&typeof value==='object'&&!Array.isArray(value)&&
    node.required.every(name=>Object.hasOwn(value,name))&&
    Object.keys(value).every(name=>Object.hasOwn(node.properties,name)&&matchesWire(node.properties[name],value[name]));
  return Array.isArray(node.type)?node.type.includes(typeof value):typeof value===node.type;
}
async function syntheticOutbound(request) {
  const openai = request.url === 'https://api.openai.com/v1/responses';
  if (!openai && request.url !== 'https://api.anthropic.com/v1/messages') {
    external.push(request.url);
    // Only public technical facts should be allowed through. Fail every
    // other outbound request locally including redirects and private routes.
    if(request.method!=='GET'||request.headers.has('authorization')||request.headers.has('cookie'))
      failures.push(new Error('Unexpected credentials or method on reference request'));
    if(request.url===documentation)return new Response('<article>'+pageInjection+
      '. Welt height (0.5cm in our example). Cut under 45 degrees. Do not cut into your stitches.</article>',
      {headers:{'content-type':'text/html'}});
    return new Response(null,{status:503});
  }
  try {
    const provider = openai?'openai':'anthropic';
    assert.equal(request.headers.get(openai?'authorization':'x-api-key'),
      openai?'Bearer synthetic-openai':'synthetic-anthropic');
    const body = await request.json();
    assert.equal(request.method,'POST');
    if (openai) assert.equal(body.store,false);
    const schema = openai ? body.text.format.schema : body.output_config.format.schema;
    const content = (openai ? body.input : body.messages)[0].content;
    const received = content.find(x=>x.type===(openai?'input_text':'text')).text;
    const system = openai ? body.instructions : body.system;
    const review = !!schema.properties.verdict;
    const images = content.filter(x=>x.type===(openai?'input_image':'image'));
    if (review) assert.equal(images.length,1);
    else {
      const concept = schema.properties.concept.anyOf.find(c=>c.type==='object');
      const wire = concept.properties.tool;
      const program=wire.anyOf?wire.anyOf.find(c=>c.properties?.method?.enum.includes('program')):wire;
      assert.deepEqual(program.properties.method.enum,['program']);
      const rows=program.properties.construction;
      assert.deepEqual(rows.required,['panels','joins','finishes','features','settings']);
      assert(!program.properties.definition);
      const panel=rows.properties.panels.items;
      assert(panel.properties.form.enum.includes('ellipse'));
      if(openai)assert(panel.properties.size.anyOf.some(choice=>choice.type==='array'));
      else {
        assert.deepEqual(program.properties.encoding.enum,['rows']);
        assert.deepEqual(panel.required,['id','form','copies','json']);
        assert(!JSON.stringify(rows).includes('"anyOf"'));
      }
    }
    const prompt = system + '\n' + received;
    calls.push({provider,review,prompt});
    // Span the real 60s heartbeat plus its 15s timeout. Only the first
    // in-process fixture waits. No delay or mock is allowed in paid runs.
    if(slowFixture&&calls.length===1)await new Promise(done=>setTimeout(done,76_000));
    if(repair && review)verdict=calls.filter(c=>c.review).length===1?'revise':'consistent';
    const reply=review
      ? {verdict,note:'Review fixture.',correction:verdict==='revise'?'Use the requested contrast fabric and increase depth to 80 mm.':''}
      : plan(provider,received);
    if(fixture!=='old-program')assert(matchesWire(schema,reply),'Synthetic reply must satisfy the emitted schema.');
    const text=JSON.stringify(reply);
    const usage={input_tokens:930,output_tokens:210};
    return Response.json(openai ? {model:body.model,status:'completed',usage,
      output:[{type:'message',content:[{type:'output_text',text}]}]} :
      {model:body.model,stop_reason:'end_turn',usage,content:[{type:'text',text}]});
  } catch(error) {
    failures.push(error);
    return new Response(null,{status:502});
  }
}
const mime = {'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html',
  '.json':'application/json','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.png':'image/png'};
async function assets(request) {
  const path = new URL(request.url).pathname;
  const corpus = /^\/_pattern-corpus\/(?:index\.json|svg-\d{1,2}\.bin)$/.test(path);
  const name = path === '/' ? '/index.html' : path;
  if (!corpus && (!bridge || !/^\/[a-z0-9_./-]+$/i.test(name) || name.includes('..'))) return new Response(null,{status:404});
  const file = (corpus ? 'public' : dist) + name;
  try {return new Response(await readFile(file), {headers:{'Content-Type':mime[extname(file)]||'application/octet-stream'}});}
  catch {return new Response(null,{status:404});}
}

const compiled = await build({entryPoints:['worker/index.ts'],bundle:true,write:false,format:'esm',
  platform:'browser',external:['cloudflare:workers'],logLevel:'silent'});
const base={compatibilityDate:'2026-11-27',modules:true,script:compiled.outputFiles[0].text,
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},outboundService:pilot?await (await import('./atelier-meter.mjs')).liveAdapter():syntheticOutbound};
const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),workers:[
  {...base,name:'studio',bindings:{ACCOUNT_REQUIRED:'true',STUDIO_CUSTOM_ORIGIN:origin},
    serviceBindings:{PRIVATE_DESIGN:'private-studio',ASSETS:assets}},
  {...base,name:'private-studio',bindings:pilot?{...fake,ATELIER_DISABLE_LEARNING:'true'}:fake,serviceBindings:{ASSETS:assets}},
]}));
const send=(path,data,cookie,from=origin)=>mf.dispatchFetch(origin+path,{method:data===undefined?'GET':'POST',
  headers:{'content-type':'application/json',origin:from,...(cookie&&{cookie})},
  ...(data===undefined?{}:{body:JSON.stringify(data)})});
async function signup(email,ownerClaim){
  const response=await send('/api/account/signup',{email,password,ownerClaim});
  assert.equal(response.status,200);
  return response.headers.get('set-cookie').split(';')[0];
}
const design=(provider,text)=>({stage:'atelier',provider,photos:[],photoConsent:false,
  state:{version:1,engineering:1,brief:text,units:'mm',observations:[],history:[],locks:{}}});
const post=(session,data)=>send('/api/design',data,session);
async function good(session,data) {
  const response=await post(session,data);
  const result=await response.json();
  if(failures.length)throw failures[0];
  assert.equal(response.status,200,JSON.stringify(result));
  return result;
}
const evidence = p=>JSON.stringify({inventory:p.pieces.map(piece=>[piece.name,piece.cutQty]),
  joins:p.constructionGraph.sizes[0].joins.length});
const review = (input,answer,draft)=>({...input, preview, state:{...input.state,
  current:answer.turn.concept, methodOrigin:answer.turn.concept, methodTicket:answer.methodTicket,
  evidence:evidence(draft)}});
async function compile(concept) {
  Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
  const {construct}=await import('../src/atelier/construct.ts');
  const {draftLocalPattern}=await import('../src/local/construction.ts');
  const {exportBlockers}=await import('../src/utils/exportReadiness.ts');
  const {readProjectJson}=await import('../src/local/libraryFormat.ts');
  const {spec}=construct(concept,{source:'prompt',units:'mm',request:brief,locks:{}});
  const pattern = draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(pattern),[]);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(pattern))),[]);
  assert.equal(pattern.pieces.reduce((n,p)=>n+p.cutQty,0),3);
  // An independent relation for this example. The side band must traverse
  // the entire ellipse. Ramanujan's second approximation bounds its length.
  const a=407/2,b=271/2,h=((a-b)/(a+b))**2;
  const circumference=Math.PI*(a+b)*(1+3*h/(10+Math.sqrt(4-3*h)));
  const band=pattern.pieces.find(p=>p.cutQty===1);
  assert(Math.abs(Math.max(band.widthMm,band.heightMm)-circumference)<.7);
  assert.equal(Math.min(band.widthMm,band.heightMm),80);
  return pattern;
}
async function apiTests(ownerCookie,memberCookie) {
  const query=design('openai',brief);
  assert.equal((await post('',query)).status,403);
  assert.equal((await post(memberCookie,query)).status,403);
  assert.equal((await send('/api/design',query,ownerCookie,'https://elsewhere.example')).status,403);
  assert.equal((await post(ownerCookie,{...query,photos:[preview]})).status,403);
  assert.equal(calls.length,0);
  const search={stage:'methods',brief:'Gusseted oval cushion',photos:[],photoConsent:false};
  assert.equal((await post('',search)).status,403);
  assert.deepEqual(await good(memberCookie,search),{methods:[]});
  assert.equal(calls.length,0);
  await grant(ownerCookie);

  fixture='legacy';
  const old=design('anthropic','Simple padded outline');
  delete old.state.engineering;
  const before=await good(memberCookie,old);
  assert.equal(before.turn.concept.tool.method,'outline');
  assert(!before.methodTicket);
  console.log('PASS authenticated public/private routing, origin, photo consent, legacy client');

  fixture='old-program';
  for(const provider of ['openai','anthropic']){
    const replay=design(provider,brief);
    replay.state.blind=true;
    const oldPlan=await good(ownerCookie,replay);
    assert.equal(oldPlan.turn.concept.tool.method,'program');
    assert.equal(oldPlan.turn.concept.tool.panels.length,2);
    assert.equal(oldPlan.turn.concept.tool.joins.length,3);
    assert(!oldPlan.methodTicket);
  }
  console.log('PASS compatibility with prior program responses from both providers');

  fixture='question';
  const answer=await good(memberCookie,design('anthropic','How do I sew a double welt pocket? '+secret));
  assert.equal(answer.turn.concept,null);
  assert(!answer.methodTicket);
  assert(answer.context.sources.some(source=>source.url===documentation));
  assert(calls.at(-1).prompt.includes('45°'));
  assert(!calls.at(-1).prompt.includes(pageInjection));
  assert(!JSON.stringify(answer).includes(pageInjection));
  console.log('PASS bounded external research, summarized facts, no page injection or ticket for advice');

  fixture='bad-formula';
  assert(!(await post(ownerCookie,query)).ok,'Executable source must fail shape checks');
  fixture='program';
  const candidate=await good(ownerCookie,query);
  assert.equal(candidate.turn.concept.tool.method,'program');
  assert(candidate.methodTicket);
  const draft=await compile(candidate.turn.concept);
  const payload=review(query,candidate,draft);
  const inject=structuredClone(payload);
  inject.state.current.tool.panels[0].size[0]='globalThis.fetch("bad")';
  const priorCalls=calls.length;
  assert.equal((await post(ownerCookie,inject)).status,400);
  assert.equal(calls.length,priorCalls);
  console.log('PASS bounded provider decoding, code rejection, real draft, measured seam, reopen');

  async function denied(who,attempt,kind) {
    const result=await post(who,attempt);
    assert([200,400,403,409,422].includes(result.status),kind+': '+result.status);
    assert.notEqual((await result.json()).learned,true,kind);
  }
  const absent=structuredClone(payload);
  delete absent.state.methodTicket;
  delete absent.state.methodOrigin;
  await denied(ownerCookie,absent,'no ticket');
  await denied(memberCookie,payload,'cross account');
  const changed=structuredClone(payload);
  changed.state.current.width=580;
  await denied(ownerCookie,changed,'mismatched current dimensions');
  const fakeEvidence=structuredClone(payload);
  fakeEvidence.state.evidence=JSON.stringify({inventory:[['Gusset',99]],joins:112});
  await denied(ownerCookie,fakeEvidence,'fabricated seam count');
  const guessed=structuredClone(payload);
  guessed.state.methodTicket=crypto.randomUUID();
  await denied(ownerCookie,guessed,'unguarded client ticket');
  const next=design('anthropic',other);
  const check=await good(memberCookie,next);
  assert.equal(check.context.methods.length,0);
  assert(!calls.at(-1).prompt.includes(secret));
  assert(check.methodTicket);
  const asMember=review(next,check,await compile(check.turn.concept));
  verdict='uncertain';
  await denied(memberCookie,asMember,'uncertain review');
  verdict='consistent';
  // One approval creates one positive observation even on duplicate delivery.
  const success=await good(ownerCookie,payload);
  assert.equal(success.learned,true);
  await denied(ownerCookie,payload,'replay');
  const beforeSearch=calls.length;
  const saved=await good(memberCookie,search);
  assert.equal(calls.length,beforeSearch);
  assert(saved.methods[0].tool?.panels.length===2);
  assert(!JSON.stringify(saved).includes(secret));
  assert(!JSON.stringify(saved).includes('407'));
  await compile({...candidate.turn.concept,tool:saved.methods[0].tool});
  console.log('PASS signed-in method search and reuse without model spend');
  const found=await good(memberCookie,next);
  assert(found.context.methods.some(m=>m.method==='program'&&m.successes===1));
  const planner=calls.at(-1);
  assert.equal(planner.provider,'anthropic');
  assert(planner.prompt.includes('REUSABLE METHODS'));
  for(const forbidden of [secret,candidate.methodTicket,owner,ownerCookie,memberCookie]){
    assert(!planner.prompt.includes(forbidden),'cross-account prompt contains private state');
    assert(!JSON.stringify(found).includes(forbidden),'cross-account client received private state');
  }
  assert(!calls.some(call=>call.prompt.includes(candidate.methodTicket)),'review token sent to external provider');
  assert(!external.some(url=>url.includes(secret)),'brief sent to research endpoint');
  console.log('PASS account isolation, changed inputs, no ticket, uncertain review, duplicate delivery, cross-provider reuse');
  const blank=structuredClone(query);
  blank.state.blind=true;
  blank.state.billingKey=crypto.randomUUID();
  const paid=calls.length,lookups=external.length;
  const [one,two]=await Promise.all([post(memberCookie,blank),post(memberCookie,blank)]);
  assert([200,409].includes(one.status)&&[200,409].includes(two.status));
  assert([one.status,two.status].includes(200));
  const expected=await (one.status===200?one:two).json();
  assert.equal(expected.turn.concept.tool.method,'program');
  assert(!expected.context&&!expected.methodTicket);
  assert.equal(external.length,lookups);
  assert(!calls.at(-1).prompt.includes('REUSABLE METHODS'));
  assert(!calls.at(-1).prompt.includes('measured-skirt'));
  assert.deepEqual(await good(memberCookie,blank),expected);
  const stale=structuredClone(blank);stale.state.brief+=' change length';
  assert.equal((await post(memberCookie,stale)).status,409);
  assert.equal(calls.length,paid+1);
  await good(ownerCookie,blank);
  assert.equal(calls.length,paid+2);
  const another=structuredClone(blank);another.state.billingKey=crypto.randomUUID();another.provider='anthropic';
  assert.equal((await good(memberCookie,another)).turn.concept.tool.method,'program');
  assert(!calls.at(-1).prompt.includes('measured-skirt'));
  assert.equal(external.length,lookups);
  console.log('PASS isolated blank authoring on both providers and account-bound, duplicate-safe billing');
  fixture='probe';
  for(const provider of ['openai','anthropic']){
    const req={...blank,provider,state:{...blank.state,billingKey:crypto.randomUUID()}};
    const result=await good(memberCookie,req);
    const measured=JSON.parse(result.inspection);
    assert.equal(measured.candidate,'measure-only');
    assert.equal(measured.rails.length,2);
    assert.equal(measured.rails[0].rawMm,measured.rails[1].finishedMm);
    assert(measured.rails[0].rawMm>1000);
    assert(!result.turn&&!result.methodTicket&&!result.context);
    assert.equal(result.probe.tool.joins.length,2);
    assert.equal(external.length,lookups);
    const count=calls.length;
    assert.deepEqual(await good(memberCookie,req),result);
    assert.equal(calls.length,count);
  }
  console.log('PASS provisional custom curves measured before all joins, no ticket and no duplicate provider call');
  fixture='invalid-topology';
  const bad=await post(ownerCookie,query);
  assert([200,400,409,422,502].includes(bad.status),bad.status);
  if(bad.ok){
    const answer=await bad.json();
    if(answer.methodTicket)await denied(ownerCookie,review(query,answer,draft),'fabricated inventory on open shell');
  }
  assert.deepEqual(failures,[]);
  console.log('PASS invalid topology cannot be learned. In-process model fixtures only. Calls:',calls.length);
}
async function grant(session) {
  const grant=await send('/api/account/admin/complimentary',{email:member,enabled:true},session);
  assert.equal(grant.status,200);
}
const emit=message=>process.stdout.write(JSON.stringify(message)+'\n');
async function browserBridge(session){
  await grant(session);
  emit({origin,member,password});
  // One pipe, correlated replies. Keep legacy unnumbered clients serial.
  // Design and session requests both traverse the same real Worker pair.
  const pending=new Map();
  async function dispatch(req){
    const url=new URL(req.url);
    assert.equal(url.origin,origin);
    assert(['GET','POST'].includes(req.method));
    const result=await mf.dispatchFetch(url.href,{method:req.method,headers:req.headers,
      ...(req.method==='POST'?{body:req.voice&&pilot&&url.pathname==='/api/design/transcribe'?Buffer.from(req.voice,'base64'):(req.body||'')}:{})});
    const headers=Object.fromEntries(result.headers);
    delete headers['content-length'];
    delete headers['transfer-encoding'];
    const body=Buffer.from(await result.arrayBuffer()).toString('base64');
    emit({rpcId:req.rpcId,status:result.status,headers,body});
  }
  for await (const line of createInterface({input:process.stdin})) {
    const req=JSON.parse(line);
    if(req.done){
      await Promise.all(pending.values());
      assert.deepEqual(failures,[]);
      emit({rpcId:req.rpcId,plans:calls.filter(c=>!c.review).length,reviews:calls.filter(c=>c.review).length});
      return;
    }
    if(req.rpcId===undefined){await dispatch(req);continue;}
    const {rpcId}=req;
    assert(Number.isSafeInteger(rpcId)&&rpcId>0&&!pending.has(rpcId)&&pending.size<128);
    pending.set(rpcId,dispatch(req).catch(err=>{
      failures.push(err);
      emit({rpcId,failed:true});
    }).finally(()=>pending.delete(rpcId)));
  }
  await Promise.all(pending.values());
}
try {
  const memberCookie=await signup(member);
  const ownerCookie=await signup(owner,claim);
  if(bridge)await browserBridge(ownerCookie);
  else await apiTests(ownerCookie,memberCookie);
} finally {await mf.dispose();}
