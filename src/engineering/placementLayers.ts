import {traceRef} from '../local/graphBuilder';
import type {ConstructionRef, ConstructionSize, PatternPiece, Point2D as Point} from '../types/pattern';

const tag=(r:{piece:string;copy:number})=>r.piece+':'+r.copy;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
type Rim=Extract<ConstructionRef,{kind:'rim'}>;
type Pair={face:Rim; wall:Rim; wallPath:Point[]; facePath:Point[]};
type Placement={face:number;toHost:(p:Point)=>Point};

/** Walk one or more side strips between two registered stitch contours.
 * Work on physical copy references. Neither end has to be cut from the
 * same paper, and the attachment order can start anywhere on the rim. */
export function walkLayeredShell(graph:ConstructionSize,hosts:{id:string;quantity:number}[],pieces:Map<string,PatternPiece>){
  const copies=new Map<string,PatternPiece>();
  for(const host of hosts){
    const p=pieces.get(host.id);
    if(!p?.geometry||p.cutQty!==host.quantity)return;
    for(let i=0;i<p.cutQty;i++)copies.set(host.id+':'+i,p);
  }
  if(copies.size<3)return;
  const joins=graph.joins.filter(j=>!j.overlay&&(copies.has(tag(j.a))||copies.has(tag(j.b))));
  const links=new Map<string,typeof joins>();
  for(const j of joins){
    if(j.a.kind!=='rim'||j.b.kind!=='rim'||j.easeRatio!==1)return;
    for(const k of new Set([tag(j.a),tag(j.b)])){
      if(!copies.has(k))return;
      if(!links.has(k))links.set(k,[]);
      links.get(k)!.push(j);
    }
  }
  // The near rim runs against the top edges of the strips. At the far
  // rim the material turns over, so the same stitch direction is required.
  const facing=(direction:'same'|'opposite')=>[...links.keys()].filter(k=>
    links.get(k)!.every(j=>j.orientation===direction&&tag(j.a)!==tag(j.b)));
  const near=facing('opposite'),far=facing('same');
  if(near.length!==1||far.length!==1||links.size!==copies.size)return;
  const front=near[0],back=far[0],face=copies.get(front)!;
  const placements=new Map<string,Placement>();
  const identity=(p:Point)=>p;
  placements.set(front,{face:1,toHost:identity});
  const pairs=(key:string):Pair[]=>links.get(key)!.map(j=>{
    const [a,b]=(tag(j.a)===key?[j.a,j.b]:[j.b,j.a]) as [Rim,Rim];
    return {face:a,wall:b,facePath:traceRef(a,copies.get(key)!),wallPath:traceRef(b,copies.get(tag(b))!)};
  }).sort((a,b)=>b.face.start-a.face.start);
  const top=pairs(front),bottom=pairs(back);
  if(!top.length||top.length!==bottom.length)return;
  const samePoint=(a:Point,b:Point)=>distance(a,b)<.035;
  const spans=new Map<string,{start:number;end:number}>();
  let walked=0,depth=0;
  let align:((p:Point)=>Point)|undefined;
  for(const [i,t] of top.entries()){
    const key=tag(t.wall),wall=copies.get(key)!;
    const start=t.wallPath[0],end=t.wallPath.at(-1)!;
    if(key===front||key===back||end.x<=start.x||t.wallPath.some(p=>Math.abs(p.y)>.01))return;
    if(i===0)depth=wall.heightMm;
    if(Math.abs(wall.heightMm-depth)>.04||!samePoint(t.facePath[0],top[(i+1)%top.length].facePath.at(-1)!))return;
    const j=bottom.findIndex(b=>tag(b.wall)===key&&Math.abs(b.wallPath[0].x-end.x)<.04&&Math.abs(b.wallPath.at(-1)!.x-start.x)<.04);
    if(j<0)return;
    const b=bottom.splice(j,1)[0];
    if(b.wallPath.some(p=>Math.abs(p.y-depth)>.04)||b.facePath.length!==t.facePath.length)return;
    if(!align){
      const [a,b0]=t.facePath,[c,d]=b.facePath;
      const angle=Math.atan2(b0.y-a.y,b0.x-a.x)-Math.atan2(d.y-c.y,d.x-c.x);
      const co=Math.cos(angle),si=Math.sin(angle);
      align=p=>({x:a.x+co*(p.x-c.x)-si*(p.y-c.y),y:a.y+si*(p.x-c.x)+co*(p.y-c.y)});
    }
    if(t.facePath.some((p,k)=>!samePoint(p,align!(b.facePath[k]))))return;
    const span=spans.get(key)??{start:walked,end:walked};
    if(Math.abs(walked-span.start-start.x)>.5)return;
    for(let k=1;k<t.facePath.length;k++)walked+=distance(t.facePath[k-1],t.facePath[k]);
    if(Math.abs(walked-span.start-end.x)>.5)return;
    span.end=walked;
    spans.set(key,span);
  }
  if(!align||depth<=0||spans.size!==copies.size-2)return;
  placements.set(back,{face:-1,toHost:align});
  // A perfect length match alone cannot connect a ring of gussets. Verify
  // that every outgoing side is actually sewn to the next incoming side.
  const walls=[...spans.keys()];
  for(const [i,key] of walls.entries()){
    const next=walls[(i+1)%walls.length],piece=copies.get(key)!;
    const {start,end}=spans.get(key)!;
    if(Math.abs(end-start-piece.widthMm)>.5)return;
    if(!links.get(key)!.some(j=>j.orientation==='opposite'&&[[j.a,j.b],[j.b,j.a]].some(([a,b])=>{
      if(tag(a)!==key||tag(b)!==next)return false;
      const right=traceRef(a,piece),left=traceRef(b,copies.get(next)!);
      return right.every(p=>Math.abs(p.x-piece.widthMm)<.01)&&left.every(p=>Math.abs(p.x)<.01)&&
        Math.abs(right[0].y)<.01&&Math.abs(right.at(-1)!.y-depth)<.01&&
        Math.abs(left[0].y-depth)<.01&&Math.abs(left.at(-1)!.y)<.01;
    })))return;
    placements.set(key,{face:0,toHost:p=>({x:start+p.x*(end-start)/piece.widthMm,y:p.y})});
  }
  return {face,depth,placements};
}
