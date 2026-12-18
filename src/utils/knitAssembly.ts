import * as THREE from 'three';
import type { PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';
import { traceRef } from '../local/graphBuilder';
import { isRelaxedPose, hasKnitRails, type GarmentPoseInput } from './garmentPose';

const lerp = THREE.MathUtils.lerp;
const vec = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const between = (a:Point2D,b:Point2D,t:number) => ({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)});
const distance = (a:Point2D,b:Point2D) => Math.hypot(a.x-b.x,a.y-b.y);

// A sample always identifies a physical point on the flat cloth, as well
// as the same point in a display pose. This is a fit illustration.
type Sample = { flat:Point2D; world:THREE.Vector3 };
type Project = (u:number,v:number) => Sample;
function rail(points:Point2D[]) {
  const walked=[0];
  points.slice(1).forEach((p,i)=>walked.push(walked[i]+distance(p,points[i])));
  const length=walked.at(-1)!;
  return (t:number) => {
    const s = length * THREE.MathUtils.clamp(t,0,1);
    let lo=0,hi=walked.length-1;
    while (hi-lo>1) {
      const mid=(hi+lo)>>1;
      if(walked[mid]<s)lo=mid;else hi=mid;
    }
    return between(points[lo],points[hi],(s-walked[lo])/(walked[hi]-walked[lo]||1));
  };
}

