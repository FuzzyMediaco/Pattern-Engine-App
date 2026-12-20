import {placeCourses} from './placementCourses';
import type {ConstructionJoin, ConstructionRef, PatternPiece, Point2D as Point, UniversalPatternBundle as Pattern} from '../types/pattern';
import {traceRef,measureRef} from '../local/graphBuilder';
import {relaxCloth, fabricSwatch, type ClothPanel} from '../local/developable/clothRelax';
import {triangulateSeam} from '../local/developable/clothMesh';
import {closedCandidate,placeClosed,type RegisteredPanel} from './placementClosed';
import {splitSet,openSet,closedSet} from './placementSets';
import {openCandidate,placeOpen} from './placementOpen';
import {backingCandidate,placeBacked,placeTurned,turnedCandidate} from './placementBackings';
import {bodyContact, bodyLandmarks, bodySection, fitStudy} from './mannequin';

import {mountBandSurfaces} from './bandSurfaces';
type Rim = Extract<ConstructionRef, {kind:'rim'}>;
const tau=2*Math.PI;
const key = (piece:string,copy:number)=>piece+':'+copy;
const tag = (r:ConstructionRef)=>key(r.piece,r.copy);
const distance = (a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp = (x:number)=>Math.max(0,Math.min(x,1));
const lerp = (a:number,b:number,f:number)=>a+(b-a)*f;
const mix = (a:Point,b:Point,t:number)=>({x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)});

function walked(points:Point[]) {
  const d=[0];
  for (let i=1;i<points.length;i++)d.push(d[i-1]+distance(points[i-1],points[i]));
  const length=d.at(-1)!;
  const sample=(fraction:number)=>{
    const distance=clamp(fraction)*length;
    let a=0,b=points.length-1;
    while(b>a+1){const mid=(a+b)>>1;if(d[mid]>distance)b=mid;else a=mid;}
    return mix(points[a],points[b],(distance-d[a])/(d[b]-d[a]||1));
  };
  const project=(mark:Point)=>{
    let best=Infinity,station=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1], b=points[i];
      const f=clamp(((mark.x-a.x)*(b.x-a.x)+(mark.y-a.y)*(b.y-a.y))/((d[i]-d[i-1])**2||1));
      const error=distance(mark,mix(a,b,f));
      if(error<best){best=error;station=lerp(d[i-1],d[i],f);}
    }
    return best<.2?station/length:undefined;
  };
  return {sample,project,length};
}
type Segment = {
  ref:Rim; mate:Rim; join:ConstructionJoin; path:ReturnType<typeof walked>;
  start:Point; end:Point; marks:number[]; target:number;
};
type Panel = {
  piece: PatternPiece; copy:number; right:Segment[]; left:Segment[];
  upper:ReturnType<typeof walked>; lower:ReturnType<typeof walked>;
};
function sidePath(segments:Segment[]) {
  const length=segments.reduce((sum,s)=>sum+s.target,0);
  let at=0;
  const sections=segments.map(s=>{
    const start=at/length;
    at+=s.target;
    return {...s,start,end:at/length};
  });
  const stops=sections.flatMap(s=>[s.start,...s.marks.map(m=>lerp(s.start,s.end,m))]);
  function sample(t:number) {
    const s=sections.find(s=>s.end>=t-1e-8)??sections.at(-1)!;
    let u=clamp((t-s.start)/(s.end-s.start));
    // Preserve both ends and every matching notch while distributing the
    // excess material within each interval on the longer seam only.
    const mode=s.join.mechanics;
    if(s.path.length>s.target&&(mode==='ease'||mode==='gather')){
      const a=s.marks.filter(m=>m<=u).at(-1)??0, b=s.marks.find(m=>m>u)??1;
      if(b>a){
        const q=(u-a)/(b-a), fullness=1-s.target/s.path.length;
        const cycles=mode==='ease'?1:Math.max(2,Math.round((b-a)*s.target/50));
        u-=(b-a)*fullness*Math.sin(q*cycles*tau)/(cycles*tau);
      }
    }
    return s.path.sample(u);
  }
  return {sample,stops,length};
}

/** Discover a closed strip of fabric from directed rim intervals. The
 * walk follows the sewn neighbour, independent of array order, piece name
 * or cut multiplicity. A single cut can close against itself. */
