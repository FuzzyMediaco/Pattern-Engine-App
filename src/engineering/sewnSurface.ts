import {mountDrawcord} from './drawcordSurface';
import * as T from 'three';
import type { PatternPiece, UniversalPatternBundle as Pattern } from '../types/pattern';
import type {FabricPose} from '../utils/sewnForms';
import {isRelaxedPose, type GarmentPoseInput} from '../utils/garmentPose';
import {placementCandidate, solvePlacement, type CushionPlacement, type RingPlacement} from './placement';
import {boundSheet,openCandidate,type OpenPlacement} from './placementOpen';
import {backingCandidate,turnedCandidate,type LayerMetrics} from './placementBackings';
import {polyhedralAssembly} from './polyhedral';

export type CopyMesh = {
  geometry:T.BufferGeometry;
  seamLineGeometry:T.BufferGeometry;
};
export type SewnSurface = CopyMesh & {
  instances:FabricPose[];
  scale:T.Vector3;
  /** Copy-local cuts may differ after contact, drape or through openings. */
  copies?:CopyMesh[];
  schematic?:true;
  technical?:true;
};
type Solved = {ring?:RingPlacement; cushion?:CushionPlacement; open?:OpenPlacement; layers?:LayerMetrics; error?:string};
const cache=new WeakMap<Pattern,Solved>();
type ClothJob={task:Promise<void>;waiters:number;cancel:()=>void};
const pending=new WeakMap<Pattern,ClothJob>();
// Only local mesh inputs go to the worker. Exclude the saved transcript,
// previews, lesson, papers and any external references.
function meshInput(pattern:Pattern){
  const {constructionId,componentDesign,options,measurements,fabricType,closures}=pattern.draftSpec??{};
  return {baseSize:pattern.baseSize,validation:{passed:pattern.validation.passed},
    draftSpec:{constructionId,componentDesign,options,measurements,fabricType,closures},
    pieces:pattern.pieces.map(({gradedContours,catalogDrawing,seamAllowanceVerticesMm,...piece})=>piece),
    constructionGraph:pattern.constructionGraph};
}

// A layer edit can change contact without changing the outside shape.
// Never reuse a successful stack across an in-place registration edit,
// including a worker response that predates that edit.
const revisions=new WeakMap<Pattern,string>();
export function backingRevision(pattern:Pattern){
  if(!revisions.has(pattern)&&!pattern.draftSpec?.componentDesign?.joins.some(j=>j.zipperMm)&&!boundSheet(pattern)&&!turnedCandidate(pattern)&&!backingCandidate(pattern)&&!pattern.draftSpec?.componentDesign?.drafting?.separate?.length)return;
  const stamp=JSON.stringify([meshInput(pattern),pattern.techPack?.assemblySteps?.map(s=>s.joinIds)]);
  if(revisions.get(pattern)!==stamp){
    revisions.set(pattern,stamp);
    cache.delete(pattern);
    pending.get(pattern)?.cancel();
    pending.delete(pattern);
  }
  return stamp;
}

// A measured rigid closure is already a pose. Use the more general open
// fabric estimate only for networks without this exact realization.
function rigid(pattern:Pattern){
  if(!openCandidate(pattern)||!pattern.pieces.length||pattern.draftSpec?.componentDesign?.drafting?.separate?.length)return false;
  const view=polyhedralAssembly(pattern,pattern.pieces[0],1);
  for(const copy of view?.copies??[]){copy.geometry.dispose();copy.seamLineGeometry.dispose();}
  if(view)cache.set(pattern,{});
  return !!view;
}
export function placement(pattern:Pattern):Solved {
  backingRevision(pattern);
  if(!placementCandidate(pattern))return {};
  const existing=cache.get(pattern);
  if(existing)return existing;
  let value:Solved;
  try{value=rigid(pattern)?{}:solvePlacement(pattern);}
  catch(e){value={error:e instanceof Error?e.message:'Drape calculation failed.'};}
  cache.set(pattern,value);
  return value;
}

