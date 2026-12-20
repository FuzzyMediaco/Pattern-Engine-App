import {unchangedRims} from './placementRevolved';
import {unfoldExtensions} from './placementExtensions';
import {mountedCandidate,placeMounted} from './placementMounts';
import {partitionSheet} from './placementPartition';
import {Vector3} from 'three';
import type {PatternPiece,UniversalPatternBundle as Pattern} from '../types/pattern';
import {boundSheet,hangRegistered,placeOpen,registeredCutsMatch,type OpenPlacement} from './placementOpen';
import {placeClosed,registerCuts,volume,type SewnPanel,type RegisteredPanel} from './placementClosed';
import {surfaceContact} from './surfaceContact';
import {fabricSwatch,relaxCloth,type Swatch} from '../local/developable/clothRelax';

const tag=(piece:string,copy:number)=>piece+':'+copy;
const invalid=(reason:string):never=>{throw Error(reason);};
class FoldContactError extends Error {}
const layerKinds=['lining','padding','interfacing'];

// Surface-mounted pockets, windows, edge facings and moving closures
// require their actual cut-outs or hinges. Never strip them to fit a pose.
export function backingCandidate(pattern:Pattern){
  if(mountedCandidate(pattern))return true;
  const d=pattern.draftSpec?.componentDesign;
  if(!d||d.freeform||d.bomber||d.fit||d.lofts?.length||d.motion?.length||d.insertFrame||d.patchPocket||
    d.ornaments?.length||d.embroidery?.length||!unchangedRims(pattern)||d.drafting?.states?.length||
    d.features?.some(f=>!layerKinds.includes(f.kind))||pattern.draftSpec?.closures?.length||
    (!d.joins.some(j=>!j.overlay)&&!boundSheet(pattern))||!(d.features?.length||d.joins.some(j=>j.overlay))||
    d.joins.some(j=>j.mode!=='match'||j.a.window||j.b.window||j.zipperMm||j.ratio!==undefined&&j.ratio!==1))return false;
  if(!d.fill&&(!d.finishes.length||d.panels.some(p=>p.form.kind==='band')))return false;
  return d.panels.every(p=>['outline','panel','circle','ellipse','band','frustum'].includes(p.form.kind));
}

type Layer={free?:number[];piece:PatternPiece;copy:number;host:string;joins:string[];mm:number;intervals:[number,number][]};