function traverse(pattern:Pattern) {
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!graph?.joins.length||graph.blockers.length||!pattern.validation.passed)return;
  const measured=pattern.draftSpec?.constructionId==='measured-skirt';
  const cards=pattern.pieces.filter(p=>!measured || p.pieceKey==='gore');
  const byKey=new Map(cards.map(p=>[p.pieceKey,p]));
  const fragments=new Map<string,{right:Segment[];left:Segment[]}>();
  for(const piece of cards)for(let i=0;i<piece.cutQty;i++)fragments.set(key(piece.pieceKey,i),{right:[],left:[]});
  let closure: {piece:string;copy:number;mm:number}|undefined;
  for (const join of graph.joins) {
    const {a,b}=join;
    if(!byKey.has(a.piece)||!byKey.has(b.piece))continue;
    if(join.overlay || join.orientation!=='opposite' || a.kind!=='rim'||b.kind!=='rim')return;
    function segment(ref:Rim,mate:Rim) {
      const piece=byKey.get(ref.piece)!;
      const raw=traceRef(ref,piece);
      const right=raw.at(-1)!.y>raw[0].y;
      if(!right)raw.reverse();
      const path=walked(raw);
      const marks=(piece.constructionMarks??[])
        .filter(m=>m.kind==='notch'&&(m.copy===undefined||m.copy===ref.copy)&&m.label===join.id)
        .flatMap(m=>m.points.length?[path.project(m.points[0])]:[])
        .filter((n):n is number=>n!==undefined&&n>1e-5&&n<1-1e-5).sort((a,b)=>a-b);
      return {right,ref,mate,join,path,start:raw[0],end:raw.at(-1)!,marks,target:0};
    }
    const x=segment(a,b),y=segment(b,a);
    if(x.right===y.right || !fragments.has(tag(a)) || !fragments.has(tag(b)))return;
    const target=Math.min(x.path.length,y.path.length);
    if(target<1 || Math.abs(x.path.length-join.easeRatio*y.path.length)>(join.toleranceMm??1.5))return;
    if(x.marks.length!==y.marks.length || x.marks.some((m,i)=>Math.abs(m-y.marks[i])*target>1.5))return;
    for(const data of [x,y]) {
      data.target=target;
      const column=fragments.get(tag(data.ref))!;
      (data.right?column.right:column.left).push(data);
    }
    const index=/^S\d+$/.test(join.id)?Number(join.id.slice(1))-1:-1;
    const zip=pattern.draftSpec?.componentDesign?.joins[index]?.zipperMm;
    if(zip) {
      const host=x.right?x.mate:x.ref;
      closure={piece:host.piece,copy:host.copy,mm:zip};
    }
  }
  // Only use a shaped or folded band if its complete lap is actually
  // registered to this ring. Do not infer a seam from matching dimensions.
  const bands:PatternPiece[]=[];
  const depth=measured?Number(pattern.draftSpec?.options?.bandDepthMm??0):0;
  if(measured) {
    const band=pattern.pieces.find(p=>p.pieceKey==='band');
    if(!band||!depth)return;
    const registered=new Set(graph.joins.flatMap(({a,b})=>{
      const other=a.piece===band.pieceKey?b:b.piece===band.pieceKey?a:null;
      return other&&byKey.has(other.piece)?[tag(other)]:[];
    }));
    if([...fragments.keys()].some(k=>!registered.has(k)))return;
    bands.push(...pattern.pieces.filter(p=>p.pieceKey==='band'||p.pieceKey==='bandCanvas'));
    const mm=Number(pattern.draftSpec?.options?.openingMm);
    if(mm>0)closure={piece:cards[0].pieceKey,copy:0,mm};
  }
  const order:Panel[]=[];
  const seen=new Set<string>();
  const anchor=closure?key(closure.piece,closure.copy):fragments.keys().next().value;
  if(!anchor)return;
  let current=anchor;
  while(!seen.has(current)) {
    const parts=fragments.get(current);
    if(!parts?.right.length||!parts.left.length)return;
    const {left,right}=parts;
    for(const side of [left,right]){
      side.sort((a,b)=>a.start.y-b.start.y);
      if(side.some((s,i)=>tag(s.mate)!==tag(side[0].mate) || i>0&&distance(s.start,side[i-1].end)>.01))return;
    }
    const next=tag(right[0].mate),opposite=fragments.get(next)?.left;
    if(!opposite||opposite.length!==right.length || right.some(s=>!opposite.some(t=>t.join===s.join)))return;
    const {piece:id,copy}=left[0].ref;
    const piece=byKey.get(id)!;
    const n=piece.verticesMm.length;
    const across=(start:number,end:number,reverse=false)=>{
      if(Math.abs((start+n-end)%n)<1e-6)return;
      const points=traceRef({kind:'rim',piece:id,copy,start:start%n,end},piece);
      return walked(reverse?points.reverse():points);
    };
    const upper=across(left[0].ref.end,right[0].ref.start);
    const lower=across(right.at(-1)!.ref.end,left.at(-1)!.ref.start,true);
    if(!upper||!lower||!upper.length||!lower.length)return;
    order.push({piece,copy,left,right,upper,lower});
    seen.add(current);current=next;
  }
  if(current!==anchor||seen.size!==fragments.size||order.length>48)return;
  const waist=order.reduce((sum,p)=>sum+p.upper.length,0);
  if(bands.some(b=>b.cutQty!==1||Math.abs(b.widthMm-waist)>2))return;
  return {order,depth,bands,waist,closure};
}

