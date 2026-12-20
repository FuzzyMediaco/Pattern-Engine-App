import {mountedHardware} from '../src/engineering/mountedHardware';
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

function mounted(fastener:'snap'|'button'){
  const tool:ProgramTool={method:'program',panels:[{id:'panel',form:'path',points:[[42,0],[275,0],[320,235],[0,235]]}],
    finishes:[{edge:'panel.all',how:'hem'}],
    features:[46,146].map(topMm=>({kind:'tab',panel:'panel',fastener,widthMm:42,hardwareMm:12,overlapMm:34,travelMm:36,pitchMm:18,topMm}))};
  const spec=programSpec({title:'Variable closure',material:'canvas',width:320,height:235,depth:20,color:'#336677',tool},'mm','prompt');
  return readProjectJson(JSON.stringify(draftLocalPattern(spec)));
}
for(const fastener of ['button','snap'] as const){
  test('registered '+fastener+' tabs and their two backing patches follow the actual cut and relieved surface',()=>{
    const p=mounted(fastener);
    assert.deepEqual(exportBlockers(p),[]);
    const status=assemblyStatus(p),s=placement(p);
    assert.equal(status.kind,'sewn',status.reason);
    const q=s.open!;
    assert.equal(q.panels.length,7);
    assert.equal(s.layers?.copies,6);
    assert.ok(s.layers!.layerPenetrationMm<.015);
    assert.equal(q.metrics.intersections,0);
    const graph=p.constructionGraph!.sizes[0];
    for(const j of graph.joins)assert.equal(q.panels.filter(panel=>panel.seams.includes(j.id)).length,2);
    for(const panel of q.panels.slice(1)){
      const piece=p.pieces.find(piece=>piece.pieceKey===panel.piece)!;
      assert.ok(Math.abs(panel.area-piece.widthMm*piece.heightMm)<.001);
      assert.equal(panel.outline[0],panel.outline.at(-1));
      assert.ok(panel.particles.every(i=>q.rest[3*i+2]*(panel.side)>0));
      if(piece.cutQty===1){
        const view=buildAssemblyPiece(p,piece,1);
        const studs=mountedHardware(view.geometry,1);
        assert.equal(studs.length,fastener==='button'?3:6);
        for(const stud of studs){
          assert.ok(stud.geometry.getAttribute('position').array.every(Number.isFinite));
          stud.geometry.dispose();
        }
        view.geometry.dispose();view.seamLineGeometry.dispose();
      }
      if(piece.cutQty>1){
        const view=buildAssemblyPiece(p,piece,1);
        assert.notDeepEqual(view.instances[0].explode,view.instances[1].explode);
        for(const c of view.copies!){c.geometry.dispose();c.seamLineGeometry.dispose();}
      }
    }
    const ref=graph.joins[0].b;
    if(ref.kind!=='line')assert.fail('Expected an interior anchor.');
    ref.points[0].x+=6;
    assert.notEqual(assemblyStatus(p).kind,'sewn');
  });
}

test('a deep inflection retains the turned fabric profiles under gravity',()=>{
  const outer:ProgramTool['panels'][number]={id:'outer',form:'path',points:[
    [128,240],[54,240,0,198,0,129],[0,56,60,0,147,0],[229,0,330,21,330,49],
    [330,68,304,79,304,98],[304,117,330,127,330,146],[330,211,281,240,220,240],[128,240],
  ]};
  const tool:ProgramTool={method:'program',panels:[outer,{id:'inside',form:'path',profile:'outer',material:'Lining'}],
    joins:Array.from({length:7},(_,i)=>({a:'outer.e'+(i+1),b:'inside.e'+(i+1),orientation:'same',...(i===6?{gap:70}:{})}))};
  const spec=programSpec({title:'Inset bend',material:'linen',width:330,height:240,depth:20,color:'#336677',tool},'mm','prompt');
  const p=draftLocalPattern(spec);
  const status=assemblyStatus(p),s=placement(p);
  assert.equal(status.kind,'sewn',status.reason);
  assert.ok(s.layers!.layerPenetrationMm<.015);
  assert.ok(s.open!.metrics.maxStrain<.25);
  assert.equal(s.open!.metrics.intersections,0);
  assert.deepEqual(s.open!.panels[0].paper,s.open!.panels[1].paper);
});
