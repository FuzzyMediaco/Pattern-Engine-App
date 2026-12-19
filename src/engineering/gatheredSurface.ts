import * as T from 'three';
import {traceRef} from '../local/graphBuilder';
import type {UniversalPatternBundle as Pattern, PatternPiece, ConstructionRef, Point2D as Point} from '../types/pattern';
import {textileGeometry,type SewnSurface} from './sewnSurface';
import {fabricSwatch} from '../local/developable/clothRelax';

type Rim=Extract<ConstructionRef,{kind:'rim'}>;
type XYZ=[number,number,number];
type Cloth={key:string; copy:number; paper:Point[]; mesh:XYZ[]; indices:number[]; seams:string[]; edge:number[]};
const tag=(r:ConstructionRef)=>r.piece+'#'+r.copy;
const dist=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.y-q.y);
const mix=(a:Point,b:Point,t:number):Point=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const tau=Math.PI*2;
function tape(path:Point[]){
  const s=[0];
  for(let i=1;i<path.length;i++)s.push(s[i-1]+dist(path[i],path[i-1]));
  const mm=s.at(-1)!;
  function sample(u:number){
    let l=0,r=s.length-1;
    while(r-l>1){const k=(r+l)>>1;if(s[k]<mm*u)l=k;else r=k}
    return mix(path[l],path[r],(mm*u-s[l])/(s[r]-s[l]||1));
  }
  return {mm,sample};
}
function xy(verts:Point[],a:number,b:number){
  const result:Point[]=[];
  for(let i=a;i<=b;i++)result.push(verts[i%verts.length]);
  return result;
}
// Invert a meridian rather than assigning a guessed finished height. Arc
// length is the uncompressed radial run in the paper. sin(t)/t is the ratio
// of the radius at the gather to that run. The gathers take up width only.
function meridian(radius:number,run:number) {
  let lo=0,hi=Math.PI;
  if(radius>=run||radius<=run*.31)return;
  for(let i=0;i<32;i++) {
    const t=(lo+hi)/2;
    if(Math.sin(t)/t>radius/run)lo=t;else hi=t;
  }
  return (lo+hi)/2;
}
const cache=new WeakMap<Pattern,ReturnType<typeof derive>>();
function derive(pattern:Pattern){
  const g=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  if(!g?.joins.length||g.openings?.length||g.blockers.length||!pattern.validation.passed||
    !pattern.draftSpec?.componentDesign?.drafting||pattern.draftSpec.componentDesign.fill)return;
  const gathered=g.joins.filter(j=>j.mechanics==='gather');
  if(!gathered.length||gathered.length>24||g.joins.length!==2*gathered.length||
    g.joins.some(j=>j.orientation!=='opposite'||j.a.kind!=='rim'||j.b.kind!=='rim'||j.overlay))return;
  const target=(i:number)=>gathered[i].easeRatio>1?gathered[i].a:gathered[i].b;
  const face=target(0);
  if(gathered.some((_,i)=>tag(target(i))!==tag(face)))return;
  const piece=(ref:ConstructionRef)=>pattern.pieces.find(p=>p.pieceKey===ref.piece);
  const panel=piece(face);
  if(!panel||pattern.pieces.reduce((n,p)=>n+p.cutQty,0)!==gathered.length+1)return;
  const rails=gathered.map((j,i)=>{
    const main=target(i) as Rim;
    return {main,band:(main===j.a?j.b:j.a) as Rim,id:j.id};
  }).sort((a,b)=>a.main.start-b.main.start);
  const side=g.joins.filter(j=>j.mechanics!=='gather');
  const keys=new Set(rails.map(r=>tag(r.band)));
  if(keys.size!==rails.length||keys.has(tag(face))||rails[0].main.start!==0||
    rails.at(-1)!.main.end!==panel.verticesMm.length)return;
  const parts=[];
  let cursor=0,raw=0,boundary=0;
  for(const [i,{main,band,id}] of rails.entries()){
    if(main.start!==cursor||main.end<=cursor)return;
    cursor=main.end;
    const p=piece(band);
    if(!p)return;
    const upper=tape(traceRef(main,panel)), lower=traceRef(band,p);
    const start=lower.at(-1)!,end=lower[0],length=dist(start,end);
    if(length<12||Math.abs(tape(lower).mm-length)>.05||upper.mm<length*1.02)return;
    const left=side.find(j=>[j.a,j.b].some(r=>tag(r)===tag(band)&&r.kind==='rim'&&r.end%p.verticesMm.length===band.start));
    const right=side.find(j=>[j.a,j.b].some(r=>tag(r)===tag(band)&&r.kind==='rim'&&r.start===band.end%p.verticesMm.length));
    if(!left||!right||[left,right].some(j=>Math.abs(j.easeRatio-1)>.001))return;
    const link=(i+1)%rails.length;
    const next=rails[link].band;
    if(![left.a,left.b].some(r=>tag(r)===tag(next)&&r.kind==='rim'&&r.start===next.end%(piece(next)?.verticesMm.length??0)))return;
    const dx=(end.x-start.x)/length,dy=(end.y-start.y)/length;
    const chart=(v:Point)=>({x:(v.x-start.x)*dx+(v.y-start.y)*dy,y:(v.x-start.x)*dy-(v.y-start.y)*dx});
    // Require two transverse side seams and one continuous free lower
    // edge. Walk its real scallops, slopes or curves in the panel plane.
    const bottom=xy(p.verticesMm,band.end+1,p.verticesMm.length+band.start-1).map(chart);
    if(bottom.length<2||Math.abs(bottom[0].x)>.01||Math.abs(bottom.at(-1)!.x-length)>.01||
        bottom.some((q,i)=>q.y<3||i>0&&q.x<=bottom[i-1].x))return;
    const height=(x:number)=>{
      const b=bottom.findIndex((q,i)=>i>0&&q.x>=x);
      if(b<0)return bottom.at(-1)!.y;
      const u=bottom[b-1],v=bottom[b];return u.y+(v.y-u.y)*(x-u.x)/(v.x-u.x);
    };
    const cols=Math.max(12,Math.min(288,Math.ceil(upper.mm/6)));
    parts.push({p,band,upper,length,start,dx,dy,height,cols,offset:boundary,seams:[id,left.id,right.id]});
    boundary+=cols;raw+=upper.mm;
  }
  if(boundary>1200||raw>8000)return;
  const total=parts.reduce((s,p)=>s+p.length,0);
  const radius=total/tau;
  const points:Point[]=[], angles:number[]=[];
  let base=0;
  for(const s of parts) {
    for(let j=0;j<s.cols;j++){
      points.push(s.upper.sample(j/s.cols));
      angles.push(tau*(base+s.length*j/s.cols)/total);
    }
    base+=s.length;
  }
  const center=points.reduce((p,v)=>({x:p.x+v.x/boundary,y:p.y+v.y/boundary}),{x:0,y:0});
  const spans=points.map(v=>dist(center,v)),run=spans.reduce((a,b)=>a+b)/boundary;
  if(spans.some((s,i)=>{
    const v=points[i],w=points[(i+1)%boundary];
    return Math.abs(s-run)>run*.14||(v.x-center.x)*(w.y-center.y)-(v.y-center.y)*(w.x-center.x)<=0;
  }))return;
  const theta=meridian(radius,run);
  if(theta===undefined)return;
  const rho=run/theta, lift=rho*(1-Math.cos(theta));
  const steps=Math.min(36,Math.max(10,Math.ceil(run/9)));
  const firm=fabricSwatch(pattern.draftSpec.fabricType??'').bend;
  const folds=Math.max(4,Math.min(Math.round(total/(firm<1?55:34)),Math.floor(boundary/7)));
  const firstAngle=Math.PI*parts[0].length/total;
  const phi=(a:number)=>a-firstAngle;
  const polar=(r:number,y:number,k:number):XYZ=>[Math.sin(phi(angles[k]))*r,y-lift*.38,Math.cos(phi(angles[k]))*r];
  const shell:Cloth={key:face.piece,copy:face.copy,paper:[center],mesh:[[0,lift*.62,0]],indices:[],seams:rails.map(q=>q.id),edge:[]};
  const surfaces=[shell];
  const row=(i:number,k:number)=>(i-1)*boundary+1+k%boundary;
  for(let i=1;i<=steps;i++)for(let j=0;j<boundary;j++){
    const t=i/steps;
    const u=theta*t;
    // Width folds open away from the shared seam. The support rim and
    // central pole do not move, even for a different material.
    const amplitude=(run-radius)*Math.min(.12,1.5/folds)*t*t*Math.sin(Math.PI*t);
    const depth=amplitude*Math.sin(angles[j]*folds+t);
    const r=rho*Math.sin(u)+depth*Math.sin(u)+(spans[j]-run)*t*(1-t);
    const y=rho*(Math.cos(u)-Math.cos(theta))+depth*Math.cos(u);
    shell.paper.push(mix(center,points[j],t));shell.mesh.push(polar(r,y,j));
    const a=row(i,j),b=row(i,j+1);
    if(i===1)shell.indices.push(0,a,b);
    else shell.indices.push(row(i-1,j),a,b,row(i-1,j),b,row(i-1,j+1));
    if(i===steps)shell.edge.push(a);
  }
  shell.edge.push(shell.edge[0]);
  for(const [k,s] of parts.entries()){
    const wall:Cloth={key:s.band.piece,copy:s.band.copy,paper:[],mesh:[],indices:[],seams:s.seams,edge:[]};
    const next=parts[(k+1)%parts.length];
    if(Math.abs(s.height(s.length)-next.height(0))>.1)return;
    for(let j=0;j<=s.cols;j++) {
      const col=(s.offset+j)%boundary,x=s.length*j/s.cols,y=s.height(x),index=j*2;
      const seam=shell.mesh[row(steps,col)];
      wall.mesh.push(seam,[seam[0],seam[1]-y,seam[2]]);
      wall.paper.push({x:s.start.x+s.dx*x,y:s.start.y+s.dy*x},
        {x:s.start.x+s.dx*x+s.dy*y,y:s.start.y+s.dy*x-s.dx*y});
      if(j)wall.indices.push(index-2,index-1,index,index,index-1,index+1);
      wall.edge.push(index);
    }
    for(let j=s.cols;j>=0;j--)wall.edge.push(2*j+1);
    wall.edge.push(0);
    surfaces.push(wall);
  }
  return {surfaces,raw,total,run,lift,folds};
}

