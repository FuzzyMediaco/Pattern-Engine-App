import {cornerDiagnostic} from './pairedRails';
import {revolvedCandidate,revolvedSeed,unchangedRims} from './placementRevolved';
import {sweptSeed,splitSeed,pairedSeed,rolledSeed} from './surfaceSeeds';
import {walkRange} from '../local/developable/walk';
import {Vector3} from 'three';
import type {ConstructionRef, UniversalPatternBundle as Pattern} from '../types/pattern';
import type {Endpoint} from '../local/developable/design';
import {geometryMatches, sampleGeometry} from '../local/developable/geometry';
import {relaxCloth,type Swatch} from '../local/developable/clothRelax';
import {registerCuts,type SewnPanel} from './placementClosed';
import {surfaceContact} from './surfaceContact';

const tau=2*Math.PI;

// A bound or hemmed disk of cloth is already a finished surface. A working layout
// with unstitched edges, openings or an expected closure is not. Separate
// those cases before permitting a supported, zero-volume solution.
export function boundSheet(pattern:Pattern){
  const d=pattern.draftSpec?.componentDesign;
  return !!(d?.drafting&&!d.fill&&!d.drafting.separate.length&&unchangedRims(pattern)&&
    !d.drafting.states?.length&&d.finishes.length&&d.finishes.every(f=>f.treatment==='bind'||f.treatment==='hem'&&(f.allowanceMm??0)>=5)&&
    d.joins.every(j=>!j.zipperMm&&!j.a.window&&!j.b.window)&&!pattern.draftSpec?.closures?.length);
}
// An open mesh can include zipped spans only in the engaged pose. A
// window, free slider state, unapplied fastener or elastic rail still
// requires a separate model.
function fixedFasteners(pattern:Pattern){
  const closures=pattern.draftSpec?.closures??[];
  const zips=pattern.draftSpec?.componentDesign?.joins.filter(j=>j.zipperMm!==undefined)??[];
  if(!zips.length)return !closures.length;
  return closures.length>0&&closures.every(c=>c==='Zipper')&&zips.every(j=>
    j.registerEnds&&!j.turningGapMm&&(j.zipperStyle==='invisible'||j.zipperStyle==='separating')&&
    j.zipperMm!>=100&&j.zipperMm!<=900);
}
export function openCandidate(pattern:Pattern){
  const d=pattern.draftSpec?.componentDesign;
  if(!d||!fixedFasteners(pattern)||d.fill||d.freeform||d.features?.length||d.motion?.length||d.lofts?.length||d.patchPocket||
    d.fit||d.bomber||d.insertFrame||d.embroidery?.length||d.ornaments?.length||
    !unchangedRims(pattern)||d.drafting?.states?.length||!d.finishes.length||(!d.joins.length&&!boundSheet(pattern))||
    d.joins.some(j=>j.mode!=='match'||j.overlay||j.a.window||j.b.window||j.ratio!==undefined&&j.ratio!==1))return false;
  const n=d.panels.reduce((s,p)=>s+p.quantity,0);
  return n<=24&&(d.panels.every(p=>['outline','panel','circle','ellipse'].includes(p.form.kind))||!!revolvedCandidate(pattern));
}

