import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import {isRelaxedPose, type GarmentPoseInput} from './garmentPose';

const vec = (x=0, y=0, z=0) => new THREE.Vector3(x,y,z);
function shellMesh(points: THREE.Vector3[], faces: number[], uv: number[], edge: THREE.Vector3[], explode: THREE.Vector3) {
  const geometry=new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(faces);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return {geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(edge),
    instances:[{position:vec(),rotation:new THREE.Euler(),explode}],scale:vec(1,1,1)};
}

// Estimate available loft from the *local* distance to a sewn boundary. A narrow
// spire or a finger can only inflate a little. Its root can use the full panel.
// Both skins remain pinned to the same edge samples. This estimates appearance,
// not fabric strain or the finished thickness of a particular stuffing.
function profileSurface(pattern:UniversalPatternBundle, unit:number) {
  const spec=pattern.draftSpec, design=spec?.componentDesign;
  if (!design?.freeform) return;
  const face=pattern.pieces.find(p=>p.pieceKey==='face');
  if(!face || face.verticesMm.length<3)return;
  const wall=design.panels.find(p=>p.form.kind==='band')?.form;
  const side=wall?.kind==='band'?wall.depth:0;
  const radius=Math.min(face.widthMm,face.heightMm)*.36;
  const loft=design.fill ? Math.min(radius*.62,side?side*.12:radius*.58) : 0;
  const {widthMm,heightMm}=face;
  const segments=face.verticesMm.map(({x,y},i,ring)=>{
    const next=ring[(i+1)%ring.length], dx=next.x-x,dy=next.y-y;
    return {x,y,dx,dy,l2:dx*dx+dy*dy||1};
  });
  function raised(x:number,y:number) {
    if(!loft)return 0;
    let closest=Infinity;
    for(const seg of segments){
      const a=x-seg.x,b=y-seg.y,t=Math.min(1,Math.max(0,(a*seg.dx+b*seg.dy)/seg.l2));
      closest=Math.min(closest,(a-t*seg.dx)**2+(b-t*seg.dy)**2);
    }
    const fraction=Math.min(1,Math.sqrt(closest)/radius);
    return loft*Math.sqrt(fraction*(2-fraction));
  }
  function point(x:number,y:number,rear=false) {
    const px=rear?widthMm-x:x;
    return vec(px-widthMm/2,heightMm/2-y,(rear?-1:1)*(side/2+raised(px,y))).multiplyScalar(unit);
  }
  return {face,side,loft,point};
}

export function contourAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  const shape=profileSurface(pattern,unit);
  if(!shape)return;
  const {face,side,point,loft}=shape;
  const heightForFan=unit*Math.max(face.widthMm,face.heightMm);
  const points:THREE.Vector3[]=[],faces:number[]=[],uv:number[]=[];
  if(piece.pieceKey==='wall' && side){
    // The near rail of a perimeter band is walked in reverse order.
    const ring=[face.verticesMm[0],...face.verticesMm.slice().reverse()];
    let x=0;
    for(let i=0;i<ring.length;i++){
      const p=ring[i];
      if(i)x+=Math.hypot(p.x-ring[i-1].x,p.y-ring[i-1].y);
      const front=point(p.x,p.y);
      points.push(front,vec(front.x,front.y,-front.z));
      uv.push(x/100,0,x/100,side/100);
      if(i){const k=2*i;faces.push(k-2,k-1,k,k,k-1,k+1);}
    }
    const edge=[...points.filter((_,i)=>i%2===0),...points.filter((_,i)=>i%2===1).reverse(),points[0]];
    return shellMesh(points,faces,uv,edge,vec(0,-.3*heightForFan,0));
  }
  const rear=piece.pieceKey==='base';
  if(!rear && piece.pieceKey!==face.pieceKey)return;
  const ring=piece.verticesMm.map(p=>new THREE.Vector2(p.x,p.y));
  const triangles=THREE.ShapeUtils.triangulateShape(ring.slice(),[]);
  if(!triangles.length)return;
  // Slice at every boundary event, including re-entrant corners. A fan of
  // triangles between widely separated rim points makes long flat facets
  // across the centre. These rows sample the actual loft through the interior.
  const ids=new Map<string,number>();
  function vertex(x:number,y:number) {
    const key=Math.round(x*1e5)+'/'+Math.round(y*1e5);
    let id=ids.get(key);
    if(id===undefined){
      id=points.length; ids.set(key,id);
      points.push(point(x,y,rear));uv.push(x/100,y/100);
    }
    return id;
  }
  if(!loft) {
    for(const p of ring)vertex(p.x,p.y);
    // The editor uses y down, the scene y up.
    for(const [a,b,c] of triangles)faces.push(c,b,a);
  } else {
    const {widthMm:width,heightMm:height}=piece;
    const cols=Math.max(16,Math.min(60,Math.round(18000/ring.length)));
    const stations=new Map<number,number[]>();
    for(let i=0;i<58;i++) stations.set(height*i/58,[]);
    const edges=ring.map((a,i)=>{
      const next=ring[(i+1)%ring.length];
      const station=stations.get(a.y)??[];
      station.push(a.x);
      stations.set(a.y,station);
      return {low:Math.min(a.y,next.y),high:Math.max(a.y,next.y),
        sample:(y:number)=>a.x+(next.x-a.x)*((y-a.y)/(next.y-a.y))};
    });
    const levels=[...stations.keys()].sort((a,b)=>a-b);
    function row(y:number,x0:number,x1:number) {
      // Preserve horizontal ledges and share vertices on both sides of them.
      const xs=[x0,...stations.get(y)!.filter(x=>x>x0&&x<x1),x1];
      for(let i=Math.max(1,Math.ceil(x0/width*cols));i<x1/width*cols;i++)
        xs.push(i*width/cols);
      return [...new Set(xs.sort((a,b)=>a-b).map(x=>vertex(x,y)))];
    }
    for(let i=1;i<levels.length;i++) {
      const y0=levels[i-1],y1=levels[i],y=(y0+y1)*.5;
      if(y1-y0<1e-6)continue;
      const active=edges.filter(e=>y>e.low&&y<e.high).sort((a,b)=>a.sample(y)-b.sample(y));
      for(let j=1;j<active.length;j+=2) {
        const a=active[j-1],b=active[j];
        const top=row(y0,a.sample(y0),b.sample(y0));
        const bottom=row(y1,a.sample(y1),b.sample(y1));
        let u=0,v=0;
        while(u+1<top.length||v+1<bottom.length){
          const nextTop=top[u+1],nextBottom=bottom[v+1];
          if(nextBottom===undefined || (nextTop!==undefined &&
            Math.abs(uv[nextTop*2]-uv[bottom[v]*2])<Math.abs(uv[nextBottom*2]-uv[top[u]*2]))){
            faces.push(top[u],bottom[v],top[++u]);
          } else {
            faces.push(top[u],bottom[v],bottom[++v]);
          }
        }
      }
    }
  }
  const edge=ring.map(p=>point(p.x,p.y,rear));
  edge.push(edge[0]);
  return shellMesh(points,faces,uv,edge,vec(rear?-.86:.86,.08,rear?-.37:.37).multiplyScalar(heightForFan));
}