// Overlay A consumes its own perimeter. B remains available for the host
// seam or finish. Match the authored spans to the actual graph before
// extracting the host surface. This does not change the saved project.
function register(pattern:Pattern,swatch:Swatch){
  const spec=pattern.draftSpec!,d=spec.componentDesign!;
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!pattern.validation.passed||!graph||graph.blockers.length||graph.separateItems?.length||
      !registeredCutsMatch(pattern,true))return;
  const pieces=new Map(pattern.pieces.map(p=>[p.pieceKey,p]));
  const children=new Set(d.joins.filter(j=>j.overlay).map(j=>j.a.panel));
  if(!children.size||d.finishes.some(f=>children.has(f.edge.panel)))return;
  const hosts=d.panels.filter(p=>!children.has(p.id));
  const overlays=new Map<string,Layer>(),stacks=new Map<string,Layer[]>();
  const declared=new Map<string,{host:string;mm:number}>();
  // Feature-generated flat linings and supports carry an explicit material
  // thickness. Honour the same defaults used at cutting time and require
  // each issued backing, even if one was deleted from a loaded graph.
  for(const feature of d.features??[]){
    if(feature.kind!=='lining'&&feature.kind!=='interfacing'&&feature.kind!=='padding')return;
    const targets=hosts.filter(p=>(p.material==='Main'||p.material==='Contrast')&&(!feature.panel||feature.panel===p.id));
    if(!targets.length)return;
    for(const host of targets){
      const id='at-'+feature.kind+'-'+host.id;
      const paper=pieces.get(id);
      const thickness=feature.thicknessMm??(feature.kind==='lining'?.3:feature.kind==='padding'?4:.6);
      if(!paper||!children.has(id)||declared.has(id)||paper.cutQty!==host.quantity||
        paper.fabricZone!==(feature.kind==='lining'?'Lining':'Interfacing')||
        Number(paper.materialSpec?.match(/^([\d.]+) mm /)?.[1])!==thickness)return;
      declared.set(id,{host:host.id,mm:thickness});
    }
  }
  for(const join of graph.joins){
    const {a,b}=join;
    if(a.kind!=='rim'||b.kind!=='rim'||join.easeRatio!==1||children.has(b.piece))return;
    if(!join.overlay){if(children.has(a.piece))return;continue;}
    if(join.overlay!=='b'||join.orientation!=='same'||a.start!==b.start||a.end!==b.end)return;
    const piece=pieces.get(a.piece),host=pieces.get(b.piece);
    if(!piece||!host||a.copy<0||a.copy>=piece.cutQty||b.copy<0||b.copy>=host.cutQty||
      !!(piece.mirror&&a.copy%2)!==!!(host.mirror&&b.copy%2)||
      piece.verticesMm.length!==host.verticesMm.length||
      piece.verticesMm.some((p,i)=>Math.hypot(p.x-host.verticesMm[i].x,p.y-host.verticesMm[i].y)>.0001))return;
    const feature=declared.get(a.piece);
    if(feature&&(a.copy!==b.copy||feature.host!==b.piece))return;
    const key=tag(a.piece,a.copy),target=tag(b.piece,b.copy);
    const mm=feature?.mm??(piece.fabricZone==='Lining'?.3:piece.fabricZone==='Interfacing'?.6:swatch.thicknessMm);
    if(!(mm>0&&mm<=20))return;
    const row=overlays.get(key)??{piece,copy:a.copy,host:target,intervals:[],joins:[],mm};
    if(row.host!==target)return;
    row.intervals.push([a.start,a.end]);row.joins.push(join.id);
    overlays.set(key,row);
  }
  for(const piece of pattern.pieces)if(children.has(piece.pieceKey)){
    for(let copy=0;copy<piece.cutQty;copy++){
      const row=overlays.get(tag(piece.pieceKey,copy));
      if(!row)return;
      let at=0;
      for(const [start,end] of row.intervals.sort((a,b)=>a[0]-b[0])){
        if(start!==at||end<=start)return;
        at=end;
      }
      if(at!==piece.verticesMm.length)return;
      const stack=stacks.get(row.host)??[];
      stack.push(row);stacks.set(row.host,stack);
    }
  }
  // Stack order follows the sewing declarations, independent of display
  // order. Reinforcement sits against the shell, with lining innermost.
  const order=new Map(d.joins.map((j,i)=>[tag(j.a.panel,j.a.copy),i]));
  for(const stack of stacks.values()){
    stack.sort((a,b)=>order.get(tag(a.piece.pieceKey,a.copy))!-order.get(tag(b.piece.pieceKey,b.copy))!);
    if(stack.length>3||stack.slice(0,-1).some(s=>s.piece.fabricZone==='Lining'))return;
  }
  const base:Pattern={...pattern,
    draftSpec:{...spec,componentDesign:{...d,panels:hosts,joins:d.joins.filter(j=>!j.overlay),features:undefined}},
    pieces:pattern.pieces.filter(p=>!children.has(p.pieceKey)),
    constructionGraph:{version:1,sizes:[{...graph,joins:graph.joins.filter(j=>!j.overlay)}]}};
  return {base,stacks};
}

type Plan=NonNullable<ReturnType<typeof register>>;

