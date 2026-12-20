import {Vector3} from 'three';
import type {Point2D as Point,PatternPiece,UniversalPatternBundle as Pattern} from '../types/pattern';
import {geometryMatches} from '../local/developable/geometry';
import {traceRef} from '../local/graphBuilder';
import type {Swatch} from '../local/developable/clothRelax';
import {registerCuts,type SewnPanel} from './placementClosed';
import {hangRegistered,registeredCutsMatch} from './placementOpen';
import {surfaceContact} from './surfaceContact';

const near=(a:number,b:number)=>Math.abs(a-b)<.001;
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
type Mount={piece:PatternPiece;copy:number;x:number;y:number;seams:string[];rear:boolean};
type Sample={ids:number[];weights:number[];gap:number};

// Only tabs shown at their *released* setting have a flat development.
// A threaded keeper needs its own folded path. Never flatten a buckle,
// a rolled garment, a dart or an intentional fold to get a preview.
export function mountedCandidate(p:Pattern){
  const d=p.draftSpec?.componentDesign;
  return !!(d?.drafting&&d.features?.length&&d.motion?.length===d.features.length&&
    !d.drafting.separate.length&&!d.drafting.states?.length&&!d.drafting.shaping?.length&&
    !d.fill&&!d.freeform&&!d.joins.length&&!d.lofts?.length&&!d.patchPocket&&!d.fit&&!d.bomber&&
    !d.insertFrame&&!d.ornaments?.length&&!d.embroidery?.length&&
    d.finishes.length&&d.finishes.every(f=>f.treatment==='hem'||f.treatment==='bind')&&
    d.features.every(f=>f.kind==='tab'&&(f.fastener==='snap'||f.fastener==='button')));
}

// Recover each mount's translation by walking *both* issued stitch
// polylines. Check motion and aperture stations independently. A moved
// stud, changed backing or missing attachment invalidates this assembly.
function recover(p:Pattern){
  const spec=p.draftSpec!,d=spec.componentDesign!;
  const g=p.constructionGraph?.sizes.find(g=>g.size===p.baseSize);
  const motion=d.motion!,n=motion.length;
  const host=p.pieces.find(a=>a.pieceKey===motion[0].panel);
  if(!host||host.cutQty!==1||!g||!p.validation.passed||g.blockers.length||g.separateItems?.length||
    p.pieces.length!==2*n+1||g.joins.length!==3*n||g.openings.length!==n||
    g.finishes.length!==d.finishes.length+3*n||d.panels.length!==p.pieces.length)return;
  const base:Pattern={...p,pieces:[host],draftSpec:{...spec,componentDesign:{...d,
    panels:d.panels.filter(q=>q.id===host.pieceKey),features:undefined,motion:undefined}},
    constructionGraph:{version:1,sizes:[{...g,joins:[],openings:[],finishes:g.finishes.filter(f=>f.ref.piece===host.pieceKey)}]}};
  if(!registeredCutsMatch(base))return;
  const mounts:Mount[]=[];
  for(const piece of p.pieces){
    if(piece===host)continue;
    const {pieceKey:id,widthMm:w,heightMm:h}=piece;
    const panel=d.panels.find(q=>q.id===id);
    const rear=piece.fabricZone==='Interfacing';
    if(!panel||panel.material!==piece.fabricZone||panel.quantity!==piece.cutQty||
       piece.cutQty!==(rear?2:1)||!piece.geometry||piece.darts.length||piece.cutOnFold||piece.mirror||
       !geometryMatches(piece.geometry,piece.verticesMm,piece.pathD)||
       piece.verticesMm.length!==4||piece.verticesMm.some(({x,y},i)=>
         !near(x,[0,w,w,0][i])||!near(y,[0,0,h,h][i])))return;
    for(let copy=0;copy<piece.cutQty;copy++){
      const seam=g.joins.find(({a})=>a.piece===id&&a.copy===copy);
      if(!seam||seam.overlay!=='both'||seam.orientation!=='same'||seam.easeRatio!==1||
         seam.a.kind!==(rear?'rim':'line')||seam.b.kind!=='line'||seam.b.piece!==host.pieceKey||seam.b.copy!==0||
         !g.finishes.some(({ref:r})=>r.kind==='rim'&&r.piece===id&&r.copy===copy&&r.start===0&&r.end===4))return;
      const a=traceRef(seam.a,piece),b=traceRef(seam.b,host);
      if(a.length!==5||b.length!==5)return;
      const x=b[0].x-a[0].x,y=b[0].y-a[0].y;
      if(a.some((q,i)=>!near(q.x+x,b[i].x)||!near(q.y+y,b[i].y)))return;
      mounts.push({piece,copy,x,y,seams:[seam.id],rear});
    }
  }
  const remaining=new Set(mounts);
  for(const [i,m] of motion.entries()){
    const f=d.features![i],anchor=m.anchorMm,[x,y]=m.axis;
    if(f.kind!=='tab'||!anchor||f.fastener!==m.kind||m.panel!==host.pieceKey||m.copy!==0||
        !near(f.overlapMm,m.minMm)||!near(f.travelMm,m.maxMm-m.minMm)||!near(m.positionsMm.at(-1)!,m.maxMm))return;
    const hasOpening=g.openings.some(o=>{
      const r=o.refs[0];
      return r?.kind==='line'&&r.piece===m.panel&&r.copy===0&&r.points.length===2&&near(o.minimumMm,m.maxMm)&&
        near(r.points[0].x,x)&&near(r.points[1].x,x+m.maxMm)&&r.points.every(p=>near(p.y,y));
    });
    if(!hasOpening)return;
    const take=(rear:boolean,left:number,width:number,height:number)=>{
      const q=[...remaining].find(a=>a.rear===rear&&near(a.x,left)&&near(a.y,y-height/2)&&
        near(a.piece.widthMm,width)&&near(a.piece.heightMm,height));
      return q&&remaining.delete(q);
    };
    if(!take(false,x-anchor,anchor+m.maxMm+f.overlapMm,f.widthMm)||
       !take(true,x-anchor-4,anchor+8,f.widthMm+8)||
       !take(true,x+m.maxMm-anchor/2-4,anchor+8,f.widthMm+8))return;
  }
  if(remaining.size)return;
  return {base,mounts};
}

