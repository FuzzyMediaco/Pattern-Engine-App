import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import * as THREE from 'three';
import {draftLocalPattern} from '../src/local/construction';
import {freeformSpec,type Freeform} from '../src/local/developable/freeform';
import {fittedSkirt} from '../src/local/developable/fit';
import {buildIntakeSpec} from '../src/local/intake';
import {buildAssemblyPiece,scaleForPattern} from '../src/utils/assemblyPreview';
import {fabricInstanceScale,sewnDetails} from '../src/utils/sewnForms';
import {createUnfolder,inspectJoin,joinsFor,layoutCuts,unfoldTargets,selectionRole} from '../src/utils/unfoldAssembly';
import type {UniversalPatternBundle} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const stock={name:'Oblique relief',width:180,height:340,depth:60,material:'felt',color:'#78516A',units:'mm',sourceType:'prompt'} as const;
const shape:Freeform={
  kind:'freeform',contour:[[.1,1],[.1,.7],[.2,.7],[.2,.3],[.4,.3],[.5,0],[.6,.3],[.8,.3],[.8,.7],[.9,.7],[.9,1]],
  details:[{name:'Embroidered outline',path:[[.3,.5],[.6,.5],[.6,.6],[.3,.6],[.3,.5]]}],
  smooth:false,construction:'gusset',seamMm:6,openingMm:0,
};
const skirt=()=>draftLocalPattern({...buildIntakeSpec('components','fitted skirt','mm'),componentDesign:fittedSkirt({
  bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true,
})});
const v=(g:THREE.BufferGeometry,i:number)=>new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'),i);
const near=(a:number,b:number,tol=.01)=>assert.ok(Math.abs(a-b)<tol,a+' differs from '+b);

test('an arbitrary stitched contour, its reflected back, side wall and embroidery share physical locations',()=>{
  const p=draftLocalPattern(freeformSpec(shape,stock));
  const face=p.pieces.find(x=>x.pieceKey==='face')!;
  const model=(key:string)=>buildAssemblyPiece(p,p.pieces.find(x=>x.pieceKey===key)!,1);
  const wall=model('wall').geometry;
  const front=model('face').seamLineGeometry, back=model('base').seamLineGeometry;
  const n=face.verticesMm.length;
  let length=0;
  for(let i=0;i<=n;i++){
    const a=v(wall,2*i),b=v(wall,2*i+1);
    near(a.distanceTo(v(front,n-i)),0);
    near(b.distanceTo(v(back,i)),0);
    near(a.distanceTo(b),60);
    if(i)length+=a.distanceTo(v(wall,2*i-2));
  }
  // Each side of the triangular top rises 102 mm and spans 22.5 mm.
  near(length,180+2*(238+67.5+Math.hypot(102,22.5)));
  const threads=sewnDetails(p,face,1);
  assert.equal(threads.length,1);
  near(v(threads[0],0).x,54-90);
  near(v(threads[0],0).y,0);
  assert.ok(v(threads[0],0).z>30);
});

test('rounded loft follows its concave seam without bridging the shoulders or triangulation holes',()=>{
  const p=draftLocalPattern(freeformSpec({...shape,construction:'padded',smooth:true,
    contour:[[0,.1],[.35,.22],[.62,.16],[1,.15],[.9,.45],[.88,.85],[.7,1],[.5,.86],[.15,1],[.1,.57],[0,.3]],
  },{...stock,width:330}));
  for(const piece of p.pieces){
    const {geometry,seamLineGeometry}=buildAssemblyPiece(p,piece,1);
    const indices=geometry.getIndex()!;
    let area=0;
    for(let i=0;i<indices.count;i+=3){
      const [a,b,c]=[0,1,2].map(j=>v(geometry,indices.getX(i+j)));
      area+=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2;
    }
    const contourArea=Math.abs(piece.verticesMm.reduce((sum,p,i,ring)=>{
      const q=ring[(i+1)%ring.length];return sum+p.x*q.y-q.x*p.y;
    },0))/2;
    near(area,contourArea,.06);
    const zs=geometry.getAttribute('position');
    let loft=0;
    for(let i=0;i<zs.count;i++)loft=Math.max(loft,Math.abs(zs.getZ(i)));
    assert.ok(loft>10);
    for(let i=0;i<piece.verticesMm.length;i++)near(v(seamLineGeometry,i).z,0);
  }
});