function pairedCandidate(pattern:Pattern) {
  const design=pattern.draftSpec?.componentDesign;
  if(!design||design.freeform||design.fill!=='loose-fiber'||!design.joins.some(j=>j.turningGapMm))return false;
  const band=design.panels.find(p=>p.form.kind==='band');
  return design.panels.filter(p=>p!==band).every(p=>['panel','outline','ellipse','circle'].includes(p.form.kind))&&
    design.panels.reduce((n,p)=>n+p.quantity,0)===(band?3:2);
}

export function cushionCandidate(pattern:Pattern) {
  return pairedCandidate(pattern)||closedCandidate(pattern);
}
export function placementCandidate(pattern:Pattern) {
  const spec=pattern.draftSpec,design=spec?.componentDesign;
  return cushionCandidate(pattern)||openCandidate(pattern)||backingCandidate(pattern)||turnedCandidate(pattern)||spec?.constructionId==='measured-skirt' ||
    Boolean(spec?.options?.atelierKind==='program' && design && !design.fill && design.joins.length &&
      design.panels.every(p=>p.form.kind==='outline'||p.form.kind==='panel'));
}

export type Surface = {
  piece:string; copy:number; columns:number; rows:number; paper:Point[]; triangles:number[];
  particles:number[]; outline:number[]; seams:string[]; bandStations?:number[];
};

export function quadMesh(rows:number,columns:number,point:(i:number,j:number)=>[number,Point]) {
  const triangles:number[]=[], paper:Point[]=[], particles:number[]=[], outline:number[]=[];
  for(let i=0;i<=rows;i++)for(let j=0;j<=columns;j++) {
    const [particle,p]=point(i,j);
    const k=particles.length;
    particles.push(particle);paper.push(p);
    if(i&&j) {
      const a=k-columns-2,b=k-columns-1,c=k-1;
      if((i+j)%2)triangles.push(a,c,k,a,k,b);else triangles.push(a,c,b,b,c,k);
    }
  }
  for(let j=0;j<columns;j++)outline.push(j);
  for(let i=0;i<rows;i++)outline.push(i*(columns+1)+columns);
  for(let j=columns;j>0;j--)outline.push(rows*(columns+1)+j);
  for(let i=rows;i>=0;i--)outline.push(i*(columns+1));
  return {rows,columns,paper,triangles,particles,outline};
}

// Transfinite interpolation through all four walked rails. Preserves the
// annular waist/hem of a flared sector as well as tapered or curved sides.
function surfaceOf(p:Panel, columns:number, offset:number, circumference:number, stations:number[]) {
  const {upper,lower}=p;
  const left=sidePath(p.left), right=sidePath(p.right);
  const a=upper.sample(0),b=upper.sample(1),c=lower.sample(0),d=lower.sample(1);
  const mesh=quadMesh(stations.length-1,columns,(i,j)=>{
    const u=j/columns,t=stations[i];
    const s=mix(left.sample(t),right.sample(t),u);
    const r=mix(upper.sample(u),lower.sample(u),t);
    const bilinear=mix(mix(a,b,u),mix(c,d,u),t);
    return [i*circumference+(j+offset)%circumference,{x:s.x+r.x-bilinear.x,y:s.y+r.y-bilinear.y}];
  });
  return {...mesh,piece:p.piece.pieceKey,copy:p.copy,seams:[...p.left,...p.right].map(s=>s.join.id)};
}

