import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLocks,startsNewDesign} from '../src/ai/client';
import {referenceMemory,outlinePenalty,traceSilhouette} from '../src/engineering/reference';
import {rememberJob,interruptedJob} from '../src/engineering/checkpoint';
import type {Order} from '../src/atelier/session';
import {orderState} from '../src/atelier/revisionChecks';
import {localDesign} from '../src/atelier/localDesign';

const a='Reference 1 (front) · estimated W/H 1, left/right % at eighths 0–100, 0–100, 0–100, 0–100, 0–100, 0–100, 0–100';
const b='Reference 1 (front) · estimated W/H 1, left/right % at eighths 38–62, 25–75, 12–88, 0–100, 12–88, 25–75, 38–62';
const side='Reference 2 (side) · estimated W/H 1.4';
const box=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
const angled=[{x:.5,y:0},{x:1,y:.5},{x:.5,y:1},{x:0,y:.5}];
test('equally sized silhouettes rank by the current front crop independently of color, scale or earlier turns',()=>{
 const update=referenceMemory([a,side],[b],Array.from({length:10},(_,i)=>'Cue '+i));
 assert.equal(update.length,8);
 assert.ok(update.includes(side)&&update.includes(b)&&!update.includes(a));
 assert.ok(outlinePenalty([a],box)<outlinePenalty([a],angled));
 assert.ok(outlinePenalty(update,box)>outlinePenalty(update,angled));
 assert.equal(outlinePenalty([a,b],angled),outlinePenalty([b],angled.map(p=>({x:p.x*83+17,y:p.y*83+66}))));
 const unknown=referenceMemory(update,['Reference 1 (front) · outline uncertain.'],[a]);
 assert.equal(outlinePenalty(unknown,box),0);
 assert.equal(outlinePenalty(unknown,angled),0);
 assert.ok(!unknown.includes(a));
});
test('explicit project switches clear unrelated measurements even for unnamed objects, part changes do not',()=>{
 for(const request of ['Next start a turtle','Next start a plush building from this angled photo','Now begin a pleated stargazer','Start a new project'])
  assert.equal(startsNewDesign(request,'Hand sewn spiral'),true,request);
 for(const request of ['Start a longer version','Begin a lining','Now start a pocket for this one','Start a back welt pocket','Make the arms rounder'])
  assert.equal(startsNewDesign(request,'Asymmetric bag'),false,request);
});

test('a finished height after an appendage list belongs to the project and does not hijack an individual length',()=>{
 assert.deepEqual(readLocks('Make a round toy with eight arms, 12 inches tall.'),{height:304.8});
 assert.deepEqual(readLocks('A sculpture with 3 embroidered wings, height 450 mm.'),{height:450});
 assert.deepEqual(readLocks('A figure with four legs, 15 cm tall each.'),{});
 assert.deepEqual(readLocks('A round toy with eight arms 12 inches tall.'),{});
 assert.deepEqual(readLocks('A toy with eight arms, 12 inches wide.'),{});
});

test('direct figure sizes set exact height across word forms, with other axes and components independent',()=>{
  for(const word of ['a round 12-inch octopus','Make me a twelve inch plush octopus with eight arms',
    'A 30.48 centimetre stuffed animal','304.8 mm sculpture','A round 12″ teddy bear'])
    assert.deepEqual(readLocks(word),{height:304.8},word);
  assert.deepEqual(readLocks('A 12½-inch doll with 5 inch arms.'),{height:317.5});
  assert.deepEqual(readLocks('Make a 12-inch octopus, 15 inches tall overall.'),{height:381});
  for(const word of ['A 12-inch octopus arm','A 10–12 inch doll','Clothes for a 12-inch doll',
    'I saw a 12-inch toy','Make a roughly 12-inch sculpture','A 12-inch doll dress','The photo shows a 12-inch octopus.'])
    assert.deepEqual(readLocks(word),{},word);
  const first=localDesign('A round 13-inch octopus with eight arms.');
  const changed=localDesign('Make the arms curl more.',first);
  assert.equal(first.cloudDesign?.locks.height,330.2);
  assert.equal(changed.scaleMm.height,330.2);
  assert.equal(changed.cloudDesign?.locks.height,330.2);
});

