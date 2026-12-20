import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ProgramTool} from '../src/engineering/program';
import {buildProgram} from '../src/engineering/workspace';
import {compileProgram} from '../src/engineering/program';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {draftLocalPattern} from '../src/local/construction';
import {assemblyStatus} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';

const proposal=(tool:ProgramTool)=>({title:'Seam registration',width:740,height:385,depth:90,
  material:'cotton' as const,color:'#60304a',tool});
const inputs={units:'mm' as const,source:'prompt' as const,request:'Two open faces',proposalLocks:{}};
function yoke():ProgramTool{
  const faces:ProgramTool['panels']=[
    {id:'fold',form:'path',points:[[0,20],[250,0],[490,0],[740,20],[740,175],[610,175],[610,385],[130,385],[130,175],[0,175]]},
    {id:'flap',form:'path',points:[[0,20],[250,0],[310,100,366,120],[366,385],[130,385],[130,175],[0,175]],copies:2,mirror:true},
  ];
  const joins=['e1','e8','e9','e3','e6','e5'].map((e,i)=>({a:'fold.'+e,b:'flap.'+(i<3?1:2)+'.e'+[1,5,6][i%3]}));
  return {method:'program',panels:faces,joins,finishes:[
    ...['e2','e4','e7','e10'].map(e=>'fold.'+e),'flap.*.e2:e4','flap.*.e7'
  ].map(edge=>({edge,how:'hem',allowance:9}))};
}
function verify(t:ProgramTool){
  const original=structuredClone(t);
  const built=buildProgram(proposal(t),inputs);
  assert.deepEqual(t,original);
  const d=built.spec.componentDesign!,source=d.drafting!.source;
  assert.deepEqual(source.panels,t.panels);
  assert.deepEqual(source.finishes,t.finishes);
  assert.deepEqual(d,compileProgram(source,proposal(t),8,'cotton'));
  const p=draftLocalPattern(built.spec);
  assert.ok(p.validation.passed,p.validation.blockers?.join(' '));
  assert.deepEqual(exportBlockers(p),[]);
  const open=placement(p).open;
  assert.ok(open,assemblyStatus(p).reason);
  assert.equal(open.metrics.seamGapMm,0);
  assert.equal(open.metrics.rims,3);
  assert.equal(open.metrics.pressure,false);
  assert.ok(open.metrics.rmsStrain<.03&&open.metrics.maxStrain<.18);
  const faces=open.panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]));
  for(const pose of [open.rest,open.draped]){
    assert.equal(surfaceContact(pose,faces).intersections(),0);
    assert.ok(pose.every(Number.isFinite));
  }
  assert.ok(built.notes.some(note=>note.includes('shared corners')));
  return {d,source,p};
}

test('the two sides of a mirrored pair register independently, with no change to the paper',()=>{
  const {d,p}=verify(yoke());
  assert.deepEqual(d.joins.map(j=>j.orientation),['same','same','same','opposite','opposite','opposite']);
  assert.deepEqual(p.constructionGraph!.sizes[0].joins.map(j=>j.orientation),d.joins.map(j=>j.orientation));
  assert.match(p.techPack.assemblySteps.find(s=>s.title==='Sew seam S1')!.instruction,/starts to each other/);
  assert.match(p.techPack.assemblySteps.find(s=>s.title==='Sew seam S6')!.instruction,/start of the first edge to the end/);
});
test('a coincident edge name does not reverse the shared corners of an internal return',()=>{
  const t:ProgramTool={method:'program',panels:[{id:'x',form:'path',copies:2,
    points:[[0,0],[490,0],[525,450],[257,450],[257,230],[233,230],[233,450],[-35,450]]}],
    joins:[2,4,5,6,8].map(n=>({a:'x.1.e'+n,b:'x.2.e'+(10-n)})),
    finishes:[1,3,7].map(n=>({edge:'x.*.e'+n,how:'hem',allowance:10}))};
  const {d}=verify(t);
  assert.ok(d.joins.every(j=>j.orientation==='opposite'));
});
test('an explicit twist, revision or authored graph gets a measured discrepancy instead of a hidden remap',()=>{
  for(const patch of [{isRevision:true},{proposalLocks:undefined},{request:'Give it a deliberate twist'},{}]){
    const t=yoke();
    if(!Object.keys(patch).length)t.joins![1].orientation='opposite';
    const built=buildProgram(proposal(t),{...inputs,...patch});
    assert.deepEqual(built.spec.componentDesign!.drafting!.source.joins,t.joins);
    const p=draftLocalPattern(built.spec);
    assert.ok(!placement(p).open);
    assert.match(assemblyStatus(p).reason,/shared corner.*mm apart.*orientation "same"/);
  }
});
test('noncongruent but equal-length joins are never inferred from labels',()=>{
  const t=yoke();
  // Retain the length of the top seam while changing the distance
  // between its end and the two seams around the bottom corner.
  t.panels[1].points![1]=[Math.hypot(250,20),20];
  const d=buildProgram(proposal(t),inputs).spec.componentDesign!;
  assert.deepEqual(d.drafting!.source.joins,t.joins);
});

test('translated curves must coincide along the entire seam, beyond the corner and distance checks',()=>{
  function drafted(mid:number){
    const t:ProgramTool={method:'program',panels:[
      {id:'first',form:'path',points:[[0,0],[130,-20,230,0],[230,180],[0,180]]},
      {id:'second',form:'path',points:[[20,10],[150,mid,250,10],[250,190],[20,190]]}],
      joins:[{a:'first.e1',b:'second.e1'},{a:'second.e2',b:'first.e2'}],
      finishes:['first','second'].map(id=>({edge:id+'.e3:e4',how:'bind'}))};
    return buildProgram(proposal(t),inputs).spec.componentDesign!.drafting!.source;
  }
  assert.ok(drafted(-10).joins!.every(j=>j.orientation==='same'));
  // Reflect just the control point in the chord: equal rail lengths and
  // equal corner positions do not imply equal seam curvature.
  assert.ok(drafted(30).joins!.every(j=>j.orientation===undefined));
});
