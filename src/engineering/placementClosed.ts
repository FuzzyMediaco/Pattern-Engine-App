import {Vector3} from 'three';
import type {ConstructionRef,PatternPiece,Point2D as Point,UniversalPatternBundle as Pattern} from '../types/pattern';
import {traceRef} from '../local/graphBuilder';
import {triangulateCut} from '../local/developable/clothMesh';
import {relaxCloth,type ClothPanel,type Swatch} from '../local/developable/clothRelax';
import {surfaceContact} from './surfaceContact';

type Sample={point:Point;id:number};
type Segment={zipperMm?:number;start:number;end:number;samples:Sample[];seam:string};
type RecordPanel={piece:PatternPiece;copy:number;segments:Segment[]};
export type Backing={host:string;hostCopy:number;level:number;thicknessMm:number;offsetMm:number};
export type RegisteredPanel=ClothPanel&{backing?:Backing;piece:string;copy:number;outline:number[];seams:string[];side:number};
export type SewnPanel=RegisteredPanel&{free:number[];area:number;zippers?:{seam:string;mm:number;stations:number[]}[]};
const tag=(piece:string,copy:number)=>piece+':'+copy;
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const invalid=(detail:string):never=>{throw Error(detail);};

export function closedCandidate(pattern:Pattern){
  const design=pattern.draftSpec?.componentDesign;
  if(!design||design.fill!=='loose-fiber'||design.freeform||design.lofts?.length||design.features?.length||
    design.motion?.length||design.patchPocket||design.insertFrame||design.drafting?.shaping?.length||
    design.joins.some(j=>j.mode!=='match'||j.overlay||j.zipperMm||j.a.window||j.b.window)||
    !design.joins.some(j=>j.turningGapMm))return false;
  const count=design.panels.reduce((s,p)=>s+p.quantity,0);
  return count>=2&&count<=24&&design.panels.every(p=>['outline','panel','band','circle','ellipse'].includes(p.form.kind));
}

function rail(points:Point[]){
  const d=[0];
  for(let i=1;i<points.length;i++)d.push(d[i-1]+dist(points[i-1],points[i]));
  const length=d.at(-1)!;
  if(!(length>.01))invalid('A seam has no usable path.');
  return {length,stations:d.map(v=>v/length),project(point:Point){
    let min=.03,station:number|undefined;
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i],x=q.x-p.x,y=q.y-p.y;
      const f=Math.max(0,Math.min(1,((point.x-p.x)*x+(point.y-p.y)*y)/(x*x+y*y||1)));
      const error=dist(point,{x:p.x+f*x,y:p.y+f*y});
      if(error<min){min=error;station=(d[i-1]+f*(d[i]-d[i-1]))/length;}
    }
    return station;
  },at(t:number){
    const i=Math.max(1,d.findIndex(v=>v>=t*length-1e-7));
    const u=(t*length-d[i-1])/(d[i]-d[i-1]);
    return {x:points[i-1].x+u*(points[i].x-points[i-1].x),y:points[i-1].y+u*(points[i].y-points[i-1].y)};
  }};
}

