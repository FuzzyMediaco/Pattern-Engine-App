import {cadPoint} from './cadFrame';
import type {CadRegistration} from './cadSchema';
import type {Design,Endpoint} from './design';
import {distance,pt,sampleGeometry,type Geometry,type Point} from './geometry';

function edgeTrace(geometry:Geometry,edge:string) {
  const {points,ranges}=sampleGeometry(geometry);
  const span=ranges.get(edge);
  if(!span)throw Error('That CAD seam has no stitched trace.');
  return [...points.slice(span.start,span.end),points[span.end%points.length]];
}

function walked(points:Point[],fraction:number) {
  const lengths=points.slice(1).map((p,i)=>distance(points[i],p));
  let remaining=lengths.reduce((sum,n)=>sum+n,0)*fraction;
  for(const [i,segment] of lengths.entries()){
    if(remaining<=segment && segment>0){
      const a=points[i],b=points[i+1],t=remaining/segment;
      return pt(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
    }
    remaining-=segment;
  }
  return points.at(-1)!;
}

/** Explicit seam banks must meet in the assembled pose. Generated sides and
 * attached padded branches have shared rails by construction. */
export function checkCadJoin(
  registration:CadRegistration,outlines:Map<string,Geometry>,join:Design['joins'][number],
) {
  function trace(end:Endpoint){
    const face=registration.faces.find(item=>item.piece===end.panel);
    if(face){
      const geometry=outlines.get(end.panel)!;
      const points=edgeTrace(geometry,end.edge);
      const width=Math.max(...sampleGeometry(geometry).points.map(p=>p.x));
      return (f:number)=>{
        const p=walked(points,f);
        return cadPoint(face.frame,face.reflected?pt(width-p.x,p.y):p,face.level);
      };
    }
    const wall=registration.walls.find(item=>item.piece===end.panel);
    if(!wall)throw Error('Seam '+end.panel+' needs an assembled pose.');
    const geometry=outlines.get(wall.profile)!;
    if(end.edge==='seamStart'||end.edge==='seamEnd')return (f:number)=>
      cadPoint(wall.frame,geometry.start,(end.edge==='seamEnd'?1-f:f)*wall.depth);
    const near=end.edge.startsWith('near-');
    const points=edgeTrace(geometry,end.edge.slice(near?5:4));
    return (f:number)=>cadPoint(wall.frame,walked(points,near?1-f:f),near?wall.depth:0);
  }
  const a=trace(join.a),b=trace(join.b);
  const samples=join.mode==='match'?[0,.125,.25,.375,.5,.625,.75,.875,1]:[0,1];
  const gap=Math.max(...samples.map(f=>{
    const p=a(f),q=b(join.orientation==='same'?f:1-f);
    return Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
  }));
  if(gap>2)throw Error('The stitch rails '+join.a.panel+'.'+join.a.edge+' and '+join.b.panel+'.'+join.b.edge+
    ' are '+gap.toFixed(1)+' mm apart in the assembled pose. Align their planes, rotation and seam direction.');
}