// Verify that the construction graph still refers to the issued cuts. A
// split seam (notches or a turning gap) must cover the full authored span.
export function registeredCutsMatch(pattern:Pattern,backed=false,zips?:Map<string,number>,gathered=false){
  const design=pattern.draftSpec!.componentDesign!;
  const graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!graph||(!backed&&!graph.finishes.length)||graph.finishes.length!==design.finishes.length||
      design.panels.length!==pattern.pieces.length||graph.joins.some(j=>(j.overlay&&(!backed||j.overlay!=='b'))||j.lane||!j.id||
        j.mechanics&&j.mechanics!=='match'&&!(gathered&&j.mechanics==='gather')||!['same','opposite'].includes(j.orientation)))return false;
  // An incision through a face requires actual cutout geometry. Only
  // boundary finishes and registered, subsequently closed gaps are here.
  for(const opening of graph.openings)for(const ref of opening.refs){
    if(ref.kind!=='rim')return false;
    const same=(r:ConstructionRef)=>r.kind==='rim'&&ref.piece===r.piece&&r.copy===ref.copy&&
      r.start===ref.start&&r.end===ref.end;
    if(!graph.finishes.some(f=>same(f.ref))&&
      !graph.joins.some(j=>j.step===opening.step&&(same(j.a)||same(j.b))))return false;
  }
  const ranges=new Map<string,ReturnType<typeof sampleGeometry>['ranges']>();
  for(const piece of pattern.pieces){
    const spec=design.panels.find(p=>p.id===piece.pieceKey);
    if(!spec||!piece.geometry||ranges.has(piece.pieceKey)||!Number.isInteger(piece.cutQty)||piece.cutQty<1||
      spec.quantity!==piece.cutQty||spec.material!==piece.fabricZone||
      !!spec.mirror!==piece.mirror||piece.cutOnFold||piece.darts.length||
      ![piece.grainlineStart,piece.grainlineEnd].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))||
      !geometryMatches(piece.geometry,piece.verticesMm,piece.pathD)||
      !(Math.hypot(piece.grainlineEnd.x-piece.grainlineStart.x,piece.grainlineEnd.y-piece.grainlineStart.y)>0))return false;
    ranges.set(piece.pieceKey,sampleGeometry(piece.geometry).ranges);
  }
  function span(e:Endpoint){
    const first=ranges.get(e.panel)?.get(e.edge),last=ranges.get(e.panel)?.get(e.through??e.edge);
    if(!first||!last||last.end<=first.start)return;
    const piece=pattern.pieces.find(p=>p.pieceKey===e.panel);
    if(!piece||e.walk&&(!(e.walk.from>=0&&e.walk.from<e.walk.to&&e.walk.to<=1)||e.window))return;
    const {start,end}=walkRange(e,piece,first.start,last.end);
    return {length:end-start,contains:(r:ConstructionRef)=>r.kind==='rim'&&r.piece===e.panel&&
      r.copy===e.copy&&r.start>=start-1e-7&&r.end<=end+1e-7&&r.start<r.end};
  }
  const used=new Set<string>();
  for(const j of design.joins){
    const a=span(j.a),b=span(j.b);
    if(!a||!b)return false;
    let left=0,right=0;
    for(const seam of graph.joins){
      if(!a.contains(seam.a)||!b.contains(seam.b))continue;
      if(seam.toleranceMm!==undefined&&!(seam.toleranceMm>0&&seam.toleranceMm<=1.5))return false;
      if(seam.a.kind!=='rim'||seam.b.kind!=='rim'||seam.orientation!==j.orientation||used.has(seam.id)||
        !!j.overlay!==!!seam.overlay)return false;
      if(gathered&&((seam.mechanics??'match')!==j.mode||Math.abs((j.ratio??1)-seam.easeRatio)>1e-6))return false;
      if(j.zipperMm!==undefined){
        if(!seam.registerEnds||Math.abs(seam.a.end-seam.a.start-a.length)>1e-6||
            Math.abs(seam.b.end-seam.b.start-b.length)>1e-6)return false;
        zips?.set(seam.id,j.zipperMm);
      }
      used.add(seam.id);
      left+=seam.a.end-seam.a.start;right+=seam.b.end-seam.b.start;
    }
    if(Math.abs(left-a.length)>1e-6||Math.abs(right-b.length)>1e-6)return false;
  }
  return used.size===graph.joins.length&&design.finishes.every(f=>{
    const edge=span(f.edge);
    const kind=f.treatment==='open'?'opening':f.treatment==='bind'?'finish':f.treatment;
    return edge&&graph.finishes.some(({ref,kind:k,allowanceMm})=>kind===k&&(k!=='hem'||allowanceMm===f.allowanceMm)&&ref.kind==='rim'&&edge.contains(ref)&&
      Math.abs(ref.end-ref.start-edge.length)<1e-6);
  });
}

