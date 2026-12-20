import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runBench} from '../src/engineering/bench';
import {compileProgram} from '../src/engineering/programCompile';
import {conceptSchema} from '../src/atelier/contract';
import {type ModelCall} from '../src/engineering/patches';
import {rememberJob,interruptedJob,saveMeasuredStage} from '../src/engineering/checkpoint';
import {ConstructionHold,retryOrder} from '../src/engineering/recovery';
import {design, type Order} from '../src/atelier/session';
import {shadeOptions} from '../src/engineering/materialShade';
import {openingRevision} from '../src/engineering/reposition';

const seed=conceptSchema.parse({title:'Test',color:'#935643',material:'cotton',width:270,height:125,depth:60,
  tool:{method:'program',panels:[{id:'main',form:'rect',size:['width','height']}]}});
const panel=(id:string,op:ModelCall['op'],input?:unknown):ModelCall=>({group:'panels',op,id,
  value:input===undefined?null:JSON.stringify(input)});
const inspect=panel('main','stage');
const mate=panel('back','pair',{from:'main',gap:86,material:'Lining'});
const order:Order={provider:'openai',turns:[],entry:{text:'Create a reversible cut',photos:[]},id:crypto.randomUUID(),workspace:'local',units:'mm'};

test('a measured program accumulates real parts across transactions, never inventing a link',()=>{
  const probe=runBench(seed,[inspect],{});
  assert.equal(JSON.parse(probe.inspection!).rails.find((r:any)=>r.handle==='main.top').rawMm,270);
  const second=runBench(probe.draft,[mate,panel('back','stage')],{width:270});
  assert.equal(JSON.parse(second.inspection!).progress.joins,1);
  assert.equal(second.draft.tool.method,'program');
  if(second.draft.tool.method!=='program')throw Error();
  const result=compileProgram(second.draft.tool,seed,8,'cotton');
  assert.equal(result.panels.length,2);
  assert.equal(result.joins.filter(j=>j.turningGapMm===86).length,1);
  assert.throws(()=>runBench(seed,[mate,mate],{width:270}));
  assert.throws(()=>runBench(seed,[mate],{width:260}));
  assert.throws(()=>runBench(seed,[panel('bad','pair',{from:'absent',gap:80,material:'Main'})],{}));
  assert.equal(seed.tool.method==='program'&&seed.tool.panels.length,1);
  assert.equal(openingRevision('Set my turning gap to 112 mm',second.draft)?.[0].length,112);
  assert.equal(openingRevision('Set my turning gap to 11 cm and move the pocket',second.draft),undefined);
  assert.equal(shadeOptions('cream linen top and green cotton underside').shadeLining,'green');
});
test('two independently drafted faces can be connected by a seam-walked wall in one operation',()=>{
  const face={id:'second',form:'path',profile:'main'};
  const wall=panel('side','bridge',{from:'main',to:'second',depth:'depth',gap:90,material:'Contrast'});
  const {draft}=runBench(seed,[panel('second','append',face),wall],{});
  if(draft.tool.method!=='program')throw Error();
  const result=compileProgram(draft.tool,draft,8,'cotton');
  assert.equal(result.panels.length,3);
  assert.ok(result.joins.length>=9);
  assert.ok(result.joins.some(j=>j.turningGapMm===90));
});
test('a measured transaction can grow past the original single-reply envelope',()=>{
  let draft=structuredClone(seed);
  for(let pass=0;pass<5;pass++){
    const rows=Array.from({length:6},(_,i)=>{
      const id='cut'+(pass*6+i);
      return panel(id,'append',{id,form:'rect',size:[String(127+i),'height']});
    });
    draft=runBench(draft,[...rows,inspect],{}).draft;
  }
  assert.equal(draft.tool.method==='program'&&draft.tool.panels.length,31);
});
test('repeat probes return fresh readings, resume skips already billed work, protected input stays local',async()=>{
  const original=globalThis.fetch,storage=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  const cache=new Map<string,string>();
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k),getItem:(k:string)=>cache.get(k)
  }});
  const rounds:number[]=[],requests:string[]=[];
  try{
    rememberJob(order);
    const p1=runBench(seed,[inspect],{}),p2=runBench(seed,[mate,inspect],{});
    globalThis.fetch=async(_,req)=>{
      requests.push(String(req!.body));
      const s=JSON.parse(String(req!.body)).state;
      rounds.push(s.bench.round);
      if(rounds.length<=2){
        const r=rounds.length===1?p1:p2;
        return Response.json({probe:r.draft,inspection:r.inspection});
      }
      if(rounds.length===3)throw new TypeError('lost network');
      assert.equal(s.current.tool.panels.length,2);
      return Response.json({model:'test',turn:{action:'question',message:'What is the finished size?',observed:[],inferred:[],concept:null}});
    };
    const run=(job:Order)=>design(job,new AbortController().signal,()=>{});
    await assert.rejects(run(order),TypeError);
    assert.equal(interruptedJob('different',[]),undefined);
    const restored=interruptedJob(order.workspace,[])!;
    assert.equal(restored.checkpoint?.steps,2);
    const failure=new TypeError('lost network');
    for(const other of [{...order,id:crypto.randomUUID()},{...order,workspace:'different'},
        {...order,provider:'anthropic' as const},{...order,entry:{...order.entry,text:'another design'}}])
      assert.equal(retryOrder(other,failure,[]),other);
    const retry=retryOrder(order,failure,[]);
    assert.equal(retry.id,order.id);
    assert.deepEqual(retry.checkpoint,restored.checkpoint);
    rememberJob(retry);
    assert.deepEqual(interruptedJob(order.workspace,[])?.checkpoint,restored.checkpoint);
    await run(retry);
    assert.deepEqual(rounds,[1,2,3,3]);
    assert.equal(requests[2],requests[3],'same payload and billing key');
    const replan=retryOrder(retry,new ConstructionHold('shape',false),[]);
    assert.equal(replan.id,undefined);
    assert.equal(replan.checkpoint,undefined);
    const next={...order,entry:{...order.entry,photos:[{mimeType:'image/jpeg' as const,base64:'test'}]}};
    rememberJob(next);
    saveMeasuredStage(next,restored.checkpoint!);
    assert.equal(interruptedJob(next.workspace,[]),undefined);
  }finally{
    globalThis.fetch=original;
    if(storage)Object.defineProperty(globalThis,'sessionStorage',storage);else Reflect.deleteProperty(globalThis,'sessionStorage');
  }
});
import {readLocks} from '../src/ai/client';
test('a size inside a relational part description cannot replace finished height',()=>{
  assert.deepEqual(readLocks('A 28 cm wide textile. A 65 mm high ochre strip above the larger dark section.'),{width:280});
  assert.equal(readLocks('A 65 mm high ochre strip.').height,65);
});

