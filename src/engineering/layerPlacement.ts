import {lapSurface} from './lapSurface';
import * as T from 'three';
import {loopRibbon} from './loopMesh';
import {traceRef} from '../local/graphBuilder';
import {walkLayeredShell} from './placementLayers';
import type {PatternPiece, UniversalPatternBundle as Pattern, Point2D as Point} from '../types/pattern';
import {textileGeometry,type SewnSurface} from './sewnSurface';
import type {FabricPose} from '../utils/sewnForms';

const pt=(x:number,y:number)=>({x,y});
const vector=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const tag=(piece:string,copy:number)=>piece+':'+copy;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
type Window={x:number;y:number;w:number;h:number;maxMm:number;index:number;reverse:boolean};
type Anchor={
  piece:PatternPiece; copy:number; face:number;
  toHost:(p:Point)=>Point;
  depth:number; folded?:boolean;
  holes:Window[];
};
export type OpeningTrack={
  index:number;mm:number;path:T.Vector3[];across:T.Vector3[];normals:T.Vector3[];width:number;
};

/** Strip fitted to the *walked* outline. Return the outside normal too so
 * the same registration can be used for the lining, a window and hardware. */
function perimeter(face:PatternPiece) {
  const ring=[face.verticesMm[0],...face.verticesMm.slice(1).reverse(),face.verticesMm[0]];
  const stops=[0];
  for(let i=1;i<ring.length;i++)stops.push(stops[i-1]+distance(ring[i-1],ring[i]));
  const length=stops.at(-1)!;
  function frame(x:number){
    // The drafted band uses the integrated curve length. Sampling the
    // display mesh shortens a curved perimeter by a fraction of a mm.
    x=Math.max(0,Math.min(length,x));
    let a=0,b=ring.length-1;
    while(b>a+1){const k=(a+b)>>1;if(stops[k]<x)a=k;else b=k;}
    const span=stops[b]-stops[a],u=(x-stops[a])/span;
    const dx=ring[b].x-ring[a].x,dy=ring[b].y-ring[a].y;
    const point=vector(ring[a].x+dx*u-face.widthMm/2,face.heightMm/2-ring[a].y-dy*u,0);
    // Average the incident tangents at corners for the layer offset.
    const normal=vector(-dy,-dx,0).normalize();
    if(u>.999999 || u<.000001){
      const i=u>.999999?b:a;
      const j=(i+ring.length-2)%(ring.length-1),k=(i+1)%(ring.length-1);
      normal.copy(vector(ring[j].y-ring[i].y,ring[j].x-ring[i].x).normalize())
        .add(vector(ring[i].y-ring[k].y,ring[i].x-ring[k].x).normalize()).normalize();
    }
    return {point,normal};
  }
  return {stops,frame,length};
}

