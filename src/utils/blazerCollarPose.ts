import {Vector3} from 'three';
import {locateRef} from '../local/graphBuilder';
import type {ConstructionJoin,PatternPiece,Point2D} from '../types/pattern';

type Pose = (p:Point2D)=>Vector3;
type Sample = {flat:Point2D; world:Vector3};
const distance=(a:Point2D,b:Point2D)=>Math.hypot(a.x-b.x,a.y-b.y);

/** Interpolate registered collar points along the actual front/back neckline.
 * The entire native piece includes both sides of the wearer. */
function neckAt(track:Sample[],x:number):Sample {
  const i=track.findIndex(item=>item.flat.x>=x);
  if (i<=0) return track[i<0?track.length-1:0];
  const a=track[i-1],b=track[i],t=(x-a.flat.x)/(b.flat.x-a.flat.x);
  return {flat:{x,y:a.flat.y+(b.flat.y-a.flat.y)*t},world:a.world.clone().lerp(b.world,t)};
}

function correctBoundary(wrap:Pose,registered:Sample[],reach:number):Pose {
  // Local displacement from the rolled surface to its stitched gorge, stand
  // and fell seams; stop at the opposite edge rather than translating the panel.
  const shifts=registered.map(s=>({...s,shift:s.world.clone().sub(wrap(s.flat))}));
  return p=>{
    const base=wrap(p),delta=new Vector3();let weights=0,nearest=Infinity;
    for (const s of shifts) {
      const d=distance(p,s.flat);
      if(d<.001) return s.world.clone();
      if(d>=reach) continue;
      nearest=Math.min(nearest,d);
      const weight=(1-d/reach)**2/(d*d);
      delta.addScaledVector(s.shift,weight);weights+=weight;
    }
    return weights ? base.addScaledVector(delta,(1-nearest/reach)/weights) : base;
  };
}

export function fitBlazerCollar(pieces:PatternPiece[],joins:ConstructionJoin[],maps:Map<string,Pose>) {
  const keyed=new Map(pieces.map(p=>[p.pieceKey,p]));
  const piece=(name:string)=>pieces.find(p=>p.name===name);
  const felt=piece('Under Collar'),upper=piece('Collar'),stand=piece('Collar Stand'),canvas=piece('Under Collar canvas');
  if (!felt || !upper || !stand || !canvas) return;
  const register=(self:PatternPiece,matches:ConstructionJoin[])=>matches.flatMap(join=>{
    const own=join.a.piece===self.pieceKey ? join.a : join.b;
    const other=own===join.a ? join.b : join.a;
    const mate=keyed.get(other.piece),surface=mate && maps.get(mate.name);
    if (!mate || !surface) return [];
    return Array.from({length:25},(_,i)=>{
      const t=i/24,p=locateRef(own,self,t).point;
      const q=locateRef(other,mate,join.orientation==='same'?t:1-t).point;
      const world=surface(q);
      if (mate.mirror && other.copy%2) world.x=-world.x;
      return {flat:p,world};
    });
  });
  const neck=register(felt,joins.filter(j=>j.id.startsWith('Felt to shell,'))).sort((a,b)=>a.flat.x-b.flat.x);
  const standNeck=register(stand,joins.filter(j=>j.id.startsWith('Stand to facing and lining,'))).sort((a,b)=>a.flat.x-b.flat.x);
  if (neck.length<2 || standNeck.length<2) return;
  const center=(p:PatternPiece)=>(Math.max(...p.verticesMm.map(v=>v.y))+Math.min(...p.verticesMm.map(v=>v.y)))/2;
  const rollHeight=Math.max(...stand.verticesMm.map(v=>v.y))-Math.min(...stand.verticesMm.map(v=>v.y));
  const rolled=(track:Sample[],inset:number):Pose=>p=>{
    const seam=neckAt(track,p.x), across=p.y-seam.flat.y;
    const out=new Vector3(seam.world.x,0,seam.world.z);
    if(out.lengthSq()<.01)out.set(0,0,-1);
    out.normalize();
    const ridge=Math.min(across,rollHeight),fall=Math.max(0,across-rollHeight);
    // First stand up against the neck; after the roll the wider fall extends
    // out onto the shoulder. Arc length on each side follows the flat width.
    const point=seam.world.clone().addScaledVector(out,inset+.15*ridge+.80*fall);
    point.y+=.9887*ridge-.60*fall;
    return point;
  };
  const feltMap=correctBoundary(rolled(neck,0),register(felt,joins.filter(j=>/^Undercollar to .* lapel gorge$/.test(j.id))),35);
  maps.set(felt.name,feltMap);
  const standMap=correctBoundary(rolled(standNeck,0),register(stand,joins.filter(j=>j.id.includes('stand end to facing gorge'))),25);
  maps.set(stand.name,standMap);
  const fall=joins.find(j=>j.id==='Fell right outer collar to undercollar');
  if(!fall) return;
  const topFall=locateRef(fall.a,upper,.5).point,feltFall=locateRef(fall.b,felt,.5).point;
  // The separate stand removes a strip from the top collar at the neck.
  // Matching bounding boxes would move the upper fall inward by that strip
  // and expose the felt. Register the two fell edges in the cutting plane.
  const shift={x:feltFall.x-topFall.x,y:feltFall.y-topFall.y};
  const upperBase:Pose=p=>{
    const at={x:p.x+shift.x,y:p.y+shift.y},q=feltMap(at);
    const along=feltMap({x:at.x+.4,y:at.y}).sub(q),fall=feltMap({x:at.x,y:at.y+.4}).sub(q);
    const normal=along.cross(fall).normalize();
    // Orient the outer face up the shoulder and away from the neck.
    if(normal.dot(new Vector3(q.x,100,q.z))<0)normal.multiplyScalar(-1);
    return q.addScaledVector(normal,1.8);
  };
  const upperSeams=joins.filter(j=>j.id.startsWith('Stand to upper collar') || j.id.startsWith('Fell ') ||
    j.id.includes('upper collar to facing gorge'));
  maps.set(upper.name,correctBoundary(upperBase,register(upper,upperSeams),32));
  const canvasShift=center(felt)-center(canvas);
  maps.set(canvas.name,p=>{
    const v=feltMap({x:p.x,y:p.y+canvasShift});
    return v.addScaledVector(new Vector3(v.x,0,v.z).normalize(),-.9);
  });
}