// Intersect each support triangle with the physical fabric footprint.
// The resulting vertices retain local paper coordinates AND barycentric
// material coordinates. No shortcut between corners across a draped fold.
function attach(host:SewnPanel,m:Mount,samples:Sample[],thickness:number){
  const {x,y,piece,rear,copy,seams}=m,w=piece.widthMm,h=piece.heightMm;
  const mm=rear?.6:thickness,offset=(mm+thickness)/2;
  const gap=rear?offset:-offset;
  const paper:Point[]=[],particles:number[]=[],triangles:number[]=[];
  const known=new Map<string,number>();
  let area=0;
  for(let k=0;k<host.triangles.length;k+=3){
    const face=host.triangles.slice(k,k+3),base=face.map(i=>host.paper[i]),ids=face.map(i=>host.particles[i]);
    let ring=base;
    for(const signed of [(p:Point)=>p.x-x,(p:Point)=>x+w-p.x,(p:Point)=>p.y-y,(p:Point)=>y+h-p.y]){
      const clipped:Point[]=[];
      for(const [j,p] of ring.entries()){
        const q=ring[(j+1)%ring.length],lo=signed(p),hi=signed(q);
        if(lo>=0)clipped.push(p);
        if((lo>=0)!==(hi>=0)){
          const f=lo/(lo-hi);
          clipped.push({x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f});
        }
      }
      ring=clipped;
      if(ring.length<3)break;
    }
    if(ring.length<3)continue;
    const [a,b,c]=base,scale=cross(a,b,c);
    if(!(scale>0))return;
    const indices=ring.map(p=>{
      const id=p.x.toFixed(6)+':'+p.y.toFixed(6);
      const old=known.get(id);
      if(old!==undefined)return old;
      known.set(id,paper.length);
      particles.push(samples.length);
      samples.push({ids,weights:[cross(p,b,c)/scale,cross(a,p,c)/scale,cross(a,b,p)/scale],gap});
      return paper.push({x:p.x-x,y:p.y-y})-1;
    });
    for(let j=2;j<indices.length;j++){
      const face=[indices[0],indices[j-1],indices[j]];
      const size=cross(paper[face[0]],paper[face[1]],paper[face[2]])/2;
      if(size<=1e-9)continue;
      triangles.push(...face);area+=size;
    }
  }
  if(Math.abs(area-w*h)>.001||new Set(triangles).size!==paper.length)return;
  const perimeter=({x,y}:Point)=>near(y,0)?x:near(x,w)?w+y:near(y,h)?2*w+h-x:near(x,0)?2*(w+h)-y:Infinity;
  const outline=paper.map((_,i)=>i).filter(i=>isFinite(perimeter(paper[i]))).sort((a,b)=>perimeter(paper[a])-perimeter(paper[b]));
  if(outline.length<4)return;
  outline.push(outline[0]);
  const panel:SewnPanel={piece:piece.pieceKey,copy,particles,paper,area,triangles,outline,side:rear?-1:1,seams,free:[],
    grain:{x:piece.grainlineEnd.x-piece.grainlineStart.x,y:piece.grainlineEnd.y-piece.grainlineStart.y},
    backing:{host:host.piece,hostCopy:host.copy,level:rear?2:1,thicknessMm:mm,offsetMm:offset}};
  host.seams.push(...seams);
  return panel;
}

