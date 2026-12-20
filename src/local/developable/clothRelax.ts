import {surfaceContact} from '../../engineering/surfaceContact';
import type { Point2D } from '../../types/pattern';

export type ClothPanel = {
  /** Local points are always in flat paper mm. Different fabric copies
   * share particle indices only where their seam stations are sewn. */
  particles: number[];
  paper: Point2D[];
  triangles: number[];
  grain: Point2D;
  /** Compacted length of the gathered first course divided by the raw length.
   * Applies only to horizontal stitches at y=0, never to the free cloth. */
  gatheredTop?:number;
};
export interface Swatch {
  warp: number; weft: number; shear: number; bend: number;
  thicknessMm: number; friction: number;
}
export function fabricSwatch(description: string, measured?: Partial<Swatch>): Swatch {
  // Compliance for this particle scale. Presets are comparative estimates,
  // not inferred swatch tests. A measured override wins per axis.
  const defaults: Swatch = /canvas|denim|firm|leather/i.test(description)
    ? {warp:.001,weft:.004,shear:.11,bend:.8,thicknessMm:1.05,friction:.53}
    : /silk|satin|rayon|modal|chiffon/i.test(description)
      ? {warp:.012,weft:.025,shear:.54,bend:14,thicknessMm:.31,friction:.22}
      : {warp:.004,weft:.011,shear:.22,bend:3.8,thicknessMm:.65,friction:.42};
  for (const key of Object.keys(defaults) as (keyof Swatch)[]) {
    const value = measured?.[key];
    if (value !== undefined && Number.isFinite(value) && value > 0) defaults[key] = value;
  }
  return defaults;
}
type Contact = (position: Float64Array, offset: number, margin: number, correct: boolean) => number;
type Link = {a:number;b:number;rest:number;alpha:number;lambda:number};
const dt = 1/240;

/** A short fixed-step XPBD settle in mm. The rests come from cuts, never
 * the estimated placement. Joined boundaries share degrees of freedom. */