function stackMesh(shell:SewnPanel[],count:number,plan:Plan,swatch:Swatch){
  const panels=shell.slice(),levels=[shell];
  const source:number[]=[],radii=Array(count).fill(swatch.thicknessMm/2) as number[];
  const depths=Array(count).fill(0) as number[];
  let copies=0;
  const linings=new Map<SewnPanel,Swatch>();
  const previous=shell.slice();
  const surface=Array.from({length:count},(_,i)=>i);
  const stacks=[...plan.stacks.values()];
  // A continuous lining is always the innermost layer. Where a support
  // is omitted on a neighbouring panel, skip that depth without skipping
  // the lining stitch shared by both sides.
  const core=Math.max(...stacks.map(row=>row.filter(r=>r.piece.fabricZone!=='Lining').length));
  for(let level=1;level<=3;level++){
    const next:SewnPanel[]=[],stitch=new Map<number,number>();
    for(const [i,host] of shell.entries()){
      const row=plan.stacks.get(tag(host.piece,host.copy));
      const layer=row?.find((r,k)=>(r.piece.fabricZone==='Lining'?core+1:k+1)===level);
      if(!layer)continue;
      const {piece,copy,joins,mm}=layer,prior=previous[i];
      const offsetMm=prior.backing?prior.backing.offsetMm+(prior.backing.thicknessMm+mm)/2:(swatch.thicknessMm+mm)/2;
      // Share the stitch even where the incident panels have different
      // backing gauges. Keep the thicker ply's clearance at the stitch.
      // The face contact audit below still uses each panel's own gauge.
      const particles=host.particles.map(id=>{
        const existing=stitch.get(id);
        if(existing!==undefined){
          radii[existing]=Math.max(radii[existing],mm/2);
          return existing;
        }
        stitch.set(id,radii.length);
        source.push(surface[id]);radii.push(mm/2);depths.push(level);
        return radii.length-1;
      });
      const panel:SewnPanel={...host,particles,piece:piece.pieceKey,copy,seams:joins.slice(),
        free:layer.free??[],paper:host.paper.map(p=>({...p})),triangles:host.triangles.slice(),
        grain:{x:piece.grainlineEnd.x-piece.grainlineStart.x,y:piece.grainlineEnd.y-piece.grainlineStart.y},
        backing:{host:host.piece,hostCopy:host.copy,level,thicknessMm:mm,offsetMm}};
      if(piece.fabricZone==='Lining')linings.set(panel,fabricSwatch(piece.materialSpec??'',{thicknessMm:mm}));
      for(const id of joins)if(!host.seams.includes(id))host.seams.push(id);
      previous[i]=panel;panels.push(panel);next.push(panel);copies++;
    }
    for(const [id,outer] of stitch)surface[id]=outer;
    if(next.length)levels.push(next);
  }
  if(copies!==[...plan.stacks.values()].flat().length||!copies||radii.length>15000)
    invalid('Could not register every backing copy within the cloth mesh budget.');
  const faces=panels.flatMap(p=>p.triangles.map(i=>3*p.particles[i]));
  return {panels,levels,source,radii,depths,faces,count,copies,linings};
}
type Mesh=ReturnType<typeof stackMesh>;

function inward(points:Vector3[],panels:SewnPanel[]){
  const center=points.reduce((sum,p)=>sum.add(p),new Vector3()).multiplyScalar(1/points.length);
  let signed=0,area=0;
  for(const {triangles:t,particles:ids} of panels)for(let i=0;i<t.length;i+=3){
    const a=points[ids[t[i]]],b=points[ids[t[i+1]]],c=points[ids[t[i+2]]];
    const normal=b.clone().sub(a).cross(c.clone().sub(a));
    area+=normal.length();signed+=normal.dot(a.clone().sub(center));
  }
  if(!(Math.abs(signed)>area*.1))invalid('The shell has no reliable inside for a backing.');
  return signed<0?1:-1;
}

// Each inner surface is offset from the preceding material midplane.
// At a fold a simple normalized average cuts through one or both sides.
// Project onto all incident half-spaces to allow for the turn of cloth.
function normals(points:Vector3[],panels:SewnPanel[],sign:number){
  const incident=Array.from({length:points.length},()=>[] as Vector3[]);
  for(const {triangles:t,particles:ids} of panels)for(let i=0;i<t.length;i+=3){
    const a=ids[t[i]],b=ids[t[i+1]],c=ids[t[i+2]];
    const n=points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a]));
    if(!(n.lengthSq()>1e-10))invalid('A triangle collapsed under the backing.');
    n.normalize().multiplyScalar(sign);
    for(const id of [a,b,c])incident[id].push(n);
  }
  return incident;
}
function miter(incident:Vector3[]){
  const v=incident.reduce((sum,n)=>sum.add(n),new Vector3()).normalize();
  for(let pass=0;pass<80;pass++){
    let moved=false;
    for(const n of incident){
      const short=1-v.dot(n);
      if(short>1e-6){v.addScaledVector(n,short);moved=true;}
    }
    if(!moved)break;
  }
  if(!incident.length||v.length()>5||incident.some(n=>v.dot(n)<.999))
    throw new FoldContactError('A fold leaves too little room for the backing.');
  return v;
}

