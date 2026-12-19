import {distance,pt,type Point,type Edge} from '../local/developable/geometry';
import {station,trim,curveLength,type Curve} from './curves';

// Insert a smooth concavity anywhere along a walked curve. Both untouched
// sections retain their native Beziers or arcs. Exact centre displacement
// is measured along the inward normal, not an axis of the bounding box.
// The new junction tangents agree on both sides of all three stations.
export function relief(c:Curve,at:number,span:number,depth:number):Edge[]{
 const length=curveLength(c),a=at-span/2,b=at+span/2;
 if(![at,span,depth].every(Number.isFinite)||a<2||b>length-2||span<12||depth<1||depth>span*.65)
   throw Error('Leave at least 2 mm on both sides of the scoop. Use a span of 12 mm or more and a depth of 1 mm to 65% of the span.');
 const first=trim([c],0,a)[0],last=trim([c],b,length)[0];
 const lo=station([c],a),mid=station([c],at),hi=station([c],b);
 const valley=pt(mid.x-depth*Math.sin(mid.radians),mid.y+depth*Math.cos(mid.radians));
 const lead=(p:Point,r:number,mm:number)=>pt(p.x+mm*Math.cos(r),p.y+mm*Math.sin(r));
 // Reject reversal on an already tight curve instead of fabricating a loop.
 const forward=(u:Point,v:Point,t:number)=>(v.x-u.x)*Math.cos(t)+(v.y-u.y)*Math.sin(t);
 if(Math.min(forward(lo,valley,mid.radians),forward(valley,hi,mid.radians))<span*.08)
   throw Error('Move the scoop onto a smoother run of cloth.');
 const handle=Math.min(span/6,distance(lo,valley)/2,distance(hi,valley)/2);
 const id=c.edge.id;
 return [
  {...first.edge,id:id+'_in'},
  {kind:'cubic',id:id+'_down',control1:lead(lo,lo.radians,handle),control2:lead(valley,mid.radians,-handle),to:valley},
  {kind:'cubic',id:id+'_up',control1:lead(valley,mid.radians,handle),control2:lead(hi,hi.radians,-handle),to:last.start},
  {...last.edge,id:id+'_out'},
 ];
}
