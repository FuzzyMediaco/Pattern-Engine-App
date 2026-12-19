import * as T from 'three';
import {smooth} from '../engineering/stitchMotion';
import {type ConstructionAction} from '../stitch/timeline';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import {assemblyStatus,buildAssemblyPiece,pieceColor,scaleForPattern} from '../utils/assemblyPreview';
import {fabricInstanceScale} from '../utils/sewnForms';
import {cloth,group,mat,mesh,sphere,tube,v,type Stage} from './LessonRig';
import {machineStage} from './MachineStage';

// Flatten the adjoining panel about the actual crossing, using the very
// transform that developed its stitch line. One machine and one needle
// plan then feed both sections, including the stitched intersection.
export function crossingStage(pattern:Pattern,a:ConstructionAction,under:boolean):Stage{
  const stage=machineStage(pattern,a,under),run=a.crossing!;
  const panels:T.Object3D[]=[];
  stage.root.traverse(node=>{if(node.userData.copy&&node.parent)panels.push(node.parent);});
  for(const [i,parent] of panels.entries()){
    const t=run.transforms[i],mount=group(parent,t.x,.05,t.y);
    mount.rotation.y=-t.angle;mount.scale.z=t.flip;
    const next=cloth(mount,pattern,run.to.copies[i],i===1);
    if(under){next.material.transparent=true;next.material.opacity=.45;}
    const start=run.to.paths[i][0],end=run.to.paths[i][1];
    const theta=Math.atan2(end.y-start.y,end.x-start.x),d=a.allowanceMm??0;
    const offsets=[-d,0,2*d];
    if(d>0)tube(mount,offsets.map(r=>v(start.x-r*Math.sin(theta),.3,start.y+r*Math.cos(theta))),.34,0x70364a);
  }
  return stage;
}

// The two seam lips form the halves of an ellipse. Scale the full arc
// length to twice the actual opening instead of assigning a fixed hole.
export function openingAxes(halfPerimeter:number){
  const ratio=.44;
  const length=new T.EllipseCurve(0,0,1,ratio,0,2*Math.PI,false,0).getLength();
  const y=2*halfPerimeter/length;
  return {y,z:y*ratio};
}

// Compress the cross-section inside the open folds. Preserve each panel's
// sewn surface outside the fold. This explains the path through the gap,
// not the force required to move a particular thickness of material.
export function turnStage(pattern:Pattern,a:ConstructionAction):Stage{
  const status=assemblyStatus(pattern);
  if(status.kind==='unavailable')throw Error(status.reason);
  const root=new T.Group(),unit=scaleForPattern(pattern.pieces);
  const access=a.access!,mouth=openingAxes(unit*access.length);
  const bounds=new T.Box3();
  const byPiece=new Map<string,ReturnType<typeof buildAssemblyPiece>>();
  const layers=a.copies.map(c=>{
    let setup=byPiece.get(c.piece.pieceKey);
    if(!setup){setup=buildAssemblyPiece(pattern,c.piece,unit);byPiece.set(c.piece.pieceKey,setup);}
    const placement=setup.instances[c.copy];
    if(!placement||setup.schematic)throw Error('No verified placement for '+c.piece.name);
    const source=(setup.copies?.[c.copy]??setup).geometry;
    const matrix=new T.Matrix4().compose(placement.position,new T.Quaternion().setFromEuler(placement.rotation),fabricInstanceScale(setup.scale,placement));
    const geo=source.clone().applyMatrix4(matrix);
    geo.computeBoundingBox();bounds.union(geo.boundingBox!);
    const rest=geo.getAttribute('position').clone();
    const material=mat(pieceColor(c.piece,pattern));
    const panel=mesh(root,geo,material);
    panel.userData.copy=c;
    panel.frustumCulled=false;
    const lining=access.sides.some(s=>s.piece.fabricZone===c.piece.fabricZone&&s.piece.materialSpec===c.piece.materialSpec);
    return {material,rest,geo,lining,color:material.color.clone()};
  });
  const liningTint=new T.Color(0x507970);
  const center=bounds.getCenter(v()),size=bounds.getSize(v()),span=Math.max(size.x,size.y,size.z);
  const rim=group(root);
  for(const [i,side] of access.sides.entries()){
    const points=Array.from({length:55},(_,k)=>{
      const angle=Math.PI*(i+k/54);
      return v(0,Math.cos(angle)*mouth.y,Math.sin(angle)*mouth.z);
    });
    const edge=tube(rim,points,Math.min(mouth.z*.12,unit*5),0xd89d47);
    edge.userData.copy=side;
  }
  for(const y of [-mouth.y,mouth.y])sphere(rim,0x8b3145,[unit*8,unit*8,unit*8],[0,y,0]);
  const extent=size.x*.56+span*.29;
  return {root,width:span*1.60,height:Math.max(size.y*1.18,span*.86),eye:v(.36,.07,1),at:v(),
    update({f},peel){
      const distance=(2*smooth(f)-1)*extent;
      root.position.x=-distance*.70;
      // Bring the opening forward for the instant each section enters it.
      rim.visible=f>.02&&f<.98;
      for(const {geo,rest,material,color,lining} of layers){
        const pos=geo.getAttribute('position');
        for(let i=0;i<rest.count;i++){
          const x=rest.getX(i)-center.x+distance;
          const y=rest.getY(i)-center.y;
          const z=rest.getZ(i)-center.z+(peel&&lining?span*.2:0);
          const proximity=1-smooth(Math.abs(x)/(span*.29));
          const fold=Math.sin((y/span)*28+(z/span)*16)*.06;
          const rad=Math.max(1,Math.hypot(y/mouth.y,z/mouth.z));
          const k=1-proximity+proximity*(.78+fold)/rad;
          const facing=2*smooth((x+span*.045)/(span*.09))-1;
          pos.setXYZ(i,x,y*k,z*k*facing);
        }
        pos.needsUpdate=true;geo.computeVertexNormals();
        material.color.copy(color);
        if(lining)material.color.lerp(liningTint,.36);
        const seeThrough=!lining&&f<.55;
        material.transparent=seeThrough;
        material.opacity=seeThrough?.32+.68*smooth((f-.38)/.17):1;
        material.depthWrite=!seeThrough;
      }
    }};
}
