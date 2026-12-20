import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ProgramTool} from '../src/engineering/programSchema';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {assemblyStatus,prepareAssembly,buildAssemblyPiece} from '../src/utils/assemblyPreview';

function draft(program:Omit<ProgramTool,'method'>){
  const spec=programSpec({width:210,height:450,depth:80,material:'cotton',color:'#704442',
    title:'Registration study',tool:{method:'program',...program}},'mm','prompt',6);
  spec.options={...spec.options,fabricWidthMm:2750,fabricWidthBasis:'specified'};
  const p=draftLocalPattern(spec);
  assert.ok(p.validation.passed,p.validation.blockers?.join(', '));
  return p;
}
async function verify(p:Pattern){
  const before=JSON.stringify(p);
  await prepareAssembly(p);
  const status=assemblyStatus(p),{cushion,open,layers}=placement(p);
  assert.equal(status.kind,'sewn',status.reason);
  const pose=cushion??open;
  assert.ok(pose);
  assert.equal(pose.metrics.intersections,0);
  assert.equal(pose.panels.length,p.pieces.reduce((s,q)=>s+q.cutQty,0));
  assert.ok(pose.metrics.maxStrain<(open?.5:.8)&&pose.metrics.rmsStrain<(open?.06:.09));
  if(layers)assert.ok(layers.layerPenetrationMm<=.015&&layers.rmsStrain<(open?.06:.09));
  const indices=pose.panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]));
  for(const x of [pose.rest,open?.draped??cushion!.filled]){
    assert.ok(x.every(Number.isFinite));
    assert.equal(surfaceContact(x,indices).intersections(),0);
  }
  for(const q of p.pieces){
    const view=buildAssemblyPiece(p,q,1);
    assert.equal(view.copies?.length,q.cutQty);
    assert.ok(!view.schematic&&!view.technical);
    for(const {geometry,seamLineGeometry} of view.copies!){geometry.dispose();seamLineGeometry.dispose();}
  }
  assert.equal(JSON.stringify(p),before);
  return placement(p);
}

function chain(split:boolean){
  const panels:ProgramTool['panels']=[
    {id:'a',form:'tube',size:[160,135,150]},
    {id:'b',form:'tube',size:[135,90,195]},
    {id:'c',form:'tube',size:[90,70,125]},
    {id:'rim',form:'rect',size:['pi*160',28],shape:{op:'casing',edge:'top',amount:18}},
  ];
  const joins=['a','b','c'].map(id=>({a:id+'.seamStart',b:id+'.seamEnd'}));
  joins.push({a:'a.small',b:'b.large'},{a:'b.small',b:'c.large'},{a:'rim.bottom',b:'a.large'});
  if(!split)joins.push({a:'rim.left',b:'rim.right'});
  const finishes:ProgramTool['finishes']=[{edge:'rim.top',how:'hem',allowance:18},{edge:'c.small',how:'bind'}];
  if(split)finishes.push({edge:'rim.left',how:'hem',allowance:10},{edge:'rim.right',how:'hem',allowance:10});
  return draft({panels,joins,finishes});
}
for(const split of [false,true])test('walk adjacent developed sectors with a '+(split?'split':'closed')+' straight rim',async()=>{
  const p=chain(split);
  const {open}=await verify(p);
  assert.ok(open&&open.metrics.rims===2&&!open.metrics.pressure);
  const rim=open.panels.find(q=>q.piece==='rim')!;
  const top=rim.paper.flatMap((q,i)=>q.y<.001?[rim.particles[i]]:[]);
  assert.equal(new Set(top).size,top.length-(split?0:1));
  const axial=Array.from(open.draped).filter((_,i)=>i%3===1);
  assert.ok(Math.max(...axial)-Math.min(...axial)>470);
  assert.deepEqual(placement(JSON.parse(JSON.stringify(p))).open?.draped,open.draped);
});
test('a missing rail or changed sector measurement cannot reuse the original development',()=>{
  const p=chain(false);
  p.constructionGraph!.sizes[0].joins.pop();
  assert.equal(assemblyStatus(p).kind,'unavailable');
  const q=chain(false),section=q.draftSpec!.componentDesign!.panels[1].form;
  assert.ok(section.kind==='frustum');
  section.smallDiameter+=10;
  assert.equal(placement(q).open,undefined);
});

