import type {Design,Endpoint} from '../local/developable/design';
import {buildForm} from '../local/developable/forms';
import {distance,sampleGeometry,type Point} from '../local/developable/geometry';
import {hasCrossingBoundary} from '../local/offsetBoundaries';

export type CordLeg={panel:string;copy:number;edge:string;reverse:boolean;mm:number};
export type CordPath={mm:number;legs:CordLeg[]};
type Rail=Omit<CordLeg,'reverse'>&{
  start:number;end:number;eligible:boolean;finish?:boolean;claimed?:boolean;
};
type Stop={rail:Rail;reverse:boolean};
const epsilon=1e-6;

// In the local frame of the bound run, reserve the first 22 mm of
// cloth. The side seams can taper into this band. Intersect each at
// the working depth and keep at least 22 mm between the two mitres.
// Clip whole segments, since a cutout can cross the strip between samples.
function clearBand(points:Point[],start:number,end:number,sign:number,mm:number){
  const depth=22,n=points.length,a=points[start],b=points[end%n];
  if(mm<50-epsilon||Math.abs(mm-distance(a,b))>epsilon)return false;
  const u=(b.x-a.x)/mm,v=(b.y-a.y)/mm;
  const local=points.map(p=>({
    x:u*(p.x-a.x)+v*(p.y-a.y),y:sign*(u*(p.y-a.y)-v*(p.x-a.x)),
  }));
  const before=local[(start+n-1)%n],after=local[(end+1)%n];
  const l=before.y>epsilon?Math.max(0,before.x/before.y):0;
  const r=after.y>epsilon?Math.max(0,(mm-after.x)/after.y):0;
  if(Math.max(l,r)>1+epsilon||mm-(l+r)*depth<depth-epsilon)return false;
  for(let i=0;i<n;i++){
    const p=local[i],q=local[(i+1)%n];
    if(i>=start&&i<end)continue;
    let lo=0,hi=1;
    for(const [f,g] of [[p.y,q.y],[depth-p.y,depth-q.y],
      [p.x-l*p.y,q.x-l*q.y],[mm-p.x-r*p.y,mm-q.x-r*q.y]]){
      if(Math.max(f,g)<=epsilon){hi=-1;break;}
      if(f<=epsilon)lo=Math.max(lo,(epsilon-f)/(g-f));
      if(g<=epsilon)hi=Math.min(hi,(epsilon-f)/(g-f));
    }
    if(lo<hi)return false;
  }
  return true;
}

/** Identify complete, unbranched, plain bound circuits on one orientable
 * assembly. Coordinates alone never connect corners across two cuts. */
export function cordPaths(design:Design):CordPath[]{
  try{return solve(design);}
  catch{return [];} // malformed or degenerate input cannot acquire a casing
}

