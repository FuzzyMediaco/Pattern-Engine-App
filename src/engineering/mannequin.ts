import type { UniversalPatternBundle } from '../types/pattern';

export type WearerPose = 'standing' | 'seated' | 'reaching';
export type LowerBody = {
  waist: number; hip: number; hipDrop: number;
  source: 'measured' | 'sample';
  ease: { waist: number; hip: number };
};
export function bodyLandmarks(pattern: UniversalPatternBundle): LowerBody | undefined {
  const spec = pattern.draftSpec;
  if (!spec) return;
  const fit = spec.componentDesign?.fit;
  if (fit) return {
    waist: fit.bodyWaist, hip: fit.bodyHip, hipDrop: fit.hipDrop,
    source: fit.confirmed ? 'measured' : 'sample',
    ease: {waist: fit.waistEase, hip: fit.hipEase},
  };
  const m = spec.measurements, options = spec.options;
  if (!m || ![m.waist, m.hip, m.waistToHip].every(n => Number.isFinite(n) && n > 0)) return;
  return {
    waist: m.waist, hip: m.hip, hipDrop: m.waistToHip,
    source: options?.confirmed === true || ['waist','hip','waistToHip'].every(key=>String(options?.confirmedFields??'').split(',').includes(key)) ? 'measured' : 'sample',
    ease: { waist: Number(options?.waistEaseMm ?? 0), hip: Number(options?.hipEaseMm ?? 0) },
  };
}

// Ramanujan II: keep the specified perimeter as the estimated depth changes.
export function ellipseRadii(circumference: number, ratio: number) {
  const h = ((1 - ratio) / (1 + ratio)) ** 2;
  const rx = circumference / (Math.PI * (1 + ratio) * (1 + 3*h / (10 + Math.sqrt(4 - 3*h))));
  return {rx, rz: rx * ratio};
}

const clamp = (x:number) => Math.max(0, Math.min(x, 1));
export function bodySection(body: LowerBody, drop: number, pose: WearerPose = 'standing') {
  const t = clamp(drop / body.hipDrop);
  // The sagittal depth, seat shape and joint ranges are estimates. Only
  // the measured waist and hip stations determine the standing girths.
  const rise = t*t * (3 - 2*t);
  const girth = body.waist + (body.hip - body.waist) * rise;
  const spread = pose === 'seated' ? 1 + .055 * rise : pose === 'reaching' ? 1 + .016 * (1 - rise) : 1;
  const section = ellipseRadii(girth * spread, .775 - .075 * rise);
  return { ...section, z: -body.hip * .015 * rise, girth: girth * spread };
}

// Collision proxy in mm. Waist is y=0, down is -Y, front is +Z. Blend
// the pelvis into two articulated thigh capsules, then hinge the shins.
export function bodyContact(body: LowerBody, pose: WearerPose = 'standing') {
  const {hipDrop,hip} = body, seat = bodySection(body,hipDrop,pose);
  const ankle = hipDrop + hip*.72;
  const segments=legJoints(body,pose).flatMap(([a,b,c])=>[[a,b],[b,c]] as const);
  return (xyz: Float64Array, i: number, margin: number, correct: boolean) => {
    const y = -xyz[i+1];
    if (y < -2 || y > ankle + margin) return 0;
    let penetration = 0;
    if (y < hipDrop + .135*hip) {
      const {rx,rz,z} = y > hipDrop ? seat : bodySection(body,y,pose);
      const blend = Math.sqrt(1 - clamp((y-hipDrop)/(.135*hip))**2);
      const dx = xyz[i], dz = xyz[i+2]-z;
      const q = Math.hypot(dx/(rx*blend+margin), dz/(rz*blend+margin));
      if(q < 1) {
        penetration = (1 - q)*Math.min(rx,rz)*blend;
        if(correct) {
          xyz[i] = q ? dx/q : rx*blend+margin;
          xyz[i+2] = z+(q ? dz/q : 0);
        }
      }
    }
    if(y >= hipDrop - .08*hip) for (const [a,b] of segments) {
      const dy = b.y-a.y,dz = b.z-a.z;
      const t = clamp(((y-a.y)*dy + (xyz[i+2]-a.z)*dz)/(dy*dy+dz*dz));
      const x = xyz[i]-a.x, h = y-a.y-t*dy, z = xyz[i+2]-a.z-t*dz;
      const distance = Math.sqrt(x*x + h*h + z*z);
      const offset = a.r + t*(b.r-a.r) + margin - distance;
      if(offset<=0)continue;
      penetration = Math.max(penetration,offset);
      if(correct) {
        const f = offset/(distance||1);
        xyz[i] += distance ? x*f : offset;
        xyz[i+1] -= h*f;
        xyz[i+2] += z*f;
      }
    }
    return penetration;
  };
}

export function fitStudy(body: LowerBody, waistMm: number, hipMm: number) {
  return (['standing','seated','reaching'] as const).map(pose => ({
    pose, source: pose === 'standing' ? body.source : 'estimated',
    waistClearanceMm: waistMm - bodySection(body,0,pose).girth,
    hipClearanceMm: hipMm - bodySection(body,body.hipDrop,pose).girth,
    waistEaseTargetMm: body.ease.waist, hipEaseTargetMm: body.ease.hip,
  }));
}

export function legJoints(body:LowerBody,pose:WearerPose){
  const {hipDrop,hip}=body,seat=bodySection(body,hipDrop,pose);
  return ([-1,1] as const).map(sign=>{
    const x=seat.rx*.46*sign;
    const y=hipDrop+hip*(pose==='seated'?.075:.39),z=pose==='seated'?hip*.39:0;
    return [
      {x,y:hipDrop,z:seat.z,r:seat.rx*.53},
      {x,y,z,r:seat.rx*.345},
      {x,y:y+hip*.33,z,r:seat.rx*.235},
    ] as const;
  });
}

/** Pose a shared particle once. A seated knee carries the lower skirt
 * forward. Reaching tilts the waistband about the pelvis. The same contact
 * surface and joint centres drive the inspection form and the cloth. */
export function posture(source:Float32Array,body:LowerBody,pose:WearerPose) {
  if(pose==='standing')return source;
  const position=Float64Array.from(source),contact=bodyContact(body,pose);
  const [hip,knee]=legJoints(body,pose)[0];
  const length=body.hip*.39;
  const smooth=(s:number)=>clamp(s)**2*(3-2*clamp(s));
  for(let k=0;k<position.length;k+=3){
    const drop=-position[k+1],z=position[k+2]-hip.z;
    if(pose==='seated'){
      const d=Math.max(0,drop-hip.y);
      const extent=clamp(d/length);
      const angle=1.13*smooth(d/(length*.37))*(1-smooth((d-length*.78)/(length*.4)));
      position[k+1]=-Math.min(drop,hip.y)-(knee.y-hip.y)*extent-Math.max(0,d-length)+z*Math.sin(angle);
      position[k+2]=hip.z+(knee.z-hip.z)*extent+z*Math.cos(angle);
    }else {
      const angle=.21*(1-smooth(drop/hip.y)),dy=hip.y-drop;
      position[k+1]=-hip.y+dy*Math.cos(angle)-z*Math.sin(angle);
      position[k+2]=hip.z+dy*Math.sin(angle)+z*Math.cos(angle);
    }
    // Resolve the overlap of thigh and seat proxies together. Account for
    // the chord between neighbouring particles on the rounded seat.
    for(let pass=0;pass<6&&contact(position,k,3,true)>.01;pass++){}
  }
  return Float32Array.from(position);
}
