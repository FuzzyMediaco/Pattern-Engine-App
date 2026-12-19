import * as THREE from 'three';
import type {PatternPiece,Point2D,UniversalPatternBundle as Pattern} from '../types/pattern';
import {vestBlock} from '../local/developable/waistcoat';
import {sampleGeometry} from '../local/developable/geometry';
import {mappedCloth} from './blazerAssembly';
import {isRelaxedPose,type GarmentPoseInput} from './garmentPose';

const clamp=(t:number)=>Math.min(1,Math.max(0,t));
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t));

/** Fit the stitched shell to horizontal body sections. Both sides use the
 * same side seam and shoulder line. Convert each cut from its own grain frame
 * into the matching shell coordinates before folding darts and pocket layers. */
function surface(pattern:Pattern,piece:PatternPiece,pose:GarmentPoseInput){
  const spec=pattern.draftSpec, graph=pattern.constructionGraph?.sizes[0];
  const key=piece.pieceKey;
  if(spec?.constructionId!=='waistcoat'||!pattern.validation.passed||
     !graph?.joins.some(j=>j.a.piece===key||j.b.piece===key))return;
  const b=vestBlock(spec),{neck,shoulder,underarm,waistY,chest,dartX,dart}=b;
  const back=key==='vestBack'||key==='vestBackLining';
  const inner=key==='vestLining'||key==='vestBackLining';
  const relaxed=isRelaxedPose(pose);
  const {points,ranges}=sampleGeometry(b.front);
  const side=points.slice(ranges.get('sideWaist')!.start,ranges.get('sideHem')!.end+1);
  const sideAt=(y:number)=>{
    const i=side.findIndex(p=>p.y>=y);
    if(i<0)return b.hem.x;
    if(!i)return chest;
    const a=side[i-1],z=side[i];
    return a.x+(z.x-a.x)*(y-a.y)/(z.y-a.y);
  };
  const mount=graph.joins.find(j=>j.id==='Left welt face')?.b;
  const pocket=mount?.kind==='line'?mount.points[0]:undefined;
  if((key==='vestWelt'||key==='vestBag')&&!pocket)return;
  return ({x,y}:Point2D)=>{
    let layer=inner?-3:key==='vestFacing'?-1.8:key==='vestSupport'?-1:0;
    if(key==='vestLining'){x+=Math.min(37,b.tip.x);y+=b.split.y}
    else if(key==='vestBackLining'){x=Math.max(0,x-12)}
    else if(key==='vestBag'||key==='vestWelt'){
      x+=pocket!.x-b.overlap;
      if(key==='vestWelt'){y=pocket!.y-Math.min(y,2*b.welt-y);layer=3}
      else {y=pocket!.y-b.welt+Math.min(y,piece.heightMm-y+b.welt);layer=-2}
    }else if(!back)x-=b.overlap;
    // Close each matched pair of dart legs before reading the cross-section.
    const intake=dart*(1-clamp(Math.abs(y-waistY)/(y<waistY?Math.min(138,(waistY-underarm)*.79):55)));
    x-=Math.min(intake,Math.max(0,x-dartX+intake/2));
    const arc=sideAt(y)-intake, angle=Math.PI*.5*x/arc;
    const ratio=relaxed?.75:.53;
    const rx=4*arc/(Math.PI*(3*(1+ratio)-Math.sqrt((3+ratio)*(1+3*ratio))));
    const shoulderY=clamp((x-neck.x)/(shoulder.x-neck.x))*shoulder.y;
    const blend=smooth((y-shoulderY)/(underarm-shoulderY));
    const nearNeck=1-smooth((x-neck.x+26)/26);
    const relief=relaxed?1.5*blend*Math.sin(angle*4)*Math.sin(y/53):0;
    const h=x+(Math.sin(angle)*(rx+layer+relief)-x)*blend;
    const depth=(rx*ratio+layer+relief)*Math.sqrt(blend)+nearNeck*(1-blend)*neck.x*.68;
    return new THREE.Vector3(h,b.tip.y-y+layer*(1-blend),(back?-1:1)*Math.cos(angle)*depth);
  };
}

export function waistcoatAssembly(pattern:Pattern,piece:PatternPiece,unit:number,pose:GarmentPoseInput='relaxed'){
  const position=surface(pattern,piece,pose);
  if(!position)return;
  const instances=Array.from({length:piece.cutQty},(_,i)=>({
    position:new THREE.Vector3(0,0,piece.pieceKey==='vestFront'&&!i?1.5*unit:0),
    rotation:new THREE.Euler(),mirrorX:i%2===1,
    explode:new THREE.Vector3(i?-.18:.18,0,piece.pieceKey.includes('Back')?-.18:.18),
  }));
  return {...mappedCloth(piece,position,unit,pose),instances,scale:new THREE.Vector3(1,1,1)};
}

export function waistcoatStitches(pattern:Pattern,piece:PatternPiece,unit:number,pose:GarmentPoseInput='relaxed'){
  if(piece.pieceKey!=='vestFront')return [];
  const position=surface(pattern,piece,pose);
  if(!position)return [];
  return pattern.constructionGraph!.sizes[0].joins.flatMap(j=>{
    if(!j.id.startsWith('Left buttonhole ')||j.a.kind!=='line')return [];
    const [a,b]=j.a.points;
    const button=new THREE.BufferGeometry().setFromPoints(Array.from({length:120},(_,i)=>{
      const angle=i*Math.PI/7,r=7*i/119;
      const p=position({x:(a.x+b.x)/2+r*Math.cos(angle),y:a.y+r*Math.sin(angle)});
      p.z+=5;
      return p.multiplyScalar(unit);
    }));
    button.userData.threadColor='#51443b';
    return [button];
  });
}