type Edge={a:number;b:number;owner:number;length:number;paired:boolean};
type Rim={ids:number[];length:number;stations:number[];turn:number};
type Registered={panels:SewnPanel[];count:number};

// Recover boundary cycles from single-incidence half edges. The signed
// angle defect is intrinsic to the joined paper, independent of any 3D
// seed. In particular a planar disk has zero interior defect. Seaming
// straight pieces together must never manufacture an unsupported fold.
function topology({panels,count}:Registered){
  const edges=new Map<number,Edge>(),free=new Set<number>();
  const key=(a:number,b:number)=>Math.min(a,b)*count+Math.max(a,b);
  const links=panels.map(()=>[] as [number,number][]),angles=new Float64Array(count);
  const adj=Array.from({length:count},()=>[] as [number,number][]);
  let faces=0,area=0;
  for(const [owner,p] of panels.entries()){
    const {particles:ids,triangles:t,paper}=p;
    area+=p.area;
    for(const i of p.free){
      const id=key(ids[i],ids[p.outline[i+1]]);
      if(free.has(id))return;
      free.add(id);
    }
    faces+=t.length/3;
    for(let k=0;k<t.length;k+=3)for(let j=0;j<3;j++){
      const u=t[k+j],v=t[k+(j+1)%3],w=t[k+(j+2)%3];
      const a=ids[u],b=ids[v],c=ids[w];
      const x=paper[v].x-paper[u].x,y=paper[v].y-paper[u].y;
      const z=paper[w].x-paper[u].x,h=paper[w].y-paper[u].y;
      const length=Math.hypot(x,y),cross=x*h-y*z;
      if(a===b||!(length>.01)||!(cross>1e-6))return;
      const angle=Math.atan2(cross,x*z+y*h);
      angles[a]+=angle;
      // Positive mean-value weights reproduce linear coordinates on flat
      // patches, even near closely sampled curves and irregular triangles.
      const tan=Math.tan(angle/2);
      adj[a].push([b,tan/length],[c,tan/Math.hypot(z,h)]);
      const id=key(a,b),existing=edges.get(id);
      if(existing){
        if(existing.paired||free.has(id))return;
        existing.paired=true;
        const sign=existing.a===a?-1:1;
        if(owner===existing.owner){if(sign<0)return;}
        else{
          links[owner].push([existing.owner,sign]);links[existing.owner].push([owner,sign]);
        }
      }else edges.set(id,{a,b,length,owner,paired:false});
    }
  }
  const sign=new Int8Array(panels.length),queue=[0];
  sign[0]=1;
  for(const i of queue)for(const [other,d] of links[i]){
    if(!sign[other]){sign[other]=sign[i]*d;queue.push(other);}
    if(sign[other]!==sign[i]*d)return;
  }
  if(queue.length!==panels.length)return;
  for(const [i,p] of panels.entries())if(sign[i]<0)p.triangles.reverse();
  const next=new Map<number,{id:number;length:number}>();
  for(const [id,e] of edges){
    if(e.paired===free.has(id))return;
    if(e.paired)continue;
    const [a,b]=sign[e.owner]>0?[e.a,e.b]:[e.b,e.a];
    if(next.has(a))return;
    next.set(a,{id:b,length:e.length});
  }
  const seen=new Set<number>(),rims:Rim[]=[];
  for(const start of next.keys()){
    if(seen.has(start))continue;
    const ids:number[]=[],stations:number[]=[];
    let length=0,turn=0,i=start;
    while(!seen.has(i)){
      const edge=next.get(i);
      if(!edge)return;
      seen.add(i);ids.push(i);stations.push(length);
      turn+=Math.PI-angles[i];
      length+=edge.length;i=edge.id;
    }
    if(i!==start||ids.length<4)return;
    rims.push({ids,length,stations,turn});
  }
  if(!rims.length||count-edges.size+faces!==2-rims.length)return;
  let defect=0;
  for(const [i,angle] of angles.entries())if(!seen.has(i))defect+=Math.abs(tau-angle);
  // A planar annulus also has one full exterior turn at each free rim.
  const planar=defect<.15&&rims.every(r=>Math.abs(Math.abs(r.turn)-tau)<.15);
  rims.sort((a,b)=>b.length-a.length);
  return {adj,rims,area,count,panels,planar};
}
type Domain=NonNullable<ReturnType<typeof topology>>;

