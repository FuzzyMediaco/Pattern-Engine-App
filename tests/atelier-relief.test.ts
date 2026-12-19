import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram, type ProgramTool} from '../src/engineering/program';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {lapDriver} from '../src/engineering/lapSurface';
import {readSector} from '../src/engineering/wrapClosure';
import {curves,walk} from '../src/engineering/curves';
import {sampleGeometry} from '../src/local/developable/geometry';

const dims={width:350,height:246,depth:114};
function tool(top=280,bottom=390,edge='top',depth=30,at:number|string='walk(outer.'+edge+')/2'):ProgramTool {
  return {method:'program',panels:[{id:'outer',form:'lap',size:[top,bottom,246],
    transforms:[{op:'scoop',edge,at,span:125,depth}]}],
    finishes:[{edge:'outer.all',how:'bind'}],features:[{kind:'interfacing',panel:'outer'},
      {kind:'lining',panel:'outer'}, {kind:'wrapClosure',panel:'outer',fastener:'snap',count:4,hardwareMm:14,overlapMm:36}]};
}
function issue(t:ProgramTool){
  const p=draftLocalPattern(programSpec({...dims,tool:t,title:'Contoured shell',color:'#994946',material:'canvas'},'mm','prompt'));
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(assemblyStatus(p).kind,'sewn');
  return p;
}
for(const [top,bottom,rim] of [[280,390,'top'],[390,280,'bottom'],[340,340,'top']] as const)
test('a curved relief changes paper, layers, binding and articulated pose together on '+[top,bottom],()=>{
 const p=issue(tool(top,bottom,rim)),design=p.draftSpec!.componentDesign!;
 const f=design.panels[0].form;
 assert.ok(f.kind==='outline');
 const developed=readSector(f)!;
 const nominal=developed.top+developed.bottom+2*developed.slant;
 assert.ok(walk(curves(f.geometry))>nominal+5);
 const pts=sampleGeometry(f.geometry).points;
 const minX=Math.min(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y));
 const valley=pts.find(q=>Math.abs(q.x)<1e-5&&Math.abs(q.y-(rim==='top'?30:developed.slant-30))<.01)
   ??pts.find(q=>Math.abs(q.x-minX-developed.top/2)<1e-4&&Math.abs(q.y-30)<.01);
 assert.ok(valley);
 for(const piece of p.pieces){
   const v=buildAssemblyPiece(p,piece,1),g=v.geometry;
   const paper=g.getAttribute('stitchMm');
   const key=Array.from({length:paper.count},(_,i)=>i).find(i=>Math.hypot(paper.getX(i)-valley.x+minX,paper.getY(i)-valley.y+minY)<.05);
   assert.ok(key!==undefined);
   const attr=g.getAttribute('position');
   assert.ok(Math.abs(Math.abs(attr.getY(key))-(.5-30/developed.slant)*246)<.1);
   const saved=Array.from(attr.array);
   lapDriver(g)!.apply(1);
   assert.ok(attr.array.every(Number.isFinite));
   assert.notDeepEqual(Array.from(attr.array),saved);
   lapDriver(g)!.apply(0);
   assert.deepEqual(Array.from(attr.array),saved);
   g.dispose();v.seamLineGeometry.dispose();
 }
 assert.equal(p.pieces.length,3);
 assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
});
test('scoops cannot cross a joint, remove a snap seat, or cut through the opposite rail',()=>{
 for(const t of [tool(300,300,'top',32,35),tool(300,300,'top',250),tool(300,300,'right'),tool(300,300,'top',50,66)])
  assert.throws(()=>compileProgram(t,dims,8));
});
test('a custom edge with relief remains addressable through its original named handle',()=>{
 const p:ProgramTool={method:'program',panels:[{id:'a',form:'path',start:[0,0],path:[
  {id:'c',op:'quadratic',control:[135,-30],to:[270,0]},
  {id:'side',op:'polyline',points:[[270,170],[0,170],[0,0]]}],
  transforms:[{op:'scoop',edge:'c',at:121,span:150,depth:38}]}],
  constraints:[{id:'longer',actual:'walk(a.c)',target:280,relation:'atLeast',unit:'mm',tolerance:.1}],
  finishes:[{edge:'a.c',how:'bind'},{edge:'a.side',how:'hem'}]};
 const design=compileProgram(p,dims,8);
 assert.equal(design.finishes.length,2);
 assert.equal(design.finishes[0].edge.edge,"c_in");
 assert.equal(design.finishes[0].edge.through,"c_out");
 assert.ok(design.drafting!.checks[0].actual>280);
});
