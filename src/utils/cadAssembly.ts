import * as THREE from 'three';
import {cadPoint} from '../local/developable/cadFrame';
import type {CadRegistration} from '../local/developable/cadSchema';
import {distance,pt,type Point} from '../local/developable/geometry';
import type {PatternPiece,UniversalPatternBundle} from '../types/pattern';
import type {FabricPose} from './sewnForms';

type Face=CadRegistration['faces'][number];

function profileDistance(p:Point,border:Point[]) {
  let closest=Infinity;
  for(const [i,a] of border.entries()){
    const b=border[(i+1)%border.length], x=b.x-a.x,y=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1)));
    closest=Math.min(closest,Math.hypot(p.x-a.x-t*x,p.y-a.y-t*y));
  }
  return closest;
}

function poseFace(face:Face,piece:PatternPiece,p:Point) {
  const height=Math.abs(face.padding??0);
  const displacement=height ? face.padding!*Math.sin(Math.PI/2*Math.min(1,profileDistance(p,piece.verticesMm)/(height*2))) : 0;
  return cadPoint(face.frame,face.reflected?pt(piece.widthMm-p.x,p.y):p,face.level+displacement);
}

export function cadColor(pattern:UniversalPatternBundle,piece:PatternPiece) {
  const cad=pattern.draftSpec?.componentDesign?.cad;
  return cad?.faces.find(face=>face.piece===piece.pieceKey)?.color??
    cad?.walls.find(wall=>wall.piece===piece.pieceKey)?.color;
}

/** Tessellate canonical stitched outlines. The extrusion rails reuse the
 * exact same boundary samples as the CAD cut. Fabric padding is schematic. */
export function cadAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  const cad=pattern.draftSpec?.componentDesign?.cad;
  if(!cad)return;
  const face=cad.faces.find(face=>face.piece===piece.pieceKey);
  const wall=cad.walls.find(wall=>wall.piece===piece.pieceKey);
  if(!face&&!wall)return;
  const geometry=new THREE.BufferGeometry();
  const vertices:number[]=[],indices:number[]=[],uv:number[]=[];
  let rails:THREE.Vector3[]=[];
  const vector=(point:[number,number,number])=>new THREE.Vector3(...point).multiplyScalar(unit);
  const add=(point:[number,number,number],x:number,y:number)=>{
    const index=vertices.length/3;
    vertices.push(...point.map(mm=>mm*unit));
    uv.push(x/100,y/100);
    return index;
  };

  if(face){
    const overlay=cad.onlays.find(item=>item.piece===piece.pieceKey);
    const host=overlay&&cad.faces.find(item=>item.piece===overlay.host);
    const hostPiece=overlay&&pattern.pieces.find(item=>item.pieceKey===overlay.host);
    const onHost=host&&hostPiece&&overlay ? host : undefined;
    const point=(p:Point)=>{
      if(!onHost || !hostPiece || !overlay)return poseFace(face,piece,p);
      const location=pt(overlay.offset[0]+p.x,overlay.offset[1]+p.y);
      return poseFace({...onHost,level:onHost.level+(onHost.reflected?-.2:.2)},hostPiece,location);
    };
    const border=piece.verticesMm;
    rails=[...border,border[0]].map(p=>vector(point(p)));
    const faces=THREE.ShapeUtils.triangulateShape(border.map(p=>new THREE.Vector2(p.x,p.y)),[]);
    // Refine the cloth surface at a bounded density. Reuse the vertices on
    // each shared diagonal so the renderer averages the normals across it.
    const desired=Math.min(12,Math.ceil(Math.max(piece.widthMm,piece.heightMm)/28));
    const budget=Math.floor(Math.sqrt(12_000/Math.max(1,faces.length)));
    const division=(face.padding || onHost?.padding)?Math.max(1,Math.min(budget,desired)):1;
    const indexed=new Map<string,number>();
    const vertex=(p:Point)=>{
      const key=Math.round(p.x*1e6)+','+Math.round(p.y*1e6);
      const existing=indexed.get(key);
      if(existing!==undefined)return existing;
      const index=add(point(p),p.x,p.y);
      indexed.set(key,index);
      return index;
    };
    for(const [i,j,k] of faces) {
      const a=border[i],b=border[j],c=border[k];
      const local:number[]=[];
      for(let v=0;v<=division;v++){
        for(let u=0;u<=division-v;u++){
          const weight=u/division,down=v/division;
          local.push(vertex(pt(a.x+(b.x-a.x)*weight+(c.x-a.x)*down,a.y+(b.y-a.y)*weight+(c.y-a.y)*down)));
        }
      }
      let row=0;
      for(let v=0;v<division;v++){
        for(let u=0;u<division-v;u++){
          const current=row+u,next=current+division-v+1;
          indices.push(local[current],local[current+1],local[next]);
          if(u+v<division-1)indices.push(local[current+1],local[next+1],local[next]);
        }
        row+=division-v+1;
      }
    }
  } else if(wall){
    const profile=pattern.pieces.find(p=>p.pieceKey===wall.profile);
    if(!profile)return;
    const contour=profile.verticesMm;
    const near=[...contour,contour[0]].map(p=>cadPoint(wall.frame,p,wall.depth));
    const far=[...contour,contour[0]].map(p=>cadPoint(wall.frame,p,0));
    rails=[...near,...far.slice().reverse(),near[0]].map(vector);
    let station=0;
    for(let i=0;i<near.length;i++){
      if(i)station+=distance(contour[i-1],contour[i%contour.length]);
      add(near[i],station,0);
      add(far[i],station,wall.depth);
      if(i){const k=2*(i-1);indices.push(k,k+1,k+2,k+1,k+3,k+2);}
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const instances:FabricPose[]=[{position:new THREE.Vector3(),rotation:new THREE.Euler(),
    explode:(face?vector(cadPoint({...face.frame,at:[0,0,0]},pt(0,0),face.reflected?-1:1)):new THREE.Vector3(0,0,-1)).normalize().multiplyScalar(.22)}];
  return {geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(rails),
    instances,scale:new THREE.Vector3(1,1,1)};
}