// A joined strip with a scalloped rim cannot be initialized by stretching
// both rims into circles. Unfold the registered panels along a spanning
// tree of their actual seam edges. If every remaining cut in that plane
// differs by precisely one translation, the translation (not either rim
// length) is the period of an isometric cylindrical development.
function develop({count,panels}:Domain){
  type Point={x:number;y:number};
  type Link={owner:number;start:number;end:number};
  const links=panels.map(()=>[] as {to:Link;from:Link}[]),seen=new Map<number,Link>();
  for(const [owner,p] of panels.entries()){
    for(let i=0;i<p.outline.length-1;i++){
      let start=p.outline[i],end=p.outline[i+1];
      if(p.particles[start]>p.particles[end])[start,end]=[end,start];
      const id=p.particles[start]*count+p.particles[end];
      const neighbour=seen.get(id),here={owner,start,end};
      if(neighbour&&neighbour.owner!==owner){
        links[owner].push({from:here,to:neighbour});
        links[neighbour.owner].push({from:neighbour,to:here});
      }
      seen.set(id,here);
    }
  }
  const planar:Point[][]=[panels[0].paper],queue=[0];
  for(const i of queue)for(const {from,to} of links[i]){
    if(planar[to.owner])continue;
    const p=panels[to.owner],a=planar[i][from.start],b=planar[i][from.end];
    const u=p.paper[to.start],v=p.paper[to.end];
    const dx=v.x-u.x,dy=v.y-u.y,L=dx*dx+dy*dy;
    if(!(L>.001)||Math.abs(Math.hypot(b.x-a.x,b.y-a.y)-Math.sqrt(L))>.001)return;
    const c=((b.x-a.x)*dx+(b.y-a.y)*dy)/L,s=((b.y-a.y)*dx-(b.x-a.x)*dy)/L;
    planar[to.owner]=p.paper.map(q=>({x:a.x+c*(q.x-u.x)-s*(q.y-u.y),y:a.y+s*(q.x-u.x)+c*(q.y-u.y)}));
    queue.push(to.owner);
  }
  if(queue.length!==panels.length)return;
  const plane:Point[]=[];
  let shift:Point|undefined;
  for(const [i,p] of panels.entries())for(const [j,id] of p.particles.entries()){
    const a=plane[id],b=planar[i][j];
    if(!a){plane[id]=b;continue;}
    const dx=b.x-a.x,dy=b.y-a.y;
    if(Math.hypot(dx,dy)<.001)continue;
    shift??={x:dx,y:dy};
    if(Math.min(Math.hypot(shift.x-dx,shift.y-dy),Math.hypot(shift.x+dx,shift.y+dy))>.001)return;
  }
  if(plane.length!==count||Object.keys(plane).length!==count)return;
  return {plane,shift};
}

function periodicSeed(d:Domain){
  const {rims}=d;
  if(rims.length!==2||rims.some(r=>Math.abs(r.turn)>.002))return;
  const unfolded=develop(d);
  if(!unfolded?.shift)return;
  const {plane,shift}=unfolded;
  const length=Math.hypot(shift.x,shift.y),radius=length/tau;
  if(!(radius>2))return;
  const u=shift.x/length,v=shift.y/length;
  const height=plane.map(q=>q.y*u-q.x*v);
  const level=(r:Rim)=>r.ids.reduce((s,id)=>s+height[id],0)/r.ids.length;
  const sign=level(rims[1])>level(rims[0])?1:-1;
  // Each rim must wind exactly once around the computed axis.
  for(const rim of rims){
    let winding=0;
    for(const [i,id] of rim.ids.entries()){
      const a=plane[id],b=plane[rim.ids[(i+1)%rim.ids.length]];
      const cycle=((b.x-a.x)*u+(b.y-a.y)*v)/length;
      winding+=cycle-Math.round(cycle);
    }
    if(Math.abs(Math.abs(winding)-1)>1e-5)return;
  }
  return plane.flatMap((q,i)=>{
    const phase=(q.x*u+q.y*v)/radius;
    return [sign*radius*Math.sin(phase),sign*height[i],-radius*Math.cos(phase)];
  });
}