// Resolve registrations independently of the physical order of the pieces.
// Both sides contribute stations. A shared particle joins both sides without
// throwing away their independent paper coordinates or grain directions.
export function registerCuts(pattern:Pattern,mode:'closed'|'open'|'fine'='closed',longBand?:()=>void,zips?:Map<string,number>){
  const open=mode!=='closed',tolerance=mode==='fine'?.06:.12;
  const g=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  if(!g||g.blockers.length||g.separateItems?.length||(!g.joins.length&&!(open&&pattern.pieces.length===1&&pattern.pieces[0].cutQty===1&&g.finishes.length)))return;
  if(!open&&(g.finishes.length||!g.openings.length||!g.openings.every(o=>/turning/i.test(o.label))))return;
  const surfaces=new Map<string,RecordPanel>();
  let total=0;
  for(const piece of pattern.pieces){
    const issued=pattern.draftSpec!.componentDesign!.panels.find(p=>p.id===piece.pieceKey);
    if(!issued||issued.quantity!==piece.cutQty||piece.cutOnFold||piece.darts.length)return;
    for(let copy=0;copy<piece.cutQty;copy++)surfaces.set(tag(piece.pieceKey,copy),{piece,copy,segments:[]});
    total+=piece.widthMm*piece.heightMm*piece.cutQty;
  }
  const target=Math.max(8,Math.min(55,Math.sqrt(total/Math.max(3,surfaces.size))/(mode==='fine'?9:7)));
  const parents:number[]=[];
  const newId=()=>parents.push(parents.length)-1;
  function root(i:number):number{
    while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}
    return i;
  }
  function side(r:ConstructionRef){
    if(r.kind!=='rim')return;
    const panel=surfaces.get(tag(r.piece,r.copy));
    if(!panel)return;
    const path=rail(traceRef(r,panel.piece));
    return {panel,path,start:r.start,end:r.end};
  }
  // Both sewn edges and free hems use the same bound on chord error.
  // A free interval owns its particles. Coincident coordinates alone
  // never establish a seam, even at the ends of a slit.
  function sample(a:ReturnType<typeof rail>,b?:ReturnType<typeof rail>,flip=false,marks:number[]=[]){
    const stops=[...a.stations,...(b?.stations??[]).map(t=>flip?1-t:t)].sort((x,y)=>x-y);
    const samples:Sample[]=[],partner:Sample[]=[];
    const add=(t:number)=>{
      const id=newId();
      samples.push({id,point:a.at(t)});
      if(b)partner.push({id,point:b.at(flip?1-t:t)});
    };
    function refine(lo:number,hi:number){
      let error=tolerance,cut=0;
      for(const path of b?[a,b]:[a]){
        const point=(t:number)=>path===b&&flip?path.at(1-t):path.at(t);
        const p=point(lo),q=point(hi);
        for(const t of stops){
          if(t<=lo+1e-8||t>=hi-1e-8)continue;
          const f=(t-lo)/(hi-lo);
          const delta=dist(point(t),{x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f});
          if(delta>error){cut=t;error=delta;}
        }
      }
      if(cut){refine(lo,cut);refine(cut,hi);return;}
      const n=Math.ceil((hi-lo)*a.length/target);
      for(let i=1;i<=n;i++)add(lo+(hi-lo)*i/n);
    }
    add(0);
    for(const [i,end] of [...marks,1].entries())refine(marks[i-1]??0,end);
    return {samples,partner};
  }
  if(open)for(const finish of g.finishes){
    const entry=side(finish.ref);
    if(!entry||finish.kind==='fold')return;
    const {samples}=sample(entry.path);
    entry.panel.segments.push({start:entry.start,end:entry.end,samples,seam:''});
  }
  for(const join of g.joins){
    const a=side(join.a),b=side(join.b);
    if(!a||!b||join.overlay||join.easeRatio!==1||Math.abs(a.path.length-b.path.length)>(join.toleranceMm??1.5))return;
    const flip=join.orientation==='opposite';
    const marks=(s:typeof a,reverse:boolean)=>!open?[]:(s.panel.piece.constructionMarks??[])
      .filter(m=>m.kind==='notch'&&m.label===join.id&&(m.copy===undefined||m.copy===s.panel.copy)&&m.points.length)
      .map(m=>s.path.project(m.points[0]))
      .filter((x):x is number=>x!==undefined&&x>1e-7&&x<1-1e-7)
      .map(x=>reverse?1-x:x).sort((a,b)=>a-b);
    const x=marks(a,false),y=marks(b,flip);
    if(x.length!==y.length||x.some((v,i)=>Math.abs(v-y[i])*a.path.length>.15))return;
    const {samples,partner}=sample(a.path,b.path,flip,x);
    const zipperMm=zips?.get(join.id);
    if(zipperMm!==undefined){
      // Both ends must correspond to the physical placement marks on both
      // cuts. An engaged coil shares the sewn particles, never a floating rail.
      const marked=(side:typeof a,pts:Sample[])=>[0,1].every(stop=>
        side.panel.piece.constructionMarks?.some(m=>m.copy===side.panel.copy&&m.kind==='placement'&&
          m.label===join.id+(stop?' B':' A')&&m.points.length&&dist(m.points[0],pts[stop?pts.length-1:0].point)<.01));
      if(Math.abs(a.path.length-zipperMm)>1.5||Math.abs(b.path.length-zipperMm)>1.5||
        !marked(a,samples)||!marked(b,partner))return;
    }
    a.panel.segments.push({start:a.start,end:a.end,samples,seam:join.id,zipperMm});
    b.panel.segments.push({start:b.start,end:b.end,samples:flip?partner.reverse():partner,seam:join.id});
  }
  for(const entry of surfaces.values()){
    const {segments,piece}=entry;
    if(!segments.length)return;
    segments.sort((a,b)=>a.start-b.start);
    const n=piece.verticesMm.length;
    for(const [i,part] of segments.entries()){
      const prior=segments.at(i-1)!;
      const a=prior.samples.at(-1)!,b=part.samples[0];
      if(Math.abs(prior.end%n-part.start)>.0001||dist(a.point,b.point)>.02)return;
      parents[root(a.id)]=root(b.id);
    }
  }
  const labels=new Map<number,number>();
  const panels:SewnPanel[]=[];
  function number(id:number){
    if(!labels.has(id))labels.set(id,labels.size);
    return labels.get(id)!;
  }
  for(const {piece,copy,segments} of surfaces.values()){
    const free:number[]=[];
    const samples:Sample[]=[];
    const zippers:NonNullable<SewnPanel['zippers']>=[];
    for(const segment of segments){
      if(segment.zipperMm)zippers.push({seam:segment.seam,mm:segment.zipperMm,
        stations:segment.samples.map((_,i)=>samples.length+i)});
      for(const point of segment.samples.slice(0,-1)){
        if(!segment.seam)free.push(samples.length);
        samples.push(point);
      }
    }
    const rim=samples.length;
    for(const z of zippers)if(z.stations.at(-1)===rim)z.stations[z.stations.length-1]=0;
    if(rim<3||rim>260){
      if(rim>260&&pattern.draftSpec!.componentDesign!.panels.find(p=>p.id===piece.pieceKey)?.form.kind==='band')longBand?.();
      return;
    }
    const mesh=triangulateCut(samples.map(s=>s.point));
    const particles=samples.map(s=>number(root(s.id)));
    const paper=samples.map(s=>s.point);
    for(let i=rim;i<mesh.vertices.length/3;i++){
      paper.push({x:mesh.vertices[3*i],y:mesh.vertices[3*i+2]});
      particles.push(number(newId()));
    }
    const triangles=Array.from(mesh.triangles);
    // Two independent skins can have the same diagonal at a stitched
    // corner. Give each its own midpoint, never a false internal seam.
    const mids=new Map<number,number>();
    for(let i=0;i<triangles.length;){
      const face=triangles.slice(i,i+3);
      const index=face.findIndex((a,j)=>{
        const b=face[(j+1)%3];
        return a<rim&&b<rim&&Math.abs(a-b)!==1&&Math.abs(a-b)!==rim-1;
      });
      if(index<0){i+=3;continue;}
      const a=face[index],b=face[(index+1)%3],c=face[(index+2)%3];
      const key=Math.min(a,b)*rim+Math.max(a,b);
      if(!mids.has(key)){
        mids.set(key,paper.length);
        paper.push({x:(paper[a].x+paper[b].x)/2,y:(paper[a].y+paper[b].y)/2});
        particles.push(number(newId()));
      }
      const m=mids.get(key)!;
      triangles.splice(i,3,a,m,c,m,b,c);
    }
    let area=0;
    for(let i=0;i<rim;i++){
      const a=paper[i],b=paper[(i+1)%rim];
      area+=a.x*b.y-b.x*a.y;
    }
    panels.push({particles,paper,triangles,piece:piece.pieceKey,copy,...(zippers.length&&{zippers}),area:Math.abs(area/2),
      grain:{x:piece.grainlineEnd.x-piece.grainlineStart.x,y:piece.grainlineEnd.y-piece.grainlineStart.y},
      free,seams:[...new Set(segments.map(s=>s.seam).filter(Boolean))],outline:[...samples.keys(),0],side:0});
  }
  if(labels.size>6500||labels.size<4)return;
  return {panels,count:labels.size,tolerance};
}

