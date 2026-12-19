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
