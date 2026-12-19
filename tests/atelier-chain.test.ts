import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram, type ProgramTool} from '../src/engineering/program';
import {assemblyStatus,prepareAssembly} from '../src/utils/assemblyPreview';
import {registeredCutsMatch} from '../src/engineering/placementOpen';
import {buildProgram,programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';

const box={width:228,height:150,depth:125,title:'Walked rims',material:'canvas' as const,color:'#446688'};
const draft=(tool:ProgramTool)=>draftLocalPattern(programSpec({...box,tool},'mm','prompt'));
function radial(n:number):ProgramTool{
  return {method:'program',panels:[
    {id:'rim',form:'disc',size:['width']},
    {id:'wall',form:'rect',copies:n,size:['walk(rim.all)/'+n,'height']}
  ],joins:[
    {a:'wall.*.right',b:'wall.next.left'},
    {a:'wall.*.bottom',b:'rim.all',chain:'reverse'},
  ],finishes:[{edge:'wall.*.top',how:'bind'}]};
}

test('a continuous curved edge takes several independent panel runs at their walked stations',async()=>{
 for(const n of [3,5,7]){
  const tool=radial(n);
  const p=draft(tool);
  assert.deepEqual(exportBlockers(p),[]);
  const seg=p.constructionGraph!.sizes[0].joins.filter(j=>j.b.piece==='rim');
  assert.equal(seg.length,n);
  assert.deepEqual(seg.map(j=>j.a.copy),Array.from({length:n},(_,i)=>n-1-i));
  assert.ok(seg.every(j=>j.registerEnds));
  assert.equal(p.techPack.assemblySteps.filter(s=>s.instruction.includes('continuous seam')).length,n);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  const rim=p.pieces.find(v=>v.pieceKey==='rim')!;
  assert.equal(rim.constructionMarks!.filter(m=>m.kind==='placement').length,n*2);
  assert.equal(rim.constructionMarks!.filter(m=>m.kind==='notch').length,n);
  await prepareAssembly(p);
  const view=assemblyStatus(p);
  assert.equal(view.kind,'sewn',view.reason);
  assert.equal(view.cloth?.intersections,0);
  assert.ok(view.cloth!.rmsStrain<.03);
  const stale=structuredClone(p);
  const last=stale.draftSpec!.componentDesign!.joins.at(-1)!;
  last.b.walk!.to-=.03;
  assert.equal(registeredCutsMatch(stale),false);
  assert.ok(exportBlockers(stale).length);
 }
});

test('two unequal registered edges consume one curved seam without equal subdivisions',()=>{
 const t:ProgramTool={method:'program',panels:[
  {id:'rail',form:'path',points:[[0,0],[107,28,228,0],[228,50],[0,50]]},
  {id:'west',form:'rect',size:[83,90]},
  {id:'east',form:'rect',size:['walk(rail.e1)-83',90]}
 ],joins:[
  {a:'west.right',b:'east.left'},
  {a:'east.bottom',b:'rail.e1',chain:'west.bottom'}
 ],finishes:[
  {edge:'rail.e2:e4',how:'finish'},{edge:'west.left',how:'bind'},{edge:'west.top',how:'bind'},
  {edge:'east.right',how:'bind'},{edge:'east.top',how:'bind'}
 ]};
 const d=compileProgram(t,box,8);
 assert.equal(d.joins.length,3);
 const first=d.joins[1].b.walk!;
 assert.ok(Math.abs(first.from-.36)<.03&&first.to===1);
 assert.equal(d.joins[2].b.walk!.to,first.from);
 assert.deepEqual(exportBlockers(draft(t)),[]);
 t.joins![1].chain='east.bottom';
 assert.throws(()=>compileProgram(t,box,8),/twice/);
});

test('a chain cannot hide a mismatch, a taken edge, a lost fixture or a gap',()=>{
 const t=radial(4);
 t.panels[1].size![0]=170;
 assert.throws(()=>compileProgram(t,box,8),/combined/);
 t.panels[1].size![0]='walk(rim.all)/4';
 t.joins![1].gap=50;
 assert.throws(()=>compileProgram(t,box,8),/dedicated/);
 delete t.joins![1].gap;
 t.finishes!.push({edge:'wall.2.bottom',how:'bind'});
 assert.throws(()=>compileProgram(t,box,8),/twice/);
});

test('a proposal may concatenate only a registered ring and must still meet the total length',()=>{
 const tool=radial(5);
 delete tool.joins![1].chain;
 const params={request:'Join these cuts.',units:'mm' as const,source:'prompt' as const,proposalLocks:{}};
 assert.throws(()=>compileProgram(tool,box,8),/one partner/);
 const p=buildProgram({...box,tool},params);
 assert.match(p.notes.join(' '),/Walked the 5 joined edges/);
 assert.deepEqual(exportBlockers(draftLocalPattern(p.spec)),[]);
 assert.equal(tool.joins![1].chain,undefined);
 tool.panels[1].size![0]=136;
 assert.throws(()=>buildProgram({...box,tool},params),/combined/);
 tool.joins!.shift();
 assert.throws(()=>buildProgram({...box,tool},params),/one partner/);
});

test('Named chain marks traverse the whole run and transfer onto both sides of a junction',()=>{
 const tool=radial(4);
 const join=tool.joins![1];
 join.notches=[{id:'local',at:22},{id:'junction',at:'walk(rim.all)/4'}];
 const p=readProjectJson(JSON.stringify(draft(tool)));
 assert.deepEqual(exportBlockers(p),[]);
 const wall=p.pieces.find(i=>i.pieceKey==='wall')!;
 const base=p.pieces.find(i=>i.pieceKey==='rim')!;
 for(const [name,indices]of [['local',[3]],['junction',[3,2]]]as const){
   assert.deepEqual(wall.constructionMarks!.filter(m=>m.label===name).map(m=>m.copy),indices);
   assert.equal(base.constructionMarks!.filter(m=>m.label===name).length,1);
 }
 const marks=p.draftSpec!.componentDesign!.drafting!.notches;
 assert.ok(Math.abs(marks.find(m=>m.id==='junction'&&m.panel==='rim')!.fraction-.75)<.001);
 join.notches[0].mate=60;
 assert.throws(()=>compileProgram(tool,box,8),/Rewalk/);
 join.notches=[{id:'bad',at:120},{id:'later',at:110}];
 assert.throws(()=>compileProgram(tool,box,8),/increasing/);
});

test('an inferred cyclic walk follows joined corners and survives save, reload and assembly',async()=>{
 const tool=radial(5);
 tool.panels[1].size=[143.26,150];
 const j=tool.joins![1];
 j.a='wall.1.bottom';
 j.chain='wall.2.bottom,wall.3.bottom,wall.4.bottom,wall.5.bottom';
 const adopted=buildProgram({...box,tool},{request:'Sew the five panels around the base.',units:'mm',source:'prompt',proposalLocks:{}});
 assert.match(adopted.notes.join(' '),/joined corners/);
 const issued=readProjectJson(JSON.stringify(draftLocalPattern(adopted.spec)));
 const joins=issued.constructionGraph!.sizes[0].joins.filter(j=>j.b.piece==='rim');
 assert.deepEqual(joins.map(j=>j.a.copy),[0,4,3,2,1]);
 assert.deepEqual(exportBlockers(issued),[]);
 await prepareAssembly(issued);
 const pose=assemblyStatus(issued);
 assert.equal(pose.kind,'sewn',pose.reason);
 assert.equal(pose.cloth!.intersections,0);
 assert.equal(j.chain,'wall.2.bottom,wall.3.bottom,wall.4.bottom,wall.5.bottom');
});

test('orientation repair respects authored stations, twists, copy coverage and measured length',()=>{
 const tool=radial(5);
 const params={units:'mm' as const,source:'prompt' as const,proposalLocks:{}};
 const build=(request='Attach the edges')=>buildProgram({...box,tool},{request,...params});
 const j=tool.joins![1];
 j.chain='copies';
 assert.match(build().notes.join(' '),/joined corners/);
 assert.doesNotMatch(build('Give it an intentional twist.').notes.join(' '),/joined corners/);
 j.notches=[{id:'fixed',at:5}];
 assert.doesNotMatch(build().notes.join(' '),/joined corners/);
 delete j.notches;
 j.a='wall.1.bottom';
 j.chain='wall.1.bottom,wall.3.bottom,wall.4.bottom,wall.5.bottom';
 assert.throws(()=>build(),/twice/);
 j.chain='wall.2.bottom,wall.3.bottom,wall.4.bottom,wall.5.bottom';
 tool.panels[1].size![0]=140;
 assert.throws(()=>build(),/combined/);
});

test('finish instructions follow the cut allowance without inventing a garment or a closure',()=>{
 const tool=radial(3);
 const bound=draft(tool).techPack.assemblySteps.slice(-3);
 for(const step of bound){
  assert.doesNotMatch(step.instruction,/zipper|garment/i);
  assert.match(step.instruction,/overlap/);
 }
 tool.finishes=[{edge:'wall.*.top',how:'hem',allowance:15}];
 const turned=draft(tool).techPack.assemblySteps.slice(-3);
 for(const step of turned){
  assert.match(step.instruction,/15 mm/);
  assert.doesNotMatch(step.instruction,/zipper|garment|binding/i);
 }
});