export async function prepareAssembly(pattern:Pattern,signal?:AbortSignal):Promise<void>{
  signal?.throwIfAborted();
  const stamp=backingRevision(pattern);
  if(cache.has(pattern)||!placementCandidate(pattern))return;
  if(typeof Worker==='undefined'){placement(pattern);return;}
  if(rigid(pattern))return;
  let job=pending.get(pattern);
  if(!job) {
    let cancel:()=>void=()=>{};
    const task=new Promise<void>(resolve=>{
      let worker:Worker|undefined;
      let ended=false,solving=false;
      const finish=(value?:Solved,cancelled=false)=>{
        if(ended)return;
        ended=true;
        clearTimeout(timer);
        worker?.terminate();
        if(!cancelled&&stamp===backingRevision(pattern)){
          if(value)cache.set(pattern,value);
          else placement(pattern);
        }
        resolve();
      };
      cancel=()=>finish(undefined,true);
      // Downloading the worker and setting up its dependencies previously
      // exhausted the solver clock on slow networks. Cap these independently.
      let timer=setTimeout(()=>finish({error:'The fabric worker took too long to load.'}),15000);
      try{
        worker=new Worker(new URL('./placement.worker.ts',import.meta.url),{type:'module'});
        worker.onmessage=({data})=>{
          if(ended)return;
          if(data?.phase!=='solving'){finish(data);return}
          if(solving)return;
          solving=true;
          clearTimeout(timer);
          timer=setTimeout(()=>finish({error:'Fabric calculation exceeded the time limit.'}),30000);
        };
        worker.onerror=()=>finish();
        worker.postMessage(meshInput(pattern));
      }catch{finish();}
    });
    job={task,cancel,waiters:0};
    pending.set(pattern,job);
    void task.finally(()=>{if(pending.get(pattern)===job)pending.delete(pattern);});
  }
  // Viewer and verification can ask for the same solve. Cancelling one
  // stops its wait immediately, but leaves the other request intact.
  job.waiters++;
  let aborted:()=>void=()=>{};
  try{
    if(!signal)await job.task;
    else {
      const stopped=new Promise<void>(resolve=>{aborted=resolve});
      signal.addEventListener('abort',aborted,{once:true});
      signal.throwIfAborted();
      await Promise.race([job.task,stopped]);
      signal.throwIfAborted();
    }
  }finally{
    signal?.removeEventListener('abort',aborted);
    if(--job.waiters===0&&pending.get(pattern)===job){
      job.cancel();
      pending.delete(pattern);
    }
  }
}

export function textileGeometry(piece:PatternPiece,copy:number,points:T.Vector3[],paper:{x:number;y:number}[],index:number[],seams:string[]) {
  const geometry=new T.BufferGeometry().setFromPoints(points).setIndex(index);
  const gx=piece.grainlineEnd.x-piece.grainlineStart.x,gy=piece.grainlineEnd.y-piece.grainlineStart.y;
  const grain=(Math.hypot(gx,gy)||1)*100;
  geometry.setAttribute('uv',new T.Float32BufferAttribute(paper.flatMap(({x,y})=>[(x*gy-y*gx)/grain,(x*gx+y*gy)/grain]),2));
  geometry.setAttribute('stitchMm',new T.Float32BufferAttribute(paper.flatMap(({x,y})=>[x,y]),2));
  geometry.computeVertexNormals();
  geometry.userData={
    pieceKey:piece.pieceKey,copy,seams,
    marks:piece.constructionMarks?.filter(m=>m.copy===undefined||m.copy===copy),
    allowance:piece.seamAllowanceVerticesMm,
    grain:[piece.grainlineStart,piece.grainlineEnd],
    sourceChordToleranceMm:piece.geometry?.version===1?.015:undefined,
  };
  return geometry;
}

// The paper cuts have separate UV seams but a closed ring has a shared
// tangent on both sides of each seam. Estimate it on the settled cloth
// over neighbouring stitch stations, excluding the folded band.
const drapeNormals=new WeakMap<Float32Array,Float32Array>();
function smoothRing(g:T.BufferGeometry,s:RingPlacement['surfaces'][number],xyz:Float32Array,width:number){
  let field=drapeNormals.get(xyz);
  if(!field){
    const read=(u:number,v:number)=>new T.Vector3().fromArray(xyz,
      3*((u+width)%width+Math.max(0,Math.min(s.rows,v))*width));
    const normals:T.Vector3[]=[];
    for(let v=0;v<=s.rows;v++)for(let u=0;u<width;u++){
      const along=read(u+1,v).sub(read(u-1,v));
      const drop=read(u,v+1).sub(read(u,v-1));
      normals.push(drop.cross(along).normalize());
    }
    field=new Float32Array(normals.length*3);
    for(const [i,n] of normals.entries()){
      const u=i%width,v=(i-u)/width;
      const sum=n.clone().multiplyScalar(3);
      for(const j of [v*width+(u+width-1)%width,v*width+(u+1)%width,i-width,i+width]){
        const m=normals[j];
        if(m&&n.dot(m)>.7)sum.add(m);
      }
      sum.normalize().toArray(field,3*i);
    }
    drapeNormals.set(xyz,field);
  }
  const normal=g.getAttribute('normal');
  for(const [i,id] of s.particles.entries())normal.setXYZ(i,field[3*id],field[3*id+1],field[3*id+2]);
  normal.needsUpdate=true;
}