const plans=new WeakMap<Pattern,ReturnType<typeof registration>>();
function registration(pattern:Pattern) {
  const design=pattern.draftSpec?.componentDesign;
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!design||!graph||design.fill)return;
  const backing=design.joins.filter(j=>j.overlay);
  const hosts=design.panels.filter(p=>!backing.some(j=>j.a.panel===p.id)&&!(design.features&&p.id.startsWith('at-')));
  const band=hosts.find(p=>p.form.kind==='band');
  const form=band?.form.kind==='band'?band.form:undefined;
  const pieces=new Map(pattern.pieces.map(p=>[p.pieceKey,p]));
  const joins=design.joins.filter(j=>!j.overlay);
  if(joins.some(j=>j.mode!=='match'||j.a.window||j.b.window||j.a.through||j.b.through||'section' in j.a||'section' in j.b))return;
  const shell=hosts.length>2?walkLayeredShell(graph,hosts,pieces):undefined;
  if(!shell&&!design.features?.length&&!backing.length)return;
  const face=shell?.face??pieces.get(form?.profile??hosts[0]?.id);
  if(!face?.geometry)return;
  if(!shell){
    if(face.cutQty>2||hosts.length!==(band?2:1)||band&&band.quantity!==1)return;
    if(band&&!joins.some(j=>j.a.panel===band.id&&j.b.panel===band.id&&j.orientation==='opposite'
      &&[j.a.edge,j.b.edge].sort().join('/')==='seamEnd/seamStart'))return;
    for(let i=0;i<face.cutQty;i++)for(const edge of face.geometry.edges) {
      if(face.cutQty===1&&!band)continue;
      const matched=joins.some(j=>{
        const [a,b]=j.a.panel===face.pieceKey&&j.a.copy===i?[j.a,j.b]:[j.b,j.a];
        return a.panel===face.pieceKey&&a.copy===i&&a.edge===edge.id&&(
          band?b.panel===band.id&&b.edge===(i?'far-':'near-')+edge.id&&j.orientation===(i?'same':'opposite'):
          b.panel===face.pieceKey&&b.copy!==i&&b.edge===edge.id&&j.orientation==='same');
      });
      if(!matched)return;
    }
  }
  const wrap=perimeter(face);
  const anchors=new Map<string,Anchor>();
  const stack=new Map<string,number>();
  for(const host of hosts)for(let i=0;i<host.quantity;i++){
    const piece=pieces.get(host.id);
    if(!piece||piece.cutQty!==host.quantity || (host===band&&Math.abs(piece.widthMm-wrap.length)>.5))return;
    const slot=shell?.placements.get(tag(host.id,i))??{face:host===band?0:i?-1:1,toHost:(p:Point)=>p};
    anchors.set(tag(host.id,i),{piece,copy:i,...slot,depth:0,holes:[]});
  }
  for(const {a,b,mode,orientation} of backing) {
    const host=anchors.get(tag(b.panel,b.copy)),piece=pieces.get(a.panel);
    if(!host||!piece||mode!=='match'||orientation!=='same'||piece.verticesMm.length!==host.piece.verticesMm.length||
      piece.verticesMm.some((p,i)=>distance(p,host.piece.verticesMm[i])>.03))return;
    const thickness=Number(piece.materialSpec?.match(/^([\d.]+) mm/)?.[1]??.6);
    const pocket=design.motion?.some(m=>m.kind==='pocket'&&m.apertureMm&&m.panel===a.panel&&m.copy===a.copy);
    const depth=(stack.get(tag(b.panel,b.copy))??.4)+thickness+(pocket?3.25:0);
    stack.set(tag(b.panel,b.copy),depth);
    anchors.set(tag(a.panel,a.copy),{...host,piece,copy:a.copy,depth,holes:[]});
  }

  // An inserted patch uses the common planar frame of its measured path.
  // Only project when every mark agrees with one rigid transform. Other
  // joins need a dedicated solve rather than a guessed accessory pose.
  for(let pass=0;pass<4;pass++)for(const join of graph.joins){
    if(!join.overlay||join.orientation!=='same')continue;
    let {a,b}=join;
    if(!anchors.has(tag(b.piece,b.copy)))[a,b]=[b,a];
    const host=anchors.get(tag(b.piece,b.copy)),piece=pieces.get(a.piece);
    if(!host||!piece||anchors.has(tag(a.piece,a.copy)))continue;
    const local=traceRef(a,piece),fixed=traceRef(b,host.piece);
    if(local.length!==fixed.length||local.length<2)continue;
    const direction=(p:Point[])=>Math.atan2(p[1].y-p[0].y,p[1].x-p[0].x);
    const angle=direction(fixed)-direction(local), c=Math.cos(angle),s=Math.sin(angle);
    const align=({x,y}:Point)=>pt(fixed[0].x+c*(x-local[0].x)-s*(y-local[0].y),fixed[0].y+s*(x-local[0].x)+c*(y-local[0].y));
    if(local.some((p,i)=>distance(align(p),fixed[i])>.05))continue;
    const folded=graph.finishes.some(f=>f.ref.piece===a.piece&&f.kind==='fold')||
      graph.joins.some(j=>j.a.piece===a.piece&&j.b.piece===a.piece&&j.a.copy===j.b.copy&&j.orientation==='opposite');
    const inside=host.piece.fabricZone==='Lining';
    const sleeve=design.motion?.some(m=>m.kind==='cable'&&m.panel===a.piece);
    const depth=host.depth+(sleeve?1:(inside?-1:1)*(piece.fabricZone==='Main'?-1.3:piece.fabricZone==='Lining'?1.65:1.08));
    anchors.set(tag(a.piece,a.copy),{piece,copy:a.copy,face:host.face,toHost:p=>host.toHost(align(p)),depth,folded,holes:[]});
  }
  const motions=(design.motion??[]).filter(m=>m.kind==='zip'||m.kind==='leadPort'||m.kind==='pocket'&&m.apertureMm);
  let slider=0;
  for(const motion of motions) {
    const index=motion.kind==='leadPort'?-1:slider++;
    const root=anchors.get(tag(motion.panel,motion.copy));
    if(!root)return;
    const [x,y]=motion.axis;
    const registered=()=>root.holes.some(h=>Math.abs(h.x+h.w/2-x)<.1&&Math.abs(h.y+h.h/2-y)<.1);
    for(const join of graph.joins) {
      let {a,b}=join;
      if(b.piece!==motion.panel||b.copy!==motion.copy)[a,b]=[b,a];
      if(b.piece!==motion.panel||b.copy!==motion.copy||a.kind!=='line'||b.kind!=='line'||b.points.length!==5)continue;
      const [p,,q]=b.points;
      if(Math.abs((q.x+p.x)/2-x)>.1||Math.abs((q.y+p.y)/2-y)>.1||
        Math.abs(q.x-p.x-(motion.apertureMm?.[0]??motion.maxMm+14))>.2||
        motion.apertureMm&&Math.abs(q.y-p.y-motion.apertureMm[1])>.2)continue;
      const hinge=design.motion?.find(m=>m.kind==='hinge'&&m.panel===motion.panel&&m.copy===motion.copy);
      const info={w:q.x-p.x,h:q.y-p.y,maxMm:motion.maxMm,reverse:!!hinge&&x>hinge.axis[0]};
      if(!registered())root.holes.push({...info,...p,index});
      const layer=anchors.get(tag(a.piece,a.copy));
      if(layer&&!layer.holes.some(h=>distance(h,a.points[0])<.05))layer.holes.push({...info,...a.points[0],index:-1});
    }
    if(!registered())return;
  }
  return {wrap,anchors,face,half:(shell?.depth??form?.depth??Math.max(2,...stack.values())*2+1)/2,flat:!band&&!shell};
}