// A perimeter-basted lining can slip over its support under gravity.
// Work in each cut's material axes, pinning every stitch on the perimeter.
// At a self-seam the two local paper edges can name the same fixed point.
function relaxLining(panel:SewnPanel,swatch:Swatch,mesh:Mesh,points:Vector3[],incident:Vector3[][]){
  const ids=[...new Set(panel.particles)];
  const local=new Map(ids.map((id,i)=>[id,i]));
  const particles=panel.particles.map(id=>local.get(id)!);
  // A hemmed slit on a turned pair stays open. At its ends the seam
  // still pins both plies. Basted overlays keep their full perimeter.
  const free=new Set(panel.free),rim=panel.outline.length-1;
  const fixed=new Set(panel.outline.filter(i=>!free.has(i)||!free.has((i+rim-1)%rim)).map(i=>particles[i]));
  const initial=ids.flatMap(i=>points[i].toArray());
  const {source,count,radii}=mesh;
  const {position}=relaxCloth(initial,[{...panel,particles}],swatch,{fixed,ticks:5,support(x,k){
    const id=ids[k/3],from=source[id-count],p=points[from],gap=radii[id]+radii[from];
    for(const n of incident[from]){
      const correction=gap-((x[k]-p.x)*n.x+(x[k+1]-p.y)*n.y+(x[k+2]-p.z)*n.z);
      if(correction>0){
        x[k]+=n.x*correction;x[k+1]+=n.y*correction;x[k+2]+=n.z*correction;
      }
    }
  }});
  let travel=0;
  for(const [i,id] of ids.entries())if(!fixed.has(i)){
    const p=new Vector3().fromArray(position,3*i);
    travel=Math.max(travel,p.distanceTo(points[id]));
    points[id]=p;
  }
  return {travel,free:ids.length-fixed.size};
}

