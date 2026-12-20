import * as T from 'three';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import {sampleGeometry} from '../local/developable/geometry';
import type {Surface} from './placement';

type Cloth=Pick<Surface,'piece'|'copy'|'triangles'|'paper'|'outline'|'particles'>;
type Leg={panel:string;copy:number;edge:string;reverse:boolean;mm:number};
type Route={mm:number;legs:Leg[];diameterMm:number;tailMm:number};
type Station={p:T.Vector3;n:T.Vector3;u:number;v:number};
type Channel={vertices:number[];ends?:Station[];diameterMm:number;tailMm:number};
const cache=new WeakMap<Float32Array,{stamp:string;channels:Map<Cloth,Channel>|undefined}>();
const pair=(a:number,b:number)=>a<b?a+':'+b:b+':'+a;
const xy=({x,y}:{x:number;y:number})=>new T.Vector2(x,y);

// Clip in the flat cut's material coordinates. Keep the barycentric point
// on each actual solved triangle, including the unsupported side of a fold.
function clip(face:Station[],axis:'u'|'v',limit:number,side:number){
  const out:Station[]=[];
  for(const [i,a] of face.entries()){
    const b=face[(i+1)%face.length];
    const da=side*(a[axis]-limit),db=side*(b[axis]-limit);
    if(da>=0)out.push(a);
    if(da*db<0){
      const t=da/(da-db);
      out.push({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t),
        u:a.u+t*(b.u-a.u),v:a.v+t*(b.v-a.v)});
    }
  }
  return out;
}

