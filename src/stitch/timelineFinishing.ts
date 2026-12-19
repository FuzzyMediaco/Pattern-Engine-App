import type {ConstructionJoin as Join, ConstructionSize, PatternPiece, Point2D as Point, UniversalPatternBundle as Pattern} from '../types/pattern';
import {seamWalk} from '../local/sewingGuide';
import {measurePath} from '../engineering/stitchMotion';
import type {ConstructionAction,Copy} from './timeline';

const id=({piece,copy}:Copy)=>piece.pieceKey+'/'+copy;
const refId=(r:Join['a'])=>r.piece+'/'+r.copy;
const distance=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.y-q.y);

// Only the connected component of the actual gap can be pulled through
// that gap. Neither unattached additions nor separate items take part.
export function connectedLayers(graph:ConstructionSize|undefined, done:ReadonlySet<string>,at:Copy,pieces:Copy[]){
  const connected=new Set([id(at)]);
  const links=graph?.joins.filter(j=>done.has(j.id))??[];
  let size=0;
  while(size!==connected.size){
    size=connected.size;
    for(const {a,b} of links)if(connected.has(refId(a))||connected.has(refId(b))){
      connected.add(refId(a));connected.add(refId(b));
    }
  }
  return pieces.filter(c=>connected.has(id(c)));
}

// Derive linked junctions from the already stitched endpoint pairs.
// Identical copy numbers, names or visual proximity are insufficient.
export function crossingOrder(pattern:Pattern,joins:Join[],previous:ConstructionAction[]){
  const through=new Map<string,string>();
  const order=[...joins];
  const pointPairs=previous.filter(a=>a.kind==='sew'&&a.join&&!a.incomplete&&a.after.joins.has(a.join.id)&&!a.join.overlay&&a.copies.length===2&&a.paths.length===2).flatMap(a=>[0,-1].map(end=>a.copies.map((copy,i)=>({id:id(copy),p:a.paths[i].at(end)!}))));
  const ends=(join:Join,end:number)=>{
    const walk=seamWalk(pattern,join);
    return walk?[{id:refId(join.a),p:walk.a.path.at(end)!},{id:refId(join.b),p:walk.b.path.at(join.orientation==='opposite'?-1-end:end)!}]:[];
  };
  const matches=(a:{id:string,p:Point},b:{id:string,p:Point})=>a.id===b.id&&distance(a.p,b.p)<.05;
  for(const first of joins){
    if(refId(first.a)!==refId(first.b)||first.overlay)continue;
    const tail=ends(first,-1);
    if(tail.length!==2)continue;
    const next=joins.filter(second=>{
      if(second.overlay||refId(second.a)===refId(second.b))return false;
      const head=ends(second,0);
      return [head,[...head].reverse()].some(pair=>pair.length===2&&tail.every((t,i)=>pointPairs.some(([a,b])=>
        matches(t,a)&&matches(pair[i],b)||matches(t,b)&&matches(pair[i],a))));
    });
    if(next.length===1){
      const second=next[0];
      through.set(second.id,first.id);
      const portions=joins.filter(j=>refId(j.a)===refId(first.a)&&refId(j.b)===refId(first.b)&&j.a.kind==='rim'&&first.a.kind==='rim'&&j.a.start<=first.a.start);
      for(const j of portions)order.splice(order.indexOf(j),1);
      order.splice(order.indexOf(second),0,...portions);
    }
  }
  return {order,through};
}

// The perimeter must walk from an unsewn opening, over two corners,
// and back to that same opening. Never infer this from a piece name.
export function boundEdge(pattern:Pattern,joins:Join[]){
  if(joins.length!==3||joins.some(j=>j.overlay||j.a.kind!=='rim'||j.b.kind!=='rim'||
    refId(j.a)!==refId(joins[0].a)||refId(j.b)!==refId(joins[0].b)))return;
  const walks=joins.map(j=>seamWalk(pattern,j));
  if(!walks.every(Boolean))return;
  const contributors=walks.map(w=>w!);
  const copies=[contributors[0].a,contributors[0].b].map(({piece,copy})=>({piece,copy:copy-1}));
  if(id(copies[0])===id(copies[1]))return;
  const paths=['a','b'].map(side=>{
    const runs=contributors.map(w=>side==='a'?w.a.path:w.b.path);
    const start=runs.find(r=>!runs.some(q=>q!==r&&distance(q.at(-1)!,r[0])<.05));
    if(!start)return [];
    const path=[...start];runs.splice(runs.indexOf(start),1);
    while(runs.length){
      const i=runs.findIndex(r=>distance(path.at(-1)!,r[0])<.05);
      if(i<0)return [];
      path.push(...runs.splice(i,1)[0].slice(1));
    }
    return path;
  });
  if(paths.some(p=>p.length<4||distance(p[0],p.at(-1)!)<20))return;
  const graded=copies.map(({piece},i)=>gradeAllowance(piece,paths[i],pattern.seamAllowanceMm*(i?.4:.65)));
  if(!graded[0]||!graded[1])return;
  return {copies,paths,graded:[graded[0],graded[1]]};
}

export type Grade={seam:Point[],trim:Point[],outside:Point[],outline:Point[],retained:number};