function fit(mesh:Mesh,x:Float32Array,closed:boolean,settle=false,allowSlip=false,sheet=false,reference?:Float32Array){
  const {count,panels,source,levels,radii,depths,faces}=mesh;
  const points=Array.from({length:count},(_,i)=>new Vector3().fromArray(x,i*3));
  // A cut suspended from a rail has no volume. Its registered front
  // faces the viewer, so backings follow the negative-Z winding.
  const sign=sheet?1:inward(points,levels[0]);
  let maxLiningTravelMm=0,freeLiningParticles=0;
  const pinned=new Map<number,Vector3>();
  for(let level=1;level<levels.length;level++){
    const incident=normals(points,levels.slice(0,level).flat(),sign);
    // On a paired wall each strip quad spans two independently walked
    // faces. Start loose linings half a contact distance farther inside
    // so their edges can settle without grazing intervening facets.
    const loose=allowSlip&&levels[level].every(s=>mesh.linings.has(s));
    for(let i=points.length;depths[i]===level;i++){
      const from=source[i-count],gap=(radii[from]+radii[i])*(loose?1.5:1);
      // At a graded junction, computing an unrelated miter after
      // inflation can reverse short triangles. Transport the verified
      // relaxed offset with each corresponding host point. Reserve 10%
      // clearance for curvature, then recheck contact, turn and strain.
      const step=reference?new Vector3().fromArray(reference,i*3)
        .sub(new Vector3().fromArray(reference,from*3)).multiplyScalar(1.1)
        :miter(incident[from]).multiplyScalar(gap);
      points.push(points[from].clone().add(step));
    }
    if(settle)for(const panel of levels[level]){
      const swatch=mesh.linings.get(panel);
      if(!swatch)continue;
      for(const id of panel.particles)if(!pinned.has(id))pinned.set(id,points[id]);
      const {travel,free}=relaxLining(panel,swatch,mesh,points,incident);
      maxLiningTravelMm=Math.max(maxLiningTravelMm,travel);
      freeLiningParticles+=free;
    }
  }
  const position=Float32Array.from(points.flatMap(p=>p.toArray()));
  if(!position.every(Number.isFinite))invalid('The backing did not settle to a finite shape.');
  const contact=surfaceContact(position,faces);
  // A shared stitch uses the larger bend clearance. Test each incoming
  // face at its own material gauge. Contact comparisons use distinct
  // particle indices on a gauge boundary, with identical world positions.
  const varying=panels.some(p=>p.backing&&p.particles.some(i=>radii[i]!==p.backing!.thicknessMm/2));
  function penetration(){
    if(!varying)return contact.layerPenetration(radii,depths);
    const xyz:number[]=[],radius:number[]=[],level:number[]=[],triangles:number[]=[];
    for(const p of panels){
      const start=radius.length;
      for(const id of p.particles){
        xyz.push(position[3*id],position[3*id+1],position[3*id+2]);
        radius.push(p.backing?p.backing.thicknessMm/2:radii[id]);
        level.push(depths[id]);
      }
      for(const i of p.triangles)triangles.push(3*(start+i));
    }
    return surfaceContact(Float32Array.from(xyz),triangles).layerPenetration(radius,level);
  }
  let layerPenetrationMm=penetration();
  // At a rounded seam a moving interior edge may graze a remote facet
  // between particles. Limit free travel toward the registered pose, then
  // audit every triangle again. Bound the extra BVH work to one retry.
  if(layerPenetrationMm>.015&&maxLiningTravelMm>0){
    const fraction=Math.min(.5,.006/layerPenetrationMm);
    for(const [id,start] of pinned){
      points[id]=start.clone().lerp(points[id],fraction);
      points[id].toArray(position,3*id);
    }
    maxLiningTravelMm*=fraction;
    layerPenetrationMm=penetration();
  }
  if(!(layerPenetrationMm<=.015))throw new FoldContactError('Layers overlap by '+layerPenetrationMm.toFixed(2)+' mm in this pose.');
  if(contact.intersections())throw new FoldContactError('The backing crosses another fabric surface.');
  let rmsStrain=0,maxStrain=0;
  for(const {paper,triangles:t,particles:ids} of panels){
    let squared=0;
    for(let i=0;i<t.length;i+=3){
      const a=ids[t[i]],b=ids[t[i+1]],c=ids[t[i+2]];
      const n=points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a]));
      if(a>=count){
        const start=points[source[a-count]];
        const support=points[source[b-count]].clone().sub(start).cross(points[source[c-count]].clone().sub(start));
        if(!(n.dot(support)>.25*support.lengthSq()))invalid('The backing turns through its host on a tight fold.');
      }
      for(let j=0;j<3;j++){
        const p=t[i+j],q=t[i+(j+1)%3];
        const rest=Math.hypot(paper[p].x-paper[q].x,paper[p].y-paper[q].y);
        const strain=Math.abs(points[ids[p]].distanceTo(points[ids[q]])/rest-1);
        maxStrain=Math.max(maxStrain,strain);squared+=strain*strain;
      }
    }
    rmsStrain=Math.max(rmsStrain,Math.sqrt(squared/t.length));
  }
  if(!(rmsStrain<(closed?.09:.06)&&maxStrain<(closed?.8:.5)))
    throw new FoldContactError('The layers would need excessive stretching around these folds.');
  return {position,rmsStrain,maxStrain,layerPenetrationMm,maxLiningTravelMm,freeLiningParticles};
}

type ClosedPlacement=NonNullable<ReturnType<typeof placeClosed>>;
type PairedSolver=(pattern:Pattern,pressureScale:number)=>{panels:RegisteredPanel[];rest:Float32Array;filled:Float32Array;
  metrics:ReturnType<typeof relaxCloth>['metrics']}|undefined;

