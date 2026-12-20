import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';
import type {ProgramTool} from '../src/engineering/programSchema';

function doubled(bits:'plain'|'split'|'twist'|'slit'){
  const tool:ProgramTool={method:'program',panels:[
    {id:'front',form:'path',points:[[0,0],[240,0],[240,180],[130,180],[110,180],[0,180]]},
    {id:'rear',form:'rect',size:[240,180],material:'Lining'},
    {id:'leaf',form:'path',points:[[0,0],[20,0],[35,45],[-4,55]],material:'Contrast'},
  ],joins:[
    {a:'leaf.e1',b:'front.e4',kind:'overlay'},
    {a:'front.e2',b:'rear.left',orientation:bits==='twist'?'same':'opposite'},
    {a:'front.e3:e5',b:'rear.bottom',orientation:'opposite',gap:85},
    {a:'front.e6',b:'rear.right',orientation:'opposite'},
  ],finishes:[{edge:'leaf.e2:e4',how:'bind'}]};
  if(bits==='plain'||bits==='twist')tool.finishes!.push({edge:'front.e1',how:'hem'},{edge:'rear.top',how:'hem'});
  else{
    tool.panels.push({id:'join',form:'rect',copies:2,size:[240,205]});
    tool.joins!.push({a:'join.1.top',b:'front.e1',orientation:'opposite'},
      {a:'join.1.left',b:'join.2.right',orientation:'opposite'},
      {a:'join.1.right',b:'join.2.left',orientation:'opposite'},
      {a:'join.1.bottom',b:'join.2.bottom',orientation:'opposite'});
    if(bits==='split')tool.joins!.push({a:'join.2.top',b:'rear.top',orientation:'opposite'});
    else tool.finishes!.push({edge:'join.2.top',how:'bind'},{edge:'rear.top',how:'bind'});
  }
  return draftLocalPattern(programSpec({width:240,height:180,depth:35,material:'cotton',title:'Two-ply test',color:'#557daa',tool},'mm','prompt',6));
}
for(const bits of ['plain','split'] as const)test(bits+' double skin with an independent tapered extension shares only its registered hinge',()=>{
  const p=readProjectJson(JSON.stringify(doubled(bits)));
  assert.deepEqual(exportBlockers(p),[]);
  const before=JSON.stringify(p);
  const {open,layers,error}=placement(p);
  assert.ok(open&&layers,error);
  assert.equal(assemblyStatus(p).kind,'sewn');
  assert.equal(open.panels.length,bits==='plain'?3:5);
  assert.equal(layers.copies,bits==='plain'?1:2);
  const extension=open.panels.find(q=>q.piece==='leaf')!,host=open.panels.find(q=>q.piece==='front')!;
  const rear=open.panels.find(q=>q.piece==='rear')!;
  assert.equal(rear.backing?.host,'front');
  assert.ok(host.seams.includes(extension.seams[0]));
  assert.ok(layers.rmsStrain<.06&&layers.maxStrain<.5&&layers.layerPenetrationMm<=.015);
  const stations=new Set(host.particles);
  const shared=extension.particles.filter(i=>stations.has(i));
  assert.ok(shared.length>=2);
  const origin=p.pieces.find(q=>q.pieceKey==='leaf')!.verticesMm[0].x;
  for(const [k,id] of extension.particles.entries()){
    const q=extension.paper[k];
    if(Math.abs(q.y)<.001){
      const a=host.paper[host.particles.indexOf(id)];
      assert.ok(a&&Math.abs(a.y-180)<.001&&Math.abs(a.x+q.x-origin-130)<.001,JSON.stringify({a,q,origin}));
    }else assert.ok(!stations.has(id));
  }
  for(const xyz of [open.rest,open.draped]){
    const faces:number[]=open.panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]));
    assert.equal(surfaceContact(xyz,faces).intersections(),0);
  }
  for(const piece of p.pieces){
    const view=buildAssemblyPiece(p,piece,1);
    assert.equal(view.copies?.length,piece.cutQty);
    for(const copy of view.copies!){copy.geometry.dispose();copy.seamLineGeometry.dispose();}
  }
  assert.equal(JSON.stringify(p),before);
});

test('a missing, reversed, stale or unsewn rail never produces a folded preview',()=>{
  const fs=doubled('plain');
  for(const change of ['delete','move','orientation'] as const){
    const p=structuredClone(fs),g=p.constructionGraph!.sizes[0];
    if(change==='delete')g.joins.shift();
    if(change==='move'&&g.joins[0].b.kind==='rim')g.joins[0].b.start+=.1;
    if(change==='orientation')g.joins[0].orientation='opposite';
    assert.equal(assemblyStatus(p).kind,'unavailable');
  }
  assert.match(placement(doubled('twist')).error??'',/orientation/);
  assert.match(placement(doubled('slit')).error??'',/corresponding seam/);
});
