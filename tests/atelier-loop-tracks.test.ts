import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportBlockers} from '../src/utils/exportReadiness';
import {assemblyStatus} from '../src/utils/assemblyPreview';
import {loopPlan} from '../src/engineering/loopTrack';
import {readProjectJson} from '../src/local/libraryFormat';
import {machineryDraft,closedShell,zipper,lining,blankPanel} from './fixtures/machinery';

const track={kind:'loops',panel:'outer',count:5,widthMm:18,pitchMm:40,diameterMm:30,payloadLengthMm:85,stretchPct:40,recoveryPct:98} as const;
test('elastic rows bind every anchor to the intended copy and charge the relaxed tape with both turnbacks',()=>{
  const p=machineryDraft([lining,zipper,{...track,copy:2}],closedShell);
  const plan=loopPlan(track);
  assert.equal(plan.total,5*plan.cut+24);
  assert.ok(Math.abs(plan.loaded-(40+60*Math.atan(.75)))<1e-8);
  const marks=p.pieces.find(q=>q.pieceKey==='outer')!.constructionMarks!.filter(m=>m.label.startsWith('Elastic row'));
  assert.equal(marks.length,6);assert.ok(marks.every(m=>m.copy===1));
  assert.equal(marks[5].points[0].x-marks[0].points[0].x,200);
  assert.ok(p.techPack.notions.some(n=>n.item.includes('elastic')&&n.quantity===plan.total+' mm'));
  assert.equal(p.draftSpec!.componentDesign!.motion!.filter(m=>m.kind==='loop').length,5);
  assert.equal(assemblyStatus(p).kind,'sewn');
  const saved=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(saved),[]);
  saved.techPack.notions=saved.techPack.notions.filter(n=>!n.item.includes('elastic'));
  assert.ok(exportBlockers(saved).length);
});
test('placement rejects excessive takes, blocked insertion space, poor recovery and physically overlapping fixtures',()=>{
  for(const change of [{pitchMm:34},{payloadLengthMm:18},{recoveryPct:70},{count:14},{stretchPct:5}])
   assert.throws(()=>machineryDraft([{...track,...change}],blankPanel));
  const at={...track,topMm:34,centerMm:200};
  assert.throws(()=>machineryDraft([at,at],blankPanel),/clear fabric/);
});

import {buildAssemblyPiece} from '../src/utils/assemblyPreview';
import type {LoopFilm} from '../src/engineering/loopMesh';
test('the assembly registers elastic at both anchors for the selected copy and preserves the relaxed and loaded walked length',()=>{
 const p=machineryDraft([zipper,{...track,copy:2}],closedShell);
 const surface=buildAssemblyPiece(p,p.pieces.find(q=>q.pieceKey==='outer')!,1);
 assert.equal(surface.copies![0].geometry.userData.elastic,undefined);
 const loops=surface.copies![1].geometry.userData.elastic as LoopFilm[];
 assert.equal(loops.length,5);
 for(const f of loops){
  for (const [coords,target] of [[f.relaxed,f.rest],[f.loaded,f.working]] as const){
   let length=0;
   for(let i=6;i<coords.length;i+=6)length+=Math.hypot(coords[i]-coords[i-6],coords[i+1]-coords[i-5],coords[i+2]-coords[i-4]);
   assert.ok(Math.abs(length-target)<.02);
  }
  assert.deepEqual(f.relaxed.slice(0,6),f.loaded.slice(0,6));
  assert.deepEqual(f.relaxed.slice(-6),f.loaded.slice(-6));
 }
});