// Seed a disk from its actual free perimeter, with cap height estimated
// by area. For an annulus, infer relative azimuth from a harmonic extension
// across the fabric before constraining the other rim. No cap, tube or
// pressure constraints survive in the relaxed cloth.
function seed({adj,rims,area,count,panels}:Domain){
  // Additional apertures remain free in the harmonic solve. Their vertices
  // keep their measured neighbours but never acquire an artificial cap.
  const outer=rims[0],inner=rims.length===2?rims[1]:undefined;
  const fixed=new Set<number>(),u=new Float64Array(count),v=u.slice(),h=u.slice();
  function circle(rim:Rim,phase:number,side:number){
    for(const [j,i] of rim.ids.entries()){
      const angle=phase+side*tau*rim.stations[j]/rim.length;
      u[i]=Math.cos(angle);v[i]=Math.sin(angle);h[i]=side<0?1:0;
      fixed.add(i);
    }
  }
  function extend(){
    const free=[...u.keys()].filter(i=>!fixed.has(i));
    for(let iter=0;iter<480;iter++){
      let delta=0;
      for(const i of free){
        let sum=0,x=0,y=0,z=0;
        for(const [j,w] of adj[i]){sum+=w;x+=u[j]*w;y+=v[j]*w;z+=h[j]*w;}
        const dx=x/sum-u[i],dy=y/sum-v[i],dz=z/sum-h[i];
        const step=iter<300?1.38:1;
        u[i]+=step*dx;v[i]+=step*dy;h[i]+=step*dz;
        delta=Math.max(delta,Math.abs(dx),Math.abs(dy),Math.abs(dz));
      }
      if(delta<1e-7)break;
    }
  }
  circle(outer,0,1);extend();
  const x:number[]=[],r=outer.length/tau;
  if(inner){
    let a=0,b=0;
    for(const [j,i] of inner.ids.entries()){
      const angle=tau*inner.stations[j]/inner.length,c=Math.cos(angle),s=Math.sin(angle);
      a+=u[i]*c-v[i]*s;b+=u[i]*s+v[i]*c;
    }
    circle(inner,Math.atan2(b,a),-1);extend();
    const dr=inner.length/tau-r,slant=2*area/(inner.length+outer.length);
    const height=Math.sqrt(Math.max(.04*slant*slant,slant*slant-dr*dr));
    for(let i=0;i<count;i++){
      const scale=(r+dr*h[i])/(Math.hypot(u[i],v[i])||1);
      x.push(u[i]*scale,h[i]*height,v[i]*scale);
    }
  }else{
    const height=Math.sqrt(Math.max(.09*r*r,area/Math.PI-r*r));
    const radius=(r*r+height*height)/(2*height),arc=2*Math.atan2(height,r);
    // Equalize the cumulative paper area inside each parameter radius.
    // A harmonic disk alone can squeeze an entire tapered end into a tiny
    // neighbourhood of its pole. Integrate linear isocontours on each face.
    const radii=Float64Array.from(u,(a,i)=>Math.min(1,Math.hypot(a,v[i])));
    const faces=[];
    for(const {paper,particles,triangles:t} of panels){
      for(let k=0;k<t.length;k+=3){
        const p=paper[t[k]],q=paper[t[k+1]],r=paper[t[k+2]];
        const [a,b,c]=[0,1,2].map(j=>radii[particles[t[k+j]]]).sort((x,y)=>x-y);
        const weight=Math.abs((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x))/2;
        faces.push({a,b,c,weight});
      }
    }
    for(let i=0;i<count;i++){
      const rho=radii[i];
      let inside=0;
      for(const {a,b,c,weight} of faces){
        if(rho>=c)inside+=weight;
        else if(rho<=a)continue;
        else if(rho<b)inside+=weight*(rho-a)**2/((b-a)*(c-a));
        else inside+=weight*(1-(c-rho)**2/((c-a)*(c-b)));
      }
      const angle=Math.acos(1-Math.min(1,inside/area)*(1-Math.cos(arc)));
      const scale=radius*Math.sin(angle)/(rho||1);
      x.push(u[i]*scale,radius*(Math.cos(angle)-Math.cos(arc)),v[i]*scale);
    }
  }
  return x;
}