// Initial cross-section, parameterized by walked length, not by angle.
// Circumferential excess goes into folds. Integrate the corrugated ellipse,
// then normalize its perimeter before assigning the stitch stations.
function section(length:number, fractions:number[], ratio:number, amplitude:number, waves:number, t:number) {
  const n=512, xs:number[]=[],zs:number[]=[],ds=[0];
  for(let k=0;k<=n;k++){
    const theta=tau*k/n-Math.PI;
    const phase=waves*theta+.38*Math.sin(3*theta+.3*t)+.56*Math.cos(5*theta)+.48*t;
    const r=1+amplitude*(Math.sin(phase)+.135*Math.cos(2*phase+.7)+.21*Math.sin(phase-theta));
    xs.push(Math.sin(theta)*r);zs.push(Math.cos(theta)*r*ratio);
    if(k)ds.push(ds[k-1]+Math.hypot(xs[k]-xs[k-1],zs[k]-zs[k-1]));
  }
  const total=ds[n], scale=length/total;
  let k=1;
  const points=fractions.map(f=>{
    const d=clamp(f)*total;
    while(ds[k]<d&&k<n)k++;
    const a=(d-ds[k-1])/(ds[k]-ds[k-1]);
    return [lerp(xs[k-1],xs[k],a)*scale,lerp(zs[k-1],zs[k],a)*scale];
  });
  let chords=0;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    chords+=Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  return points.map(([x,z])=>[x*length/chords,z*length/chords]);
}