export function sewnRing(pattern:Pattern,piece:PatternPiece,unit:number,pose:GarmentPoseInput):SewnSurface|undefined{
  const {ring}=placement(pattern);
  if(!ring)return;
  const surfaces=ring.surfaces.filter(p=>p.piece===piece.pieceKey).sort((a,b)=>a.copy-b.copy);
  if(surfaces.length!==piece.cutQty)return;
  const instances:FabricPose[]=[];
  const positions=isRelaxedPose(pose)?ring.draped:ring.closed;
  const copies=surfaces.map(s=>{
    const points=s.particles.map(k=>new T.Vector3().fromArray(positions,k*3).multiplyScalar(unit));
    const geometry=textileGeometry(piece,s.copy,points,s.paper,s.triangles.slice(),s.seams);
    const band=ring.depth>0&&s.piece!=='gore';
    if(!ring.zipper&&!bodyLandmarks(pattern))mountDrawcord(geometry,pattern,ring.surfaces,positions,s);
    if(!band)smoothRing(geometry,s,positions,ring.width);
    const seamLineGeometry=new T.BufferGeometry().setFromPoints(s.outline.map(k=>points[k]));
    const away=points[Math.floor(s.rows*.58)*(s.columns+1)+Math.floor(s.columns*.5)].clone();
    away.y=0;
    const explode=band ? new T.Vector3(0,.25,piece.fabricZone==='Interfacing'?-.18:.08):away.normalize().multiplyScalar(.31);
    instances.push({position:new T.Vector3(),rotation:new T.Euler(),explode});
    geometry.userData.boundary=s.outline;
    if(ring.zipper) {
      const offset=ring.offset.get(s.piece+':'+s.copy)!;
      const weights:number[]=[];
      for(let i=0;i<points.length;i++){
        const j=s.bandStations?.[i%(s.columns+1)]??(i%(s.columns+1))+offset;
        const along=j/ring.width;
        const side=along<.5?-1:1;
        const weight=Math.max(0,1-4*Math.min(along,1-along));
        const drop=band ? -points[i].y/unit : ring.zipper.stations[Math.floor(i/(s.columns+1))];
        weights.push(side*weight*weight,drop);
      }
      geometry.setAttribute('tape',new T.Float32BufferAttribute(weights,2));
      if(offset===0 && (!band || piece.pieceKey==='band')) {
        const track=Array.from({length:s.rows+1},(_,i)=>i*(s.columns+1));
        geometry.userData.zipTrack=band?track.slice(0,track.length/2+1).reverse():track;
      }
    }
    return {geometry,seamLineGeometry};
  });
  return {...copies[0],copies,instances,scale:new T.Vector3(1,1,1)};
}

import {bodyLandmarks,bodySection,legJoints,posture,type WearerPose} from './mannequin';

/** Every vertex here retains its immutable station and paper coordinate.
 * Move both tape edges from those stations, never from a previous frame. */
