import {traceRef} from '../local/graphBuilder';
import type {ConstructionJoin,ConstructionRef as Ref,PatternPiece,Point2D as Point,UniversalPatternBundle as Pattern} from '../types/pattern';
import {registerCuts,type SewnPanel} from './placementClosed';
import {registeredCutsMatch} from './placementOpen';

// An edge-anchored extension has its own free edges. Treating a single
// anchor as a backing of the entire host would silently consume them.
// Recover the unfolded state of double skins from seam isometries instead.
const key=({piece,copy}:Pick<Ref,'piece'|'copy'>)=>piece+':'+copy;
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const walk=(p:Point[])=>p.slice(1).reduce((sum,b,i)=>sum+dist(p[i],b),0);
const close=(p:Point[])=>[...p,p[0]];
const invalid=(message:string):never=>{throw Error(message);};
type Rail={p:Point[];length:number};
type Map2D={front:boolean;sign:number;place:(p:Point)=>Point;paper:(p:Point)=>Point};

function near(p:Point,path:Point[],tolerance=.001){
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],x=b.x-a.x,y=b.y-a.y;
    const t=Math.min(1,Math.max(0,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1)));
    if(Math.hypot(p.x-a.x-x*t,p.y-a.y-y*t)<tolerance)return true;
  }
  return false;
}
function samePath(a:Point[],b:Point[]){
  return Math.abs(walk(a)-walk(b))<.001&&a.every(p=>near(p,b))&&b.every(p=>near(p,a));
}

function register(frame:Map2D,local:Point[],other:Point[],couple:boolean,same:boolean):Map2D{
  const p=local[0],q=local.at(-1)!,a=frame.place(other[0]),b=frame.place(other.at(-1)!);
  const sign=frame.sign*(couple?1:-1)*(same?1:-1);
  const s=dist(p,q);
  if(s<.01||Math.abs(s-dist(a,b))>.001)invalid('Split a closed hinge into two or more measured rails.');
  const u=(q.x-p.x)/s,v=(q.y-p.y)/s,dx=(b.x-a.x)/dist(a,b),dy=(b.y-a.y)/dist(a,b);
  const m=dx*u+sign*dy*v,n=dy*u-sign*dx*v;
  return {front:couple?!frame.front:frame.front,sign,
    place:r=>({x:a.x+m*(r.x-p.x)-sign*n*(r.y-p.y),y:a.y+n*(r.x-p.x)+sign*m*(r.y-p.y)}),
    paper:r=>({x:p.x+m*(r.x-a.x)+n*(r.y-a.y),y:p.y+sign*(-n*(r.x-a.x)+m*(r.y-a.y))})};
}