function channelMap(pattern:Pattern,cloth:Cloth[],xyz:Float32Array,r:Route){
  const design=pattern.draftSpec?.componentDesign;
  if(!design||!Array.isArray(r.legs)||!r.legs.length||r.legs.length>96||
    !(r.tailMm>=30&&r.tailMm<=5000&&r.diameterMm>0&&r.diameterMm<=4&&r.mm>0))return;
  const counts=new Map<string,number>(),occupied=new Set<string>();
  for(const s of cloth)for(let i=1;i<s.outline.length;i++){
    const id=pair(s.particles[s.outline[i-1]],s.particles[s.outline[i]]);
    counts.set(id,(counts.get(id)??0)+1);
  }

  const rails=new Map<Cloth,{path:T.Vector2[];gap:boolean;length:number}[]>();
  let start:number|undefined,last:number|undefined,total=0;
  for(const [j,leg] of r.legs.entries()){
    if(!leg||!(leg.mm>0)||typeof leg.reverse!=='boolean')return;
    const s=cloth.find(q=>q.piece===leg.panel&&q.copy===leg.copy);
    const g=pattern.pieces.find(q=>q.pieceKey===leg.panel)?.geometry;
    if(!s||!g||!design.finishes.some(f=>f.treatment==='bind'&&f.edge.panel===leg.panel&&
      f.edge.copy===leg.copy&&f.edge.edge===leg.edge))return;
    const {points,ranges}=sampleGeometry(g),range=ranges.get(leg.edge);
    if(!range)return;
    const outline=s.outline.slice(0,-1);
    const find=(index:number)=>outline.findIndex(i=>xy(s.paper[i]).distanceTo(xy(points[index%points.length]))<.01);
    const a=find(range.start),b=find(range.end);
    if(a<0||b<0||a===b)return;
    const ids=[outline[a]];
    for(let i=a;i!==b;){
      const k=(i+1)%outline.length;
      const key=pair(s.particles[outline[i]],s.particles[outline[k]]);
      // Only a free boundary, never a joined segment, may carry the tape.
      if(counts.get(key)!==1||occupied.has(key)||("free" in s&&Array.isArray(s.free)&&!s.free.includes(i)))return;
      occupied.add(key);
      ids.push(outline[k]);i=k;
    }
    if(leg.reverse)ids.reverse();
    const path=ids.map(i=>xy(s.paper[i]));
    const length=path.reduce((n,p,i)=>n+(i?p.distanceTo(path[i-1]):0),0);
    if(Math.abs(length-leg.mm)>Math.max(.15,leg.mm*.002)||(!j&&length<28))return;
    total+=leg.mm;
    const from=s.particles[ids[0]];
    if(last!==undefined&&last!==from)return;
    start??=from;last=s.particles[ids.at(-1)!];
    const list=rails.get(s)??[];
    list.push({path,gap:!j,length});rails.set(s,list);
  }
  if(last!==start||Math.abs(total-r.mm)>.25)return;

  // Average an outward field over shared particles. Both pieces of a seam
  // use the same offset, preventing a slit in the casing at the join.
  const world=Array.from({length:xyz.length/3},(_,i)=>new T.Vector3().fromArray(xyz,i*3));
  const centre=world.reduce((sum,v)=>sum.add(v),new T.Vector3()).divideScalar(world.length);
  const normals=world.map(()=>new T.Vector3());
  let volume=0;
  for(const s of cloth)for(let i=0;i<s.triangles.length;i+=3){
    const ids=s.triangles.slice(i,i+3).map(k=>s.particles[k]);
    const [a,b,c]=ids.map(k=>world[k]);
    const face=b.clone().sub(a).cross(c.clone().sub(a));
    volume+=face.dot(a.clone().sub(centre));
    for(const id of ids)normals[id].add(face);
  }
  for(const n of normals)n.normalize().multiplyScalar(volume<0?-1:1);
  const depth=world.map(()=>Infinity);
  const charts=new Map<Cloth,Station[]>();
  for(const [s,list] of rails){
    charts.set(s,s.paper.map((q,k)=>{
      const pos=xy(q),id=s.particles[k];
      let u=1e6,v=Infinity;
      for(const {path,gap,length} of list){
        let walked=0;
        for(let i=1;i<path.length;i++){
          const a=path[i-1],dir=path[i].clone().sub(a);
          const span=dir.length();dir.normalize();
          const t=T.MathUtils.clamp(pos.clone().sub(a).dot(dir),0,span);
          const distance=a.clone().addScaledVector(dir,t).distanceTo(pos);
          if(distance<v){
            v=distance;
            if(gap)u=walked+t-length/2;
          }
          walked+=span;
        }
      }
      depth[id]=Math.min(depth[id],v);
      return {p:world[id],n:normals[id],v,u};
    }));
  }
  const out=new Map<Cloth,Channel>();
  for(const [s,chart] of charts){
    const ends:Station[]=[],vertices:number[]=[];
    const gap=rails.get(s)!.some(q=>q.gap);
    chart.forEach((q,i)=>{q.v=depth[s.particles[i]];});
    const centerHeight=.6+r.diameterMm/2;
    for(let i=0;i<s.triangles.length;i+=3){
      const face=s.triangles.slice(i,i+3).map(id=>chart[id]);
      if(face.every(q=>q.v>=20))continue;
      // The purchased 20 mm channel is applied flush to the bound edge.
      // Two open ends 12 mm apart expose the cord at the first leg's centre.
      for(const patch of gap?[clip(face,'u',-6,-1),clip(face,'u',6,1)]:[face]){
        if(patch.length<3)continue;
        const sections=[0,7,9,10,11,13,20];
        for(let j=1;j<sections.length;j++){
          const polygon=clip(clip(patch,'v',sections[j-1],1),'v',sections[j],-1);
          if(polygon.length<3)continue;
          const points=polygon.map(q=>{
            const n=q.n.clone().normalize();
            if(gap&&Math.abs(Math.abs(q.u)-6)<1e-4&&Math.abs(q.v-10)<1e-4)
              ends[q.u>0?1:0]={...q,n,p:q.p.clone().addScaledVector(n,centerHeight)};
            const rib=T.MathUtils.smoothstep(3-Math.abs(q.v-10),0,3);
            return q.p.clone().addScaledVector(n,.6+r.diameterMm*rib);
          });
          for(let k=2;k<points.length;k++)
            vertices.push(...points[0].toArray(),...points[k-1].toArray(),...points[k].toArray());
        }
      }
    }
    if(!vertices.length||(gap&&(!ends[0]||!ends[1])))return;
    out.set(s,{vertices,diameterMm:r.diameterMm,tailMm:r.tailMm,ends:gap?ends:undefined});
  }
  return out;
}