const fold = (v:number) => 1 - Math.abs(2*v-1);
function mesh(piece:PatternPiece,project:Project,cols:number,rows:number,unit:number) {
  const positions:number[]=[],stitch:number[]=[],triangles:number[]=[];
  const edges:THREE.Vector3[][]=[[],[],[],[]];
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const {flat,world}=project(i/cols,j/rows);
    world.multiplyScalar(unit);
    positions.push(world.x,world.y,world.z);
    stitch.push(flat.x,flat.y);
    if(j===0)edges[0].push(world);
    if(i===cols)edges[1].push(world);
    if(j===rows)edges[2].push(world);
    if(i===0&&!piece.cutOnFold)edges[3].push(world);
    if(i<cols&&j<rows){
      const a=j*(cols+1)+i,b=a+cols+1;
      triangles.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(stitch.map(v=>v/100),2));
  geometry.setAttribute('stitchMm',new THREE.Float32BufferAttribute(stitch,2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  if(piece.cutOnFold){
    // Smooth the fold line where the mirrored halves meet.
    const normal=geometry.getAttribute('normal');
    for(let j=0;j<=rows;j++){
      const i=j*(cols+1),n=vec(0,normal.getY(i),normal.getZ(i)).normalize();
      normal.setXYZ(i,0,n.y,n.z);
    }
  }
  const seamLineGeometry=new THREE.BufferGeometry().setFromPoints([
    ...edges[0],...edges[1],...edges[2].reverse(),...edges[3].reverse(),
  ]);
  const instances=Array.from({length:piece.cutQty*(piece.cutOnFold?2:1)},(_,i)=>({
    position:vec(),rotation:new THREE.Euler(),mirrorX:i%2===1,
    explode:vec((i%2?-1:1)*(piece.cutOnFold?.08:piece.mirror?.39:0),
      piece.name==='Neckband'?.22:piece.name==='Waistband'?-.22:0,
      piece.name==='Back'||piece.name==='Back opening binding'?-.25:.18),
  }));
  return {geometry,seamLineGeometry,scale:vec(1,1,1),instances};
}

/** Walk the actual graph rails. The shoulder-to-hem body has an upper
 * patch bounded by the armhole and neckline, then a lower patch following
 * the sewn side. A sleeve uses those very same cap points at its top. */
export function knitAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,mode:GarmentPoseInput) {
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if (!graph || !hasKnitRails(pattern)) return;
  const byKey=new Map(pattern.pieces.map(p=>[p.pieceKey,p]));
  const joins=new Map(graph.joins.map(j=>[j.id,j]));
  const seam=(label:string,side:'a'|'b')=>{
    const ref=joins.get(label)![side];
    return rail(traceRef(ref,byKey.get(ref.piece)!));
  };
  const relaxed=isRelaxedPose(mode);
  const keyhole=joins.has('Back slash binding 1');
  const slit=keyhole?seam('Back slash binding 1','a'):undefined;
  const foldedPanel=(rear:boolean):Project=>{
    const which=rear?'b':'a';
    const shoulder=seam('Shoulder 1',which);
    const neck=seam('Neckband stretch join '+(rear?1:2),'b');
    const arm=seam((rear?'Back':'Front')+' sleeve cap 1','a');
    const side=seam('Body side 1',which);
    const foldX=neck(1).x;
    const neckWidth=neck(0).x-foldX;
    const hem=side(0).y;
    const slitLength=rear&&slit?distance(slit(0),slit(1)):0;
    return (u,v)=>{
      const t=Math.min(1,2*v);
      const yProfile = v<=.5?arm(1-t):side(2-2*v);
      const w=(v<=.5?arm(0).x:yProfile.x)-foldX;
      const top = u<.5?neck(1-2*u):shoulder(2-2*u);
      const part=(top.x-foldX)/(shoulder(0).x-foldX);
      const flat = v<=.5?{
        x:foldX+part*(yProfile.x-foldX),
        y:lerp(top.y,arm(0).y,t)+part*(yProfile.y-lerp(shoulder(0).y,arm(0).y,t)),
      }:{x:foldX+part*w, y:yProfile.y};
      const archWidth=lerp(shoulder(0).x-foldX,w,t*t*(3-2*t));
      const angle=lerp(part*archWidth,flat.x-foldX,part**5)/w*Math.PI/2;
      const x=Math.sin(angle)*w*.73;
      const alongNeck=Math.max(0,(neckWidth-(top.x-foldX))/neckWidth);
      const arch=(rear?.37:.66)*Math.sqrt(alongNeck*(2-alongNeck));
      const fill=lerp(arch,1,Math.sin(t*Math.PI/2));
      const wave=relaxed? .025*Math.sin(6*angle+flat.y/121)*Math.sin(v*Math.PI):0;
      const z=(rear?-1:1)*Math.cos(angle)*w*(.54+wave)*fill;
      const gap = slitLength?Math.max(0,1-(flat.y-neck(1).y)/slitLength)*.5*(1-part):0;
      return {flat,world:vec(x+gap,hem-flat.y,z)};
    };
  };
  const front=foldedPanel(false),back=foldedPanel(true);
  if(piece.name==='Front'||piece.name==='Back') return mesh(piece,piece.name==='Front'?front:back,48,96,unit);

  const origin=piece.verticesMm.reduce((a,p)=>({x:Math.min(a.x,p.x),y:Math.min(a.y,p.y)}),{x:Infinity,y:Infinity});
  // The FreeSewing drawing's paper rectangle includes printed margins.
  // Measure only the stitch boundary for each cut rib and binding.
  const widthMm=Math.max(...piece.verticesMm.map(p=>p.x))-origin.x;
  const heightMm=Math.max(...piece.verticesMm.map(p=>p.y))-origin.y;
  const rectangle=(u:number,v:number)=>({x:origin.x+u*widthMm,y:origin.y+v*heightMm});

  if(piece.name==='Sleeve'||piece.name==='Cuff'){
    const first=seam('Front sleeve cap 1','b'),second=seam('Back sleeve cap 1','b');
    const right=seam('Sleeve underarm 1','a')(0),left=seam('Sleeve underarm 1','b')(1);
    const armpit=front(1,.5).world,shoulder=front(1,0).world;
    const low=distance(first(0),right),high=distance(first(1),between(left,right,.5));
    const drop=relaxed?.91:.57,spread=Math.sqrt(1-drop*drop);
    const axis=vec(spread,-drop,0),normal=vec(drop,spread,0);
    const radius=distance(left,right)/(2*Math.PI);
    // Solve two circles for the end of the sleeve. The underarm seam
    // and shoulder-to-wrist meridian have different measured lengths.
    const lower=armpit.clone().addScaledVector(normal,radius);
    const upper=shoulder.clone().addScaledVector(normal,-radius);
    const span=upper.distanceTo(lower);
    const offset=(low*low-high*high+span*span)/(2*span);
    const along=upper.sub(lower).normalize();
    const forward=vec(along.y,-along.x);
    if(forward.dot(axis)<0)forward.negate();
    const center=span>0 && Math.abs(offset)<=low
      ? lower.addScaledVector(along,offset).addScaledVector(forward,Math.sqrt(low*low-offset*offset))
      : armpit.clone().lerp(shoulder,.5).addScaledVector(axis,(low+high)/2);
    // Lower a long sleeve by pivoting at the shoulder. The excess inner
    // seam is eased into soft folds in this illustrative pose.
    if(relaxed && low > radius*3)
      center.copy(shoulder).addScaledVector(axis,high).addScaledVector(normal,-radius);
    const excess=Math.max(0,low-center.clone().addScaledVector(normal,-radius).distanceTo(armpit));
    function end(u:number,amount=0,inset=0){
      const angle=2*Math.PI*u;
      const width=radius*(1-amount*.15)-inset;
      const point=center.clone().addScaledVector(normal,-Math.cos(angle)*width);
      point.z+=Math.sin(angle)*width;
      return point;
    }
    if(piece.name==='Cuff')return mesh(piece,(u,v)=>({
      flat:rectangle(v,u),world:end(1-u,fold(v),Math.max(0,2*v-1)).addScaledVector(axis,fold(v)*widthMm/2),
    }),96,8,unit);
    return mesh(piece,(u,v)=>{
      const cap=u<=.5?first(2*u):second(2*u-1);
      const start=(u<=.5?front:back)(1,Math.abs(.5-u)).world;
      const x=(cap.x-first(0).x)/(second(1).x-first(0).x);
      const flat=between(cap,between(right,left,x),v);
      const world=start.lerp(end(x),v);
      const swell=relaxed?Math.sin(v*Math.PI)*5:0;
      world.z+=Math.sin(2*Math.PI*u)*swell;
      if(relaxed && excess>0) {
        const gather=Math.min(4,excess*.06)*Math.sin(8*Math.PI*v)*Math.sin(Math.PI*v);
        world.addScaledVector(normal,gather*(1-fold(u)));
      }
      return {flat,world};
    },96,28,unit);
  }
  if(piece.name==='Neckband' || piece.name==='Waistband'){
    const neck=piece.name==='Neckband';
    const base=neck?'Neckband stretch join ':'Bottom ribbing ';
    const intervals=Array.from({length:4},(_,i)=>seam(base+(i+1),'a'));
    return mesh(piece,(u,v)=>{
      const side=Math.min(3,Math.floor(u*4)),f=u*4-side;
      const distance=fold(v)*heightMm/2;
      const panel=(neck?(side===0||side===3):(side===1||side===2))?back:front;
      const world=panel(neck ? (side%2?1-f:f)/2 : side%2?1-f:f,neck?0:1).world;
      if(side>=2)world.x*=-1;
      const factor=1-fold(v)*(neck?.115:.125)-Math.max(0,2*v-1)*.009;
      world.x*=factor;world.z*=factor;
      world.y+=(neck?1:-1)*distance;
      return {flat:{x:intervals[side](f).x,y:origin.y+v*heightMm},world};
    },96,8,unit);
  }
  if(piece.name==='Back opening binding' && slit){
    const h=slit(1).y-slit(0).y;
    const backDepth=seam('Back sleeve cap 1','a')(0).y-slit(0).y;
    return mesh(piece,(u,v)=>{
      const width=h*fold(u)/backDepth;
      const world=back(0,width/2).world;
      world.x=(world.x+fold(v)*heightMm/2)*(u<.5?1:-1);
      world.z+=Math.max(0,2*v-1);
      return {flat:rectangle(u,v),world};
    },36,6,unit);
  }
}