/** Shared seam particles, circumference and meridian fit. This describes the
 * supported open shape. It does not simulate an elastic or infer its travel. */
export function gatheredAssembly(pattern:Pattern,piece:PatternPiece,unit:number):SewnSurface|undefined {
  if(!cache.has(pattern))cache.set(pattern,derive(pattern));
  const solved=cache.get(pattern);
  if(!solved)return;
  const parts=solved.surfaces.filter(p=>p.key===piece.pieceKey).sort((a,b)=>a.copy-b.copy);
  if(parts.length!==piece.cutQty)return;
  const copies=parts.map(p=>{
    const positions=p.mesh.map(v=>new T.Vector3(...v).multiplyScalar(unit));
    const geometry=textileGeometry(piece,p.copy,positions,p.paper,p.indices.slice(),p.seams);
    geometry.userData.gathered={mode:'supported',rimMm:solved.total,uncompressedMm:solved.raw,
      meridianMm:solved.run,liftMm:solved.lift,folds:solved.folds};
    const seamLineGeometry=new T.BufferGeometry().setFromPoints(p.edge.map(i=>positions[i]));
    return {geometry,seamLineGeometry};
  });
  return {...copies[0],copies,scale:new T.Vector3(1,1,1),instances:parts.map(p=>({
    position:new T.Vector3(),rotation:new T.Euler(),explode:p===solved.surfaces[0]?new T.Vector3(0,.35,0):
      new T.Vector3(...p.mesh[Math.floor(p.mesh.length/2)]).normalize().multiplyScalar(.36),
  }))};
}
