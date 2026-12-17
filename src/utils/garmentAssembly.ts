import * as THREE from 'three';
import { developStrip, type Row } from '../local/developable/panelStrip';
import type { Design } from '../local/developable/design';
import type { UniversalPatternBundle, PatternPiece } from '../types/pattern';
import {blousonBody,relaxedCasing} from './elasticAssembly';
import {relaxedBridal} from './bridalAssembly';
import {relaxedSleeve} from './sleeveDrape';
import {isRelaxedPose,type GarmentPoseInput} from './garmentPose';
import { knitAssembly } from './knitAssembly';
import { bomberAssembly, bomberTopstitch } from './bomberAssembly';

/** The two columns in each row are stitch-line landmarks in the assembled pose.
 * The cutting sheet unfolds exactly these triangles, including their diagonals. */
export function developedPanelMesh(rows: Row[], scale: number) {
  const {flat, triangles, boundary} = developStrip(rows);
  const points = rows.flat().map(([x,y,z])=>new THREE.Vector3(x,y,z).multiplyScalar(scale));
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  // Use the coordinates of the developed cloth for the textile map.
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(flat.flatMap(point=>[point.x/100,point.y/100]),2));
  const seamPoints = [points[boundary[0].a], ...boundary.map(edge=>points[edge.b])];
  return {geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(seamPoints)};
}

// Light adjoining strips continuously while preserving actual cut outlines and
// deliberately sharp junctions such as the collar edge. Vertex positions do not move.
const normalCache = new WeakMap<Design,Map<string,THREE.Vector3[]>>();
const coordinateKey = (position: number[]) => position.map(value=>Math.round(value*10000)).join('/');
function surfaceNormals(design: Design) {
  const cached=normalCache.get(design);
  if (cached) return cached;
  const adjacent = new Map<string,THREE.Vector3[]>();
  for (const panel of design.panels) {
    if (panel.form.kind !== 'developed-strip') continue;
    const vertices=panel.form.rows.flat();
    const {triangles}=developStrip(panel.form.rows);
    for (let i=0;i<triangles.length;i+=3) {
      const ids=triangles.slice(i,i+3);
      const [a,b,c]=ids.map(index=>new THREE.Vector3(...vertices[index]));
      const normal=b.sub(a).cross(c.sub(a)).normalize();
      for (const index of ids) {
        const key=coordinateKey(vertices[index]);
        const group=adjacent.get(key) ?? [];
        group.push(normal);
        adjacent.set(key,group);
      }
    }
  }
  normalCache.set(design,adjacent);
  return adjacent;
}

