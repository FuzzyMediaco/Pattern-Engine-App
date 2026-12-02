import * as THREE from 'three';
import { developStrip, type Row } from '../local/developable/panelStrip';
import type { Design } from '../local/developable/design';
import type { UniversalPatternBundle, PatternPiece } from '../types/pattern';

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

export function garmentAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const design = pattern.draftSpec?.componentDesign;
  const panel = design?.panels.find(item => item.id === piece.pieceKey);
  if (panel?.form.kind !== 'developed-strip' || panel.quantity !== 1) return;
  const mesh = developedPanelMesh(panel.form.rows,unit);
  const adjacent=surfaceNormals(design!);
  const normals=mesh.geometry.getAttribute('normal');
  panel.form.rows.flat().forEach((vertex,i)=>{
    const own=new THREE.Vector3().fromBufferAttribute(normals,i);
    const smooth=own.clone();
    for (const neighbor of adjacent.get(coordinateKey(vertex)) ?? []) {
      if (own.dot(neighbor) > .72) smooth.add(neighbor);
    }
    smooth.normalize();
    normals.setXYZ(i,smooth.x,smooth.y,smooth.z);
  });
  mesh.geometry.computeBoundingBox();
  const center = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3());
  const explode = new THREE.Vector3(center.x,0,center.z).normalize().multiplyScalar(.35);
  return {...mesh, scale:new THREE.Vector3(1,1,1), instances:[{
    position:new THREE.Vector3(), rotation:new THREE.Euler(), explode,
  }]};
}

/** Placement of visible hardware and topstitching on the assembled sewing edges. */
export function garmentStitches(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const design = pattern.draftSpec?.componentDesign;
  const form = design?.panels.find(panel=>panel.id===piece.pieceKey)?.form;
  if (!design || form?.kind !== 'developed-strip') return;
  const outlines: THREE.BufferGeometry[] = [];
  const vertices = form.rows.flat().map(point=>new THREE.Vector3(...point));
  const {boundary} = developStrip(form.rows);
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
    line(tape);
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
    const onSide = (side:number) => {
      const a = vertices[end*2+side], b = vertices[adjacent*2+side];
      return a.clone().lerp(b,Math.min(1,width/a.distanceTo(b)));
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
    line(points.map(p=>p.addScaledVector(normal,.7)));
  }
  return outlines;
}
