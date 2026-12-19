import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildProgram} from '../src/engineering/workspace';
import {compileProgram} from '../src/engineering/programCompile';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {Concept} from '../src/atelier/contract';
import type {ProgramTool} from '../src/engineering/program';

const dimensions={width:248,height:188,depth:58};
const make=():Concept&{tool:ProgramTool}=>({...dimensions,title:'Measured shell',color:'#724732',material:'cotton',
  tool:{method:'program',panels:[
    {id:'plane',form:'path',points:[[0,188],[0,79],[0,19,55,12,118,27],[202,42,248,32,248,136],[248,188]],copies:2},
    {id:'run',form:'band',size:['depth'],profile:'plane'}],
    joins:[{a:'plane.1.all',b:'run.near'},{a:'plane.2.all',b:'run.far'}],fill:true}});
const params={request:'Make a soft padded object.',units:'mm' as const,source:'prompt' as const,proposalLocks:dimensions};

test('calibrate a measured profile and close the derived return seam, then recompile the issued graph exactly',()=>{
  const c=make(),copy=structuredClone(c);
  assert.throws(()=>compileProgram(c.tool,c,8),/Join or finish/);
  assert.throws(()=>buildProgram(c,{...params,proposalLocks:undefined}),/Join or finish/);
  const result=buildProgram(c,params);
  assert.deepEqual(c,copy);
  assert.equal(result.notes.length,3);
  const p=draftLocalPattern(result.spec);
  assert.deepEqual(exportBlockers(p),[]);
  const face=p.pieces.find(p=>p.pieceKey==='plane')!;
  assert.ok(Math.abs(face.heightMm-188)<.5&&Math.abs(face.widthMm-248)<.5);
  const tool=result.concept.tool;
  assert.ok(tool.method==='program');
  assert.equal(tool.joins!.length,3);
  const graph=compileProgram(tool,c,8,c.material);
  assert.ok(graph.joins.some(j=>j.turningGapMm));
  assert.ok(graph.joins.some(j=>j.a.panel==='run'&&j.b.panel==='run'));
  assert.deepEqual(graph,result.spec.componentDesign);
});

test('relocate only an automatic gap when a short seam cannot hold it and its anchors',()=>{
  const c=make();
  const seam={a:'run.seamStart',b:'run.seamEnd',gap:'auto' as string|number};
  c.tool.joins!.push(seam);
  const next=buildProgram(c,params);
  assert.match(next.notes[0],/Moved/);
  assert.ok(next.spec.componentDesign!.joins.some(j=>j.turningGapMm&&j.a.panel==='plane'));
  assert.throws(()=>buildProgram(c,{...params,request:'Keep the turning opening on that seam.'}),/turning gap/);
  seam.gap=60;
  assert.throws(()=>buildProgram(c,params),/turning gap/);
});

test('no inferred mating for a missing side, an intentional opening or a flat unfilled construction',()=>{
  const c=make();
  assert.throws(()=>buildProgram(c,{...params,request:'Leave the bottom open.'}),/Join or finish/);
  c.tool.fill=false;
  assert.throws(()=>buildProgram(c,params),/Join or finish/);
  c.tool.fill=true;
  c.tool.joins!.pop();
  assert.throws(()=>buildProgram(c,params),/Join or finish/);
});

test('the two rails of a developed band register coincident lobes without changing a deliberate twist',()=>{
  const c=make(),[a,b]=c.tool.joins!;
  a.orientation=b.orientation='opposite';
  const revised=buildProgram(c,params);
  assert.ok(revised.concept.tool.method==='program');
  assert.equal(revised.concept.tool.joins![1].orientation,'same');
  assert.match(revised.notes.join(' '),/seam walk/);
  assert.deepEqual(exportBlockers(draftLocalPattern(revised.spec)),[]);
  assert.equal(b.orientation,'opposite');
  // The twisted alternative cannot be trued through the automatic gap.
  // Preserve the mismatch as an error instead of undoing the requested twist.
  assert.throws(()=>buildProgram(c,{...params,request:'Twist the back face of this filled shape.'}),/corner sequence/);
});
