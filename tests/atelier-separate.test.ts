import type {RegisteredPanel} from '../src/engineering/placementClosed';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/programSchema';
import {placement} from '../src/engineering/sewnSurface';
import {assemblyStatus,buildAssemblyPiece,prepareAssembly} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';

const study=(filled:boolean):ProgramTool=>{
  const pair=(id:string,w:number,h:number):Omit<ProgramTool,'method'>=>({
    panels:[{id,form:'rect',size:[w,h],copies:2,mirror:true}],
    ...(filled
      ?{joins:[{a:id+'.1.all',b:id+'.2.all',orientation:'same',gap:'auto'}]}
      :{joins:['right','bottom','left'].map(name=>({a:id+'.1.'+name,b:id+'.2.'+name,orientation:'same' as const})),
         finishes:[{edge:id+'.*.top',how:'hem',allowance:10}]})});
  return {method:'program',...pair('field',182,220),...(filled?{fill:true}:{}),
    groups:[{id:'part',detachable:true,...pair('inner',138,122)},
      {id:'small',detachable:true,...pair('other',88,78)}]};
};
function draft(filled:boolean){
  const p=draftLocalPattern(programSpec({tool:study(filled),width:182,height:220,depth:55,
    material:'cotton',title:'Seam networks',color:'#54647d'},'mm','prompt'));
  assert.deepEqual(exportBlockers(p),[]);
  const q=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(q),[]);
  return q;
}
for(const filled of [false,true])test('three independent '+(filled?'filled':'open')+' seam networks retain actual cuts, air gaps and separate poses',async()=>{
  const p=draft(filled);
  const before=JSON.stringify(p);
  await prepareAssembly(p);
  const view=assemblyStatus(p);
  assert.equal(view.kind,'sewn',view.reason);
  assert.equal(view.copies,6);
  const {open,cushion}=placement(p),result=open??cushion;
  assert.ok(result);
  assert.equal(result.metrics.pressure,filled);
  if(!filled)assert.equal(open!.metrics.rims,3);
  assert.equal(result.metrics.intersections,0);
  const used=new Set<number>();
  let max=-Infinity;
  const feet:number[]=[];
  for(const piece of p.pieces){
    const panels:RegisteredPanel[]=result.panels.filter(s=>s.piece===piece.pieceKey);
    assert.equal(panels.length,2);
    const ids=[...new Set(panels.flatMap(s=>s.particles))];
    assert.ok(ids.length<panels[0].particles.length+panels[1].particles.length);
    for(const id of ids){assert.ok(!used.has(id));used.add(id)}
    const x=[result.rest,open?.draped??cushion!.filled].flatMap(surface=>ids.map(i=>surface[i*3]));
    feet.push(Math.min(...ids.map(i=>(open?.draped??cushion!.filled)[3*i+1])));
    assert.ok(Math.min(...x)>max);max=Math.max(...x);
    const mesh=buildAssemblyPiece(p,piece,1);
    assert.equal(mesh.copies?.length,2);
    for(const m of mesh.copies??[]){m.geometry.dispose();m.seamLineGeometry.dispose()}
  }
  assert.ok(Math.max(...feet)-Math.min(...feet)<.001);
  assert.equal(used.size,result.metrics.particles);
  assert.equal(before,JSON.stringify(p));
});
test('an undeclared disconnected cut cannot acquire a separate pose',()=>{
  const p=draft(false);
  assert.ok(placement(p).open);
  p.constructionGraph!.sizes[0].separateItems!.pop();
  assert.equal(placement(p).open,undefined);
  assert.equal(assemblyStatus(p).kind,'unavailable');
  assert.ok(exportBlockers(p).length);
});