// Sample long embroidery runs between their marked endpoints so the thread
// follows the padded surface rather than disappearing into the filling.
export function contourThreads(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  if(piece.pieceKey!=='face')return [];
  const shape=profileSurface(pattern,unit);
  const design=pattern.draftSpec?.componentDesign;
  if(!shape || !design?.ornaments?.length)return [];
  const color = new THREE.Color(pattern.primaryColor);
  const thread = color.r*.21+color.g*.72+color.b*.07<.22?'#f8dbb6':'#492e37';
  return design.ornaments.map(({path})=>{
    const vertices:THREE.Vector3[]=[];
    for(let i=0;i<path.length;i++){
      const p=path[i],a=i?path[i-1]:p,n=Math.min(70,Math.max(1,Math.ceil(Math.hypot(p.x-a.x,p.y-a.y)/4)));
      for(let j=1;j<=n;j++){
        const t=j/n,v=shape.point(a.x+(p.x-a.x)*t,a.y+(p.y-a.y)*t);
        v.z+=unit*1.1;
        vertices.push(v);
      }
    }
    const line=new THREE.BufferGeometry().setFromPoints(vertices);
    line.userData.threadColor=thread;
    return line;
  });
}

/** Close the intake of a shaped quarter-panel dart before forming each
 * horizontal section. Two mirrored quarters meet at the front and two at
 * the back, with the radius determined by the actual sewn row width. */
export function fittedAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number,pose:GarmentPoseInput){
  const design=pattern.draftSpec?.componentDesign;
  if(!design?.fit || design.panels.length!==2 || piece.cutQty!==2)return;
  const form=design.panels.find(panel=>panel.id===piece.pieceKey)?.form;
  const dart=piece.darts[0];
  if(form?.kind!=='fitted-panel'||!dart)return;
  const back=piece.pieceKey==='back', sign=back?-1:1;
  const rows=40,cols=28,stride=cols+1;
  const points:THREE.Vector3[]=[],uv:number[]=[],faces:number[]=[];
  for(let i=0;i<=rows;i++){
    const y=form.length*i/rows;
    const side=piece.verticesMm.findIndex((p,j,a)=>j>0 && p.y>=y && a[j-1].y<=y && p.y>a[j-1].y);
    if(side<1)return;
    const a=piece.verticesMm[side-1],b=piece.verticesMm[side];
    const width=a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);
    const intake=form.dartIntake*Math.max(0,1-y/form.dartDepth);
    const left=dart.tip.x-intake/2;
    for(let j=0;j<=cols;j++){
      const x=j*width/cols,closed=x-Math.min(Math.max(0,x-left),intake);
      const theta=closed/(width-intake)*Math.PI/2;
      const fold=isRelaxedPose(pose)?Math.sin(theta*8)*Math.pow(i/rows,2)*.025:0;
      const r=(width-intake)/(Math.PI/2)*(1+fold);
      points.push(vec(r*Math.sin(theta),form.length-y,sign*r*Math.cos(theta)).multiplyScalar(unit));
      uv.push(x/100,y/100);
      if(i&&j){const k=i*stride+j;faces.push(k-stride-1,k-1,k,k-stride-1,k,k-stride);}
    }
  }
  if(back)faces.reverse();
  const edge=points.slice(0,stride);
  for(let i=1;i<=rows;i++)edge.push(points[i*stride+cols]);
  for(let i=cols-1;i>=0;i--)edge.push(points[rows*stride+i]);
  for(let i=rows-1;i>=0;i--)edge.push(points[i*stride]);
  const view=shellMesh(points,faces,uv,edge,vec(.25,0,sign*.22));
  return {...view,instances:[...view.instances,{...view.instances[0],mirrorX:true,explode:vec(-.25,0,sign*.22)}]};
}