function centered(x:Float64Array){
  const center=new Vector3();
  for(let i=0;i<x.length;i+=3)center.add(new Vector3().fromArray(x,i));
  center.multiplyScalar(3/x.length);
  return Float32Array.from(x,(v,i)=>v-center.getComponent(i%3));
}

// Check the actual display vertices. A tiny wrinkle or a single bent tip
// cannot substantiate a three-dimensional assembly. An opening also needs
// positive projected area, otherwise its two unsewn banks could coincide.
function hasDepth(pose:Float32Array,{panels,rims,count}:Domain,swatch:Swatch){
  const points=Array.from({length:count},(_,i)=>new Vector3().fromArray(pose,3*i));
  const far=(p:Vector3)=>points.reduce((a,b)=>a.distanceToSquared(p)>b.distanceToSquared(p)?a:b);
  const origin=far(points[0]),axis=far(origin).clone().sub(origin);
  const span=axis.length();
  axis.normalize();
  const cross=(p:Vector3)=>p.clone().sub(origin).cross(axis);
  const normal=points.map(cross).reduce((a,b)=>a.lengthSq()>b.lengthSq()?a:b).normalize();
  const average=points.reduce((sum,p)=>sum+Math.abs(normal.dot(p)-normal.dot(origin)),0)/count;
  if(!(average>Math.max(swatch.thicknessMm,.012*span)))return false;
  for(const {ids,length} of rims){
    const area=new Vector3();
    for(const [i,id] of ids.entries())area.add(points[id].clone().cross(points[ids[(i+1)%ids.length]]));
    if(!(area.length()>length*length*.009))return false;
  }
  for(const {paper,triangles:t,particles} of panels)for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2],p=paper[a],q=paper[b],r=paper[c];
    const flat=Math.abs((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x));
    const v=points[particles[a]],u=points[particles[b]],w=points[particles[c]];
    const bent=u.clone().sub(v).cross(w.clone().sub(v)).length();
    if(!(bent>.2*flat&&bent<1.8*flat))return false;
  }
  return true;
}