test('a pending photo clarification retains typed locks until replaced or reset',()=>{
  const order:Order={entry:{text:'Use the second view.',photos:[]},units:'in',turns:[],provider:'openai',
    carry:{observations:[a,side],locks:{height:330.2}}};
  assert.equal(orderState(order).state.locks.height,330.2);
  assert.deepEqual(orderState(order).state.observations,[a,side]);
  order.entry.text='Set height to 270 mm.';
  assert.equal(orderState(order).state.locks.height,270);
  order.turns=[{by:'maker',text:'Two photos of a figure.'},{by:'studio',text:'Which angle?'}];
  assert.equal(orderState(order).thread.length,2);
  order.entry.text='Next start a plush building from this angled photo.';
  assert.deepEqual(orderState(order).thread,[]);
  assert.deepEqual(orderState(order).state.observations,[]);
  assert.deepEqual(orderState(order).state.locks,{});
});

test('a new private turn cannot leave behind an earlier interrupted text request or its permissions',()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  const records=new Map<string,string>();
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem:(k:string)=>records.get(k)??null, setItem:(k:string,v:string)=>records.set(k,v), removeItem:(k:string)=>records.delete(k)}});
  try{
    const order:Order={id:crypto.randomUUID(),entry:{text:'Make a stuffed figure',photos:[]},provider:'openai',units:'in',turns:[],workspace:'alpha'};
    rememberJob({...order,workspace:'beta'});
    for(const delta of [{entry:{text:'image',photos:[{mimeType:'image/jpeg' as const,base64:'private'}]}},
        {carry:{observations:[a],locks:{height:317.5}}},{entry:{text:'question',photos:[],sharePriorWith:'openai' as const}},
        {entry:{text:'trace',photos:[],sketch:[]}}]){
      rememberJob(order);
      assert.equal(interruptedJob(order.workspace,[])?.id,order.id);
      rememberJob({...order,...delta});
      assert.equal(interruptedJob(order.workspace,[]),undefined);
      assert.equal(interruptedJob('beta',[])?.id,order.id);
    }
  }finally{
    if(prior)Object.defineProperty(globalThis,'sessionStorage',prior);
    else Reflect.deleteProperty(globalThis,'sessionStorage');
  }
});

test('foreground trace follows the outside of a concavity and is fitted to the same centred board as the photo',()=>{
  const w=200,h=100,p=new Uint8ClampedArray(w*h*4).fill(255);
  const rectangle=(x0:number,y0:number,x1:number,y1:number)=>{
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)p[(y*w+x)*4]=0;
  };
  assert.equal(traceSilhouette(p,w,h),undefined);
  rectangle(50,10,150,40); rectangle(50,40,90,90);rectangle(110,40,150,90);
  const points=traceSilhouette(p,w,h)!;
  assert.ok(points.length<=400);
  assert.equal(Math.min(...points.map(([x])=>x)),125);
  assert.equal(Math.max(...points.map(([,y])=>y)),350);
  assert.ok(points.some(([x,y])=>x>=232&&x<=268&&y===225));
  rectangle(0,30,51,60);
  assert.equal(traceSilhouette(p,w,h),undefined);
});

test('legacy duplicate slots and multiple images keep the newest cue plus separate view evidence',()=>{
  const update=referenceMemory([a,side,b],[],[a,'model note']);
  assert.deepEqual(update,['model note',side,b]);
  const all=['front','side','back','top','inside','detail','unspecified'].map((v,i)=>'Reference 1 ('+v+') · estimate '+i);
  const recent=referenceMemory(all,['Reference 3 (detail) · another detail','Reference 1 (detail) · estimate 5'],['model note']);
  assert.equal(recent.length,8);
  assert.ok(all.every(c=>recent.includes(c)));
});