function posedPanelMesh(rows:Row[],unit:number,pose:(p:THREE.Vector3,u:number,row:number)=>THREE.Vector3,
  perRow:number,restNormals:THREE.Vector3[]){
  const {flat}=developStrip(rows);
  const world=rows.flat().map(p=>new THREE.Vector3(...p));
  const widest=Math.max(...rows.map(([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])));
  const width=Math.max(12,Math.min(72,Math.ceil(widest/2.2)));
  const height=(rows.length-1)*perRow;
  const points:THREE.Vector3[]=[],uv:number[]=[],indices:number[]=[];
  const lighting:THREE.Vector3[]=[],blend:number[]=[];
  for(let j=0;j<=height;j++){
    const r=Math.min(Math.floor(j/perRow),rows.length-2),v=j/perRow-r;
    for(let k=0;k<=width;k++){
      const u=k/width;
      const ids=u+v<=1?[2*r,2*r+1,2*r+2]:[2*r+1,2*r+2,2*r+3];
      const weights=u+v<=1?[1-u-v,u,v]:[1-v,1-u,u+v-1];
      const point=new THREE.Vector3(),normal=new THREE.Vector3();
      let x=0,y=0;
      ids.forEach((id,i)=>{
        point.addScaledVector(world[id],weights[i]);normal.addScaledVector(restNormals[id],weights[i]);
        x+=flat[id].x*weights[i];y+=flat[id].y*weights[i];
      });
      const posed=pose(point,u,r+v);
      // Retain cross-seam lighting on undisturbed cloth. Let actual fold
      // normals take over where the elastic or contour bends the material.
      lighting.push(normal.normalize());blend.push(Math.min(1,point.distanceTo(posed)/7));
      points.push(posed.multiplyScalar(unit));uv.push(x/100,y/100);
      if(k<width&&j<height){
        const a=j*(width+1)+k,b=a+width+1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  const geometry=new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(indices);geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
  const normals=geometry.getAttribute('normal'),local=new THREE.Vector3();
  lighting.forEach((normal,i)=>{
    local.fromBufferAttribute(normals,i);
    normal.lerp(local,blend[i]).normalize();
    normals.setXYZ(i,normal.x,normal.y,normal.z);
  });
  const edge:THREE.Vector3[]=[];
  for(let i=0;i<=width;i++)edge.push(points[i]);
  for(let j=1;j<=height;j++)edge.push(points[j*(width+1)+width]);
  for(let i=width-1;i>=0;i--)edge.push(points[height*(width+1)+i]);
  for(let j=height-1;j>=0;j--)edge.push(points[j*(width+1)]);
  return {geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(edge)};
}

function clothPose(pattern:UniversalPatternBundle,key:string,mode:GarmentPoseInput){
  if(!isRelaxedPose(mode))return;
  const casing=relaxedCasing(pattern,key),sleeve=relaxedSleeve(pattern,key);
  if(sleeve)return (raw:THREE.Vector3,u:number,level:number)=>{
    const relaxed=raw.clone().add(sleeve.offset(u,level));
    if(casing)relaxed.add(casing(raw,u).sub(raw).applyQuaternion(sleeve.turn));
    return relaxed;
  };
  const body=blousonBody(pattern,key);
  if(body && casing)return (raw:THREE.Vector3,u:number,level:number)=>body(raw,u,level).add(casing(raw,u).sub(raw));
  if(body || casing)return body??casing;
  return relaxedBridal(pattern,key);
}

export function garmentAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number,mode:GarmentPoseInput='relaxed') {
  if (['teagan','sven'].includes(pattern.draftSpec?.constructionId ?? '')) return knitAssembly(pattern,piece,unit,mode);
  if (pattern.draftSpec?.componentDesign?.bomber) return bomberAssembly(pattern,piece,unit,mode);
  const design = pattern.draftSpec?.componentDesign;
  const panel = design?.panels.find(item => item.id === piece.pieceKey);
  if (panel?.form.kind !== 'developed-strip' || panel.quantity !== 1) return;
  const pose=clothPose(pattern,piece.pieceKey,mode);
  let mesh=developedPanelMesh(panel.form.rows,unit);
  const adjacent=surfaceNormals(design!);
  const normals=mesh.geometry.getAttribute('normal');
  const restNormals=panel.form.rows.flat().map((vertex,i)=>{
      const own=new THREE.Vector3().fromBufferAttribute(normals,i);
      const smooth=own.clone();
      for (const neighbor of adjacent.get(coordinateKey(vertex)) ?? []) {
        if (own.dot(neighbor) > .72) smooth.add(neighbor);
      }
      smooth.normalize();
      normals.setXYZ(i,smooth.x,smooth.y,smooth.z);
      return smooth;
  });
  if(pose){
    mesh.geometry.dispose();mesh.seamLineGeometry.dispose();
    mesh=posedPanelMesh(panel.form.rows,unit,pose,12,restNormals);
  }
  const uv=mesh.geometry.getAttribute('uv');
  const {flat}=developStrip(panel.form.rows);
  const x0=Math.min(...flat.map(p=>p.x)),y0=Math.min(...flat.map(p=>p.y));
  const stitch=new Float32Array(uv.count*2);
  for(let i=0;i<uv.count;i++){
    stitch[i*2]=uv.getX(i)*100-x0;
    stitch[i*2+1]=uv.getY(i)*100-y0;
  }
  mesh.geometry.setAttribute('stitchMm',new THREE.BufferAttribute(stitch,2));
  mesh.geometry.computeBoundingBox();
  const center = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
  const explode = new THREE.Vector3(center.x,0,center.z).normalize().multiplyScalar(.35);
  return {...mesh, scale:new THREE.Vector3(1,1,1), instances:[{
    position:new THREE.Vector3(), rotation:new THREE.Euler(), explode,
  }]};
}

/** Placement of visible hardware and topstitching on the assembled sewing edges. */
export function garmentStitches(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number,mode:GarmentPoseInput='relaxed') {
  if (pattern.draftSpec?.componentDesign?.bomber) return bomberTopstitch(pattern,piece,unit,mode);
  const design = pattern.draftSpec?.componentDesign;
  const form = design?.panels.find(panel=>panel.id===piece.pieceKey)?.form;
  if (!design || form?.kind !== 'developed-strip') return;
  const outlines: THREE.BufferGeometry[] = [];
  const vertices = form.rows.flat().map(point=>new THREE.Vector3(...point));
  const {boundary} = developStrip(form.rows);
  const posed=clothPose(pattern,piece.pieceKey,mode);
  const sampleLine=(points:THREE.Vector3[],across:number[],rows:number[])=>{
    if(!posed)return points;
    const sampled:THREE.Vector3[]=[];
    for(let i=1;i<points.length;i++){
      const n=Math.max(1,Math.ceil(points[i-1].distanceTo(points[i])/2));
      for(let j=i===1?0:1;j<=n;j++){
        const t=j/n;
        sampled.push(posed(points[i-1].clone().lerp(points[i],t),across[i-1]+t*(across[i]-across[i-1]),rows[i-1]+t*(rows[i]-rows[i-1])));
      }
    }
    return sampled;
  };
  const line = (points: THREE.Vector3[]) => outlines.push(new THREE.BufferGeometry()
    .setFromPoints(points.map(p=>p.clone().multiplyScalar(unit))));
  // Each separating tape has a visible edge on its own panel. The bridal
  // invisible zipper remains concealed in the center-back seam.
  for (const join of design.joins.filter(join=>join.zipperStyle==='separating')) {
    const end = [join.a,join.b].find(end=>end.panel===piece.pieceKey);
    const group = form.groups?.find(group=>group.id===end?.edge);
    if (!group) continue;
    const segments = boundary.slice(group.start,group.end);
    if (!segments.length) continue;
    const ids = [segments[0].a,...segments.map(edge=>edge.b)];
    const tape = ids.map(i=>{
      const point = vertices[i];
      // The opposite landmark of this row is inside the panel. Offset two
      // millimeters onto the tape and one millimeter above the cloth.
      const inset = vertices[i^1].clone().sub(point).normalize();
      const outward = new THREE.Vector3(point.x,0,point.z).normalize();
      return point.clone().addScaledVector(inset,2).add(outward);
    });
    line(sampleLine(tape,ids.map(i=>i%2),ids.map(i=>Math.floor(i/2))));
  }
  const shape = pattern.draftSpec?.cloudDesign?.proposal.shape;
  if (shape?.kind !== 'garment' || shape.style !== 'bomber') return outlines;
  for (const finish of design.finishes) {
    if (finish.edge.panel!==piece.pieceKey || finish.treatment!=='hem' ||
        finish.allowanceMm === undefined || finish.allowanceMm<=5) continue;
    const base = finish.edge.edge === 'base';
    if (!base && finish.edge.edge !== 'crown') continue;
    const end = base ? 0 : form.rows.length-1;
    const adjacent = base ? 1 : end-1;
    // The guide turns 5 mm of the printed casing allowance to the inside.
    const width = finish.allowanceMm - 5;
    const sideDepth=(side:number)=>Math.min(1,width/vertices[end*2+side].distanceTo(vertices[adjacent*2+side]));
    const onSide = (side:number) => {
      const a = vertices[end*2+side], b = vertices[adjacent*2+side];
      return a.clone().lerp(b,sideDepth(side));
    };
    // Cross the same diagonal as the developed strip, so neither segment
    // disappears inside a non-planar sleeve or body panel.
    const low = Math.min(end,adjacent);
    const diagonalA = vertices[2*low+1], diagonalB = vertices[2*low+2];
    const depth = form.rows[low].reduce((sum,_,side)=>sum+
      vertices[2*low+side].distanceTo(vertices[2*low+2+side])/2,0);
    const fraction = Math.min(1,width/depth);
    const middle = diagonalA.clone().lerp(diagonalB,base?fraction:1-fraction);
    const points = [onSide(0),middle,onSide(1)];
    const normal = new THREE.Vector3().crossVectors(vertices[2*low+1].clone().sub(vertices[2*low]),
      vertices[2*low+2].clone().sub(vertices[2*low])).normalize();
    if (normal.dot(new THREE.Vector3(middle.x,0,middle.z))<0) normal.negate();
    const depths=[sideDepth(0),fraction,sideDepth(1)].map(t=>end+(adjacent-end)*t);
    line(sampleLine(points.map(p=>p.addScaledVector(normal,.7)),[0,base?1-fraction:fraction,1],depths));
  }
  return outlines;
}