// Natural face winding points toward the reverse in the hanging solver.
// Solve the inside and outside support planes independently so a crease
// cannot force a reinforcement through the corresponding outer tab.
export function placeMounted(p:Pattern,swatch:Swatch,
  normals:(points:Vector3[],panels:SewnPanel[],sign:number)=>Vector3[][],
  miter:(incident:Vector3[])=>Vector3){
  const plan=recover(p);
  if(!plan)return;
  const cuts=registerCuts(plan.base,'open');
  if(!cuts||cuts.panels.length!==1)return;
  const host=cuts.panels[0];
  if(host.particles.some((id,i)=>id!==i))return;
  const pose=hangRegistered(host.paper,[host],host.outline.slice(0,-1),swatch,cuts.tolerance);
  if(!pose)return;
  const panels=[host],samples:Sample[]=host.paper.map((_,i)=>({ids:[i],weights:[1],gap:0}));
  const radii=host.paper.map(()=>swatch.thicknessMm/2),depths=host.paper.map(()=>0);
  for(const m of plan.mounts){
    const q=attach(host,m,samples,swatch.thicknessMm);
    if(!q||samples.length>10000)return;
    panels.push(q);
    for(const _ of q.particles){radii.push(q.backing!.thicknessMm/2);depths.push(q.backing!.level);}
  }
  const faces=panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]));
  let layerPenetrationMm=0,maxStrain=0,rmsStrain=0;
  function evaluate(x:Float32Array){
    const points=host.paper.map((_,i)=>new Vector3().fromArray(x,i*3));
    const front=normals(points,[host],-1).map(miter),back=normals(points,[host],1).map(miter);
    const lifted=samples.map(({ids,weights,gap})=>{
      const surface=gap>0?back:front;
      const q=new Vector3();
      for(const [i,id] of ids.entries()){
        q.addScaledVector(points[id],weights[i]);
        q.addScaledVector(surface[id],weights[i]*Math.abs(gap));
      }
      return q;
    });
    const position=Float32Array.from(lifted.flatMap(q=>q.toArray()));
    if(!position.every(Number.isFinite))return;
    const contact=surfaceContact(position,faces);
    layerPenetrationMm=Math.max(layerPenetrationMm,contact.layerPenetration(radii,depths));
    if(!(layerPenetrationMm<=.015)||contact.intersections())return;
    for(const {triangles:t,paper,particles} of panels){
      let sum=0;
      for(let i=0;i<t.length;i++){
        const a=t[i],b=t[i-i%3+(i+1)%3],u=paper[a],v=paper[b];
        const strain=Math.abs(lifted[particles[a]].distanceTo(lifted[particles[b]])/Math.hypot(v.x-u.x,v.y-u.y)-1);
        maxStrain=Math.max(maxStrain,strain);
        sum+=strain*strain;
      }
      rmsStrain=Math.max(rmsStrain,Math.sqrt(sum/t.length));
    }
    if(maxStrain<.5&&rmsStrain<.06)return position;
  }
  const rest=evaluate(pose.rest),draped=evaluate(pose.draped);
  if(!rest||!draped)return;
  const layers={pressureScale:undefined,copies:plan.mounts.length,particles:samples.length,levels:2,layerPenetrationMm,maxStrain,rmsStrain,
    maxLiningTravelMm:0,freeLiningParticles:0};
  return {layers,open:{...pose,rest,draped,panels,metrics:{...pose.metrics,particles:samples.length}}};
}
