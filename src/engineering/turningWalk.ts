import {distance,pt,type Point} from '../local/developable/geometry';
import {tangent,type Curve} from './curves';

export type TurningSpan = {
  edge: string; mm: number; straight: boolean; curves: Curve[]; points: Point[];
};
export type TurningPair = { a: TurningSpan[]; b: TurningSpan[] };

export function continuous(left: TurningSpan, right: TurningSpan) {
  const end=left.curves.at(-1),start=right.curves[0];
  if (!end || !start || distance(end.edge.to,start.start)>1e-5) return false;
  const a=tangent(end,1),b=tangent(start,0);
  const lengths=Math.hypot(a.x,a.y)*Math.hypot(b.x,b.y);
  // Require continuous heading, not just coincidence or parallel tangents
  // which might point back along the preceding edge.
  return lengths>1e-9 && (a.x*b.x+a.y*b.y)/lengths>=1-1e-9;
}

export function drawingLength(parts: TurningSpan[]) {
  return parts.reduce((sum,p)=>sum+p.points.slice(1).reduce((s,q,i)=>s+distance(p.points[i],q),0),0);
}

/** A differently subdivided mate may still walk to exactly the same
 * stations. No join may silently step across an unmatched corner. */
export function pairSubdivisions<T extends TurningSpan>(
  first:T[], second:T[], opposite:boolean, tolerance:number,
) {
  const mate=opposite?[...second].reverse():second;
  const pairs:{a:T[];b:T[]}[]=[];
  let i=0,j=0;
  while (i<first.length && j<mate.length) {
    const a=[first[i++]],b=[mate[j++]];
    let x=a[0].mm,y=b[0].mm;
    while (Math.abs(x-y)>1e-6 && (i<first.length || j<mate.length)) {
      if (x<y) {
        if (!first[i] || !continuous(a.at(-1)!,first[i])) break;
        x+=first[i].mm;
        a.push(first[i++]);
      } else {
        if (!mate[j] || !(opposite?continuous(mate[j],b.at(-1)!):continuous(b.at(-1)!,mate[j]))) break;
        y+=mate[j].mm;
        b.push(mate[j++]);
      }
    }
    if (Math.abs(x-y)>tolerance+1e-6) return;
    pairs.push({a,b:opposite?b.reverse():b});
  }
  if (i===first.length && j===mate.length) return pairs;
}

/** Rebuild both runs in native cut order. Reversing an entire mate run
 * would invert the endpoints of any grouped subcurve already inside it. */
export function segmentRun<T extends TurningSpan>(pairs:{a:T[];b:T[]}[],from:number,to:number,opposite:boolean) {
  const run=pairs.slice(from,to+1);
  return {a:run.flatMap(p=>p.a),b:(opposite?[...run].reverse():run).flatMap(p=>p.b)};
}

// Inspect the very same sampled walk used by graphBuilder's fractional
// rim references. The opening and its anchors must not curl back on the
// cloth. Also check the straight clear span against the bundle diameter.
export function clearWindow(parts:TurningSpan[],size:number,reserve:number,diameter:number,center=.5) {
  if (parts.some((p,i)=>i>0&&!continuous(parts[i-1],p))) return false;
  const length=drawingLength(parts),lo=length*center-size/2,hi=lo+size;
  if (lo<reserve-1e-6 || length-hi<reserve-1e-6) return false;
  let first:Point|undefined,last:Point|undefined;
  let angle:number|undefined,turn=0,position=0,previous=0;
  for (const p of parts) for (let i=1;i<p.points.length;i++) {
    const a=p.points[i-1],b=p.points[i],run=distance(a,b),start=position;
    position+=run;
    if (position<=lo-reserve+1e-8 || start>=hi+reserve-1e-8) continue;
    if (run<1e-8) return false;
    const current=Math.atan2(b.y-a.y,b.x-a.x);
    if (angle!==undefined) {
      const change=Math.abs(Math.atan2(Math.sin(current-angle),Math.cos(current-angle)));
      turn+=change;
      // Grouped polylines can contain a real corner even when presented
      // under one name. Bound both local kinks and the accumulated bend.
      const radius=(previous+run)/(4*Math.sin(change/2));
      if (change>Math.PI/12 || turn>2*Math.PI/3 || radius<diameter/2-1e-6) return false;
    }
    previous=run;
    angle=current;
    const at=(mm:number)=>pt(a.x+(b.x-a.x)*(mm-start)/run,a.y+(b.y-a.y)*(mm-start)/run);
    if (start<=lo && position>=lo) first=at(lo);
    if (start<=hi && position>=hi) last=at(hi);
  }
  return !!first && !!last && distance(first,last)>=diameter-1e-6;
}