export function relaxCloth(initial: number[], panels: ClothPanel[], swatch: Swatch, options: {
  fixed: Set<number>; body?: Contact; stuffed?: boolean; ticks?: number; pressureScale?:number;
  /** Extra constraint sweeps for a dense or highly curved mesh. */
  refine?: boolean;
  /** Closed, inextensible chains along registered seam particles. */
  rails?: {ids:number[];mm:number}[];
  /** Project a free particle against its registered supporting surface. */
  support?:(position:Float64Array,offset:number)=>void;
}) {
  const position = Float64Array.from(initial), prior = position.slice(), count = initial.length/3;
  if (!Number.isInteger(count) || count > 24000 || count < 3) throw Error('Mesh resolution outside the drape budget.');
  const movable = Uint8Array.from({length: count}, (_,i)=>Number(!options.fixed.has(i)));
  const links: Link[] = [], cross: Link[] = [], bend: Link[] = [];
  const incidence = new Map<number,number>();
  const winding = new Map<number,number>();
  const distinct=new Set<number>();
  const patch = new Float64Array(count);
  const key = (a:number,b:number)=> a < b ? a*count+b : b*count+a;
  const faces: number[] = [];
  for (const {particles, paper, triangles, grain, gatheredTop} of panels) {
    if(particles.length!==paper.length||triangles.length%3||particles.some(id=>!Number.isInteger(id)||id<0||id>=count)||
      triangles.some(local=>!Number.isInteger(local)||local<0||local>=particles.length))throw Error('Invalid cloth mesh indices.');
    const opposites = new Map<number,number>();
    const grainLength = Math.hypot(grain.x,grain.y)||1;
    function bar(a:number,b:number,fold=false) {
      const dx = paper[b].x-paper[a].x, dy = paper[b].y-paper[a].y;
      const rest = Math.sqrt(dx*dx + dy*dy);
      if (rest < .01) return;
      const cos = (dx*grain.x + dy*grain.y)/grainLength/rest;
      const w = cos*cos, bias = 4*w*(1-w);
      const alpha = fold ? swatch.bend : swatch.warp*w + swatch.weft*(1-w) + swatch.shear*bias;
      const sewn=gatheredTop!==undefined&&!fold&&paper[b].y===0&&paper[a].y===0;
      if(sewn&&!(gatheredTop>=.25&&gatheredTop<=1))throw Error('Invalid measured gather.');
      (fold ? bend : bias>.48 ? cross : links).push({a:particles[a]*3,b:particles[b]*3,rest:sewn?rest*gatheredTop:rest,alpha,lambda:0});
    }
    for(let i=0;i<triangles.length;i+=3) for(let j=0;j<3;j++) {
      const a = triangles[i+j], b = triangles[i+(j+1)%3], c = triangles[i+(j+2)%3];
      const id = key(particles[a], particles[b]);
      incidence.set(id,(incidence.get(id)??0)+1);
      if(options.stuffed) {
        if(j===0){
          const x=particles[a],y=particles[b],z=particles[c];
          const first=Math.min(x,y,z),last=Math.max(x,y,z);
          const mid=x+y+z-first-last;
          if(first!==mid&&mid!==last)distinct.add((first*count+mid)*count+last);
        }
        winding.set(id,(winding.get(id)??0)+(particles[a]<particles[b]?1:-1));
        const x=paper[a],y=paper[b],z=paper[c];
        patch[particles[a]]+=Math.abs((y.x-x.x)*(z.y-x.y)-(y.y-x.y)*(z.x-x.x))/6;
      }
      faces.push(particles[a]*3);
      // A sewn edge shares particles, but not material coordinates.
      // Never span an entire unrolled strip with a bend constraint.
      const local=Math.min(a,b)*particles.length+Math.max(a,b);
      const other = opposites.get(local);
      if(other===undefined) {opposites.set(local,c);bar(a,b);}
      else bar(other,c,true);
    }
  }
  // Injection is allowed only on closed, two-manifold after-turning seams.
  const pressure = !!options.stuffed && incidence.size>0 && distinct.size===faces.length/3 && [...incidence.values()].every(n=>n===2)&&[...winding.values()].every(n=>n===0);
  const force = new Float64Array(position.length);
  function inflate() {
    force.fill(0);
    for(let i=0;i<faces.length;i+=3) {
      const a=faces[i],b=faces[i+1],c=faces[i+2];
      const bx=position[b]-position[a],by=position[b+1]-position[a+1],bz=position[b+2]-position[a+2];
      const cx=position[c]-position[a],cy=position[c+1]-position[a+1],cz=position[c+2]-position[a+2];
      const x=by*cz-bz*cy, y=bz*cx-bx*cz, z=bx*cy-by*cx;
      for(let j=0;j<3;j++){
        const k=faces[i+j];force[k]+=x;force[k+1]+=y;force[k+2]+=z;
      }
    }
    for(let i=0;i<force.length;i+=3){
      // Scale the load by each particle's tributary area. Dense support
      // around curves must not attract more pressure than a broad face.
      const f=.34*(options.pressureScale??1)*Math.min(1,patch[i/3]/350) / (Math.hypot(force[i],force[i+1],force[i+2])||1);
      force[i]*=f;force[i+1]*=f;force[i+2]*=f;
    }
  }

  // Vertex contact with a spatial hash. Exclude incident seams and edges,
  // resolve the normal gap and damp relative tangential travel on contact.
  const thickness = Math.max(.1,Math.min(6,swatch.thicknessMm));
  const bins = new Map<number,number>();
  const chain = new Int32Array(count);
  const hash = (x:number,y:number,z:number)=> (x*73856093)^(y*19349663)^(z*83492791);
  let contacts=0;
  function repel() {
    bins.clear();
    for(let i=0;i<count;i++) {
      const a=i*3;
      const x=Math.floor(position[a]/thickness),y=Math.floor(position[a+1]/thickness),z=Math.floor(position[a+2]/thickness);
      for(let u=x-1;u<=x+1;u++)for(let v=y-1;v<=y+1;v++)for(let w=z-1;w<=z+1;w++){
        for(let j=bins.get(hash(u,v,w))??-1;j>=0;j=chain[j]){
          const b=j*3, dx=position[a]-position[b],dy=position[a+1]-position[b+1],dz=position[a+2]-position[b+2];
          const d2=dx*dx+dy*dy+dz*dz;
          if(d2>=thickness*thickness || incidence.has(key(i,j)))continue;
          const n=movable[i]+movable[j];
          if(!n)continue;
          const d=Math.sqrt(d2), f=(thickness-d)/((d||1)*n);
          for(let axis=0;axis<3;axis++) {
            const p=a+axis,q=b+axis;
            const gap=(d ? position[p]-position[q] : Number(axis===2))*f;
            position[p]+=gap*movable[i];
            position[q]-=gap*movable[j];
            const drag=((position[p]-prior[p])-(position[q]-prior[q]))*swatch.friction/n;
            prior[p]+=drag*movable[i];prior[q]-=drag*movable[j];
          }
          contacts++;
        }
      }
      const id=hash(x,y,z);chain[i]=bins.get(id)??-1;bins.set(id,i);
    }
  }
  const cloth=surfaceContact(position,faces);
  // Sample between vertices too. A tangent chord of a body contour can
  // penetrate a rounded hip even when both of its endpoints are outside.
  const sample=new Float64Array(3);
  function bodySamples(correct:boolean){
    const body=options.body;
    if(!body)return 0;
    let maximum=0;
    function project(a:number,b:number,c=-1){
      const count=c<0?2:3;
      for(let k=0;k<3;k++)sample[k]=(position[a+k]+position[b+k]+(c<0?0:position[c+k]))/count;
      const x=sample[0],y=sample[1],z=sample[2];
      const distance=body!(sample,0,correct?thickness/2:0,correct);
      maximum=Math.max(maximum,distance);
      if(!correct||distance<=0)return;
      const free=movable[a/3]+movable[b/3]+(c<0?0:movable[c/3]);
      if(!free)return;
      for(const i of [a,b,c])if(i>=0&&movable[i/3]){
        position[i]+=(sample[0]-x)*count/free;
        position[i+1]+=(sample[1]-y)*count/free;
        position[i+2]+=(sample[2]-z)*count/free;
      }
    }
    for(let i=0;i<faces.length;i+=3){
      const a=faces[i],b=faces[i+1],c=faces[i+2];
      project(a,b,c);
      if(a<b||incidence.get(key(a/3,b/3))===1)project(a,b);
      if(b<c||incidence.get(key(b/3,c/3))===1)project(b,c);
      if(c<a||incidence.get(key(c/3,a/3))===1)project(c,a);
    }
    return maximum;
  }
  let faceContacts=0;
  const stretch = cross.concat(links), all=bend.concat(stretch);
  // The thread stretches a little with fabric. A closed zipper limits
  // total travel independently of its bend. Project the arc-length
  // constraint along the two neighbouring tangents at each station.
  const rails=options.rails?.map(({ids,mm})=>({ids,mm,gradient:new Float64Array(3*ids.length)}));
  function projectRails(){
    for(const {ids,mm,gradient} of rails!){
      gradient.fill(0);
      let length=0,weight=0;
      for(let i=1;i<ids.length;i++){
        const a=ids[i-1]*3,b=ids[i]*3;
        const span=Math.hypot(position[b]-position[a],position[b+1]-position[a+1],position[b+2]-position[a+2]);
        length+=span;
        if(span<1e-8)continue;
        for(let j=0;j<3;j++){
          const tangent=(position[b+j]-position[a+j])/span;
          gradient[3*i+j]+=tangent;
          gradient[3*i+j-3]-=tangent;
        }
      }
      for(let j=0;j<gradient.length;j++)weight+=movable[ids[Math.floor(j/3)]]*gradient[j]**2;
      if(weight<1e-5)continue;
      const delta=Math.max(-1,Math.min(1,(mm-length)/weight));
      for(let j=0;j<gradient.length;j++){
        const id=ids[Math.floor(j/3)];
        if(movable[id])position[3*id+j%3]+=delta*gradient[j];
      }
    }
  }
  const ticks = Math.min(64, options.ticks ?? 18);
  for(let step=0;step<ticks;step++) {
    if(pressure)inflate();
    for(let i=0;i<position.length;i++){
      if(!movable[Math.floor(i/3)])continue;
      const now=position[i];
      position[i]+=.84*(now-prior[i]) + (pressure ? force[i] : i%3===1 ? -9810*dt*dt : 0);
      prior[i]=now;
    }
    for(const link of all)link.lambda=0;
    const passes=pressure?10:options.refine?15:5;
    for(let pass=0;pass<passes;pass++) {
      for(const link of pass<passes-2?all:stretch) {
        const {a,b,rest,alpha}=link,wa=movable[a/3],wb=movable[b/3];
        if(!wa&&!wb)continue;
        const dx=position[b]-position[a],dy=position[b+1]-position[a+1],dz=position[b+2]-position[a+2];
        const length=Math.sqrt(dx*dx+dy*dy+dz*dz);
        if(length<1e-7)continue;
        const lambda=(length-rest-alpha*link.lambda)/(wa+wb+alpha);link.lambda+=lambda;
        const f=lambda/length;
        position[a]+=wa*f*dx; position[a+1]+=wa*f*dy; position[a+2]+=wa*f*dz;
        position[b]-=wb*f*dx; position[b+1]-=wb*f*dy; position[b+2]-=wb*f*dz;
      }
      if(rails?.length)projectRails();
      if(pass===passes-1 && (step%4===0 || step===ticks-1)){
        bodySamples(true);
        repel();
        faceContacts+=cloth.resolve(prior,movable,thickness,swatch.friction);
      }
      if(options.support)for(let i=0;i<count;i++)if(movable[i])options.support(position,3*i);
      if(options.body) for(let i=0;i<count;i++){
        const k=i*3;
        if(movable[i] && options.body(position,k,thickness/2,true)>0) {
          for(let j=k;j<k+3;j++)prior[j]+=(position[j]-prior[j])*swatch.friction;
        }
      }
    }
  }
  if(!position.every(v=>Number.isFinite(v)&&Math.abs(v)<30000))throw Error('Unstable drape.');
  // Very short edges at a tight bend can cross a neighbouring triangle
  // despite nodal clearance. Limit just the offending displacements toward
  // the registered starting pose. Recheck the *whole* mesh after each step.
  const touched=new Set<number>();
  let intersections=cloth.intersections(touched),corrections=0;
  while(intersections&&corrections<7&&touched.size<count*.25){
    const scale=new Float32Array(count);
    for(const i of touched)scale[i]=.5;
    // Feather the correction over the sewn surface by metric distance.
    // A hard boundary here would trade a collision for a stretched triangle.
    for(let pass=0;pass<4;pass++)for(const link of stretch){
      const a=link.a/3,b=link.b/3,decay=link.rest/72;
      scale[a]=Math.max(scale[a],scale[b]-decay);
      scale[b]=Math.max(scale[b],scale[a]-decay);
    }
    for(let i=0;i<count;i++)if(scale[i]&&movable[i]){
      for(let k=i*3;k<i*3+3;k++)position[k]+=(initial[k]-position[k])*scale[i];
      options.body?.(position,3*i,thickness/2,true);
      options.support?.(position,3*i);
    }
    corrections++;
    touched.clear();
    intersections=cloth.intersections(touched);
  }
  let maxStrain=0, squared=0, penetrationMm=0;
  for(const {a,b,rest} of stretch) {
    const strain=Math.hypot(position[b]-position[a],position[b+1]-position[a+1],position[b+2]-position[a+2])/rest-1;
    maxStrain=Math.max(maxStrain, Math.abs(strain));
    squared+=strain*strain;
  }
  if(options.body)for(let i=0;i<count;i++)penetrationMm=Math.max(penetrationMm,options.body(position,i*3,0,false));
  return {position,metrics: {maxStrain, rmsStrain: Math.sqrt(squared/Math.max(1,stretch.length)), penetrationMm,
    surfacePenetrationMm:bodySamples(false), contacts:contacts+faceContacts, faceContacts, intersections, corrections, pressure, particles:count, stepSeconds:dt, ticks}};
}
