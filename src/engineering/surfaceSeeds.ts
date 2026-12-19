import type {SewnPanel} from './placementClosed';
import type {Point} from '../local/developable/geometry';

type Network={panels:SewnPanel[];count:number;rims:{ids:number[]}[]};

// A straight edge wrapped around a curved end can be developed by
// sweeping each registered edge station perpendicular to the end cap.
// Recover that coordinate system only from the flat cuts and sewn
// particle pairs. No object label, size preset or guessed cap radius.
export function sweptSeed(network:Network){
  const {panels,rims}=network;
  if(rims.length!==1||panels.length<2)return;
  const caps=panels.filter(p=>!p.free.length);
  if(caps.length===1)return sweepFrom(network,caps[0]);
  // A cap may itself have a free span when walls run along only part
  // of its perimeter. Demand an actual shared seam on every side panel
  // and a consistent position for every corner shared by adjacent walls.
  if(!caps.length&&panels.length>=3){
    for(const cap of panels.slice().sort((a,b)=>b.area-a.area)){
      const x=sweepFrom(network,cap);
      if(x)return x;
    }
  }
}
function sweepFrom({panels,count,rims}:Network,end:SewnPanel){
  const points=new Map<number,Point>();
  const x=Array<number>(3*count).fill(NaN);
  const lip=new Set(rims[0].ids);
  for(const [i,k] of end.particles.entries()){
    if(points.has(k)||!end.free.length&&lip.has(k))return;
    const q=end.paper[i];
    points.set(k,q);
    x[3*k]=q.x;x[3*k+1]=0;x[3*k+2]=q.y;
  }
  for(const p of panels){
    if(p===end)continue;
    const ids=p.outline.slice(0,-1).filter(i=>points.has(p.particles[i]));
    if(ids.length<2)return;
    const o=p.paper[ids[0]];
    const sq=(q:Point)=>(q.x-o.x)**2+(q.y-o.y)**2;
    const far=ids.reduce((f,i)=>sq(p.paper[i])>sq(f)?p.paper[i]:f,o);
    const width=Math.sqrt(sq(far));
    if(width<2)return;
    const dx=(far.x-o.x)/width,dy=(far.y-o.y)/width;
    const walk=(q:Point)=>(q.x-o.x)*dx+(q.y-o.y)*dy;
    const height=(q:Point)=>(q.y-o.y)*dx-(q.x-o.x)*dy;
    if(ids.some(i=>Math.abs(height(p.paper[i]))>.001))return;
    const line=ids.map(i=>({s:walk(p.paper[i]),q:points.get(p.particles[i])!})).sort((a,b)=>a.s-b.s);
    // Detect a contact corner aligned only by coincidence. Successive
    // mapped stations must actually be neighbors on the cap boundary.
    const boundary=end.outline;
    const rimId=new Map(boundary.slice(0,-1).map((i,j)=>[end.paper[i],j]));
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],u=rimId.get(a.q),v=rimId.get(b.q);
      if(u===undefined||v===undefined||![1,boundary.length-2].includes(Math.abs(u-v)))return;
      const arc=b.s-a.s;
      if(arc<.001||Math.abs(arc-Math.hypot(a.q.x-b.q.x,a.q.y-b.q.y))>Math.max(.16,arc*.01))return;
    }
    let sense=0;
    for(const [i,k] of p.particles.entries()){
      const point=p.paper[i],s=walk(point),h=height(point);
      if(Math.abs(h)>.001){
        sense||=Math.sign(h);
        if(sense*h<0)return;
      }
      if(s<line[0].s-.001||s>line.at(-1)!.s+.001)return;
      let lo=0,hi=line.length-1;
      while(lo+1<hi){
        const mid=(lo+hi)>>1;
        if(line[mid].s<s)lo=mid;else hi=mid;
      }
      const a=line[lo],b=line[hi],t=(s-a.s)/(b.s-a.s);
      const u=a.q.x+t*(b.q.x-a.q.x),v=a.q.y+t*(b.q.y-a.q.y),y=Math.abs(h);
      if(Number.isFinite(x[3*k])){
        if(Math.hypot(u-x[3*k],y-x[3*k+1],v-x[3*k+2])>.01)return;
      }else{x[3*k]=u;x[3*k+1]=y;x[3*k+2]=v;}
    }
  }
  return x.every(Number.isFinite)?x:undefined;
}

// Register two open shells with several cutouts. Their seam stations
// constrain a planar rigid transform, including its parity. Leave every
// free edge unpaired, even if the two free rails coincide on the paper.
export function pairedSeed({count,panels}:Network){
  if(panels.length!==2||count>2400)return;
  const [front,back]=panels;
  if(panels.some(p=>new Set(p.particles).size!==p.particles.length))return;
  const fixed=new Map(front.particles.map((id,i)=>[id,front.paper[i]]));
  const common=back.particles.flatMap((id,i)=>fixed.has(id)?[{id,a:fixed.get(id)!,b:back.paper[i]}]:[]);
  if(common.length<4)return;
  const mean=(side:'a'|'b')=>common.reduce((o,p)=>({x:o.x+p[side].x/common.length,y:o.y+p[side].y/common.length}),{x:0,y:0});
  const a=mean('a'),b=mean('b');
  // Topology has oriented the mesh. Two facing cloth surfaces must have
  // opposite projected winding. A reversed paper copy needs no reflection.
  function winding({triangles:[i,j,k],paper}:SewnPanel){
    const p=paper[i],q=paper[j],r=paper[k];
    return Math.sign((q.x-p.x)*(r.y-p.y)-(r.x-p.x)*(q.y-p.y));
  }
  const sign=-winding(front)*winding(back);
  let u=0,v=0,xx=0,xy=0,yy=0;
  for(const p of common){
    const x=p.a.x-a.x,y=p.a.y-a.y,h=p.b.x-b.x,k=(p.b.y-b.y)*sign;
    u+=x*h+y*k;v+=y*h-x*k;
    xx+=x*x;xy+=x*y;yy+=y*y;
  }
  const norm=Math.hypot(u,v);
  if(norm<1||(xx*yy-xy*xy)<.003*(xx+yy)**2)return;
  const mapped=back.paper.map(p=>{
    const x=p.x-b.x,y=(p.y-b.y)*sign;
    return {x:a.x+(x*u-y*v)/norm,y:a.y+(x*v+y*u)/norm};
  });
  const span=Math.sqrt(Math.min(front.area,back.area));
  const anchors=new Map<number,Point>();
  for(const [i,id] of back.particles.entries()){
    const q=fixed.get(id);
    if(!q)continue;
    const r=mapped[i];
    if(Math.hypot(q.x-r.x,q.y-r.y)>span*.06)return;
    anchors.set(id,{x:(q.x+r.x)/2,y:(q.y+r.y)/2});
  }
  const x=Array<number>(3*count).fill(NaN);
  // Give opposing free banks a small separation based on the distance
  // from their nearest attachment. Relaxation still uses the paper lengths.
  const targets=[...anchors.values()];
  for(const [j,p] of panels.entries()){
    for(const [i,id] of p.particles.entries()){
      const q=anchors.get(id)??(j?mapped[i]:p.paper[i]);
      let d=anchors.has(id)?0:Infinity;
      if(d)for(const t of targets)d=Math.min(d,(q.x-t.x)**2+(q.y-t.y)**2);
      x[3*id]=q.x*.953;x[3*id+1]=-q.y*.988;
      x[3*id+2]=(j?-1:1)*Math.min(Math.sqrt(d)*.365,span*.16);
    }
  }
  return x.every(Number.isFinite)?x:undefined;
}
