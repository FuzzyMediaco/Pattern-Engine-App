import * as THREE from 'three';
import type {PatternPiece, UniversalPatternBundle, Point2D, ConstructionJoin} from '../types/pattern';
import {traceRef} from '../local/graphBuilder';

const v3=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=THREE.MathUtils.clamp;
type Cut = { piece:PatternPiece; copy:number; width:number; height:number; cx:number; cy:number; x:number; y:number };
const cutPoints=(piece:PatternPiece)=>piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : piece.verticesMm;
const bounds=(points:Point2D[])=>new THREE.Box2().setFromPoints(points.map(p=>new THREE.Vector2(p.x,p.y)));

/** A tabletop in physical units. Every copy gets its own slot, including pairs
 * from a single paper template. This arrangement is for inspection, never for
 * estimating yardage. Keep the proportions of the whole group as it unfolds. */
export function layoutCuts(pieces:PatternPiece[], aspect:number) {
  const cuts=pieces.flatMap(piece=>{
    const {min,max}=bounds(cutPoints(piece));
    const width=max.x-min.x,height=max.y-min.y;
    if(!(width>0&&height>0))throw Error('Missing cut outline for '+piece.name);
    return Array.from({length:piece.cutQty},(_,copy):Cut=>({
      piece, copy, width, height, cx:(max.x+min.x)/2,cy:(max.y+min.y)/2, x:0,y:0,
    }));
  }).sort((a,b)=>b.height-a.height || b.width-a.width);
  const gap=Math.max(6,...cuts.map(c=>Math.min(c.width,c.height)*.085));
  const minWidth=Math.max(...cuts.map(c=>c.width));
  const total=cuts.reduce((sum,c)=>sum+(c.width+gap)*(c.height+gap),0);
  const ideal=Math.max(minWidth,Math.sqrt(total*aspect));
  function arrange(limit:number){
    let h=0,w=0;
    const rows:{w:number;h:number;cells:Cut[]}[]=[];
    for(const c of cuts){
      let row=rows.at(-1);
      if(!row||row.w+gap+c.width>limit+.0001){
        row={w:0,h:c.height,cells:[]};rows.push(row);
        h+=c.height+(rows.length===1?0:gap);
      }
      row.cells.push({...c,x:row.w+c.width/2+(row.w?gap:0),y:h-row.h/2});
      row.w+=c.width+(row.w?gap:0);
      w=Math.max(w,row.w);
    }
    return {width:w,height:h,fit:Math.max(h,w/aspect),
      cuts:rows.flatMap(row=>row.cells.map(c=>({...c,x:c.x-row.w/2,y:h/2-c.y})))};
  }
  let best=arrange(minWidth);
  for(let i=0;i<=20;i++){
    const candidate=arrange(ideal*(.72+i*.04));
    if(candidate.fit<best.fit)best=candidate;
  }
  return best;
}

export function joinsFor(pattern:UniversalPatternBundle, key:string|null) {
  const graph=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  return graph?.joins.filter(j=>(j.a.piece===key || j.b.piece===key) && j.a!==j.b && j.overlay!=='both')??[];
}