// A long continuous wall can exhaust the cap triangulation budget even
// when its two rails have a direct paired development. Verify that mesh
// independently, before applying the same backing fit and contact tests.
const gradedPreload=1/16;
function pairedHost(base:Pattern,paired:PairedSolver,pressure=.25):ClosedPlacement|undefined{
  // Loose fill has no specified pressure. On the strip grid use a
  // light, positive preload and require measurable volume gain.
  const p=paired(base,pressure);
  if(!p||!p.metrics.pressure||p.metrics.intersections||p.metrics.rmsStrain>.09||p.metrics.maxStrain>.8)return;
  const panels=p.panels.map(q=>{
    let area=0;
    for(let i=1;i<q.outline.length;i++){
      const a=q.paper[q.outline[i-1]],b=q.paper[q.outline[i]];
      area+=a.x*b.y-a.y*b.x;
    }
    return {...q,area:Math.abs(area/2),free:[] as number[]};
  });
  const volumeMm3=volume(p.filled,panels);
  if(!(volumeMm3>volume(p.rest,panels)*1.001&&volumeMm3>panels.reduce((s,q)=>s+q.area,0)**1.5*.001))return;
  return {panels,rest:Float32Array.from(p.rest),filled:Float32Array.from(p.filled),metrics:{...p.metrics,volumeMm3}};
}
function fitBacked(plan:Plan,swatch:Swatch,pose:ClosedPlacement|OpenPlacement,pressure?:number){
  return fitMesh(stackMesh(pose.panels,pose.rest.length/3,plan,swatch),pose,pressure);
}
function fitMesh(mesh:Mesh,pose:ClosedPlacement|OpenPlacement,pressure?:number){
  const closed='filled' in pose;
  const sheet='supportedSheet' in pose.metrics&&pose.metrics.supportedSheet===true;
  const start=fit(mesh,pose.rest,closed,false,false,sheet);
  const end=fit(mesh,'filled' in pose?pose.filled:pose.draped,closed,true,pressure!==undefined,sheet,pressure===gradedPreload?start.position:undefined);
  const layers={pressureScale:closed?(pressure??1):undefined,copies:mesh.copies,levels:mesh.levels.length-1,particles:mesh.radii.length,
    maxLiningTravelMm:end.maxLiningTravelMm,freeLiningParticles:end.freeLiningParticles,
    layerPenetrationMm:Math.max(start.layerPenetrationMm,end.layerPenetrationMm),
    rmsStrain:Math.max(start.rmsStrain,end.rmsStrain),maxStrain:Math.max(start.maxStrain,end.maxStrain)};
  const data={panels:mesh.panels,rest:start.position};
  return 'filled' in pose
    ?{cushion:{...pose,...data,filled:end.position,metrics:{...pose.metrics,particles:layers.particles}},layers}
    :{open:{...pose,...data,draped:end.position,metrics:{...pose.metrics,particles:layers.particles}},layers};
}
// Flat doubled regions may carry smaller tabs or ties. The front and
// extension share their real anchor stitches. Every other rear particle
// follows the front net at one material offset, under the same contact,
// strain, orientation and free-edge checks as a perimeter-basted cloth.
function extendedPose(pattern:Pattern,swatch:Swatch){
  const net=unfoldExtensions(pattern);
  if(!net)return;
  const {plane,source,faces,backs,tolerance}=net;
  const rim=faces.flatMap(p=>p.outline.slice(0,-1).map(i=>p.particles[i]));
  const pose=hangRegistered(plane,faces,rim,swatch,tolerance);
  if(!pose)return;
  const count=plane.length;
  const radii=plane.map(()=>swatch.thicknessMm/2),linings=new Map<SewnPanel,Swatch>();
  for(const panel of backs){
    const host=net.hosts.get(panel);
    const part=pattern.pieces.find(q=>q.pieceKey===panel.piece);
    if(!part||!host||part.fabricZone==='Interfacing')return;
    const mm=part.fabricZone==='Lining'?.3:swatch.thicknessMm;
    panel.backing={host:host.piece,hostCopy:host.copy,thicknessMm:mm,offsetMm:(swatch.thicknessMm+mm)/2,level:1};
    for(const i of panel.particles)radii[i]=Math.max(radii[i]??0,mm/2);
    linings.set(panel,fabricSwatch(part.materialSpec??pattern.draftSpec!.fabricType,{thicknessMm:mm}));
  }
  const panels=[...faces,...backs];
  return fitMesh({count,source,panels,levels:[faces,backs],linings,copies:backs.length,
    radii,depths:radii.map((_,i)=>i<count?0:1),
    faces:panels.flatMap(p=>p.triangles.map(i=>3*p.particles[i]))},pose);
}
export function placeBacked(pattern:Pattern,swatch:Swatch,paired?:PairedSolver){
  if(mountedCandidate(pattern)){
    return placeMounted(pattern,swatch,normals,miter)??invalid('Check the adjuster anchor spans and cuts against the supporting cloth.');
  }
  const plan=register(pattern,swatch);
  if(!plan){
    const d=pattern.draftSpec!.componentDesign!;
    const extension=d.joins.find(j=>j.overlay&&d.finishes.some(f=>f.edge.panel===j.a.panel));
    if(extension){
      const result=extendedPose(pattern,swatch);
      if(result)return result;
      const part=extension.a.panel;
      const host=extension.b.panel;
      const n=d.joins.filter(j=>j.a.panel===part&&j.a.copy===extension.a.copy&&j.overlay).length;
      if(n>1)return invalid(part+' is bridged across '+n+' anchors on '+host+
        '. This pose needs a measured span and bend between anchors. Keep both attachments and check the clearance.');
      if(d.features?.length)return invalid('The '+part+' attachment must pass through the extra layers of '+host+
        '. Check the stack and the order for inserting this edge before closing the seam.');
      if(d.joins.some(j=>j.a.panel===host&&j.b.panel===host&&!j.overlay))
        return invalid('The '+part+' hinge follows a joined edge of '+host+
          '. The flat assembly cannot show its angle after that seam closes. Check the attachment direction.');
      return invalid('Check the '+part+' attachment to '+host+
        '. The unfolded pose needs a single straight hinge on a matched double edge. Confirm both attachment lengths and directions.');
    }
    return invalid('Each backing needs one matching host copy and a complete registered perimeter.');
  }
  const d=plan.base.draftSpec!.componentDesign!;
  // For a measured strip between two faces, incident supports can
  // legitimately differ in gauge. Use the exact paired strip grid if
  // possible. Loose fill has no requested pressure: start with a gentle
  // positive load, and retain the minimum pressure-volume and all other
  // checks. A rejected fit can still use the general pressure solver.
  const gauges=new Set([...plan.stacks.values()].map(s=>s[0].mm));
  if(paired&&d.fill&&gauges.size>1&&d.panels.some(p=>p.form.kind==='band')){
    try {
      const light=pairedHost(plan.base,paired,gradedPreload);
      if(light)return fitBacked(plan,swatch,light,gradedPreload);
    }catch(error){
      if(!(error instanceof FoldContactError))throw error;
    }
  }
  let longBand=false;
  const pose=d.fill?placeClosed(plan.base,swatch,true,()=>{longBand=true;}):placeOpen(plan.base,swatch);
  if(pose)return fitBacked(plan,swatch,pose);
  if(paired&&longBand){
    const other=pairedHost(plan.base,paired);
    if(other)return fitBacked(plan,swatch,other,.25);
  }
  return invalid('Could not verify a sewn host surface for the backing.');
}
export type LayerMetrics=ReturnType<typeof placeBacked>['layers'];

