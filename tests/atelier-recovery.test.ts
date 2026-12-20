import {test} from 'node:test';
import assert from 'node:assert/strict';
import {design,ServiceError,type Order} from '../src/atelier/session';
import {ConstructionHold,constructionCause,retryOrder} from '../src/engineering/recovery';

const order:Order={entry:{text:'Make a cone 12 inches tall.',photos:[]},units:'in',provider:'openai',turns:[],id:crypto.randomUUID()};

test('only an explicit construction change supersedes a completed request',async ()=>{
 const original=globalThis.fetch;
 const seen:any[]=[];
 try{
  globalThis.fetch=async (_url,init)=>{
    seen.push(JSON.parse(String(init?.body)).state);
    return Response.json({code:'incomplete-construction',error:'rejected'},{status:502});
  };
  const run=(o:Order)=>design(o,new AbortController().signal,()=>{});
  const failure=await run(order).catch(e=>e);
  assert.ok(failure instanceof ConstructionHold);
  assert.equal(seen.length,1);
  assert.equal(retryOrder(order,new ServiceError('network',502)),order);
  const retry=retryOrder(order,failure);
  assert.equal(retry.id,undefined);
  assert.equal(retry.replan,'schema');
  await assert.rejects(run(retry),ConstructionHold);
  assert.equal(seen.length,2);
  assert.notEqual(seen[0].billingKey,seen[1].billingKey);
  assert.deepEqual(seen[0].locks,seen[1].locks);
  assert.equal(seen[0].brief,seen[1].brief);
  assert.equal(seen[0].feedback,undefined);
  assert.match(seen[1].feedback,/complete construction/);
 }finally{globalThis.fetch=original}
});
test('defer a geometry failure without exposing diagnostics or asking the maker to change size',()=>{
 for(const [msg,expected] of [['ZipPER 736 mm','access'],['right edge missing','joining'],['offset collapsed','shape'],['waist circumference incorrect','fit']]){
   const cause=constructionCause(msg);
   assert.equal(cause,expected);
   const failure=new ConstructionHold(cause,true);
   assert.match(failure.message,/unchanged/);
   assert.doesNotMatch(failure.message,/736|offset|larger size|right edge|waist circumference/);
 }
});
import {recoverFollowup} from '../src/engineering/recovery';
test('follow-up retains the earlier request only for a relative same-context edit',()=>{
 const held=retryOrder(order,new ConstructionHold('access',false));
 const next={...order,entry:{text:'Make it wider',photos:[]}};
 const keep=recoverFollowup(next,held);
 assert.equal(keep.replan,'access');
 assert.match(keep.entry.text,/12 inches tall/);
 assert.match(keep.entry.text,/Make it wider/);
 for(const text of ['Make a fitted shoe','Start over with a basket','Make it a new project']){
   const ask={...next,entry:{text,photos:[]}};
   assert.equal(recoverFollowup(ask,held),ask);
 }
 assert.equal(recoverFollowup(next,{...held,provider:'anthropic'}),next);
 assert.equal(recoverFollowup(next,{...held,entry:{...held.entry,photos:[{mimeType:'image/jpeg',base64:'private'}]}}),next);
});

test('a failed relative edit always starts from the accepted design and never accumulates',async()=>{
 const {draftLocalPattern}=await import('../src/local/construction');
 const {programSpec}=await import('../src/engineering/workspace');
 const {conceptSchema,revisionSchema}=await import('../src/atelier/contract');
 const c=conceptSchema.parse({title:'Ankle cover',color:'#114477',material:'cotton',
 width:330,height:130,depth:54,tool:{method:'program',panels:[{id:'cover',form:'rect',size:['width','height']}],finishes:[{edge:'cover.all',how:'bind'}]}});
 const p=draftLocalPattern(programSpec(c,'mm','prompt'));
 p.atelier=revisionSchema.parse({version:1,turns:[],locks:{width:330},observations:[],source:'openai',current:c,
    assumptions:[],repairs:[],project:crypto.randomUUID()});
 const raw=globalThis.fetch;
 const states:any[]=[];
 try{
   globalThis.fetch=async(_url,req)=>{
     const {state}=JSON.parse(String(req?.body));
     states.push(state);
     const invalid={...c,height:state.current.height+24,tool:{...c.tool,finishes:[{edge:'cover.lost',how:'bind'}]}};
     return Response.json({model:'design',turn:{action:'edit',message:'Draft',observed:[],inferred:[],concept:invalid}});
   };
   const edit={...order,units:'mm' as const,prior:p,entry:{text:'Lower the edge by 24 mm',photos:[]}};
   await assert.rejects(design(edit,new AbortController().signal,()=>{}),ConstructionHold);
   assert.equal(states.length,4);
   assert.deepEqual(states.map(s=>s.current.height),[130,130,130,130]);
   assert.ok(states.slice(1).every(s=>s.feedback.includes('once')&&s.locks.width===330));
   assert.equal(c.height,130);
 }finally{globalThis.fetch=raw}
});

test('a fresh engineering attempt sees the rejected construction and measured failure without changing the accepted project',async()=>{
 const {recoverFollowup}=await import('../src/engineering/recovery');
 const raw=globalThis.fetch;
 const job={...order,workspace:'workspace-A',entry:{text:'Draft an irregular fabric envelope',photos:[]}};
 const states:any[]=[];
 try{
   globalThis.fetch=async(_url,req)=>{
     const {state}=JSON.parse(String(req?.body));
     states.push(state);
     const concept={title:'Experimental envelope',color:'#564411',material:'cotton',width:170,height:140,depth:20,
       tool:{method:'program',panels:[{id:'front',form:'rect',size:[170+states.length,140]}],finishes:[{edge:'front.absent',how:'bind'}]}};
     return Response.json({model:'design',turn:{action:'create',message:'Working',observed:[],inferred:[],concept}});
   };
   const run=(o:Order)=>design(o,new AbortController().signal,()=>{});
   const failure=await run(job).catch(e=>e);
   assert.ok(failure instanceof ConstructionHold);
   assert.doesNotMatch(failure.message,/absent/);
   const retry=retryOrder(job,failure);
   assert.equal(retry.rejectedPlan?.proposal?.title,'Experimental envelope');
   assert.equal(retryOrder({...job,workspace:'other'},failure).rejectedPlan,undefined);
   assert.equal(retryOrder({...job,provider:'anthropic'},failure).rejectedPlan,undefined);
   assert.equal(retryOrder({...job,entry:{...job.entry,sharePriorWith:'openai'}},failure).rejectedPlan,undefined);
   const follow=(text:string)=>recoverFollowup({...job,id:undefined,entry:{text,photos:[]}},retry);
   assert.equal(follow('New project, design a sail').rejectedPlan,undefined);
   const i=states.length;
   await assert.rejects(run(follow('Just do it')),ConstructionHold);
   assert.equal(states[i].current?.tool.panels[0].size[0],170+i);
   assert.match(states[i].feedback,/absent/);
   assert.equal(JSON.parse(states[i].inspection).candidate,'rejected');
   assert.notEqual(states[i].billingKey,states[0].billingKey);
 }finally{globalThis.fetch=raw}
});