// Developed meshes retain flat coordinates on their textile UVs, at 100 mm
// per repeat. Older schematic models have only normalized texture coordinates.
// Move those through the actual row width as they approach the printed cuts.
export function unfoldTargets(geometry:THREE.BufferGeometry,piece:PatternPiece,unit:number) {
  const pos=geometry.getAttribute('position'), uv=geometry.getAttribute('uv');
  const measured=geometry.getAttribute('stitchMm');
  const extent=new THREE.Box2();
  const source:Array<THREE.Vector2>=[];
  for(let i=0;i<pos.count;i++) {
    const p=uv?new THREE.Vector2(uv.getX(i)*100,uv.getY(i)*100):new THREE.Vector2(pos.getX(i),pos.getY(i));
    source.push(p);extent.expandByPoint(p);
  }
  const size=extent.getSize(new THREE.Vector2());
  const stitch=bounds(piece.verticesMm),cutCenter=bounds(cutPoints(piece)).getCenter(new THREE.Vector2());
  const width=stitch.max.x-stitch.min.x,height=stitch.max.y-stitch.min.y;
  const metric=uv&&Math.abs(size.x-width)<1&&Math.abs(size.y-height)<1;
  const rows=new Map<number,[number,number]>();
  const output=new THREE.Float32BufferAttribute(new Float32Array(pos.count*3),3);
  const normals=new THREE.Float32BufferAttribute(new Float32Array(pos.count*3),3);
  const ring=piece.verticesMm;
  for(let i=0;i<source.length;i++){
    const p=source[i],u=(p.x-extent.min.x)/(size.x||1),v=(p.y-extent.min.y)/(size.y||1);
    let x=stitch.min.x+u*width,y=stitch.min.y+v*height;
    if(measured){
      x=measured.getX(i);
      y=measured.getY(i);
    } else if(!metric){
      y=stitch.min.y+clamp(1-v,.00001,.99999)*height;
      let row=rows.get(y);
      if(!row){
        let left=Infinity,right=-Infinity;
        for(let j=0;j<ring.length;j++){
          const a=ring[j],b=ring[(j+1)%ring.length];
          if((a.y>y)===(b.y>y))continue;
          const crossing=a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);
          left=Math.min(left,crossing);right=Math.max(right,crossing);
        }
        row=left<right?[left,right]:[stitch.min.x,stitch.max.x];rows.set(y,row);
      }
      x=row[0]+(row[1]-row[0])*u;
    }
    output.setXYZ(i,(x-cutCenter.x)*unit,(cutCenter.y-y)*unit,0);
  }
  // Find the dominant winding after flattening for two-sided textile shading.
  const index=geometry.getIndex();
  let area=0;
  for(let i=0;i<(index?.count??pos.count)-2;i+=3) {
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
    area+=(output.getX(b)-output.getX(a))*(output.getY(c)-output.getY(a))-
      (output.getY(b)-output.getY(a))*(output.getX(c)-output.getX(a));
  }
  for(let i=0;i<source.length;i++)normals.setXYZ(i,0,0,area<0?-1:1);
  geometry.morphAttributes.position=[output];
  geometry.morphAttributes.normal=[normals];
  geometry.boundingBox=geometry.boundingSphere=null;
}

// Older unfinished drafts can have stale graph intervals. Do not highlight
// another segment as a substitute when the exact interval is unavailable.
export function joinPath(edge:ConstructionJoin['a'],piece:PatternPiece) {
  try {return traceRef(edge,piece);} catch {return [];}
}

export function selectionRole(piece:string,copy:number,key:string|null,join?:ConstructionJoin) {
  if(!key)return;
  if(!join)return piece===key?'primary':undefined;
  const first=join.a.piece===key?join.a:join.b;
  const second=first===join.a?join.b:join.a;
  if(piece===first.piece && copy===first.copy)return 'primary';
  if(piece===second.piece && copy===second.copy)return 'mate';
}

export function inspectJoin(pattern:UniversalPatternBundle,join:ConstructionJoin){
  const edges=[join.a,join.b].map((ref,i)=>{
    const piece=pattern.pieces.find(p=>p.pieceKey===ref.piece);
    if(!piece)return;
    const path=joinPath(ref,piece);
    if(path.length<2)return;
    const length=path.slice(1).reduce((sum,q,k)=>sum+Math.hypot(q.x-path[k].x,q.y-path[k].y),0);
    return {piece,copy:ref.copy,path,length,reversed:i===1&&join.orientation==='opposite'};
  });
  const step=pattern.techPack.assemblySteps.find(s=>s.joinIds?.includes(join.id) || s.title===join.step);
  return edges[0]&&edges[1]?{edges:[edges[0],edges[1]],step}:undefined;
}

export interface AssemblyEntry {
  mesh:THREE.Mesh;
  basePos:THREE.Vector3;
  baseScale:THREE.Vector3;
  explodeVec:THREE.Vector3;
  pieceKey:string;
}

/** Some saved assemblies assign the same translation to every left- or
 * right-hand layer. Spread coincident parts from their assembled locations
 * instead, with a smaller displacement for inner layers. Only affects the
 * inspection pose. The original coordinates and seam graph remain untouched. */