// A turned two-ply cut is sewn at its boundary. It has no fill pressure.
// Compare both independent meshes, including aperture endpoints, before
// using the first sheet's material coordinates as the common reference.
export function turnedCandidate(p:Pattern){
  const d=p.draftSpec?.componentDesign;
  if(!d?.drafting||d.panels.length<2||d.panels.length>24||d.panels.some(a=>a.quantity!==1||a.mirror)||
    d.panels.filter(a=>a.material==='Lining'||d.panels.length===2&&a.material==='Contrast').length!==d.panels.length-1||!d.panels.some(a=>a.material==='Main')||
    d.fill||d.features?.length||d.motion?.length||d.drafting.shaping?.length||d.drafting.states?.length||
    d.drafting.separate.length||d.lofts?.length||d.freeform||d.fit||d.bomber||d.insertFrame||d.patchPocket||
    d.embroidery?.length||d.ornaments?.length||p.draftSpec?.closures?.length)return false;
  const front=d.panels.find(p=>p.material==='Main')!.id;
  return d.joins.some(j=>j.turningGapMm)&&d.finishes.every(f=>f.treatment==='hem')&&d.joins.every(j=>
    j.mode==='match'&&j.orientation===(j.a.panel===front||j.b.panel===front?'same':'opposite')&&j.a.panel!==j.b.panel&&!j.overlay&&!j.zipperMm&&
    !j.a.window&&!j.b.window&&(!j.ratio||j.ratio===1));
}
export function placeTurned(p:Pattern,swatch:Swatch){
  if(!turnedCandidate(p)||!p.validation.passed||!registeredCutsMatch(p,true))return;
  const g=p.constructionGraph?.sizes.find(a=>a.size===p.baseSize);
  if(g&&p.pieces.length>2&&g.openings.length&&g.openings.every(o=>/turning/i.test(o.label))){
    const raw=registerCuts(p,'open');
    const id=p.pieces.find(q=>q.fabricZone==='Main')?.pieceKey;
    const front=raw?.panels.find(q=>q.piece===id);
    if(!raw||!front)return;
    const net=partitionSheet(front,raw.panels.filter(q=>q!==front));
    if(!net)return;
    const {face,parts}=net;
    const pose=hangRegistered(face.paper,[face],face.outline.slice(0,-1),swatch,raw.tolerance);
    if(!pose)return;
    const count=face.paper.length,source=face.particles.slice(),mm=.3;
    const linings=new Map<SewnPanel,Swatch>();
    for(const panel of parts){
      panel.backing={host:face.piece,hostCopy:0,level:1,thicknessMm:mm,offsetMm:(swatch.thicknessMm+mm)/2};
      linings.set(panel,fabricSwatch(p.pieces.find(q=>q.pieceKey===panel.piece)?.materialSpec??'',{thicknessMm:mm}));
    }
    const panels=[face,...parts];
    return fitMesh({count,source,panels,levels:[[face],parts],linings,copies:parts.length,
      depths:source.map(()=>0).concat(source.map(()=>1)),
      radii:source.map(()=>swatch.thicknessMm/2).concat(source.map(()=>mm/2)),
      faces:panels.flatMap(p=>p.triangles.map(i=>3*p.particles[i]))},pose);
  }
  if(!g||!g.openings.length||g.openings.some(o=>!/turning/i.test(o.label))||
      g.joins.some(j=>j.a.kind!=='rim'||j.b.kind!=='rim'||j.a.start!==j.b.start||j.a.end!==j.b.end))return;
  const lining=p.pieces.find(a=>a.fabricZone==='Lining'||a.fabricZone==='Contrast');
  if(!lining)return;
  const solve=(mode:'open'|'fine')=>{
    const pair=registerCuts(p,mode);
    if(!pair||pair.panels.length!==2)return;
    const b=pair.panels.find(a=>a.piece===lining.pieceKey),a=pair.panels.find(x=>x!==b);
    if(!a||!b||a.paper.length!==b.paper.length||a.outline.length!==b.outline.length||
      a.free.length!==b.free.length||a.free.some((v,i)=>v!==b.free[i])||
      a.triangles.length!==b.triangles.length||a.triangles.some((t,i)=>t!==b.triangles[i])||
      a.paper.some(({x,y},i)=>Math.hypot(x-b.paper[i].x,y-b.paper[i].y)>.0001))return;
    const rim=a.outline.slice(0,-1),free=new Set(a.free);
    let sewn=0,perimeter=0;
    for(const [k,i] of rim.entries()){
      const j=rim[(k+1)%rim.length],v=a.paper[i],w=a.paper[j];
      const length=Math.hypot(v.x-w.x,v.y-w.y);
      perimeter+=length;
      if(!free.has(i)){
        if(a.particles[i]!==b.particles[i]||a.particles[j]!==b.particles[j])return;
        sewn+=length;
      }
    }
    // Independent faces which share only a short join can turn away from
    // one another. Do not infer a flat double skin in that case.
    if(sewn<.65*perimeter)return;
    const face={...a,particles:a.paper.map((_,i)=>i)};
    const pose=hangRegistered(face.paper,[face],rim,swatch,pair.tolerance);
    if(!pose)return;
    const key=tag(face.piece,face.copy);
    const layer:Layer={piece:lining,copy:b.copy,host:key,free:b.free,joins:b.seams,mm:lining.fabricZone==='Contrast'?swatch.thicknessMm:.3,intervals:[]};
    return fitBacked({base:p,stacks:new Map([[key,[layer]]])},swatch,pose);
  };
  // A short curved rim may fold between adjacent particles. Halve the
  // permitted chord error and repeat registration and layer contact checks.
  let first;
  try{first=solve('open');}
  catch(error){if(!(error instanceof FoldContactError))throw error;}
  return first??solve('fine');
}