export function unfoldExtensions(p:Pattern){
  const spec=p.draftSpec!,design=spec.componentDesign!;
  const g=p.constructionGraph?.sizes.find(q=>q.size===p.baseSize);
  if(!p.validation.passed||!g||g.blockers.length||g.separateItems?.length||!design.drafting||
     design.fill||design.features?.length||!registeredCutsMatch(p,true))return;
  const mounts=g.joins.filter(j=>j.overlay);
  if(!mounts.length||mounts.length>12||g.joins.length>240||
    g.openings.some(o=>!/turning/i.test(o.label)))return;
  const parts=new Map<string,{piece:PatternPiece;copy:number;rim:number}>();
  for(const piece of p.pieces)for(let copy=0;copy<piece.cutQty;copy++){
    if(parts.size>=24||piece.mirror||piece.verticesMm.length>260)return;
    parts.set(key({piece:piece.pieceKey,copy}),{piece,copy,rim:walk(close(piece.verticesMm))});
  }
  const anchors=new Set(mounts.map(j=>key(j.a)));
  if(anchors.size!==mounts.length||mounts.some(j=>anchors.has(key(j.b))))return;
  const rails=new Map<Ref,Rail>();
  const usage=new Map<string,Array<{start:number;end:number}>>();
  function record(ref:Ref,consume=true){
    const body=parts.get(key(ref));
    if(!body||ref.kind!=='rim'||ref.start<0||ref.end>body.piece.verticesMm.length||!(ref.end>ref.start))return false;
    if(consume){
      const list=usage.get(key(ref))??[];
      list.push(ref);usage.set(key(ref),list);
    }
    const path=traceRef(ref,body.piece);
    rails.set(ref,{p:path,length:walk(path)});
    return true;
  }
  const lengths=new Map<string,Map<string,number>>();
  for(const f of g.finishes)if(!record(f.ref)||f.kind==='fold')return;
  for(const j of g.joins){
    if(!record(j.a)||!record(j.b,!j.overlay)||j.easeRatio!==1||key(j.a)===key(j.b))return;
    const a=rails.get(j.a)!,b=rails.get(j.b)!;
    if(Math.abs(a.length-b.length)>.001||j.overlay&&(a.p.length!==2||b.p.length!==2))return;
    if(j.overlay)continue;
    for(const [x,y] of [[key(j.a),key(j.b)],[key(j.b),key(j.a)]]){
      if(anchors.has(x))return;
      const adjacent=lengths.get(x)??new Map<string,number>();
      adjacent.set(y,(adjacent.get(y)??0)+a.length);
      lengths.set(x,adjacent);
    }
  }
  const pair=new Map<string,string>();
  for(const [id,part] of parts){
    let at=0;
    for(const s of (usage.get(id)??[]).sort((a,b)=>a.start-b.start)){
      if(Math.abs(s.start-at)>1e-7)return;
      at=s.end;
    }
    if(Math.abs(at-part.piece.verticesMm.length)>1e-7)return;
    if(anchors.has(id))continue;
    const mate=[...(lengths.get(id)??[])].find(([,mm])=>mm>=part.rim*.65);
    if(!mate)return;
    pair.set(id,mate[0]);
  }
  if([...pair].some(([a,b])=>pair.get(b)!==a))return;
  if(!g.openings.length&&!g.finishes.some(f=>pair.has(key(f.ref))))return;
  const frames=new Map<string,Map2D>([[key(mounts[0].b),{front:true,sign:1,place:q=>q,paper:q=>q}]]);
  const pending=new Set(g.joins);
  while(pending.size){
    const old=pending.size;
    for(const j of pending){
      const [left,right]=frames.has(key(j.a))?[j.a,j.b]:[j.b,j.a];
      const a=key(left),b=key(right),frame=frames.get(a);
      if(!frame)continue;
      const couple=pair.get(a)===b,same=j.orientation==='same';
      const first=rails.get(left)!.p,second=rails.get(right)!.p.slice();
      if(!same)second.reverse();
      const other=frames.get(b)??register(frame,second,first,couple,same);
      const l=first.map(frame.place),r=second.map(other.place);
      if(other.front!==(couple?!frame.front:frame.front)||other.sign!==frame.sign*(couple?1:-1)*(same?1:-1)||
        dist(l[0],r[0])>.001||dist(l.at(-1)!,r.at(-1)!)>.001||!samePath(l,r)){
        invalid('Check seam '+j.id+' between '+left.piece+' and '+right.piece+
          '. Its endpoints or orientation conflict with the other sewn edges when the plies unfold.');
      }
      frames.set(b,other);
      pending.delete(j);
    }
    if(pending.size===old)return;
  }
  const front=(e:Ref)=>frames.get(key(e))!.front;
  if(frames.size!==parts.size||mounts.some(j=>!front(j.b)))return;
  const local=(r:Ref)=>({...r,piece:key(r),copy:0});
  const joins:ConstructionJoin[]=[],boundary:Ref[]=[];
  const pairRail=(j:ConstructionJoin)=>pair.get(key(j.a))===key(j.b);
  for(const j of g.joins){
    if(pairRail(j)){boundary.push(front(j.a)?j.a:j.b);continue;}
    if(front(j.a))joins.push({...j,a:local(j.a),b:local(j.b),overlay:undefined});
  }
  // A shared particle along a through seam is justified only when
  // the matching back cuts actually sew there. A second free edge
  // lying at the same location must never be fused to its neighbour.
  const continuations=new Map<string,Point[][]>();
  const group=(a:string,b:string)=>[a,b].sort().join('/');
  for(const j of g.joins)if(!j.overlay&&!pairRail(j)){
    const a=key(j.a),label=group(a,key(j.b)),list=continuations.get(label)??[];
    list.push(rails.get(j.a)!.p.map(frames.get(a)!.place));
    continuations.set(label,list);
  }
  for(const [label,spans] of continuations){
    const [a,b]=label.split('/');
    const twins=continuations.get(group(pair.get(a)!,pair.get(b)!));
    const total=(rows:Point[][])=>rows.reduce((sum,row)=>sum+walk(row),0);
    if(!twins||Math.abs(total(spans)-total(twins))>.001||spans.some(path=>
      path.some((q,k)=>!twins.some(t=>near(q,t))||(k>0&&!twins.some(t=>
        near({x:(path[k-1].x+q.x)/2,y:(path[k-1].y+q.y)/2},t)))))){
      invalid('The join between '+parts.get(a)!.piece.pieceKey+' and '+parts.get(b)!.piece.pieceKey+
        ' needs a corresponding seam across the rear plies. Keep any open edges separate.');
    }
  }
  // For the front mesh only, the double-skin perimeter is the boundary.
  // Split at the true anchor limits. In the resulting particle map each
  // hinge uses the very same points as the host and its registered mate.
  const finishes=g.finishes.filter(f=>front(f.ref)).map(f=>({...f,ref:local(f.ref)}));
  const covered=new Map<Ref,number>();
  for(const r of boundary){
    if(r.kind!=='rim')return;
    let at=r.start;
    const links=mounts.map(j=>j.b).filter(m=>key(m)===key(r));
    const edge=(end:number)=>{
      if(end>at)finishes.push({ref:{...local(r),kind:'rim',start:at,end},kind:'finish',label:'Registered rim',step:''});
    };
    for(const m of links.sort((a,b)=>(a.kind==='rim'?a.start:0)-(b.kind==='rim'?b.start:0))){
      if(m.kind!=='rim'||m.start>=r.end||m.end<=r.start)continue;
      const start=Math.max(m.start,r.start),end=Math.min(m.end,r.end);
      if(start<at)return;
      edge(start);
      at=end;covered.set(m,(covered.get(m)??0)+end-start);
    }
    edge(r.end);
  }
  if(mounts.some(({b})=>b.kind!=='rim'||Math.abs((covered.get(b)??0)-(b.end-b.start))>1e-7))return;
  const pieces:PatternPiece[]=[];
  const panels:typeof design.panels=[];
  for(const [id,{piece,copy}] of parts)if(frames.get(id)!.front){
    pieces.push({...piece,pieceKey:id,cutQty:1,constructionMarks:piece.constructionMarks
      ?.filter(m=>m.copy===undefined||m.copy===copy).map(m=>({...m,copy:0}))});
    panels.push({...design.panels.find(a=>a.id===piece.pieceKey)!,id,quantity:1});
  }
  const raw=registerCuts({...p,pieces,draftSpec:{...spec,componentDesign:{...design,panels}},
    constructionGraph:{version:1,sizes:[{...g,joins,finishes}]}},'open');
  if(!raw)return;
  const plane:Point[]=[],faces:SewnPanel[]=[],backs:SewnPanel[]=[];
  const hosts=new Map<SewnPanel,SewnPanel>();
  const copies=new Map<number,number>(),source:number[]=[];
  const seams=(id:string)=>g.joins.filter(j=>key(j.a)===id||key(j.b)===id).map(j=>j.id);
  const free=(id:string,panel:SewnPanel)=>{
    const paths=g.finishes.filter(f=>key(f.ref)===id).map(f=>rails.get(f.ref)!.p);
    return panel.outline.slice(0,-1).filter((i,k)=>{
      const a=panel.paper[i],b=panel.paper[panel.outline[k+1]];
      return paths.some(path=>near(a,path)&&near(b,path)&&
        near({x:(a.x+b.x)/2,y:(a.y+b.y)/2},path,raw.tolerance+.001));
    });
  };
  for(const q of raw.panels){
    const id=q.piece,f=frames.get(id)!,part=parts.get(id)!;
    q.piece=part.piece.pieceKey;q.copy=part.copy;q.seams=seams(id);
    q.free=free(id,q);
    if(f.sign<0)for(let i=0;i<q.triangles.length;i+=3)
      [q.triangles[i],q.triangles[i+1]]=[q.triangles[i+1],q.triangles[i]];
    for(const [k,i] of q.particles.entries()){
      const xy=f.place(q.paper[k]);
      if(plane[i]&&dist(plane[i],xy)>.001)return;
      plane[i]=xy;
    }
    faces.push(q);
    const twin=pair.get(id);
    if(!twin)continue;
    const t=frames.get(twin)!,b=parts.get(twin)!;
    if(!samePath(close(part.piece.verticesMm.map(f.place)),close(b.piece.verticesMm.map(t.place))))return;
    const rear:SewnPanel={...q,copy:b.copy,piece:b.piece.pieceKey,seams:seams(twin),
      paper:q.particles.map(i=>t.paper(plane[i])),
      particles:q.particles.map(i=>{
        if(!copies.has(i)){copies.set(i,source.length+raw.count);source.push(i);}
        return copies.get(i)!;
      }),
      grain:{x:b.piece.grainlineEnd.x-b.piece.grainlineStart.x,y:b.piece.grainlineEnd.y-b.piece.grainlineStart.y}};
    rear.free=free(twin,rear);
    hosts.set(rear,q);backs.push(rear);
  }
  if(plane.length!==raw.count||Object.keys(plane).length!==raw.count||faces.length+backs.length!==parts.size)return;
  return {plane,faces,backs,hosts,source,tolerance:raw.tolerance};
}