test('actual dart intake closes into measured skirt waist and hip with mirror pairs',()=>{
  const p=skirt();
  let waist=0,hip=0;
  for(const piece of p.pieces){
    const {geometry,instances}=buildAssemblyPiece(p,piece,1,'construction');
    assert.equal(instances.length,2);
    assert.ok(instances[1].mirrorX);
    const positions=geometry.getAttribute('position');
    let atHip=Infinity,hipRadius=0;
    for(let i=0;i<positions.count;i++){
      const pos=v(geometry,i);
      if(Math.abs(pos.y-430)<atHip){atHip=Math.abs(pos.y-430);hipRadius=Math.hypot(pos.x,pos.z);}
    }
    waist+=Math.PI*Math.abs(v(geometry,0).z);
    hip+=Math.PI*hipRadius;
  }
  near(waist,780);
  near(hip,1030,4);
});

function assembly(p:UniversalPatternBundle) {
  const group=new THREE.Group(),unit=scaleForPattern(p.pieces);
  const entries=p.pieces.flatMap(piece=>{
    const {geometry,instances,scale}=buildAssemblyPiece(p,piece,unit);
    return instances.map(instance=>{
      const mesh=new THREE.Mesh(geometry);
      mesh.position.copy(instance.position);
      mesh.rotation.copy(instance.rotation);
      mesh.scale.copy(fabricInstanceScale(scale,instance));
      group.add(mesh);
      return {mesh,pieceKey:piece.pieceKey,basePos:mesh.position.clone(),baseScale:mesh.scale.clone(),explodeVec:instance.explode};
    });
  });
  return {group,unit,entries};
}

test('sewn to exploded to flat is reversible and shows the two real joined edge intervals',()=>{
  for(const p of [skirt(),draftLocalPattern(freeformSpec(shape,stock))]){
    const original=JSON.stringify(p.pieces);
    const {entries,group,unit}=assembly(p);
    const key=p.pieces[0].pieceKey;
    const [join]=joinsFor(p,key);
    assert.ok(join);
    const report=inspectJoin(p,join);
    assert.ok(report?.step);
    near(report.edges[0].length,report.edges[1].length,.2);
    assert.equal(report.edges[1].reversed,join.orientation==='opposite');
    const unfolder=createUnfolder(p,group,entries,unit,1.6);
    const count=p.pieces.reduce((n,piece)=>n+piece.cutQty,0);
    for(const aspect of [1.6,.58]){
      unfolder.resize(aspect);
      const {cuts}=layoutCuts(p.pieces,aspect);
      assert.equal(cuts.length,count);
      assert.equal(unfolder.pickables.length,count);
      for(let i=0;i<cuts.length;i++)for(const b of cuts.slice(i+1)){
        const a=cuts[i];
        assert.ok(Math.abs(a.x-b.x)>(a.width+b.width)/2||Math.abs(a.y-b.y)>(a.height+b.height)/2);
      }
      for(const factor of [0,.34,.55,.9,1,.87,.54,.2,0]){
        unfolder.update(factor,key,join);
        for(const {mesh,basePos,baseScale} of entries){
          assert.equal(mesh.visible,factor!==1);
          if(factor===1)continue;
          assert.ok(mesh.position.toArray().every(Number.isFinite));
          assert.ok(Math.abs(mesh.scale.x)>1e-6);
          if(factor===0){
            near(mesh.morphTargetInfluences![0],0);
            near(mesh.position.distanceTo(basePos),0);
            near(mesh.scale.distanceTo(baseScale),0);
          }
        }
        if(factor===1){
          const selected=group.children.at(-1)!.children.at(-1)!;
          assert.equal(selected.children.length,2);
          for(const mesh of selected.children)assert.ok((mesh as THREE.Mesh).geometry.getAttribute('position').count>0);
        }
      }
    }
    unfolder.dispose();
    assert.equal(JSON.stringify(p.pieces),original);
  }
});

test('joining a left and a right copy illuminates just the active pair',()=>{
  const p=skirt();
  const seam=p.constructionGraph!.sizes[0].joins.find(j=>j.a.piece===j.b.piece&&j.a.copy!==j.b.copy)!;
  assert.ok(seam);
  assert.equal(selectionRole(seam.a.piece,seam.a.copy,seam.a.piece,seam),'primary');
  assert.equal(selectionRole(seam.b.piece,seam.b.copy,seam.a.piece,seam),'mate');
  assert.equal(selectionRole(seam.b.piece,2,seam.a.piece,seam),undefined);
});

test('explicit unrolled coordinates override normalized textile UVs',()=>{
  const piece=skirt().pieces[0];
  const geometry=new THREE.PlaneGeometry();
  geometry.setAttribute('stitchMm',new THREE.Float32BufferAttribute([20,60,40,60,20,120,40,120],2));
  unfoldTargets(geometry,piece,1);
  const flat=geometry.morphAttributes.position![0];
  near(flat.getX(1)-flat.getX(0),20);
  near(flat.getY(2)-flat.getY(0),-60);
});