export function spreadLayers(pattern:UniversalPatternBundle,entries:AssemblyEntry[]){
  const keys=entries.map(e=>e.explodeVec.toArray().join('/'));
  if(new Set(keys).size>entries.length/2 || entries.length<6)return;
  const bounds=new THREE.Box3();
  const centers=entries.map(({mesh})=>{
    mesh.updateMatrix();
    const g=mesh.geometry;
    if(!g.boundingBox)g.computeBoundingBox();
    const box=g.boundingBox!.clone().applyMatrix4(mesh.matrix);
    bounds.union(box);
    return box.getCenter(v3());
  });
  const middle=bounds.getCenter(v3()),size=bounds.getSize(v3());
  const length=Math.max(size.x,size.y,size.z);
  if(!length)return;
  entries.forEach(({pieceKey,explodeVec},i)=>{
    const piece=pattern.pieces.find(p=>p.pieceKey===pieceKey);
    const d=centers[i].sub(middle);
    if(d.lengthSq()<1e-10)return;
    const inner=piece?.fabricZone==='Lining';
    d.x/=size.x||1;
    d.y/=size.y||1;
    d.z/=size.z||1;
    if(Math.abs(d.z)>.15)d.y+=inner?-.17:.13;
    explodeVec.copy(d).multiplyScalar(length*(inner ? .58 : 1.1));
  });
}

/** Drive the same three-dimensional fabric instances from a sewn pose into a
 * fan, then flatten to their textile coordinates. Draw measured allowances and
 * both registered edges of a chosen join at the flat end of travel. */
