import test from 'node:test';
import assert from 'node:assert/strict';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/program';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {placement} from '../src/engineering/sewnSurface';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';

function sample(hem=false){
  const tool:ProgramTool={method:'program',panels:[
    {id:'face',form:'path',points:[[0,0],[420,0],[420,75],[420,240],[0,240],[0,75]]},
    {id:'header',form:'rect',material:'Lining',size:[420,75]},
    {id:'drop',form:'rect',material:'Lining',size:[420,165]}
  ],joins:[
    {a:'face.e1',b:'header.top',orientation:'same'},
    {a:'header.bottom',b:'drop.top'},
    {a:'face.e3',b:'drop.right',orientation:'same'},
    {a:'face.e4',b:'drop.bottom',orientation:'same',gap:100},
    {a:'face.e5',b:'drop.left',orientation:'same'}
  ]};
  if(hem)tool.finishes=['face.e2','face.e6','header.left','header.right'].map(edge=>({edge,how:'hem'}));
  else tool.joins!.push({a:'face.e2',b:'header.right',orientation:'same'},{a:'face.e6',b:'header.left',orientation:'same'});
  const spec=programSpec({title:'Partitioned lining',material:'canvas',width:420,height:240,depth:20,color:'#336677',tool},'mm','prompt');
  const issued=draftLocalPattern(spec);
  return readProjectJson(JSON.stringify(issued));
}
for(const free of [false,true]){
  test('pieced lining settles against one outer sheet with '+(free?'two hemmed vents':'all outside seams closed'),()=>{
    const p=sample(free);
    assert.deepEqual(exportBlockers(p),[]);
    const status=assemblyStatus(p),s=placement(p);
    assert.equal(status.kind,'sewn',status.reason);
    const q=s.open!;
    assert.equal(q.panels.length,3);
    assert.equal(s.layers?.copies,2);
    assert.ok(s.layers!.layerPenetrationMm<=.015);
    assert.ok(s.layers!.maxStrain<.5&&s.layers!.rmsStrain<.06);
    assert.equal(q.metrics.intersections,0);
    assert.ok(q.rest.some((x,i)=>Math.abs(x-q.draped[i])>.1));
    const [face,head,body]=q.panels;
    assert.ok(head.particles.filter(x=>body.particles.includes(x)).length>=3);
    assert.ok(head.particles.concat(body.particles).every(x=>!face.particles.includes(x)));
    assert.equal(head.free.length>0,free);
    assert.equal(face.free.length>0,free);
    assert.equal(face.area,head.area+body.area);
    for(const edge of p.constructionGraph!.sizes[0].joins){
      assert.equal(q.panels.filter(panel=>panel.seams.includes(edge.id)).length,2);
    }
    for(const piece of p.pieces){
      const v=buildAssemblyPiece(p,piece,1);
      const uv=v.geometry.getAttribute('stitchMm');
      assert.equal(uv.count,q.panels.find(m=>m.piece===piece.pieceKey)!.paper.length);
      v.geometry.dispose();v.seamLineGeometry.dispose();
    }
  });
}
test('a stale rail does not become a crease in a supported sheet',()=>{
  const p=sample();
  assert.equal(assemblyStatus(p).kind,'sewn');
  const g=p.constructionGraph!.sizes[0];
  const j=g.joins.find(j=>j.a.piece==='header'&&j.b.piece==='drop')!;
  j.orientation='same';
  assert.notEqual(assemblyStatus(p).kind,'sewn');
});