function sides(all:boolean){
  const joins=[{a:'sheet.bottom',b:'front.top'},{a:'sheet.left',b:'end.1.top'},
    {a:'sheet.right',b:'end.2.top'},{a:'front.left',b:'end.1.right'},{a:'front.right',b:'end.2.left'}];
  const panels:ProgramTool['panels']=[{id:'sheet',form:'rect',size:[475,220]},
    {id:'front',form:'rect',size:[475,85]},{id:'end',form:'rect',size:[220,85],copies:2}];
  const edges=['front.bottom','end.*.bottom'];
  if(all){
    panels.push({id:'back',form:'rect',size:[475,85]});
    joins.push({a:'sheet.top',b:'back.top'},{a:'back.left',b:'end.2.right'},{a:'back.right',b:'end.1.left'});
    edges.push('back.bottom');
  }else edges.push('sheet.top','end.1.left','end.2.right');
  return draft({panels,joins,finishes:edges.map(edge=>({edge,how:'hem',allowance:12})),
    features:all?[{kind:'interfacing',panel:'sheet'},{kind:'lining'}]:[{kind:'padding',panel:'sheet'}]});
}
test('wall sweep preserves the free span of a partially enclosed panel',async()=>{
  const {open}=await verify(sides(false));
  assert.equal(open?.metrics.rims,1);
  assert.ok(open!.panels.find(q=>q.piece==='sheet')!.free.length>0);
});
test('lining stitches remain shared across the edge of local reinforcement',async()=>{
  const {open,layers}=await verify(sides(true));
  assert.equal(layers?.levels,2);
  const seam=new Map<number,number>();
  let shared=0;
  for(const q of open!.panels.filter(q=>q.backing?.level===2)){
    const {host,hostCopy}=q.backing!;
    const parent=open!.panels.find(s=>s.piece===host&&s.copy===hostCopy)!;
    for(const [i,id] of parent.particles.entries()){
      if(seam.has(id)){shared++;assert.equal(q.particles[i],seam.get(id));}
      seam.set(id,q.particles[i]);
    }
  }
  assert.ok(shared>16);
});
test('long paired rails support a lined band when a single triangulated wall exceeds the rim budget',async()=>{
  const p=draft({panels:[{id:'skin',form:'rect',copies:2,size:[2250,1280,80]},
    {id:'wall',form:'band',profile:'skin',size:[220]}],joins:[{a:'wall.seamStart',b:'wall.seamEnd'},
    {a:'skin.1.all',b:'wall.near'},{a:'skin.2.all',b:'wall.far',gap:80}],fill:true,
    features:[{kind:'lining',fabric:'cotton'}]});
  const {cushion,layers}=await verify(p);
  assert.ok(cushion?.metrics.pressure);
  assert.equal(layers?.pressureScale,.25);
  assert.notDeepEqual(cushion.rest,cushion.filled);
});

function courses(copies:number,ratio=1.5){
  return draft({panels:[
    {id:'a',form:'rect',copies,size:[390,190],shape:{op:'casing',edge:'top',amount:28}},
    {id:'b',form:'rect',copies,size:[390*ratio,230]}],
    joins:[
      {a:'a.*.right',b:copies===1?'a.*.left':'a.next.left',orientation:'opposite'},
      {a:'b.*.right',b:copies===1?'b.*.left':'b.next.left',orientation:'opposite'},
      {a:'a.*.bottom',b:'b.*.top',kind:'gather',ratio:'auto',orientation:'opposite'}],
    finishes:[{edge:'a.*.top',how:'finish',allowance:0},{edge:'b.*.bottom',how:'hem',allowance:18}]});
}
test('gathered courses share seam particles while preserving the raw paper and shaped turn',async()=>{
  for(const count of [1,2]){
    const p=courses(count);
    const {open}=await verify(p);
    assert.ok(open);
    assert.equal(open.metrics.seamGapMm,0);
    for(let i=0;i<count;i++){
      const a:import('../src/engineering/placementClosed').RegisteredPanel=open.panels.find(q=>q.piece==='a'&&q.copy===i)!;
      const b:import('../src/engineering/placementClosed').RegisteredPanel=open.panels.find(q=>q.piece==='b'&&q.copy===i)!;
      assert.equal(b.gatheredTop,2/3);
      const run=(q:import('../src/local/developable/clothRelax').ClothPanel,y:number)=>q.paper.flatMap((v,j)=>v.y===y?[q.particles[j]]:[]);
      assert.deepEqual(run(a,190),run(b,0));
      assert.equal(Math.max(...b.paper.map(v=>v.x)),585);
      assert.ok(p.draftSpec!.componentDesign!.finishes.some(f=>f.edge.panel==='a'&&f.edge.copy===i&&f.allowanceMm===28));
    }
  }
});
test('a broken or falsified gathering ratio never produces a joined surface',()=>{
  const p=courses(1);
  p.constructionGraph!.sizes[0].joins.find(j=>j.mechanics==='gather')!.easeRatio=1.1;
  assert.equal(assemblyStatus(p).kind,'unavailable');
});