function solve(d:Design):CordPath[]{
  if(d.version!==1||!d.finishes.length||d.fill||d.features?.length||d.motion?.length||d.lofts?.length||
    d.insertFrame||d.patchPocket||d.fit||d.bomber||d.freeform||d.ornaments?.length||d.embroidery?.length||
    d.drafting?.separate.length||d.drafting?.states?.length||d.drafting?.shaping?.length||
    d.panels.length>64||d.joins.length>180||d.finishes.length>200)return [];

  const ids=new Set<string>(),parts=new Map<string,Rail[]>(),parents:number[]=[];
  const key=(r:{panel:string;copy:number})=>r.panel+':'+r.copy;
  const root=(i:number)=>{
    while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
    return i;
  };
  const merge=(a:number,b:number)=>{parents[root(a)]=root(b);};

  for(const p of d.panels){
    if(ids.has(p.id)||!Number.isInteger(p.quantity)||p.quantity<1||p.quantity>16||
      p.mirror&&p.quantity%2||!['Main','Contrast'].includes(p.material)||
      (p.form.kind!=='outline'&&p.form.kind!=='panel'))return [];
    ids.add(p.id);
    const {geometry}=buildForm(p.form);
    const {points,ranges}=sampleGeometry(geometry);
    const area=points.reduce((s,a,i)=>{
      const b=points[(i+1)%points.length];
      return s+a.x*b.y-a.y*b.x;
    },0);
    if(!Number.isFinite(area)||Math.abs(area)<20||hasCrossingBoundary(points))return [];
    const edges=geometry.edges.map(edge=>{
      const {start,end}=ranges.get(edge.id)!;
      let mm=0;
      for(let i=start;i<end;i++)mm+=distance(points[i],points[(i+1)%points.length]);
      if(!Number.isFinite(mm)||mm<=epsilon)throw Error('Degenerate edge');
      return {edge:edge.id,mm,eligible:edge.kind==='line'&&clearBand(points,start,end,Math.sign(area),mm)};
    });
    for(let copy=0;copy<p.quantity;copy++){
      const corners=edges.map(()=>parents.push(parents.length)-1);
      const rails=edges.map((e,i)=>({...e,panel:p.id,copy,start:corners[i],end:corners[(i+1)%edges.length]}));
      parts.set(key(rails[0]),rails);
      if(parts.size>96)return [];
    }
  }
  const span=(e:Endpoint)=>{
    if(e.walk||e.window)throw Error('Partial interval');
    const part=parts.get(key(e))!;
    const first=part.findIndex(r=>r.edge===e.edge),last=part.findIndex(r=>r.edge===(e.through??e.edge));
    if(first<0||last<first)throw Error('Missing edge');
    return part.slice(first,last+1);
  };
  const claim=(e:Endpoint)=>{
    const rows=span(e);
    for(const r of rows){
      if(r.claimed)throw Error('Repeated edge');
      r.claimed=true;
    }
    return {start:rows[0].start,end:rows.at(-1)!.end,rows,mm:rows.reduce((s,r)=>s+r.mm,0)};
  };
  // Same-direction sewing reverses one face relative to its mate.
  // Inconsistent orientation around a cycle would give a twisted band.
  const links=new Map<string,{mate:string;sign:number}[]>();
  for(const j of d.joins){
    if(j.mode!=='match'||j.overlay||j.turningGapMm!==undefined||j.zipperMm!==undefined||j.zipperStyle||
      j.intervals?.length||(j.ratio??1)!==1||!['same','opposite'].includes(j.orientation))return [];
    const a=claim(j.a),b=claim(j.b),same=j.orientation==='same',tolerance=j.toleranceMm??1.5;
    if(!(tolerance>0&&tolerance<=1.5)||Math.abs(a.mm-b.mm)>tolerance+epsilon)return [];
    merge(a.start,same?b.start:b.end);
    merge(a.end,same?b.end:b.start);
    for(const [id,mate] of [[key(j.a),key(j.b)],[key(j.b),key(j.a)]]){
      const list=links.get(id)??[];
      list.push({mate,sign:same?-1:1});links.set(id,list);
    }
  }
  const order=[...parts.keys()];
  if(!order.length)return [];
  const side=new Map([[order[0],1]]);
  for(const [id,sign] of side)for(const link of links.get(id)??[]){
    const next=sign*link.sign;
    if(side.has(link.mate)&&side.get(link.mate)!==next)return [];
    side.set(link.mate,next);
  }
  if(side.size!==parts.size)return [];
  for(const f of d.finishes)for(const r of claim(f.edge).rows){
    r.finish=true;
    if(f.treatment!=='bind'||(f.allowanceMm??0)!==0)r.eligible=false;
  }
  for(const mark of d.drafting?.notches??[])for(const r of span(mark))r.eligible=false;

  const free=new Set<Rail>(),corners=new Map<number,Stop[]>();
  for(const rails of parts.values())for(const rail of rails){
    if(!rail.claimed)return [];
    if(!rail.finish)continue;
    free.add(rail);
    for(const reverse of [false,true]){
      const id=root(reverse?rail.end:rail.start),list=corners.get(id)??[];
      list.push({rail,reverse});corners.set(id,list);
    }
  }
  if([...corners.values()].some(c=>c.length!==2))return [];
  const result:CordPath[]=[];
  for(const first of free){
    const legs:CordLeg[]=[];
    let stop:Stop={rail:first,reverse:false},mm=0,eligible=true;
    for(;;){
      const {rail,reverse}:Stop=stop;
      if(!free.delete(rail))return [];
      eligible&&=rail.eligible;
      mm+=rail.mm;
      legs.push({panel:rail.panel,copy:rail.copy,edge:rail.edge,reverse,mm:rail.mm});
      const exits=corners.get(root(reverse?rail.start:rail.end))!;
      stop=exits.find(x=>x.rail!==rail||x.reverse===reverse)!;
      if(stop.rail===first){
        if(stop.reverse)return [];
        break;
      }
    }
    if(eligible)result.push({mm,legs});
  }
  return result;
}
