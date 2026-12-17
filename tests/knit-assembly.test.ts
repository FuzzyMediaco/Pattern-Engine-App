import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec} from '../src/ai/compile';
import type {SavedDesign} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {applyGraphDrawings} from '../src/local/constructionGraph';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {garmentAssembly} from '../src/utils/garmentAssembly';
import {supportsGarmentPose} from '../src/utils/garmentPose';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
function make(foundation:'teagan'|'sven',referenceBlock:'A'|'B'='A'){
  const design:SavedDesign={version:1,locks:{},grounding:{observations:[],uncertainties:[]},proposal:{
    version:1,name:'Jersey test',material:'cotton',color:'#9acd8f',dimensions:{width:400,height:700,depth:250},
    shape:{kind:'catalog',selection:{foundation,referenceBlock}}}};
  return draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
}

test('knits walk each sleeve cap onto the actual front and back. All ribs unfold to their stitch edges',()=>{
  for(const foundation of ['teagan','sven'] as const)for(const block of ['A','B'] as const){
    const pattern=make(foundation,block);
    assert.deepEqual(exportBlockers(pattern),[]);
    assert.equal(supportsGarmentPose(pattern),true);
    for(const pose of ['construction','relaxed'] as const){
      const meshes=new Map(pattern.pieces.map(p=>{
        const mesh=garmentAssembly(pattern,p,1,pose)!;
        assert.equal(mesh.instances.length,p.cutOnFold?p.cutQty*2:p.cutQty);
        const pos=mesh.geometry.getAttribute('position'),flat=mesh.geometry.getAttribute('stitchMm');
        assert.ok(Array.from(pos.array).every(Number.isFinite));
        assert.equal(pos.count,flat.count);
        if(p.verticesMm.length===4){
          const verts=Array.from({length:flat.count},(_,k)=>({x:flat.getX(k),y:flat.getY(k)}));
          for(const corner of p.verticesMm)assert.ok(verts.some(v=>Math.hypot(v.x-corner.x,v.y-corner.y)<.01),p.name);
        }
        return [p.name,mesh] as const;
      }));
      function pos(piece:string,i:number) {
        return new Vector3().fromBufferAttribute(meshes.get(piece)!.geometry.getAttribute('position'),i);
      }
      for(let j=0;j<=48;j++){
        assert.ok(pos('Sleeve',48-j).distanceTo(pos('Front',49*j+48))<.01);
        assert.ok(pos('Sleeve',48+j).distanceTo(pos('Back',49*j+48))<.01);
      }
      for(const {geometry,seamLineGeometry} of meshes.values()){geometry.dispose();seamLineGeometry.dispose();}
    }
  }
});

test('sweatshirt waistband walks around a continuous body and old saved cuts still reopen',()=>{
  const pattern=make('sven');
  const belt=pattern.constructionGraph!.sizes[0].joins.filter(j=>j.id.startsWith('Bottom ribbing'));
  assert.deepEqual(belt.map(j=>[pattern.pieces.find(p=>p.pieceKey===j.b.piece)!.name,j.b.copy]),
    [['Front',0],['Back',0],['Back',1],['Front',1]]);
  // Earlier projects listed the two mirrored hems in reverse order.
  [belt[2].b,belt[3].b]=[belt[3].b,belt[2].b];
  applyGraphDrawings(pattern,pattern.constructionGraph!.sizes[0]);
  const opened=readProjectJson(JSON.stringify(pattern));
  assert.deepEqual(opened.pieces.map(p=>p.pathD),pattern.pieces.map(p=>p.pathD));
  assert.deepEqual(exportBlockers(opened),[]);
  opened.constructionGraph!.sizes[0].joins=[];
  assert.equal(supportsGarmentPose(opened),false);
  assert.equal(garmentAssembly(opened,opened.pieces[0],1),undefined);
});

test('set-in sleeve vertices meet their shell and lining armholes in both poses',()=>{
  const design:SavedDesign={version:1,locks:{},grounding:{observations:[],uncertainties:[]},proposal:{
    version:1,name:'Jacket',material:'twill',color:'#9acd8f',dimensions:{width:400,height:600,depth:250},
    shape:{kind:'garment',style:'bomber',block:'A',lengthMm:600,bustEaseMm:160,waistEaseMm:180,hipEaseMm:80,hemSweepMm:1020}}};
  const pattern=draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
  for (const pose of ['construction','relaxed'] as const){
    const meshes=new Map(pattern.pieces.map(p=>[p.pieceKey,garmentAssembly(pattern,p,1,pose)!]));
    for (const layer of ['','lining-']) {
      const pos=(piece:string,i:number)=>new Vector3().fromBufferAttribute(
        meshes.get('bomber-'+layer+piece)!.geometry.getAttribute('position'),i);
      for(let j=0;j<=32;j++){
        assert.ok(pos('sleeve',32-j).distanceTo(pos('front',33*j+32))<.01);
        assert.ok(pos('sleeve',32+j).distanceTo(pos('back',65*j+64))<.01);
      }
      const back=meshes.get('bomber-'+layer+'back')!.geometry;
      // Back neckline curves below the shoulders. Never span it with a
      // straight horizontal strip at the high point.
      assert.ok(back.getAttribute('stitchMm').getY(32)>10);
    }
    for(const {geometry,seamLineGeometry} of meshes.values()){geometry.dispose();seamLineGeometry.dispose();}
  }
});