const corners=(r:Window)=>[pt(r.x,r.y),pt(r.x+r.w,r.y),pt(r.x+r.w,r.y+r.h),pt(r.x,r.y+r.h)];
const hole=(p:Point,r:Window)=>p.x>r.x&&p.y>r.y&&p.x<r.x+r.w&&p.y<r.y+r.h;
const sorted=(v:number[])=>v.sort((a,b)=>a-b).filter((n,i,a)=>!i||n-a[i-1]>.00001);

/** Subdivide along every bend station and the sides of all box openings.
 * A complete rectangle is removed in every through-layer, never in a
 * different physical copy of the same paper pattern. */
export function layeredAssembly(pattern:Pattern,piece:PatternPiece,unit:number):SewnSurface|undefined {
  const wrapped=lapSurface(pattern,piece,unit);
  if(wrapped)return wrapped;
  if(!plans.has(pattern))plans.set(pattern,registration(pattern));
  const plan=plans.get(pattern);
  if(!plan)return;
  const {wrap,anchors,face,half}=plan;
  const instances:FabricPose[]=[];
  const copies=[];
  for(let i=0;i<piece.cutQty;i++) {
    const anchor=anchors.get(tag(piece.pieceKey,i));
    if(!anchor)return;
    const {holes,toHost,depth,folded}=anchor;
    const sleeve=pattern.draftSpec?.componentDesign?.motion?.find(m=>m.kind==='cable'&&m.panel===piece.pieceKey&&m.copy===i);
    const start=sleeve?.anchorMm??0,r=(sleeve?.apertureMm?.[0]??0)/2;
    // Form the two upright walls and the half-round crown at paper length.
    const wall=sleeve?.bendRadiusMm??r;
    const crown=Array.from({length:r?17:0},(_,j)=>start+wall+r*Math.PI*j/16);
    const map=({x,y}:Point)=>{
      const onReturn=folded&&y>piece.heightMm/2;
      let rise=0;
      if(r&&x>start){
        const t=x-start,u=t-wall;
        if(t<=wall){x=start;rise=t;}
        else if(u<=Math.PI*r){x=start+r*(1-Math.cos(u/r));rise=wall+r*Math.sin(u/r);}
        else {const offset=u-Math.PI*r-wall;x=start+2*r+Math.max(0,offset);rise=Math.max(0,-offset);}
      }
      const p=toHost(pt(x,onReturn?piece.heightMm-y:y));
      const gap=depth+rise+(onReturn?-1.1:0);
      if(!anchor.face){
        const {point,normal}=wrap.frame(p.x);
        point.z=half-p.y;
        return {point:point.addScaledVector(normal,-gap).multiplyScalar(unit),normal};
      }
      const point=vector(p.x-face.widthMm/2,face.heightMm/2-p.y,anchor.face*(half-gap));
      return {point:point.multiplyScalar(unit),normal:vector(0,0,anchor.face)};
    };
    const paper:Point[]=[],index:number[]=[];
    const cornerVector=(p:Point)=>new T.Vector2(p.x,p.y);
    let outline=piece.verticesMm;
    if(anchor.face&&!folded&&!r) {
      const outer=piece.verticesMm.map(cornerVector),inner=holes.map(r=>corners(r).map(cornerVector));
      paper.push(...outer,...inner.flat());
      index.push(...T.ShapeUtils.triangulateShape(outer,inner).flat().reverse());
    } else {
      const origin=toHost(pt(0,0)),axis=toHost(pt(1,0));
      const turns=anchor.face?(r?[start,...crown,start+2*wall+Math.PI*r]:[]):wrap.stops.map(s=>(s-origin.x)/(axis.x-origin.x))
        .filter(x=>x>0&&x<piece.widthMm);
      const xs=sorted([0,...turns,piece.widthMm,...holes.flatMap(r=>[r.x,r.x+r.w])]);
      const ys=sorted([0,piece.heightMm,...(folded?[piece.heightMm/2]:[]),...holes.flatMap(r=>[r.y,r.y+r.h])]);
      if(xs.length*ys.length>50000)return;
      const ids=new Map<number,number>();
      const vertex=(j:number,k:number)=>{
        const id=k*xs.length+j;
        if(!ids.has(id))ids.set(id,paper.push(pt(xs[j],ys[k]))-1);
        return ids.get(id)!;
      };
      for(let k=1;k<ys.length;k++)for(let j=1;j<xs.length;j++) {
        const mid=pt((xs[j]+xs[j-1])/2,(ys[k]+ys[k-1])/2);
        if(holes.some(r=>hole(mid,r)))continue;
        const a=vertex(j-1,k-1),b=vertex(j,k-1),c=vertex(j,k),d=vertex(j-1,k);
        index.push(a,d,c,a,c,b);
      }
      outline=[...xs.map(x=>pt(x,0)),...xs.map(x=>pt(x,piece.heightMm)).reverse()];
    }
    if(!index.length)return;
    if(anchor.face<0)index.reverse();
    const seams=pattern.constructionGraph!.sizes.find(g=>g.size===pattern.baseSize)!.joins.filter(j=>
      [j.a,j.b].some(ref=>ref.piece===piece.pieceKey&&ref.copy===i)).map(j=>j.id);
    const geometry=textileGeometry(piece,i,paper.map(p=>map(p).point),paper,index,seams);
    const seamLineGeometry=new T.BufferGeometry().setFromPoints([...outline,outline[0]].map(p=>map(p).point));
    const tracks:OpeningTrack[]=[];
    for(const w of holes.filter(w=>w.index>=0)) {
      const track:OpeningTrack={index:w.index,mm:w.maxMm,width:w.h*unit,path:[],across:[],normals:[]};
      const n=Math.ceil(w.w/1.5);
      for(let j=0;j<=n;j++) {
        const x=w.x+w.w*(w.reverse?1-j/n:j/n);
        const {point,normal}=map(pt(x,w.y+w.h/2));
        const side=map(pt(x,w.y+w.h)).point.sub(point).normalize();
        track.path.push(point);track.across.push(side);track.normals.push(piece.fabricZone==='Lining'?normal.negate():normal);
      }
      tracks.push(track);
    }
    const loops=pattern.draftSpec?.componentDesign?.motion?.filter(m=>
      m.kind==='loop'&&m.panel===piece.pieceKey&&m.copy===i&&m.apertureMm&&m.hardwareMm);
    if(loops?.length)geometry.userData.elastic=loops.map(m=>loopRibbon(m,map,unit));
    geometry.userData.holes=holes;
    if(tracks.length)geometry.userData.openings=tracks;
    const outward=map(pt(piece.widthMm/2,piece.heightMm/2)).normal;
    instances.push({position:vector(),rotation:new T.Euler(),explode:outward.multiplyScalar(depth?.15:.34)});
    copies.push({geometry,seamLineGeometry});
  }
  return {...copies[0],copies,instances,scale:vector(1,1,1),...(plan.flat&&{technical:true as const})};
}