function settle(pattern:Pattern,domain:Domain,swatch:Swatch,tolerance:number,initial:number[],oriented:boolean,facesOppose:boolean){
  const {panels}=domain;
  if(!initial.every(Number.isFinite))return 'Could not estimate an initial fold for this network.';
  const faces=panels.flatMap(p=>p.triangles.map(i=>p.particles[i]*3));
  const rails=panels.flatMap(p=>(p.zippers??[]).map(z=>({...z,ids:z.stations.map(i=>p.particles[i])})));
  if(rails.some(r=>new Set(r.ids).size!==r.ids.length))return 'The zipper stops coincide.';
  let sewn=relaxCloth(initial,panels,swatch,{fixed:new Set(),ticks:38,rails});
  // Restart at zero velocity if contact correction left residual stress.
  // This also prevents momentum from the seed distorting the supported pose.
  if(sewn.metrics.intersections||sewn.metrics.rmsStrain>.03||sewn.metrics.maxStrain>.25)
    sewn=relaxCloth([...sewn.position],panels,swatch,{fixed:new Set(),ticks:30,rails});
  const rest=centered(sewn.position);
  // Paper Y grows downwards on paired cuts. Hold the upper opening
  // during gravity relaxation even if a lower hem has a longer perimeter.
  const level=({ids}:Rim)=>ids.reduce((s,i)=>s+rest[3*i+1],0)/ids.length;
  const rim=oriented?domain.rims.reduce((a,b)=>level(a)>level(b)?a:b):domain.rims[domain.rims.length===2?1:0];
  const support=new Set(rim.ids);
  // A free hem may sit below all the stitch supports, or run from
  // collar down both sides of an unbuttoned front. Pinning that entire
  // loop suspends the cloth upside down. Hold its highest stations
  // instead, using the shared upper seam when the rim is at the foot.
  let upperSupport=false;
  if(facesOppose){
    const ys=Array.from({length:domain.count},(_,i)=>rest[3*i+1]);
    const top=Math.max(...ys),limit=top-.06*(top-Math.min(...ys));
    const high=new Set(domain.rims.flatMap(r=>r.ids).filter(i=>ys[i]>=limit));
    // With several loose fronts, support the span between the open
    // edges too. Otherwise gravity pulls the upper junctions down into
    // the free apertures, even on an unstretched registration.
    if(high.size<3||panels.length>2){
      const seen=new Set<number>();
      for(const p of panels)for(const i of p.particles){
        if(seen.has(i)&&ys[i]>=limit)high.add(i);
        seen.add(i);
      }
    }
    if(high.size>2){
      upperSupport=true;
      support.clear();
      for(const i of high)support.add(i);
    }
  }
  const exposed=pattern.draftSpec?.componentDesign?.finishes;
  const topRim=!!exposed?.length&&exposed.every(f=>f.edge.edge==='top'&&!f.edge.through);
  if(!oriented&&domain.rims.length===1&&(topRim||pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize)?.finishes
    .some(f=>f.kind==='opening'))){
    for(let i=0;i<rest.length;i+=3){rest[i+1]*=-1;rest[i+2]*=-1;}
  }
  const relaxed=relaxCloth([...rest],panels,swatch,{fixed:support,ticks:16,rails,refine:facesOppose});
  const draped=Float32Array.from(relaxed.position);
  for(const [pose,m] of [[rest,sewn.metrics],[draped,relaxed.metrics]] as const){
    if(!pose.every(Number.isFinite)||m.pressure)return 'The open fabric did not settle to a stable pose.';
    if(m.intersections||surfaceContact(pose,faces).intersections())return 'The fabric still intersects itself after sewing.';
    if(!(m.rmsStrain<.06&&m.maxStrain<.5))return 'The joined panels would have to stretch too far to hold this pose.';
    for(const {ids,mm} of rails){
      let run=0;
      for(let i=1;i<ids.length;i++){
        const a=3*ids[i-1],b=3*ids[i];
        run+=Math.hypot(pose[b]-pose[a],pose[b+1]-pose[a+1],pose[b+2]-pose[a+2]);
      }
      if(Math.abs(run-mm)>1.5)return 'The closed zipper would distort the edge in this pose.';
    }
    if(!hasDepth(pose,domain,swatch))return 'A panel or opening collapsed while fitting these seams.';
  }
  return {panels,rest,draped,tolerance,metrics:{...relaxed.metrics,seamGapMm:0,rims:domain.rims.length,...(upperSupport&&{upperSupport})}};
}
// Support the top edge of the registered cut on a shallow curved rail.
// The initial cylindrical placement is an isometry. All other particles
// move under gravity. The laminate uses the same orientation as the cut.
function hang(domain:Domain,swatch:Swatch,tolerance:number){
  const net=develop(domain);
  if(!net||net.shift||domain.rims.length!==1)return;
  return hangRegistered(net.plane,domain.panels,domain.rims[0].ids,swatch,tolerance);
}

