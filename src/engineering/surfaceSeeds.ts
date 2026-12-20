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

// Solve the rigid planar alignment from the paired stitch stations. The
// two principal directions must both be constrained (one short seam would
// leave the fold angle arbitrary).
function opposingChart(front:SewnPanel,back:SewnPanel,fixed:Map<number,Point>){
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
  const limit=Math.sqrt(Math.min(front.area,back.area))*.06;
  for(const [i,id] of back.particles.entries()){
    const q=fixed.get(id);
    if(q&&Math.hypot(q.x-mapped[i].x,q.y-mapped[i].y)>limit)return;
  }
  return mapped;
}

// One broad cut may face several independent flaps. Align them on
// their *own* stitches before releasing the free banks. Only merged
// particles can create a seam. Even a zero-clearance slit stays open.
function faceSeed({count,panels}:Network,steep:boolean,shallow=false){
  if(panels.length<2||count>2400||panels.some(p=>new Set(p.particles).size!==p.particles.length))return;
  const front=panels.length===2?panels[0]:panels.reduce((a,b)=>a.area>b.area?a:b);
  const fixed=new Map(front.particles.map((id,i)=>[id,front.paper[i]]));
  const charts=[{panel:front,local:front.paper}];
  const anchors=new Map<number,Point>();
  const banks=new Map<number,Point>();
  const span=Math.sqrt(panels.length===2?Math.min(front.area,panels[1].area):front.area);
  for(const back of panels){
    if(back===front)continue;
    const local=opposingChart(front,back,fixed);
    if(!local)return;
    charts.push({panel:back,local});
    for(const [i,id] of back.particles.entries()){
      const p=local[i],q=fixed.get(id),r=banks.get(id);
      if(r&&Math.hypot(r.x-p.x,r.y-p.y)>span*.02)return;
      banks.set(id,r?{x:(r.x+p.x)/2,y:(r.y+p.y)/2}:p);
      if(q)anchors.set(id,{x:(q.x+p.x)/2,y:(q.y+p.y)/2});
    }
  }
  const x=Array<number>(3*count).fill(NaN);
  const targets=[...anchors.values()];
  const facing=panels.length>2?-1:1;
  // A broad split face has multiple nonparallel joints and no single
  // circumferential axis. Large transverse compression buckles corners
  // before contact can release the independent banks. Seed it close to
  // the isometric alignment, minimising compression along BOTH axes.
  const lift=shallow?.3:steep?Math.sin(Math.PI/6):.365;
  const across=shallow?.991:steep?Math.cos(Math.PI/6):.953;
  const along=shallow?.994:.988;
  for(const [j,{panel,local}] of charts.entries()){
    const mid=local.reduce((a,p)=>a+p.x,0)/local.length;
    for(const [i,id] of panel.particles.entries()){
      const q=anchors.get(id)??banks.get(id)??local[i];
      let d=anchors.has(id)?0:Infinity;
      if(d)for(const t of targets)d=Math.min(d,(q.x-t.x)**2+(q.y-t.y)**2);
      const h=Math.min(Math.sqrt(d)*lift,span*(steep?.22:.16));
      const lateral=j&&panels.length>2&&!Number.isFinite(x[3*id])?(mid-q.x)*h/span*.16:0;
      x[3*id]=facing*(q.x*across+lateral);
      x[3*id+1]=-q.y*along;
      x[3*id+2]=facing*(j?-1:1)*h;
    }
  }
  return x.every(Number.isFinite)?x:undefined;
}
export const splitSeed=(d:Network)=>d.rims.length>=3?faceSeed(d,false,true):undefined;
export const pairedSeed=(d:Network)=>faceSeed(d,false);
// A second projection can separate a collapsed mouth on long, narrow
// cuts. Both seeds undergo the identical mechanical solve and checks.
export const rolledSeed=(d:Network)=>faceSeed(d,true);
