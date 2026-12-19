import test from 'node:test';
import assert from 'node:assert/strict';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/program';
import {assemblyStatus} from '../src/utils/assemblyPreview';
import {placement} from '../src/engineering/sewnSurface';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';

function sheet(span:number,drop:number,vents=false) {
  const profile:ProgramTool['panels'][number]={id:'outer',form:'path',start:[0,0],path:[
    {op:'line',id:'head',to:[span,0]},
    {op:'line',id:'rightUpper',to:[span,40]},
    {op:'line',id:'right',to:[span,drop]},
    {op:'quadratic',id:'tail',control:[span*.5,drop+60],to:[0,drop]},
    {op:'line',id:'left',to:[0,40]},
    {op:'line',id:'leftUpper',to:[0,0]}]};
  const pairs=['head','right','tail','left'],ends=['rightUpper','leftUpper'];
  if(!vents)pairs.push(...ends);
  const tool:ProgramTool={method:'program',panels:[profile,{...profile,id:'inner',material:'Lining'}],
    joins:pairs.map(edge=>({a:'outer.'+edge,b:'inner.'+edge,orientation:'same',...(edge==='head'?{gap:85}:{})})),
    finishes:vents?ends.flatMap(e=>['outer','inner'].map(piece=>({edge:piece+'.'+e,how:'hem' as const,allowance:8}))):[]};
  return draftLocalPattern(programSpec({title:'Curved two-ply fabric',material:'canvas',width:span,height:drop+30,depth:20,color:'#336677',tool},'mm','prompt'));
}
for(const [span,drop,vents] of [[300,190,false],[590,285,true]] as const)
 test('turned matching cuts hang on their stitch lines with '+(vents?'two free ends':'a closed perimeter'),()=>{
  const issued=sheet(span,drop,vents),p=readProjectJson(JSON.stringify(issued));
  assert.deepEqual(exportBlockers(p),[]);
  const status=assemblyStatus(p),s=placement(p);
  assert.equal(status.kind,'sewn',status.reason);
  const q=s.open!;
  assert.equal(q.panels.length,2);
  assert.equal(s.layers?.copies,1);
  assert.ok(s.layers!.freeLiningParticles>0);
  assert.equal(q.metrics.intersections,0);
  assert.ok(s.layers!.layerPenetrationMm<.016);
  assert.ok(s.layers!.maxStrain<.5);
  const [face,back]=q.panels;
  assert.deepEqual(new Set(face.seams),new Set(p.constructionGraph!.sizes[0].joins.map(j=>j.id)));
  assert.deepEqual(new Set(face.seams),new Set(back.seams));
  assert.equal(back.free.length>0,vents);
  assert.deepEqual(back.paper,face.paper);
  assert.ok(back.particles.every(i=>!face.particles.includes(i)));
  assert.ok(q.rest.some((x,i)=>Math.abs(x-q.draped[i])>.1));
 });
test('changing the join or a saved lining cut invalidates the solved sheet',()=>{
  const p=sheet(400,200);
  assert.equal(assemblyStatus(p).kind,'sewn');
  p.constructionGraph!.sizes[0].joins[0].orientation='opposite';
  assert.notEqual(assemblyStatus(p).kind,'sewn');
  const q=sheet(380,210,true);
  q.pieces[1].verticesMm[1].x+=2;
  assert.notEqual(assemblyStatus(q).kind,'sewn');
});
