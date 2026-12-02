import test from 'node:test';
import assert from 'node:assert/strict';
import {cases} from '../scripts/campaign-specs.mjs';
import {draftLocalPattern} from '../src/local/construction.ts';
import {blazerAssembly} from '../src/utils/blazerAssembly.ts';

test('Jaeger stages all physical plies, matches a waist seam and registers the top sleeve to the shoulder', () => {
  const bundle=draftLocalPattern(cases.find(c=>c.id==='C05').spec);
  const pieces=new Map(bundle.pieces.map(p=>[p.pieceKey,p]));
  const meshes=new Map(bundle.pieces.map(p=>{
    const mesh=blazerAssembly(bundle,p,1);
    assert.ok(mesh,p.name);
    assert.equal(mesh.instances.length,p.cutQty);
    assert.equal(mesh.seamLineGeometry.attributes.position.count,p.verticesMm.length+1);
    assert.ok(mesh.geometry.attributes.position.count>0);
    return [p.pieceKey,mesh];
  }));
  const front=bundle.pieces.find(p=>p.name==='Front');
  assert.equal(meshes.get(front.pieceKey).instances[1].mirrorX,true);
  const point=(ref,last)=>{
    const i=ref[last?'end':'start']%pieces.get(ref.piece).verticesMm.length;
    assert.ok(Number.isInteger(i));
    const v=meshes.get(ref.piece).seamLineGeometry.attributes.position;
    return [v.getX(i),v.getY(i),v.getZ(i)];
  };
  const joins=bundle.constructionGraph.sizes[0].joins;
  for (const [id,endA,endB] of [['left shell front side-panel chest curve',false,true],['left shell armhole 5',false,true]]) {
    const seam=joins.find(j=>j.id===id);
    const a=point(seam.a,endA),b=point(seam.b,endB);
    assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<15,id);
  }
  for (const mesh of meshes.values()) { mesh.geometry.dispose();mesh.seamLineGeometry.dispose(); }
});