const grainOf=(p:PatternPiece)=>({x:p.grainlineEnd.x-p.grainlineStart.x,y:p.grainlineEnd.y-p.grainlineStart.y});
export function placeRing(pattern:Pattern) {
  const spec=pattern.draftSpec;
  if(spec?.constructionId!=='measured-skirt'&&spec?.options?.atelierKind!=='program')return;
  if(!placementCandidate(pattern)||cushionCandidate(pattern))return;
  const loop=traverse(pattern);
  if(!loop)return;
  const {order,depth,bands,waist,closure}=loop;
  const body=bodyLandmarks(pattern);
  const swatch=swatchOf(pattern);
  const sides=order.flatMap(p=>[sidePath(p.left),sidePath(p.right)]);
  const length=sides.reduce((sum,x)=>sum+x.length,0)/sides.length;
  const count=Math.max(16,Math.min(46,Math.ceil(length/23)));
  const stations=[...new Set(sides.flatMap(s=>s.stops).map(x=>Math.round(x*1e7)*1e-7)),1];
  // Split exactly at the registration marks, including the zipper stop.
  for(const f of [body?(body.hipDrop-depth)/length:-1,closure?(closure.mm-depth)/length:-1]){
    if(f>0&&f<1&&stations.every(s=>Math.abs(s-f)>.004))stations.push(f);
  }
  for(let i=1;i<count;i++)if(stations.every(s=>Math.abs(s-i/count)>.4/count))stations.push(i/count);
  stations.sort((a,b)=>a-b);
  const hem=order.reduce((sum,p)=>sum+p.lower.length,0);
  const waves=Math.round(Math.min(17,Math.max(5,hem/(swatch.bend>6?210:swatch.bend<1?395:288))));
  const total=Math.max(88,waves*12);
  const columns=order.map(p=>Math.max(5,Math.round(total*(p.upper.length/waist+p.lower.length/hem)/2)));
  const width=columns.reduce((a,b)=>a+b,0);
  if(width*stations.length>18000)return;
  let start=0;
  const surfaces:Surface[]=order.map((p,i)=>{
    const mesh=surfaceOf(p,columns[i],start,width,stations);
    start+=columns[i];
    return mesh;
  });
  const closed:number[]=[],initial:number[]=[],fixed=new Set<number>();
  const girths:number[]=[];
  const zipperStations:number[]=[];
  let y=-depth, lastRadius=waist/tau;
  for(let i=0;i<stations.length;i++){
    const t=stations[i],drop=depth+t*length;
    const widths=surfaces.flatMap(s=>Array.from({length:s.columns},(_,j)=>{
      const k=i*(s.columns+1)+j;
      return distance(s.paper[k],s.paper[k+1]);
    }));
    const cumulative=[0];
    for(const w of widths)cumulative.push(cumulative.at(-1)!+w);
    const girth=cumulative.pop()!;
    if(!(girth>4))return;
    girths.push(girth);
    const fractions=cumulative.map(d=>d/girth);
    const base=body?bodySection(body,drop):undefined;
    const ratio=base?base.rz/base.rx:1;
    const supply=Math.max(0,girth-(base?.girth??waist));
    const fullness=1-Math.exp(-supply/(waist*1.22));
    const ramp=clamp((drop-depth)/Math.max(75,body?.hipDrop??length*.2));
    const waveHeight=fullness*ramp*(swatch.bend>6?.193:swatch.bend<1?.1:.146);
    const rounded=section(girth,fractions,ratio,0,waves,t);
    const folded=section(girth,fractions,ratio,waveHeight,waves,t);
    const radius=folded.reduce((sum,[x,z])=>sum+Math.hypot(x,z),0)/width;
    if(i){
      const step=length*(t-stations[i-1]);
      y-=Math.sqrt(Math.max(.10*step**2,step**2-(radius-lastRadius)**2));
    }
    lastRadius=radius;
    const shift=base?.z??0;
    for(let j=0;j<width;j++) {
      const [x,z]=rounded[j], [a,b]=folded[j];
      closed.push(x,-drop,z+shift);
      initial.push(a,y,b+shift);
      if(!i)fixed.add(j);
    }
    zipperStations.push(drop);
  }
  const physics:ClothPanel[]=surfaces.map((s,i)=>({...s,grain:grainOf(order[i].piece)}));
  const contact=body?bodyContact(body):undefined;
  const relaxed=relaxCloth(initial,physics,swatch,{fixed,body:contact});
  const draped=Array.from(relaxed.position);
  let seamGapMm=0;
  for(const [i,s] of surfaces.entries()){
    const next=surfaces[(i+1)%surfaces.length];
    for(let row=0;row<=s.rows;row++){
      const a=3*s.particles[row*(s.columns+1)+s.columns];
      const b=3*next.particles[row*(next.columns+1)];
      seamGapMm=Math.max(seamGapMm,Math.hypot(draped[a]-draped[b],draped[a+1]-draped[b+1],draped[a+2]-draped[b+2]));
    }
  }
  // Turn the facing along its measured fold. Both long edges follow the
  // very same waist samples, with a fabric-thickness offset on the return.
  for(const band of bands) {
    const folded=band.heightMm>depth*1.5;
    const rows=folded?4:2;
    const direction=band.pieceKey==='band' ? 1 : -1;
    const lap=surfaces.flatMap(s=>Array.from({length:s.columns},(_,j)=>distance(s.paper[j],s.paper[j+1])));
    const l=[0];
    for(const w of lap)l.push(l.at(-1)!+w);
    const mesh=quadMesh(rows,width,(i,j)=>{
      const k=j%width, f=i/rows;
      const h=depth*(folded?1-Math.abs(1-2*f):f);
      const offset=swatch.thicknessMm*(folded ? 1-2*f : -.2);
      const id=closed.length/3;
      for(const xyz of [closed,draped]) {
        const x=xyz[k*3],z=xyz[k*3+2],r=Math.hypot(x,z)||1;
        xyz.push(x+x*offset/r,-depth+h,z+z*offset/r);
      }
      return [id,{x:band.widthMm*l[j]/l[width],y:band.heightMm*f}];
    });
    if(direction===1)mesh.triangles.reverse();
    surfaces.push({...mesh,piece:band.pieceKey,copy:0,seams:pattern.constructionGraph!.sizes
      .find(g=>g.size===pattern.baseSize)!.joins.filter(j=>[j.a.piece,j.b.piece].includes(band.pieceKey)).map(j=>j.id)});
  }
  if(bands.length&&!mountBandSurfaces(pattern,surfaces,closed,draped,swatch.thicknessMm,quadMesh))return;
  const p=body?clamp((body.hipDrop-depth)/length):0;
  const idx=stations.findIndex(t=>t>=p);
  const hip=idx<=0?girths[0]:lerp(girths[idx-1],girths[idx],(p-stations[idx-1])/(stations[idx]-stations[idx-1]));
  const offset=new Map<string,number>();
  let col=0;
  for(const s of surfaces) {
    offset.set(key(s.piece,s.copy),col>=width?0:col);
    col+=s.columns;
  }
  return {surfaces,closed:Float32Array.from(closed),draped:Float32Array.from(draped),width,depth,offset,
    zipper:closure&&{mm:closure.mm,stations:zipperStations},
    metrics:{...relaxed.metrics,waistMm:waist,hemMm:hem,hipMm:body?hip:undefined,
      seamGapMm,fit:body?fitStudy(body,waist,hip):undefined}};
}
export type RingPlacement=NonNullable<ReturnType<typeof placeRing>>;