export function ringMotion(pattern:Pattern,unit:number,meshes:T.Mesh[],pose:GarmentPoseInput) {
  const ring=placement(pattern).ring;
  if(!ring)return;
  const body=bodyLandmarks(pattern);
  const original=isRelaxedPose(pose)?ring.draped:ring.closed;
  const poses=new Map<WearerPose,Float32Array>([['standing',original]]);
  const mounted=meshes.flatMap(mesh=>{
    const g=mesh.geometry;
    const surface=ring.surfaces.find(s=>s.piece===mesh.userData.pieceKey&&s.copy===mesh.userData.copy);
    if(!surface)return [];
    const boundary=mesh.children.find(c=>c instanceof T.Line) as T.Line|undefined;
    return [{surface,g,boundary}];
  });
  const group=new T.Group();
  const cloth=new T.MeshStandardMaterial({color:'#d9c7bc',roughness:.9,side:T.DoubleSide});
  const metal=new T.MeshStandardMaterial({color:'#bb9254',metalness:.55,roughness:.32});
  const trim=new T.LineBasicMaterial({color:'#604939'});
  const tape=new T.Line(new T.BufferGeometry(),trim);
  const mate=new T.Line(new T.BufferGeometry(),trim);
  const pull=new T.Mesh(new T.BoxGeometry(7*unit,19*unit,4*unit),metal);
  const form=new T.Group();
  group.add(form);
  if(ring.zipper)group.add(tape,mate,pull);
  const release=(o:T.Object3D)=>o.traverse(c=>{
    if(c instanceof T.Mesh||c instanceof T.Line)c.geometry.dispose();
  });
  const newForm=(stance:WearerPose)=>{
    release(form);form.clear();
    if(!body)return;
    const points=[];
    for(let j=0;j<=24;j++){
      const drop=body.hipDrop*(j/24*1.22-.22);
      const r=bodySection(body,drop,stance);
      for(let i=0;i<=40;i++){
        const a=i*Math.PI/20;
        points.push(new T.Vector3(Math.sin(a)*r.rx,-drop,Math.cos(a)*r.rz+r.z).multiplyScalar(unit));
      }
    }
    const indices:number[]=[];
    for(let j=0;j<24;j++)for(let i=0;i<40;i++){
      const k=i+41*j;
      indices.push(k,k+41,k+1,k+1,k+41,k+42);
    }
    const torso=new T.BufferGeometry().setFromPoints(points).setIndex(indices);
    torso.computeVertexNormals();
    form.add(new T.Mesh(torso,cloth));
    for(const leg of legJoints(body,stance))for(const [i,b] of leg.slice(1).entries()){
      const a=leg[i],from=new T.Vector3(a.x,-a.y,a.z),to=new T.Vector3(b.x,-b.y,b.z);
      const axis=to.clone().sub(from);
      const limb=new T.Mesh(new T.CylinderGeometry(b.r*unit,a.r*unit,axis.length()*unit,24),cloth);
      limb.position.copy(from).lerp(to,.5).multiplyScalar(unit);
      limb.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
      const joint=new T.Mesh(new T.SphereGeometry(b.r*unit,20,12),cloth);
      joint.position.copy(to).multiplyScalar(unit);
      form.add(limb,joint);
    }
  };
  let last:WearerPose|undefined,open=-1;
  function set(stance:WearerPose,progress:number,showForm:boolean) {
    form.visible=showForm&&!!body;
    if(!ring)return;
    if(last===stance&&open===progress)return;
    if(body&&!poses.has(stance)){
      // The facing and the fold share a contact projection. Reapply the
      // signed textile offset to keep the layers distinct on a snug waist.
      const source=original.slice(), layers=new Map<number,number>();
      if(ring.depth>0)for(const s of ring.surfaces){
        if(s.piece==='gore'||s.bandStations)continue;
        for(const [i,k] of s.particles.entries()){
          const base=(i%(s.columns+1))%ring.width;
          const offset=Math.hypot(original[3*k],original[3*k+2])-Math.hypot(original[3*base],original[3*base+2]);
          layers.set(k,offset);
          source[3*k]=original[3*base];
          source[3*k+2]=original[3*base+2];
        }
      }
      const bent=posture(source,body,stance);
      for(const [k,offset] of layers){
        const x=bent[3*k],z=bent[3*k+2],r=Math.hypot(x,z)||1;
        bent[3*k]+=offset*x/r;
        bent[3*k+2]+=offset*z/r;
      }
      poses.set(stance,bent);
    }
    const xyz=poses.get(stance)??original;
    if(last!==stance)newForm(stance);
    last=stance;open=progress;
    const travel=ring.zipper?.mm??0;
    const stop=travel*T.MathUtils.clamp(progress,0,1);
    const gap=(drop:number)=>Math.max(0,stop-drop)*.205;
    const track:{point:T.Vector3;drop:number}[]=[];
    for(const {surface,g,boundary} of mounted){
      const pos=g.getAttribute('position'),weights=g.getAttribute('tape');
      for(const [i,k] of surface.particles.entries()){
        const offset=weights?gap(weights.getY(i))*weights.getX(i):0;
        pos.setXYZ(i,(xyz[k*3]+offset)*unit,xyz[k*3+1]*unit,(xyz[k*3+2]-Math.abs(offset)*.16)*unit);
      }
      pos.needsUpdate=true;
      if(!progress&&(!ring.depth||surface.piece==='gore'))smoothRing(g,surface,xyz,ring.width);
      else g.computeVertexNormals();
      g.computeBoundingBox();g.computeBoundingSphere();
      if(boundary) {
        const edge=boundary.geometry.getAttribute('position');
        for(const [i,k] of surface.outline.entries())edge.setXYZ(i,pos.getX(k),pos.getY(k),pos.getZ(k));
        edge.needsUpdate=true;boundary.geometry.computeBoundingSphere();
      }
      if(g.userData.zipTrack)for(const i of g.userData.zipTrack){
        const drop=weights.getY(i);
        const point=new T.Vector3().fromBufferAttribute(pos,i);
        point.x+=gap(drop)*unit;
        point.z-=2*unit;
        track.push({point,drop});
      }
    }
    if(track.length<2)return;
    track.sort((a,b)=>a.drop-b.drop);
    function sample(mm:number){
      const i=track.findIndex(s=>s.drop>=mm);
      if(i<=0)return (i<0?track.at(-1)!:track[0]).point.clone();
      const a=track[i-1],b=track[i];
      return a.point.clone().lerp(b.point,(mm-a.drop)/(b.drop-a.drop));
    }
    const samples=[...track.filter(s=>s.drop<travel),{point:sample(travel),drop:travel}];
    for(const [i,line] of [tape,mate].entries()){
      line.geometry.setFromPoints(samples.map(({point,drop})=>point.clone().add(new T.Vector3((i?1:-1)*(1.4+gap(drop))*unit,0,0))));
      line.geometry.computeBoundingSphere();
    }
    pull.position.copy(sample(stop));pull.position.z-=2*unit;
    pull.quaternion.setFromUnitVectors(new T.Vector3(0,-1,0),sample(stop+4).sub(sample(stop-4)).normalize());
  }
  return {group,set,dispose(){
    release(group);if(!ring.zipper){release(tape);release(mate);release(pull);}
    trim.dispose();cloth.dispose();metal.dispose();
  }};
}


