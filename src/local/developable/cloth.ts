import type { loftMesh, StudyMaterial } from './loftAssembly';

type Mesh = ReturnType<typeof loftMesh>;
const step = 1/100;
const profiles:Record<StudyMaterial,{stretch:number; bend:number}> = {
  supple:{stretch:0.0000009,bend:0.00014},
  woven:{stretch:0.0000003,bend:0.000025},
  firm:{stretch:0.00000012,bend:0.000008},
};
interface Constraint {a:number;b:number;rest:number;alpha:number;multiplier:number}

export function solveFabric(mesh:Mesh, material:StudyMaterial) {
  const started=performance.now();
  const initial=new Float64Array(mesh.vertices);
  const position=initial.slice(), prior=initial.slice();
  const weights=new Float64Array(initial.length/3).fill(1);
  const grad=new Float64Array(initial.length);
  const profile=profiles[material];
  const edges=new Map<string,{a:number;b:number;opposite:number[]}>();
  let minY=Infinity,maxY=-Infinity;
  for (let i=1;i<initial.length;i+=3) {minY=Math.min(minY,initial[i]);maxY=Math.max(maxY,initial[i]);}
  // Open covers hang from their upper attachment. Loose-fiber shells sit
  // on an impenetrable plane and use approximate volume preservation.
  if (!mesh.filled)
    for (let i=1;i<initial.length;i+=3)
      if (maxY-initial[i]<1e-6) weights[(i-1)/3]=0;
  const plane=minY-(mesh.filled?0.045:0.03);
  const tris=mesh.triangles;
  for (let i=0;i<tris.length;i+=3)
    for (let j=0;j<3;j++) {
      const x=tris[i+j], y=tris[i+(j+1)%3], opposite=tris[i+(j+2)%3];
      const a=Math.min(x,y),b=Math.max(x,y),key=a+'/'+b;
      const found=edges.get(key);
      if(found)found.opposite.push(opposite);
      else edges.set(key,{a,b,opposite:[opposite]});
    }
  const rest=(a:number,b:number)=>Math.hypot(initial[3*a]-initial[3*b],initial[3*a+1]-initial[3*b+1],initial[3*a+2]-initial[3*b+2]);
  const constraint=(a:number,b:number,compliance:number):Constraint=>({a,b,rest:rest(a,b),alpha:compliance/(step*step),multiplier:0});
  const structural=[...edges.values()].map(({a,b})=>constraint(a,b,profile.stretch));
  const bends=[...edges.values()].filter(e=>e.opposite.length===2).map(e=>constraint(e.opposite[0],e.opposite[1],profile.bend));
  const all=[...structural,...bends];
  function distances() {
    for (const c of all) {
      const a=c.a*3,b=c.b*3, wa=weights[c.a],wb=weights[c.b];
      if (!wa && !wb) continue;
      const x=position[b]-position[a],y=position[b+1]-position[a+1],z=position[b+2]-position[a+2];
      const l=Math.hypot(x,y,z);
      if (l<1e-8) continue;
      const correction=(l-c.rest-c.alpha*c.multiplier)/(wa+wb+c.alpha);
      c.multiplier+=correction;
      const f=correction/l;
      position[a]+=wa*f*x; position[a+1]+=wa*f*y; position[a+2]+=wa*f*z;
      position[b]-=wb*f*x; position[b+1]-=wb*f*y; position[b+2]-=wb*f*z;
    }
  }
  function volume(p:Float64Array, gradient?:Float64Array) {
    gradient?.fill(0);
    let total=0;
    for(let i=0;i<tris.length;i+=3){
      const a=tris[i]*3,b=tris[i+1]*3,c=tris[i+2]*3;
      const x=p[b+1]*p[c+2]-p[b+2]*p[c+1],y=p[b+2]*p[c]-p[b]*p[c+2],z=p[b]*p[c+1]-p[b+1]*p[c];
      total+=(p[a]*x+p[a+1]*y+p[a+2]*z)/6;
      if (!gradient) continue;
      gradient[a]+=x/6; gradient[a+1]+=y/6; gradient[a+2]+=z/6;
      gradient[b]+=(p[c+1]*p[a+2]-p[c+2]*p[a+1])/6;
      gradient[b+1]+=(p[c+2]*p[a]-p[c]*p[a+2])/6;
      gradient[b+2]+=(p[c]*p[a+1]-p[c+1]*p[a])/6;
      gradient[c]+=(p[a+1]*p[b+2]-p[a+2]*p[b+1])/6;
      gradient[c+1]+=(p[a+2]*p[b]-p[a]*p[b+2])/6;
      gradient[c+2]+=(p[a]*p[b+1]-p[a+1]*p[b])/6;
    }
    return total;
  }
  const restVolume=mesh.filled?volume(initial):0;
  function stuffing() {
    let squared=0;
    const current=volume(position,grad);
    for(const g of grad)squared+=g*g;
    if(squared<1e-12)return;
    const multiplier=(restVolume*0.98-current)/(squared+0.00008);
    for(let i=0;i<position.length;i++)position[i]+=multiplier*grad[i];
  }
  const frames:Float32Array[]=[new Float32Array(position)];
  for (let frame=1;frame<=100;frame++) {
    for(let i=0;i<position.length;i++){
      if (!weights[Math.floor(i/3)])continue;
      const now=position[i];
      position[i]+=(now-prior[i])*0.965-(i%3===1?9.81*step*step:0);
      prior[i]=now;
    }
    all.forEach(c=>{c.multiplier=0;});
    for(let i=0;i<9;i++){
      distances();
      if(restVolume)stuffing();
      for(let j=1;j<position.length;j+=3)
        if(position[j]<plane) {
          position[j]=plane;
          prior[j]=plane;
        }
    }
    if(frame%5===0)frames.push(new Float32Array(position));
  }
  let maxExtension=0;
  for (const {a,b,rest:r} of structural)
    if(r>0.0001)maxExtension=Math.max(maxExtension,100*(Math.hypot(position[3*a]-position[3*b],position[3*a+1]-position[3*b+1],position[3*a+2]-position[3*b+2])/r-1));
  return {frames,triangles:tris,maxExtension,plane,elapsedMs:performance.now()-started,
    volumeRatio:restVolume?volume(position)/restVolume:undefined,vertices:weights.length};
}