function swatchOf(pattern:Pattern) {
  const s=pattern.draftSpec,raw=s?.options??{};
  return fabricSwatch(s?.fabricType??'',{
    warp:Number(raw.swatchWarp),weft:Number(raw.swatchWeft),shear:Number(raw.swatchShear),
    bend:Number(raw.swatchBend),thicknessMm:Number(raw.swatchThicknessMm),friction:Number(raw.swatchFriction),
  });
}

type Skin = {piece:PatternPiece;copy:number};
type Rail = {from:number;to:number;curve:ReturnType<typeof walked>;skin:Skin};

/** Walk both strip edges through the actual registrations, including the
 * final ladder-stitch interval. The far skin can be a second copy or a
 * separate reflected pattern. Do not infer a closure from coincident rims. */
function pairedCushion(pattern:Pattern,pressureScale=1){
  if(!pairedCandidate(pattern)||!pattern.validation.passed)return;
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!graph||graph.blockers.length||graph.finishes.some(f=>f.kind==='opening'))return;
  const design=pattern.draftSpec!.componentDesign!;
  const bandId=design.panels.find(p=>p.form.kind==='band')?.id;
  const band=pattern.pieces.find(p=>p.pieceKey===bandId);
  const skins=pattern.pieces.filter(p=>p!==band).flatMap(piece=>Array.from({length:piece.cutQty},(_,copy)=>({piece,copy})));
  if(skins.length!==2)return;
  const pick=(r:ConstructionRef)=>skins.find(s=>s.piece.pieceKey===r.piece&&s.copy===r.copy);
  const top:Rail[]=[],bottom:Rail[]=[];
  let width=band?.widthMm??0;
  const depth=band?.heightMm??0;
  let closed=!band;
  for(const join of graph.joins){
    let {a,b}=join;
    if(a.kind!=='rim'||b.kind!=='rim'||join.overlay||join.easeRatio!==1)return;
    if(band){
      if(b.piece!==band.pieceKey)[a,b]=[b,a];
      if(b.piece!==band.pieceKey)return;
      if(a.piece===band.pieceKey){
        if(closed||join.orientation!=='opposite')return;
        const ends=[a,b].map(ref=>traceRef(ref,band));
        if(ends.some(r=>Math.abs(Math.abs(r[0].y-r.at(-1)!.y)-depth)>.02))return;
        closed=true;continue;
      }
      const skin=pick(a);
      if(!skin)return;
      const path=traceRef(a,skin.piece),strip=traceRef(b,band);
      const start=strip[0],end=strip.at(-1)!;
      if(Math.abs(start.y-end.y)>.02||Math.abs(end.x-start.x)<.01)return;
      if((start.x>end.x)!==(join.orientation==='opposite'))path.reverse();
      const curve=walked(path);
      const from=Math.min(start.x,end.x),to=Math.max(start.x,end.x);
      if(Math.abs(curve.length-(to-from))>(join.toleranceMm??1.5))return;
      (start.y<depth/2?top:bottom).push({from,to,curve,skin});
    }else{
      if(pick(a)!==skins[0])[a,b]=[b,a];
      if(pick(a)!==skins[0]||pick(b)!==skins[1])return;
      const front=traceRef(a,skins[0].piece),back=traceRef(b,skins[1].piece);
      if(join.orientation==='opposite')back.reverse();
      const curve=walked(front),from=a.start?measureRef({...a,start:0,end:a.start},skins[0].piece):0;
      const to=from+curve.length;
      width=Math.max(width,to);
      top.push({from,to,curve,skin:skins[0]});
      bottom.push({from,to,curve:walked(back),skin:skins[1]});
    }
  }
  if(!closed||!top.length||!bottom.length||top[0].skin===bottom[0].skin)return;
  // Include both seam splits, every chord and intermediate steps on long
  // spans. Merge only station round-off, never a distinct registration.
  const stops=[0,width];
  for(const side of [top,bottom]){
    side.sort((a,b)=>a.from-b.from);
    let d=0;
    for(const [i,r] of side.entries()){
      if(r.skin!==side[0].skin||Math.abs(r.from-d)>.02||distance(r.curve.sample(0),side.at(i-1)!.curve.sample(1))>.03)return;
      for(const point of r.skin.piece.verticesMm){
        const t=r.curve.project(point);
        if(t!==undefined)stops.push(lerp(r.from,r.to,t));
      }
      stops.push(r.from,r.to);

      d=r.to;
    }
    if(Math.abs(d-width)>.02)return;
  }
  const at=(side:Rail[],s:number)=>{
    const r=side.find(r=>s<=r.to+.0001)!;
    return r.curve.sample((s-r.from)/(r.to-r.from));
  };
  const swatch=swatchOf(pattern);
  // Joining two cuts can put an exact registration a fraction of a mm
  // from a disposable curve sample. Never collapse the registration.
  // Remove a neighbouring sample only if both sides retain their shape
  // within the same 0.015 mm chord tolerance as the source curves.
  const marks=new Set([...top,...bottom].flatMap(r=>[r.from,r.to]));
  const sorted=[...new Set(stops)].sort((a,b)=>a-b);
  const corners=[0];
  for(let i=1;i<sorted.length-1;i++){
    const prev=corners.at(-1)!,s=sorted[i],next=sorted[i+1];
    if(!marks.has(s)&&Math.min(s-prev,next-s)<swatch.thicknessMm&&
      [top,bottom].every(side=>distance(at(side,s),mix(at(side,prev),at(side,next),(s-prev)/(next-prev)))<=.015))
      continue;
    if(s>prev+1e-8&&s<width-1e-8)corners.push(s);
  }
  const stations=corners.flatMap((s,i)=>{
    const next=corners[i+1]??width;
    const n=Math.ceil((next-s)/Math.max(18,width/68));
    return Array.from({length:n},(_,j)=>lerp(s,next,j/n));
  });
  if(stations.length<3||stations.length>720)return;
  const rail=(side:Rail[])=>stations.map(s=>at(side,s));
  const near=rail(top),far=rail(bottom);
  if(near.some((p,i)=>Math.abs(p.y-far[i].y)>.05))return;
  const mirror=near.every((p,i)=>Math.abs(p.x+far[i].x-top[0].skin.piece.widthMm)<.05);
  if(!mirror&&near.some((p,i)=>Math.abs(p.x-far[i].x)>.05))return;
  const rig=triangulateSeam({lower:near,upper:far,fractions:stations.map(x=>x/width),lift:depth});
  const initial:number[]=[],panels:RegisteredPanel[]=[];
  const particle=(x:number,y:number,z:number)=>{initial.push(x,y,z);return initial.length/3-1;};
  const seams=(piece:string,copy:number)=>graph.joins.filter(j=>[j.a,j.b].some(a=>a.piece===piece&&a.copy===copy)).map(j=>j.id);
  for(const [side,mesh,root] of [[1,rig.lower,top[0]],[-1,rig.upper,bottom[0]]] as const){
    const {piece,copy}=root.skin;
    const paper:Point[]=[],particles:number[]=[],triangles:number[]=[],outline:number[]=[];
    for(let i=0;i<mesh.vertices.length/3;i++){
      const x=mesh.vertices[i*3],y=mesh.vertices[i*3+2];
      paper.push({x,y});
      const px=(side<0&&mirror?piece.widthMm-x:x)-piece.widthMm/2;
      particles.push(i<mesh.rimCount&&side<0&&!band?panels[0].particles[i]:particle(px,piece.heightMm/2-y,side*depth/2));
      if(i<mesh.rimCount)outline.push(i);
    }
    outline.push(0);
    const t=mesh.triangles;
    for(let i=0;i<t.length;i+=3){
      const a=t[i],b=t[i+1],c=t[i+2];
      const p=paper[a],q=paper[b],r=paper[c];
      const ccw=(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)>0;
      const flip=ccw===(side>0||mirror);
      triangles.push(a,flip?c:b,flip?b:c);
    }
    if(!band){
      // A triangulation can include a diagonal between two rim vertices.
      // Split such internal diagonals separately on each skin. Otherwise
      // identical corner diagonals would fuse both skins through the fill.
      const mids=new Map<number,number>(),n=mesh.rimCount;
      for(let i=0;i<triangles.length;){
        const face=triangles.slice(i,i+3);
        const j=face.findIndex((a,j)=>{
          const b=face[(j+1)%3];
          return a<n&&b<n&&Math.abs(a-b)!==1&&Math.abs(a-b)!==n-1;
        });
        if(j<0){i+=3;continue;}
        const a=face[j],b=face[(j+1)%3],c=face[(j+2)%3],key=Math.min(a,b)*n+Math.max(a,b);
        if(!mids.has(key)){
          mids.set(key,paper.length);
          const p=mix(paper[a],paper[b],.5);
          paper.push(p);
          particles.push(particle((side<0&&mirror?piece.widthMm-p.x:p.x)-piece.widthMm/2,piece.heightMm/2-p.y,0));
        }
        const m=mids.get(key)!;
        triangles.splice(i,3,a,m,c,m,b,c);
      }
    }
    panels.push({paper,particles,triangles,outline,piece:piece.pieceKey,copy,seams:seams(piece.pieceKey,copy),grain:grainOf(piece),side});
  }
  if(band){
    const rows=Math.max(3,Math.min(12,Math.ceil(depth/16)));
    const seam:number[]=[];
    const wall=quadMesh(rows,stations.length,(i,j)=>{
      if(j===stations.length)return [seam[i],{x:width,y:i*depth/rows}];
      const col=j%stations.length,start=panels[0].particles[col],end=panels[1].particles[col];
      const id=i===0?start:i===rows?end:particle(initial[start*3],initial[start*3+1],depth*(.5-i/rows));
      if(!j)seam.push(id);
      return [id,{x:stations[j],y:i*depth/rows}];
    });
    panels.push({...wall,piece:band.pieceKey,copy:0,seams:seams(band.pieceKey,0),grain:grainOf(band),side:0});
  }
  const result=relaxCloth(initial,panels,swatch,{fixed:new Set(),stuffed:true,ticks:28,pressureScale});
  if(!result.metrics.pressure)throw Error('Check the closed edges before applying fill.');
  return {panels,rest:Float32Array.from(initial),filled:Float32Array.from(result.position),metrics:result.metrics};
}
export function placeCushion(pattern:Pattern){
  const original=pairedCushion(pattern);
  if(original)return original;
  return placeClosed(pattern,swatchOf(pattern),true);
}
export type CushionPlacement=NonNullable<ReturnType<typeof placeCushion>>;