export function mountDrawcord(g:T.BufferGeometry,pattern:Pattern,cloth:Cloth[],positions:Float32Array,s:Cloth){
  const drafting=pattern.draftSpec?.componentDesign?.drafting as unknown as {drawcord?:Route}|undefined;
  const route=drafting?.drawcord;
  if(!route)return;
  let data=cache.get(positions);
  const stamp=JSON.stringify([route,pattern.draftSpec?.componentDesign?.finishes]);
  if(!data||data.stamp!==stamp){
    data={stamp,channels:channelMap(pattern,cloth,positions,route)};
    cache.set(positions,data);
  }
  const channel=data.channels?.get(s);
  if(channel)g.userData.drawcord=channel;
}

export function drawcordHardware(g:T.BufferGeometry,unit:number){
  const out:{geometry:T.BufferGeometry;color:string}[]=[];
  const channel=g.userData.drawcord as Channel|undefined;
  if(!channel)return out;
  const put=(geometry:T.BufferGeometry,kind:string,color:string)=>{
    geometry.userData.drawcordKind=kind;
    geometry.scale(unit,unit,unit);
    out.push({geometry,color});
  };
  const tape=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(channel.vertices,3));
  tape.computeVertexNormals();
  put(tape,'channel','#a39682');
  const {ends,diameterMm,tailMm}=channel;
  if(!ends)return out;
  const x=ends[1].p.clone().sub(ends[0].p).normalize();
  const n=ends[1].n.clone().add(ends[0].n);
  const y=n.clone().cross(x).normalize();
  const z=x.clone().cross(y).normalize();
  const base=ends[0].p.clone().lerp(ends[1].p,.5);
  const axis=new T.Matrix4().makeBasis(x,y,z).setPosition(base);
  const shape=new T.Shape();
  shape.moveTo(-7,-5);shape.lineTo(7,-5);shape.quadraticCurveTo(10,-5,10,-2);
  shape.lineTo(10,2);shape.quadraticCurveTo(10,5,7,5);shape.lineTo(-7,5);
  shape.quadraticCurveTo(-10,5,-10,2);shape.lineTo(-10,-2);shape.quadraticCurveTo(-10,-5,-7,-5);
  for(const [i,side] of [-1,1].entries()){
    const hole=new T.Path();
    hole.absarc(side*4,0,diameterMm/2+.55,0,Math.PI*2,true);shape.holes.push(hole);
    const path=new T.CurvePath<T.Vector3>();
    let a=ends[i].p;
    const extend=(b:T.Vector3)=>{path.add(new T.LineCurve3(a,b));a=b;};
    for(const height of [10,20])extend(new T.Vector3(4*side,0,height).applyMatrix4(axis));
    // Illustrate the open stop only. No cinch simulation or tautness claim.
    const drop=tailMm-path.getLength();
    const down=new T.Vector3(0,-1,0).addScaledVector(x,side*.095).normalize();
    for(let j=0;j<28;j++){
      const direction=z.clone().lerp(down,T.MathUtils.smoothstep(j/28,0,.27)).normalize();
      extend(a.clone().addScaledVector(direction,drop/28));
    }
    const tail=new T.TubeGeometry(path,76,diameterMm/2,8);
    tail.userData.lengthMm=path.getLength();
    put(tail,'tail','#e5d6bd');
  }
  const lock=new T.ExtrudeGeometry(shape,{depth:8,bevelEnabled:false,curveSegments:8});
  put(lock.translate(0,0,11).applyMatrix4(axis),'lock','#363139');
  return out;
}