// Intersect each outward normal with the actual allowance outline. The
// bevel is cut through the allowance only. Fail closed on a missing edge.
export function gradeAllowance(piece:PatternPiece,seam:Point[],retained:number):Grade|undefined{
  const edge=piece.seamAllowanceVerticesMm;
  if(!edge?.length||retained<2)return;
  const area=piece.verticesMm.reduce((sum,p,i)=>{const q=piece.verticesMm[(i+1)%piece.verticesMm.length];return sum+p.x*q.y-p.y*q.x;},0);
  const sign=area>=0?1:-1;
  const outside:Point[]=[],trim:Point[]=[],hits:number[]=[];
  const chain=measurePath(seam).points;
  for(const [i,p] of chain.entries()){
    const a=chain[Math.max(0,i-1)],b=chain[Math.min(chain.length-1,i+1)];
    const normal=(p:Point,q:Point)=>{const d=distance(p,q)||1;return {x:sign*(q.y-p.y)/d,y:sign*(p.x-q.x)/d};};
    const u=normal(a,p),v=normal(p,b),len=Math.hypot(u.x+v.x,u.y+v.y);
    if(len<.01)return;
    const nx=(u.x+v.x)/len,ny=(u.y+v.y)/len;
    let nearest=Infinity,hit=-1;
    for(const [j,e] of edge.entries()){
      const f=edge[(j+1)%edge.length],dx=f.x-e.x,dy=f.y-e.y;
      const denominator=nx*dy-ny*dx;
      if(Math.abs(denominator)<1e-9)continue;
      const t=((e.x-p.x)*dy-(e.y-p.y)*dx)/denominator;
      const s=((e.x-p.x)*ny-(e.y-p.y)*nx)/denominator;
      if(t>0&&s>=-1e-4&&s<=1.0001&&t<nearest){nearest=t;hit=j;}
    }
    if(!Number.isFinite(nearest)||nearest<=retained+.2)return;
    hits.push(hit);
    trim.push({x:p.x+nx*retained,y:p.y+ny*retained});
    outside.push({x:p.x+nx*nearest,y:p.y+ny*nearest});
  }
  // Retain the unsewn arc between the final cut and the first.
  // Include its raw corners, preserving the full attachment allowance.
  if(hits[0]===hits.at(-1))return;
  const next=(n:number)=>(n+1)%edge.length;
  const outline=[...trim,outside.at(-1)!];
  for(let i=next(hits.at(-1)!);i!==next(hits[0]);i=next(i))outline.push(edge[i]);
  outline.push(outside[0]);
  return {trim,outside,outline,seam:chain,retained};
}

export type Run={join:Join, copies:Copy[],paths:Point[][]};
export type Crossing={from:Run,to:Run,offset:number,transforms:{angle:number,x:number,y:number,flip:number}[]};
// Keep the two source patterns intact. At the common crossing rotate the
// second rail into the end tangent of the first to feed both in one run.
export function across(from:Run,to:Run){
  const transforms:Crossing['transforms']=[];
  const paths=from.paths.map((first,i)=>{
    const last=measurePath(first);
    const end=last.at(last.total);
    const next=to.paths[i],start=measurePath(next).at(0);
    const inward=(copy:Copy,at:typeof start)=>Math.sign((copy.piece.heightMm/2-at.y)*Math.cos(at.angle)-(copy.piece.widthMm/2-at.x)*Math.sin(at.angle))||1;
    const flip=inward(from.copies[i],end)*inward(to.copies[i],start);
    const angle=end.angle-start.angle*flip;
    const rotate=(p:Point)=>({x:p.x*Math.cos(angle)-flip*p.y*Math.sin(angle),y:p.x*Math.sin(angle)+flip*p.y*Math.cos(angle)});
    const p=rotate(start),x=end.x-p.x,y=end.y-p.y;
    transforms.push({angle,x,y,flip});
    return [...first,...next.slice(1).map(q=>{const r=rotate(q);return {x:r.x+x,y:r.y+y};})];
  });
  return {copies:[...from.copies,...to.copies],paths,crossing:{from,to,offset:measurePath(from.paths[0]).total,transforms}};
}

// Every pressing station must lie inside the actual interfacing contour.
export function fuseStations(piece:PatternPiece){
  const edge=piece.verticesMm;
  const rows=Math.max(2,Math.ceil(piece.heightMm/60));
  const stations:Point[]=[];
  for(let i=0;i<rows;i++){
    const y=piece.heightMm*(i+.5)/rows;
    const intersections=edge.flatMap((p,k)=>{
      const q=edge[(k+1)%edge.length];
      if((p.y>y)===(q.y>y))return [];
      return [p.x+(q.x-p.x)*(y-p.y)/(q.y-p.y)];
    }).sort((a,b)=>a-b);
    const row:Point[]=[];
    for(let j=0;j+1<intersections.length;j+=2){
      const first=intersections[j],width=intersections[j+1]-first;
      const count=Math.ceil(width/38);
      for(let k=0;k<count;k++)row.push({x:first+width*(k+.5)/count,y});
    }
    stations.push(...(i%2?row.reverse():row));
  }
  return stations;
}