export function createUnfolder(pattern:UniversalPatternBundle,group:THREE.Group,entries:AssemblyEntry[],unit:number,aspect:number) {
  const origin=v3();
  const box=new THREE.Box3().setFromObject(group);
  group.worldToLocal(box.getCenter(origin));
  const tools=new THREE.Group();
  group.add(tools);
  const paper=new THREE.MeshBasicMaterial({color:'#f4ede3',side:THREE.DoubleSide});
  const stroke=new THREE.LineBasicMaterial({color:'#553344'});
  const stitch=new THREE.LineDashedMaterial({color:'#5b394e',dashSize:6*unit,gapSize:4*unit});
  const primary=new THREE.MeshBasicMaterial({color:'#eeb996',side:THREE.DoubleSide});
  const mate=new THREE.MeshBasicMaterial({color:'#a8d9d3',side:THREE.DoubleSide});
  const accent=new THREE.MeshBasicMaterial({color:'#ba244d',side:THREE.DoubleSide});
  const materials=[paper,stroke,stitch,primary,mate,accent];
  const resources:THREE.BufferGeometry[]=[];
  let layout=layoutCuts(pattern.pieces,aspect);
  const heading=new THREE.Quaternion();
  const scale=v3();
  const tracks=layout.cuts.map(cut=>{
    const {piece,copy,cx,cy}=cut;
    const candidates=entries.filter(e=>e.pieceKey===piece.pieceKey);
    // A folded pattern can have two mirrored half-meshes, both corresponding
    // to the same physical cut. Collapse them onto one inspection outline.
    const parts=candidates.filter((_,i)=>i%piece.cutQty===copy);
    const mirror=piece.mirror && copy%2 ? -1:1;
    const flatScale=v3(mirror,1,1);
    const root=new THREE.Group();
    root.scale.copy(flatScale);
    const project=({x,y}:Point2D)=>v3((x-cx)*unit,(cy-y)*unit,0);
    const outline=cutPoints(piece).map(project);
    const shape=new THREE.ShapeGeometry(new THREE.Shape(outline.map(p=>new THREE.Vector2(p.x,p.y))));
    resources.push(shape);
    const panel=new THREE.Mesh(shape,paper);
    root.add(panel);
    const rail=(path:THREE.Vector3[],mat:THREE.LineBasicMaterial)=>{
      const geometry=new THREE.BufferGeometry().setFromPoints([...path,path[0]]);
      resources.push(geometry);
      const line=new THREE.Line(geometry,mat);line.computeLineDistances();
      line.position.z=.2*unit;
      root.add(line);
    };
    rail(outline,stroke);
    rail(piece.verticesMm.map(project),stitch);
    const markers=(piece.constructionMarks??[]).filter(m=>m.copy===undefined||m.copy===copy)
      .flatMap(m=>m.points.slice(1).flatMap((p,i)=>[project(m.points[i]),project(p)]));
    for(const dart of piece.darts){
      markers.push(project(dart.leg1),project(dart.tip),project(dart.leg2),project(dart.tip));
    }
    if(markers.length){
      const marks=new THREE.BufferGeometry().setFromPoints(markers);
      resources.push(marks);
      const lines=new THREE.LineSegments(marks,stroke);lines.position.z=.25*unit;root.add(lines);
    }
    tools.add(root);
    const moving=parts.map(entry=>{
      const {mesh}=entry;
      if(!mesh.geometry.morphAttributes.position)unfoldTargets(mesh.geometry,piece,unit);
      mesh.updateMorphTargets();
      return {entry,baseRotation:mesh.quaternion.clone()};
    });
    return {moving,root,panel,flatScale,project,cut};
  });
  const selected=new THREE.Group();
  tools.add(selected);
  let lastJoin:ConstructionJoin|undefined;
  let lastKey:string|null=null;
  let previousProgress=-1;
  function select(key:string|null,join?:ConstructionJoin){
    if(lastKey===key&&lastJoin===join)return;
    lastKey=key;lastJoin=join;
    selected.children.forEach(child=>(child as THREE.Mesh).geometry.dispose());
    selected.clear();
    for(const track of tracks){
      const {piece,copy}=track.cut;
      const ref=[join?.a,join?.b].filter(a=>a?.piece===piece.pieceKey&&a.copy===copy);
      const role=selectionRole(piece.pieceKey,copy,key,join);
      track.panel.material=role==='primary'?primary:role==='mate'?mate:paper;
      for(const edge of ref){
        if(!edge)continue;
        const path=joinPath(edge,piece).map(track.project);
        if(path.length<2) continue;
        const radius=unit*Math.min(7,Math.max(1,layout.height*.0026));
        const positions:number[]=[];
        for(let i=1;i<path.length;i++){
          const a=path[i-1],b=path[i],side=v3(a.y-b.y,b.x-a.x).normalize().multiplyScalar(radius);
          for(const [p,s] of [[a,1],[b,1],[a,-1],[b,1],[b,-1],[a,-1]] as const)
            positions.push(p.x+side.x*s,p.y+side.y*s,.35*unit);
        }
        const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
        const highlight=new THREE.Mesh(g,accent);
        highlight.position.copy(track.root.position);
        highlight.scale.copy(track.flatScale);
        selected.add(highlight);
      }
    }
  }
  function resize(nextAspect:number){
    layout=layoutCuts(pattern.pieces,nextAspect);
    previousProgress=-1;
    lastJoin=undefined;
  }
  function update(t:number,key:string|null,join?:ConstructionJoin){
    const wasFlat=tools.visible;
    tools.visible=t>=.985;
    const unfold=THREE.MathUtils.smootherstep(t,.32,.99);
    const fan=THREE.MathUtils.smootherstep(t,0,.44)*(1-unfold);
    if(previousProgress!==t){
      tracks.forEach((track,i)=>{
        const {moving,root,flatScale}=track;
        const slot=layout.cuts[i];
        root.position.set(origin.x+slot.x*unit,origin.y+slot.y*unit,origin.z);
        for(const {entry,baseRotation} of moving){
          const {mesh,basePos,baseScale,explodeVec}=entry;
          mesh.visible=!tools.visible;
          if(!mesh.visible)continue;
          mesh.position.copy(basePos).addScaledVector(explodeVec,fan*.86);
          mesh.position.lerp(root.position,unfold);
          mesh.quaternion.copy(baseRotation).slerp(heading,unfold);
          // A half-turn rather than a negative interpolated scale keeps the
          // cloth from collapsing on an axis for mirrored backs.
          scale.copy(flatScale);
          let turn=0;
          if(Math.sign(baseScale.x)!==Math.sign(scale.x)){scale.x*=-1;turn=Math.PI;}
          scale.z=Math.sign(baseScale.z);
          mesh.scale.copy(baseScale).lerp(scale,unfold);
          if(turn)mesh.rotateY(turn*unfold);
          if(mesh.morphTargetInfluences)mesh.morphTargetInfluences[0]=unfold;
          for(const child of mesh.children)if(child.userData.detail)child.visible=t<.34;
        }
      });
      previousProgress=t;
    }
    if(tools.visible)select(key,join);
    return {fan,unfold,flat:tools.visible,changed:wasFlat!==tools.visible};
  }
  function height(){return layout.fit*group.scale.x*unit;}
  function dispose(){
    resources.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
    selected.children.forEach(child=>(child as THREE.Mesh).geometry.dispose());
  }
  return {update,resize,height,dispose,pickables:tracks.map((_,i)=>{
    const mesh=tracks[i].panel;
    mesh.userData={pieceKey:tracks[i].cut.piece.pieceKey,pieceName:tracks[i].cut.piece.name,copy:tracks[i].cut.copy};
    return mesh;
  })};
}
