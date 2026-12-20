import {test} from 'node:test';
import assert from 'node:assert/strict';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/programSchema';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {reviewPacket} from '../src/engineering/review';
import {cordEdit} from '../src/engineering/drawcord';
import {assertRevision} from '../src/atelier/revisionChecks';
import {missingConstruction} from '../src/atelier/evidence';
import type {Concept} from '../src/atelier/contract';

function make(widths:number[], flare:number,drawcord?:string){
  const panels:ProgramTool['panels']=widths.map((w,i)=>({
    form:'path',id:'p'+i,points:[[flare,0],[flare+w,0],[2*flare+w,185],[0,185]],
  }));
  const tool:ProgramTool={method:'program',panels,drawcord,
    joins:panels.map((p,i)=>({a:p.id+'.e2',b:panels[(i+1)%panels.length].id+'.e4'})),
    finishes:panels.flatMap(p=>['e1','e3'].map(e=>({edge:p.id+'.'+e,how:'bind' as const})))};
  return draftLocalPattern(programSpec({width:225,height:185,depth:115,title:'Study',material:'twill',color:'#4080bb',tool},'mm','prompt',6));
}
test('a measured applied casing is one continuous route on a selected asymmetric rim',()=>{
  const widths=[190,120,168,115,137],p=make(widths,11,'p1.1.e1'),parent=make(widths,11);
  const d=p.draftSpec!.componentDesign!,c=d.drafting!.drawcord!;
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(c.mm,730);assert.equal(c.legs.length,5);
  assert.equal(c.legs[0].panel,'p1');
  assert.equal(missingConstruction(p.draftSpec!,'Put a drawstring around the small end'),undefined);
  assertRevision(parent,p,'Add a drawstring around the small end');
  assert.throws(()=>assertRevision(p,parent,'Switch to navy cotton'),/drawcord/);
  assert.deepEqual(p.pieces.map(q=>q.seamAllowancePathD),parent.pieces.map(q=>q.seamAllowancePathD));
  assert.ok(p.pieces[1].constructionMarks?.some(m=>m.label==='Cord outlet'));
  const steps=p.techPack.assemblySteps;
  assert.match(steps.at(-2)!.instruction,/738 mm/);
  assert.match(steps.at(-1)!.instruction,/1018 mm/);
  assert.equal(steps.filter(s=>s.instruction.includes('Continue the same tape')).length,8);
  const notion=p.techPack.notions.find(n=>n.item==='Drawcord')!;
  assert.match(notion.quantity,/1050 mm/);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  notion.quantity='500 mm';assert.ok(exportBlockers(p).length);
});
test('route choice stays explicit for tied openings, contradictory edits or unusable banks',()=>{
  const widths=[120,190,160,140];
  const edit=(flare:number,text:string)=>{
    const d=make(widths,flare).draftSpec!.componentDesign!;
    const concept={tool:d.drafting!.source} as Concept;
    return cordEdit(text,concept,d)?.tool.drawcord;
  };
  assert.equal(edit(9,'Fit a drawstring to the larger opening.'),'p0.1.e3');
  assert.equal(edit(0,'Fit a drawstring to the larger opening.'),undefined);
  assert.equal(edit(9,'Fit a drawstring to the opening.'),undefined);
  assert.equal(edit(9,'Fit a drawstring to the small opening and add side ties.'),undefined);
  assert.throws(()=>make(widths,11,'p0.1.e2'),/continuous bound opening/);
  const p=make(widths,12,'p0.1.e3');
  p.draftSpec!.componentDesign!.drafting!.drawcord!.legs[0].mm+=8;
  assert.ok(exportBlockers(p).length);
});

test('the reviewer and maker see casing travel through corners, separately from inset paper guides',()=>{
  const p=make([210,170,210,170],9,'p0.1.e1');
  const packet=reviewPacket(p,'Review the sewn channel.');
  const {drawcord:c}=JSON.parse(packet);
  assert.ok(packet.length<=3000);
  assert.equal(c.openRimMm,760);
  assert.equal(c.coverageMm,748);
  assert.equal(c.outletMm,12);
  assert.equal(c.cutTapeMm,768);
  assert.equal(c.guideInkMm,572);
  assert.equal(c.acrossJoinsMm,176);
  assert.equal(c.guideInkMm+c.acrossJoinsMm,c.coverageMm);
  const steps=p.techPack.assemblySteps;
  assert.match(steps.at(-2)!.instruction,/748 mm/);
  assert.match(steps.at(-2)!.instruction,/continuous/i);
  // A long designer message cannot evict the measurements.
  assert.deepEqual(JSON.parse(reviewPacket(p,'x'.repeat(3200))).drawcord,c);
  assert.deepEqual(exportBlockers(p),[]);
});