import {construct} from '../src/atelier/construct';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {verifyOpening} from '../src/engineering/reposition';
test('a saved curved pair relocates an enlarged access gap and preserves every cutting coordinate',async()=>{
  const c=conceptSchema.parse({...seed,width:330,height:240,tool:{method:'program',
    panels:[{id:'face',form:'path',points:[[128,'height'],[54,'height',0,198,0,129],[0,56,60,0,147,0],
      [229,0,'width',21,'width',69],['width',72,310,83,310,102],[310,121,'width',131,'width',150],
      ['width',211,281,'height',220,'height'],[128,'height']]},
      {id:'back',form:'path',profile:'face',material:'Lining'}],
    joins:Array.from({length:7},(_,i)=>({a:'face.e'+(i+1),b:'back.e'+(i+1),orientation:'same',...(i===6?{gap:70}:{})}))}});
  const built=construct(c,{units:'mm',request:'Two curved layers',locks:{width:330,height:240},source:'prompt'});
  const prior=JSON.parse(JSON.stringify(draftLocalPattern(built.spec)));
  prior.atelier={version:1,current:built.concept,observations:[],assumptions:[],project:crypto.randomUUID(),
    locks:{width:330,height:240},repairs:[],source:'device',revision:1};
  const response=await design({...order,provider:null,prior,entry:{text:'Increase my turning opening to 125 mm. Keep the rest.',photos:[]}},new AbortController().signal,()=>{});
  assert.ok(response.pattern);
  const after=response.pattern;
  verifyOpening(prior,after,125);
  assert.equal(after.atelier?.record?.pose,'sewn');
  assert.equal(after.atelier?.check?.verdict,'uncertain');
  assert.deepEqual(exportBlockers(after),[]);
  assert.notEqual(after.draftSpec?.componentDesign?.joins.find(j=>j.turningGapMm)?.a.edge,'e7');
  assert.ok(response.turns.at(-1)?.text.includes('125 mm'));
  const broken=structuredClone(after);broken.pieces[0].pathD+='L0 0';
  assert.throws(()=>verifyOpening(prior,broken,125));
});

import {arithmetic} from '../src/engineering/programArithmetic';
test('arc tools recover radii and seam walks without conflating angles and lengths',()=>{
  const {calculate}=arithmetic({width:320,height:210,depth:30},8,
    {radius:'width/2',angle:'pi*height/width',tan:4},()=>96,{typed:true});
  assert.equal(calculate('tan','mm'),4);
  assert.equal(calculate('angle','rad'),Math.PI*210/320);
  assert.equal(calculate('2*asin(1)','rad'),Math.PI);
  assert.equal(calculate('acos(0)','rad'),Math.PI/2);
  assert.equal(calculate('arcLength(radius,sweep(walk(cuff.top),radius))','mm'),96);
  assert.ok(Math.abs(calculate('tan(radians(45))*height','mm')-210)<1e-10);
  for(const formula of ['width/height','arcLength(0,1)','arcLength(radius,height)','sweep(1,0)',
    'acos(1.1)','asin(width)','radians(height)','tan(width)','atan2(width,height)'])
    assert.throws(()=>calculate(formula,'mm'),formula);
  assert.throws(()=>calculate('width','rad'));
  assert.throws(()=>calculate('width*height','rad'));
});

test('mixed unit literals retain length in a scale factor and never count a measured rail twice',()=>{
  const {calculate}=arithmetic({width:400,height:200,depth:100},10,
    {fixed:'inches(3/8)',share:'fixed/height',cm:4},()=>180,{typed:true});
  assert.equal(calculate('cm','mm'),4);
  assert.equal(calculate('cm(2.5)','mm'),25);
  assert.ok(Math.abs(calculate('width*share','mm')-19.05)<1e-10);
  assert.equal(calculate('sweep(mm(12),height)','rad'),.06);
  assert.equal(calculate('width-mm(10)*width/height','mm'),380);
  assert.throws(()=>calculate('width-10*width/height','mm'),/width-10.*mm\(n\)/);
  for(const input of ['cm(width)','mm(inches(4))','inches(walk(strip.top))','mm(radians(30))','inches(1/0)','mm(1,2)'])
    assert.throws(()=>calculate(input,'mm'),input);
});
