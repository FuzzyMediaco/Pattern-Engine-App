import {test} from 'node:test';
import assert from 'node:assert/strict';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/program';
import {draftLocalPattern} from '../src/local/construction';
import {missingConstruction} from '../src/atelier/evidence';
import {assemblyStatus,prepareAssembly} from '../src/utils/assemblyPreview';
import {placement} from '../src/engineering/sewnSurface';
import {reviewPacket} from '../src/engineering/review';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';

const draft=(tool:ProgramTool)=>draftLocalPattern(programSpec({
  title:'Bound study',width:293,height:180,depth:20,color:'#13445A',material:'denim',tool,
},'mm','prompt'));
const sheet:ProgramTool={method:'program',panels:[
 {id:'poly',form:'path',points:[[0,0],[140,10,293,180],[0,180]]}
],finishes:[{edge:'poly.all',how:'bind'}]};
test('bound paper becomes actual cloth with two different poses, using every stitched backing',async()=>{
  for(const features of [undefined,[{kind:'lining' as const}],[{kind:'interfacing' as const}]]){
    const p=readProjectJson(JSON.stringify(draft({...sheet,features})));
    await prepareAssembly(p);
    const status=assemblyStatus(p);
    assert.equal(status.kind,'sewn',status.reason);
    assert.deepEqual(exportBlockers(p),[]);
    const mesh=placement(p).open!;
    assert.equal(mesh.panels.length,features?2:1);
    assert.equal(status.layers?.copies??0,features?1:0);
    assert.equal(mesh.metrics.intersections,0);
    assert.ok(mesh.metrics.rmsStrain<.04);
    assert.notDeepEqual(mesh.rest,mesh.draped);
    const g=p.constructionGraph!.sizes[0];
    g.finishes.pop();
    assert.notEqual(assemblyStatus(p).kind,'sewn');
  }
});
test('a flat join shares all registered particles without manufacturing volume',async()=>{
  const p=draft({method:'program',panels:[
    {id:'a',form:'rect',size:[293,50]},
    {id:'b',form:'path',points:[[0,0],[293,0],[293,110],[130,150,0,110]]}
  ],joins:[{a:'a.bottom',b:'b.e1'}],
  finishes:[{edge:'a.left',how:'bind'},{edge:'a.top:right',how:'bind'},{edge:'b.e2:e4',how:'bind'}]});
  await prepareAssembly(p);
  const mesh=placement(p).open!;
  assert.ok(mesh,assemblyStatus(p).reason);
  const [a,b]=mesh.panels;
  assert.ok(a.particles.filter(id=>b.particles.includes(id)).length>4);
  assert.equal(mesh.metrics.seamGapMm,0);
  assert.ok(mesh.rest.every((v,i)=>i%3!==2||v===0));
});
test('a repair cannot silently turn one cut into a laminate or ignore a coordinated exclusion',()=>{
  const p=draft({...sheet,features:[{kind:'interfacing'}]});
  const gap=(s:string)=>missingConstruction(p.draftSpec!,s);
  assert.ok(gap('One piece of denim. No other parts.'));
  assert.ok(gap('No padding, pockets or interfacing.'));
  assert.equal(gap('No extra pockets. Add interfacing.'),undefined);
});
test('model sees the hidden turn allowance and actual cut box separately from the stitch profile',()=>{
  const p=draft({method:'program',panels:[{id:'field',form:'rect',size:[293,180]}],
    finishes:[{edge:'field.top',how:'hem',allowance:17},{edge:'field.right:left',how:'bind'}]});
  const packet=JSON.parse(reviewPacket(p,'Check the hem.'));
  assert.deepEqual(packet.edgesMm[0].stitch,[0,0,293,180]);
  assert.equal(packet.edgesMm[0].cut[1],-17);
  assert.ok(packet.edgesMm[0].treatment.includes('top hem 17'));
});

import {bindingMesh} from '../src/engineering/bindingMesh';
import {buildAssemblyPiece} from '../src/utils/assemblyPreview';
test('a fully registered, explicitly drafted lining follows the bound raw edge and the sewn rim',()=>{
  const p=draft({...sheet,panels:[...sheet.panels,{...sheet.panels[0],id:'bottom',material:'Lining'}],
    joins:[{a:'bottom.all',b:'poly.all',kind:'overlay',orientation:'same'}]});
  assert.equal(assemblyStatus(p).kind,'sewn');
  assert.deepEqual(exportBlockers(p),[]);
  assert.deepEqual(p.pieces[0].seamAllowanceVerticesMm,p.pieces[1].seamAllowanceVerticesMm);
  const top=buildAssemblyPiece(p,p.pieces.find(q=>q.pieceKey==='poly')!,1);
  const trim=bindingMesh(top.geometry,1)!;
  assert.equal(trim.tape.getIndex()!.count,top.geometry.userData.freeEdges.length*12);
  assert.ok(trim.thread.getAttribute('position').count>100);
  assert.ok(trim.tape.getAttribute('position').array.every(Number.isFinite));
  trim.thread.dispose();trim.tape.dispose();top.geometry.dispose();top.seamLineGeometry.dispose();
});