function flip(p:SewnPanel){
  const t=p.triangles;
  for(let i=0;i<t.length;i+=3)[t[i],t[i+1]]=[t[i+1],t[i]];
}
export function volume(x:ArrayLike<number>,panels:SewnPanel[]){
  let six=0;
  for(const {particles,triangles:t} of panels)for(let i=0;i<t.length;i+=3){
    const a=3*particles[t[i]],b=3*particles[t[i+1]],c=3*particles[t[i+2]];
    six+=x[a]*(x[b+1]*x[c+2]-x[b+2]*x[c+1])+x[a+1]*(x[b+2]*x[c]-x[b]*x[c+2])+x[a+2]*(x[b]*x[c+1]-x[b+1]*x[c]);
  }
  return six/6;
}

// The seam graph fixes a piecewise metric, but not the fold angles. For
// a closed genus-zero manifold use one cut as a circular boundary. Embed
// both disks harmonically, then lift them onto complementary spherical
// caps proportional to paper area. This is only the seed for the cloth
// solve. No sphere constraint survives into either displayed state.
function seed(panels:SewnPanel[],count:number){
  const mates=new Map<number,{owner:number;forward:boolean;paired:boolean}>();
  const links=panels.map(()=>[] as [number,number][]);
  const adj=Array.from({length:count},()=>[] as [number,number][]);
  let faces=0,total=0;
  for(const [i,panel] of panels.entries()){
    total+=panel.area;
    const {particles,triangles:t,paper}=panel;
    faces+=t.length/3;
    for(let k=0;k<t.length;k+=3)for(let j=0;j<3;j++){
      const u=t[k+j],v=t[k+(j+1)%3],a=particles[u],b=particles[v];
      if(a===b)return;
      const id=Math.min(a,b)*count+Math.max(a,b),prior=mates.get(id);
      if(prior){
        if(prior.paired)return;
        const direction=prior.forward===(a<b)?-1:1;
        links[i].push([prior.owner,direction]);links[prior.owner].push([i,direction]);
        prior.paired=true;
      }else{
        mates.set(id,{owner:i,forward:a<b,paired:false});
        const length=dist(paper[u],paper[v]);
        if(!(length>.001))return;
        adj[a].push([b,1/length]);adj[b].push([a,1/length]);
      }
    }
  }
  if(count-mates.size+faces!==2||[...mates.values()].some(m=>!m.paired))return;
  const sign=new Int8Array(panels.length);
  sign[0]=1;
  const queue=[0];
  for(const i of queue)for(const [other,dir] of links[i]){
    const value=sign[i]*dir;
    if(!sign[other]){sign[other]=value;queue.push(other);}
    if(sign[other]!==value)return;
  }
  if(sign.some(v=>!v))return;
  panels.forEach((p,i)=>{if(sign[i]<0)flip(p);});
  const cut=panels.filter(p=>new Set(p.particles).size===p.particles.length)
    .sort((a,b)=>b.area-a.area)[0];
  if(!cut)return;
  const cap=new Set(cut.particles),fixed=new Set<number>();
  const u=new Float64Array(count),v=new Float64Array(count);
  const rim=cut.outline;
  const stops=[0];
  for(let i=1;i<rim.length;i++)stops.push(stops[i-1]+dist(cut.paper[rim[i-1]],cut.paper[rim[i]]));
  for(let i=0;i<rim.length-1;i++){
    const id=cut.particles[rim[i]],angle=2*Math.PI*stops[i]/stops.at(-1)!;
    fixed.add(id);
    u[id]=Math.cos(angle);v[id]=Math.sin(angle);
  }
  const free=[...u.keys()].filter(i=>!fixed.has(i));
  for(let iter=0;iter<350;iter++){
    let max=0;
    for(const i of free){
      let sx=0,sy=0,sum=0;
      for(const [j,w] of adj[i]){sx+=u[j]*w;sy+=v[j]*w;sum+=w;}
      const dx=sx/sum-u[i],dy=sy/sum-v[i];
      u[i]+=1.54*dx;v[i]+=1.54*dy;
      max=Math.max(max,Math.abs(dx),Math.abs(dy));
    }
    if(max<1e-7)break;
  }
  const x:number[]=[];
  const radius=Math.sqrt(total/(4*Math.PI)),arc=Math.acos(1-2*cut.area/total);
  for(let i=0;i<count;i++){
    const r=Math.hypot(u[i],v[i]);
    const angle=cap.has(i)?arc*r:Math.PI-(Math.PI-arc)*r;
    const s=radius*Math.sin(angle)/(r||1);
    x.push(s*u[i],-s*v[i],radius*Math.cos(angle));
  }
  if(volume(x,panels)<0)for(const p of panels)flip(p);
  return {x,total,cut};
}