// Worker and synchronous fallback must select the same sewn surface.
// Keep the calibrated ring and enclosed-fill models ahead of the open solve.
export function solvePlacement(pattern:Pattern){
  const design=pattern.draftSpec?.componentDesign;
  if(design?.drafting?.separate.length){
    if(!closedCandidate(pattern)&&!openCandidate(pattern))return {};
    const parts=splitSet(pattern);
    if(design.fill){
      const all=parts.map(item=>placeCushion(item));
      const settled=all.filter(q=>!!q);
      if(settled.length===parts.length)return {cushion:closedSet(settled)};
    }else{
      const all=parts.map(item=>placeOpen(item,swatchOf(pattern)));
      const settled=all.filter(q=>!!q);
      if(settled.length===parts.length)return {open:openSet(settled)};
    }
    throw Error('A separate assembly could not be verified. Inspect the individual seams.');
  }
  if(turnedCandidate(pattern)){
    const pair=placeTurned(pattern,swatchOf(pattern));
    if(pair)return pair;
  }
  if(backingCandidate(pattern))return placeBacked(pattern,swatchOf(pattern),pairedCushion);
  if(design?.joins.some(j=>j.mode==='gather')){
    const open=placeCourses(pattern,swatchOf(pattern),quadMesh);
    if(open)return {open};
  }
  const ring=placeRing(pattern);
  if(ring){
    // The fitted grid cannot represent a rim that doubles back or has
    // a deep relief. Re-mesh from the registered cut when it fails.
    // Never drop body constraints or a closure to obtain an easier pose.
    const m=ring.metrics;
    if(!ring.zipper&&!bodyLandmarks(pattern)&&!ring.depth&&openCandidate(pattern)&&
      (m.intersections||m.rmsStrain>.09||m.maxStrain>.8)){
      const open=placeOpen(pattern,swatchOf(pattern));
      if(open)return {open};
    }
    return {ring};
  }
  const cushion=placeCushion(pattern);
  if(cushion)return {cushion};
  return {open:placeOpen(pattern,swatchOf(pattern))};
}
