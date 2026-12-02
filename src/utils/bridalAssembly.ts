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
export function curvedClothRing(gores:Gore[],row:number,fullness=0){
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
    // Fullness is allowed mainly at the sides and back of a blouson. Keep
    // the center-front zipper smooth and use one continuous field on all cuts.
    const side=Math.sin(angle)**2;
    const relief=1+fullness*side*Math.cos(8*angle+.30*Math.sin(angle));
    xs.push(rx*Math.sin(angle)*relief);zs.push(rz*Math.cos(angle)*relief);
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
    const rings=[0,1,2].map(row=>curvedClothRing(gores,row));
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

const drapes=new WeakMap<UniversalPatternBundle,Map<string,Pose>>();

/** Fit the sweeping skirt into a narrower, fluted hem. Every gore occupies its
 * actual stitch length along the new 3D hem. The vertical drop is solved from
 * the cut rail between the hem and the supported upper skirt, so a deep fold
 * can hang lower without lengthening the pattern. */
export function relaxedBridal(pattern:UniversalPatternBundle,piece:string):Pose|undefined {
  const cached=drapes.get(pattern);if(cached)return cached.get(piece);
  const result=new Map<string,Pose>();drapes.set(pattern,result);
  const design=pattern.draftSpec?.componentDesign,plan=pattern.draftSpec?.cloudDesign?.proposal.shape;
  if(!design || plan?.kind!=='garment' || plan.style!=='bridal-slip')return;
  const gores=design.panels.flatMap(p=>/^gore\d+$/.test(p.id)&&p.form.kind==='developed-strip'?[{id:p.id,rows:p.form.rows}]:[]);
  if(gores.length<4)return;
  const bands=gores.map((g,i)=>{
    const hem=g.rows[0],upper=g.rows[1],forward=gores[(i+1)%gores.length].rows[0].some(p=>equal(p,hem[1]));
    const a=new Vector3(...hem[0]),b=new Vector3(...hem[1]),c=new Vector3(...upper[0]),d=new Vector3(...upper[1]);
    return {a,b,c,d,forward,size:a.distanceTo(b),smooth:bridalHemPose(pattern,g.id)!};
  });
  const cuts=[0];for(const g of bands)cuts.push(cuts.at(-1)!+g.size);
  const total=cuts.at(-1)!, upperGirth=bands.reduce((v,g)=>v+g.c.distanceTo(g.d),0);
  const surplus=total-upperGirth;if(surplus<30)return;
  const soft=/satin|silk|chiffon|viscose|rayon|crepe|drape/i.test(pattern.draftSpec?.fabricType??'');
  const ratio=(upperGirth+surplus*(soft?.48:.67))/total;
  const rx=Math.max(...bands.flatMap(g=>[Math.abs(g.a.x),Math.abs(g.b.x)]))*ratio;
  const rz=Math.max(...bands.flatMap(g=>[Math.abs(g.a.z),Math.abs(g.b.z)]))*ratio;
  const waves=Math.max(4,Math.min(10,Math.round(total/(soft?257:330))));
  const n=768,tau=2*Math.PI;
  function interval(a:number[],v:number){let i=0,j=a.length-1;while(j-i>1){const k=(i+j)>>1;if(v<a[k])j=k;else i=k;}return i;}
  const ring=(amplitude:number)=>{
    const points=Array.from({length:n+1},(_,i)=>{
      const angle=i*tau/n;
      const fold=Math.cos(waves*angle+.38*Math.sin(2*angle));
      return new Vector3((rx+amplitude*fold)*Math.sin(angle),0,(rz+amplitude*fold)*Math.cos(angle));
    });
    let walk=Array.from({length:n+1},(_,i)=>i/n*total);
    for(let pass=0;pass<3;pass++){
      const circumference=walk[n];
      for(let i=0;i<=n;i++){
        const s=walk[i]/circumference*total,j=interval(cuts,s),g=bands[j];
        const f=(s-cuts[j])/g.size,u=g.forward?f:1-f;
        const hem=g.a.clone().lerp(g.b,u),knee=g.c.clone().lerp(g.d,u),support=g.smooth(knee,u,1);
        const length=hem.distanceTo(knee),p=points[i];
        p.y=support.y-Math.sqrt(Math.max(0,length*length-(p.x-support.x)**2-(p.z-support.z)**2));
      }
      walk=[0];for(let i=1;i<=n;i++)walk.push(walk[i-1]+points[i].distanceTo(points[i-1]));
    }
    return {points,walk};
  };
  let low=0,high=Math.min(rx,rz)*.58;
  if(ring(low).walk[n]>=total || ring(high).walk[n]<=total)return;
  for(let k=0;k<18;k++){
    const mid=(low+high)/2;if(ring(mid).walk[n]<total)low=mid;else high=mid;
  }
  const curve=ring((low+high)/2);
  gores.forEach((p,i)=>{
    const g=bands[i];result.set(p.id,(raw,u,row)=>{
      const rest=g.smooth(raw,u,row);
      if(row>=1)return rest;
      const s=(cuts[i]+g.size*(g.forward?u:1-u))*curve.walk[n]/total;
      const k=interval(curve.walk,s),f=(s-curve.walk[k])/(curve.walk[k+1]-curve.walk[k]);
      const target=curve.points[k].clone().lerp(curve.points[k+1],f);
      const old=g.smooth(g.a.clone().lerp(g.b,u),u,0);
      return rest.addScaledVector(target.sub(old),1-row);
    });
  });
  return result.get(piece);
}