// A disk parameterization has an arbitrary spin. Align both displayed
// states to the same flat axes of the reference cut, using the best-fit
// tangents over its full surface rather than one potentially folded corner.
function orient(x:Float32Array,cut:SewnPanel){
  const center=new Vector3(),normal=new Vector3(),right=new Vector3(),up=new Vector3();
  for(let i=0;i<x.length;i+=3)center.add(new Vector3().fromArray(x,i));
  center.multiplyScalar(3/x.length);
  const mx=cut.paper.reduce((s,p)=>s+p.x,0)/cut.paper.length;
  const my=cut.paper.reduce((s,p)=>s+p.y,0)/cut.paper.length;
  for(const [i,id] of cut.particles.entries()){
    const p=new Vector3().fromArray(x,id*3).sub(center);
    normal.add(p);
    right.addScaledVector(p,cut.paper[i].x-mx);
    up.addScaledVector(p,my-cut.paper[i].y);
  }
  const front=right.clone().cross(up).normalize();
  if(front.dot(normal)<0){right.negate();front.negate();}
  right.normalize();
  up.crossVectors(front,right);
  if(up.lengthSq()<.99)invalid('Could not orient the reference cut.');
  for(let i=0;i<x.length;i+=3){
    const p=new Vector3().fromArray(x,i).sub(center);
    x[i]=p.dot(right);x[i+1]=p.dot(up);x[i+2]=p.dot(front);
  }
}