export function hangRegistered(plane:{x:number;y:number}[],panels:SewnPanel[],rim:number[],swatch:Swatch,tolerance:number){

  const xs=plane.map(q=>q.x),ys=plane.map(q=>q.y);
  const width=Math.max(...xs)-Math.min(...xs),height=Math.max(...ys)-Math.min(...ys);
  if(!(width>1&&height>1))return;
  const mid=Math.min(...xs)+width/2,level=Math.min(...ys)+height/2;
  const rest=Float32Array.from(plane.flatMap(q=>[q.x-mid,level-q.y,0]));
  const faces=panels.flatMap(p=>p.triangles.map(i=>p.particles[i]*3));
  // Positive orientation on every triangle and shared edge alignment
  // alone do not preclude overlap between non-neighbouring plies.
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i],b=faces[i+1],c=faces[i+2];
    if((rest[b]-rest[a])*(rest[c+1]-rest[a+1])-(rest[b+1]-rest[a+1])*(rest[c]-rest[a])>=-1e-6)return;
  }
  if(surfaceContact(rest,faces).intersections())return;
  const radius=width*1.6;
  const initial=plane.flatMap(q=>{
    const angle=(q.x-mid)/radius;
    return [radius*Math.sin(angle),level-q.y,radius*(Math.cos(angle)-1)];
  });
  const upper=rim.slice().sort((a,b)=>ys[a]-ys[b]);
  const fixed=new Set(upper.filter(i=>ys[i]<=ys[upper[0]]+height*.12));
  if(fixed.size<2)fixed.add(upper[1]);
  // Short rails around tight bends can remain in tension after the
  // ordinary five sweeps. Converge the same mesh under identical gravity,
  // supports and elapsed time, then re-run every collision and strain test.
  let relaxed=relaxCloth(initial,panels,swatch,{fixed,ticks:24});
  if(relaxed.metrics.rmsStrain>.04||relaxed.metrics.maxStrain>.25)
    relaxed=relaxCloth(initial,panels,swatch,{fixed,ticks:24,refine:true});
  const draped=Float32Array.from(relaxed.position),m=relaxed.metrics;
  if(!draped.every(Number.isFinite)||m.pressure||m.intersections||m.rmsStrain>.04||m.maxStrain>.25||
     surfaceContact(draped,faces).intersections())return;
  return {panels,rest,draped,tolerance,metrics:{...m,seamGapMm:0,rims:1,supportedSheet:true}};
}
export function placeOpen(pattern:Pattern,swatch:Swatch){
  const zips=new Map<string,number>();
  if(!openCandidate(pattern)||!pattern.validation.passed||!registeredCutsMatch(pattern,false,zips))return;
  // Tight radii can leave too few movable stations between exact notch
  // constraints. Retry at half the chord error, with unchanged fit limits.
  let failure:string|undefined;
  for(const pass of ['open','fine'] as const){
    const registered=registerCuts(pattern,pass,undefined,zips);
    if(!registered)break;
    const domain=topology(registered);
    if(!domain)break;
    if(domain.planar){
      if(!boundSheet(pattern))return;
      const sheet=hang(domain,swatch,registered.tolerance);
      if(sheet)return sheet;
      continue;
    }
    // A measured period is an exact isometry. Prefer it to the looser
    // planar pairing, especially with several backing layers on a tube.
    const revolved=(network:Domain)=>revolvedSeed(pattern,network);
    const methods=pattern.draftSpec!.componentDesign!.panels.some(p=>p.form.kind==='frustum')?[revolved]
      :[...(revolvedCandidate(pattern)?[revolved]:[]),periodicSeed,sweptSeed,splitSeed,pairedSeed,rolledSeed,seed];
    for(const method of methods){
      const initial=method(domain);
      if(!initial)continue;
      const opposing=method===splitSeed||method===pairedSeed||method===rolledSeed;
      const oriented=method===sweptSeed||opposing||method===revolved;
      const result=settle(pattern,domain,swatch,registered.tolerance,initial,oriented,opposing);
      if(typeof result!=='string')return result;
      failure=result;
    }
    if(domain.count>1800)break;
  }
  const issue=cornerDiagnostic(pattern.draftSpec!.componentDesign!);
  if(issue||failure)throw Error(issue??failure);
}
export type OpenPlacement=NonNullable<ReturnType<typeof placeOpen>>;