export function sewnCushion(pattern:Pattern,piece:PatternPiece,unit:number,pose:GarmentPoseInput){
  if(placement(pattern).cushion)return sewnFabric(pattern,piece,unit,pose);
}

export function sewnFabric(pattern:Pattern,piece:PatternPiece,unit:number,pose:GarmentPoseInput):SewnSurface|undefined{
  const {cushion,open,layers}=placement(pattern);
  const solved=cushion??open;
  if(!solved)return;
  const instances:FabricPose[]=[];
  const positions=isRelaxedPose(pose)?(open?.draped??cushion!.filled):solved.rest;
  const shell=layers?solved.panels.filter(p=>!p.backing):[];
  const size=new T.Vector3();
  if(layers)new T.Box3().setFromArray(positions).getSize(size).multiplyScalar(unit);
  const copies=solved.panels.filter(s=>s.piece===piece.pieceKey).sort((a,b)=>a.copy-b.copy).map(s=>{
    const points=s.particles.map(i=>new T.Vector3().fromArray(positions,i*3).multiplyScalar(unit));
    const geometry=textileGeometry(piece,s.copy,points,s.paper,s.triangles.slice(),s.seams);
    const seamLineGeometry=new T.BufferGeometry().setFromPoints(s.outline.map(i=>points[i]));
    if('area' in s)geometry.userData.seamSamplingToleranceMm=open?.tolerance??.12;
    if(open&&'free' in s){
      geometry.userData.boundary=s.outline;
      geometry.userData.freeEdges=s.free;
      mountDrawcord(geometry,pattern,open.panels,positions,s);
      if('zippers' in s&&s.zippers)geometry.userData.zippers=s.zippers;
    }
    const explode='area' in s
      ?points.reduce((sum,p)=>sum.add(p),new T.Vector3()).normalize().multiplyScalar(.35)
      :new T.Vector3(s.side*.18,s.side?0:-.22,s.side*.32);
    if(s.backing)geometry.userData.backing=s.backing;
    // Fan out different sewing levels in distinct rows. A tiny vertical
    // offset lets two concentric curved cuts pass straight through each other.
    if(layers){
      const row=layers.levels/2-(s.backing?.level??0);
      if(shell.length<=5){
        const column=shell.findIndex(p=>p.piece===(s.backing?.host??s.piece)&&p.copy===(s.backing?.hostCopy??s.copy));
        const center=new T.Box3().setFromPoints(points).getCenter(new T.Vector3());
        explode.set((column-(shell.length-1)/2)*(size.x+.55*size.z+.06),row*(size.y+.44*size.z+.06),0);
        // A split facing or a set of mounted stays shares one row.
        // Keep their registered offsets on the host instead of piling
        // every fragment onto the centre of that row.
        const siblings=s.backing&&solved.panels.some(other=>other!==s&&
          other.backing?.host===s.backing?.host&&other.backing?.hostCopy===s.backing?.hostCopy&&
          other.backing?.level===s.backing?.level);
        if(siblings)explode.addScaledVector(center,.14);
        else explode.sub(center);
        explode.divideScalar(.86);
      }else explode.y=explode.y*.6+row*(size.y/.86+.54);
    }
    instances.push({position:new T.Vector3(),rotation:new T.Euler(),explode});
    return {geometry,seamLineGeometry};
  });
  if(copies.length!==piece.cutQty)return;
  return {...copies[0],copies,instances,scale:new T.Vector3(1,1,1)};
}