// A matched pair on a continuous band can start at the measured seam
// depth. Use only shared physical rim particles to place the band. Both
// rails must describe the same path in the registration direction.
function bandSeed(pattern:Pattern,panels:SewnPanel[],count:number){
  const band=pattern.draftSpec!.componentDesign!.panels.find(p=>p.form.kind==='band');
  if(!band||panels.length!==3)return;
  const wall=panels.find(p=>p.piece===band.id);
  if(!wall)return;
  const h=Math.max(...wall.paper.map(p=>p.y));
  const x=Array(3*count).fill(NaN) as number[];
  const ends=new Map(wall.particles.map((k,i)=>[k,wall.paper[i].y]));
  for(const p of panels)if(p!==wall){
    const y=ends.get(p.particles[0]);
    if(y===undefined||y!==0&&Math.abs(y-h)>.001)return;
    for(const [i,k] of p.particles.entries()){
      if(ends.has(k)&&Math.abs(ends.get(k)!-y)>.001)return;
      x[3*k]=p.paper[i].x;x[3*k+1]=-p.paper[i].y;x[3*k+2]=h/2-y;
    }
  }
  const rails=[0,h].map(y=>wall.outline.slice(0,-1).filter(i=>Math.abs(wall.paper[i].y-y)<.001)
    .sort((a,b)=>wall.paper[a].x-wall.paper[b].x));
  if(rails.some(r=>r.length<3))return;
  const at=(r:number[],s:number,axis:number)=>{
    const j=r.findIndex(i=>wall.paper[i].x>=s-.00001);
    if(j<0)return NaN;
    const b=r[j],a=r[j-1]??b;
    const t=j?(s-wall.paper[a].x)/(wall.paper[b].x-wall.paper[a].x):0;
    return x[3*wall.particles[a]+axis]*(1-t)+x[3*wall.particles[b]+axis]*t;
  };
  for(const [i,k] of wall.particles.entries()){
    const {x:s,y}=wall.paper[i];
    for(const axis of [0,1]){
      const a=at(rails[0],s,axis),b=at(rails[1],s,axis);
      if(Math.abs(a-b)>.3)return;
      x[3*k+axis]=a+(b-a)*y/h;
    }
    x[3*k+2]=h/2-y;
  }
  if(!x.every(Number.isFinite))return;
  if(volume(x,panels)<0)for(const p of panels)flip(p);
  return x;
}

export function placeClosed(pattern:Pattern,swatch:Swatch,preferBand=false,longBand?:()=>void){
  if(!closedCandidate(pattern)||!pattern.validation.passed)return;
  const registered=registerCuts(pattern,'closed',longBand);
  if(!registered)return;
  const {panels,count}=registered,initial=seed(panels,count);
  if(!initial)return;
  if(preferBand)initial.x=bandSeed(pattern,panels,count)??initial.x;
  const tris=panels.flatMap(p=>p.triangles.map(i=>p.particles[i]*3));
  const fixed=new Set<number>();
  // First remove the seed's angular distortion. The displayed pre-fill
  // pose is a separate zero-pressure equilibrium on the same stitches.
  const fit=relaxCloth(initial.x,panels,swatch,{fixed,stuffed:true,pressureScale:.4,ticks:26});
  const sewn=relaxCloth([...fit.position],panels,swatch,{fixed,stuffed:true,pressureScale:0,ticks:24});
  const fill=relaxCloth([...sewn.position],panels,swatch,{fixed,stuffed:true,ticks:32});
  const rest=Float32Array.from(sewn.position),filled=Float32Array.from(fill.position);
  orient(rest,initial.cut);orient(filled,initial.cut);
  const volumeMm3=volume(filled,panels);
  if(!sewn.metrics.pressure||!fill.metrics.pressure||!(volumeMm3>initial.total**1.5*.001))
    invalid('The sewn cuts do not enclose a stable volume.');
  if(sewn.metrics.intersections||fill.metrics.intersections||surfaceContact(rest,tris).intersections()||
    surfaceContact(filled,tris).intersections())invalid('The cloth crosses itself after fitting the registered seams.');
  if(sewn.metrics.rmsStrain>.09||fill.metrics.rmsStrain>.09||fill.metrics.maxStrain>.8)
    invalid('The sewn cuts would need excessive stretching to hold this pose.');
  return {panels,rest,filled,metrics:{...fill.metrics,volumeMm3}};
}
