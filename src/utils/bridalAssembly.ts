import {Vector3} from 'three';
import type {UniversalPatternBundle} from '../types/pattern';
import type {Row,V3} from '../local/developable/panelStrip';

type Pose=(raw:Vector3,u:number,row:number)=>Vector3;
type Gore={id:string;rows:Row[]};
const cache=new WeakMap<UniversalPatternBundle,Map<string,Pose>>();
const equal=(a:V3,b:V3)=>a.every((n,i)=>Math.abs(n-b[i])<.0001);

/** A garment can bend across the hem. Divide a smooth horizontal hoop by the
 * actual developed width of each gore. Every resulting seam meets its neighbour
 * and each arc still walks its flat sewing dimension. */
function smoothRing(gores:Gore[],row:number){
  const ring=gores.map((g,i)=>{
    const edge=g.rows[row],next=gores[(i+1)%gores.length].rows[row];
    const forward=next.some(p=>equal(p,edge[1]));
    return {start:new Vector3(...edge[forward?0:1]),end:new Vector3(...edge[forward?1:0]),forward};
  });
  if(!ring.every((edge,i)=>edge.end.distanceTo(ring[(i+1)%ring.length].start)<.001))return;
  const length=ring.map(e=>e.start.distanceTo(e.end));
  const cut=length.reduce((s,l)=>s+l,0);
  const rx=Math.max(...ring.map(e=>Math.abs(e.start.x))),rz=Math.max(...ring.map(e=>Math.abs(e.start.z)));
  if(rx<=0||rz<=0)return;
  const steps=1024,tau=2*Math.PI;
  const xs:number[]=[],zs:number[]=[],walk=[0];
  for(let k=0;k<=steps;k++){
    const angle=tau*k/steps;
    xs.push(rx*Math.sin(angle));zs.push(rz*Math.cos(angle));
    if(k)walk.push(walk[k-1]+Math.hypot(xs[k]-xs[k-1],zs[k]-zs[k-1]));
  }
  const radiusScale=cut/walk[steps];
  let elapsed=0;
  return ring.map((edge,i)=>{
    const start=elapsed;elapsed+=length[i];
    return (u:number)=>{
      const fraction=edge.forward?u:1-u;
      const s=(start+length[i]*fraction)/radiusScale;
      let low=0,high=steps;
      while(high-low>1){const mid=(low+high)>>1;if(walk[mid]>s)high=mid;else low=mid;}
      const t=(s-walk[low])/(walk[high]-walk[low]);
      const chord=edge.start.clone().lerp(edge.end,fraction);
      return new Vector3((xs[low]+t*(xs[high]-xs[low]))*radiusScale-chord.x,0,
        (zs[low]+t*(zs[high]-zs[low]))*radiusScale-chord.z);
    };
  });
}

export function bridalHemPose(pattern:UniversalPatternBundle,piece:string):Pose|undefined{
  const cached=cache.get(pattern);
  if(cached)return cached.get(piece);
  const out=new Map<string,Pose>();
  const spec=pattern.draftSpec,plan=spec?.cloudDesign?.proposal.shape;
  if(plan?.kind==='garment'&&plan.style==='bridal-slip'){
    const gores:Gore[]=[];
    for(const p of spec?.componentDesign?.panels??[]){
      if(/^gore\d+$/.test(p.id)&&p.form.kind==='developed-strip'&&p.form.rows.length>=4)
        gores.push({id:p.id,rows:p.form.rows});
    }
    const rings=[0,1,2].map(row=>smoothRing(gores,row));
    for(const [i,panel] of gores.entries())out.set(panel.id,(raw,u,level)=>{
      const a=Math.floor(level),t=level-a;
      const result=raw.clone();
      if(rings[a]) result.addScaledVector(rings[a]![i](u),1-t);
      if(rings[a+1]&&t)result.addScaledVector(rings[a+1]![i](u),t);
      return result;
    });
  }
  cache.set(pattern,out);
  return out.get(piece);
}
