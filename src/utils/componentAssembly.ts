import { programAssembly } from '../engineering/programAssembly';
import { composedAssembly } from './composedAssembly';
import {loftSurfaces,supportedLoft} from '../local/developable/loftAssembly';
import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import type { FabricPose } from './sewnForms';
import { rim, measureRef } from '../local/graphBuilder';
import { sampleGeometry } from '../local/developable/geometry';

function goreAssembly(piece: PatternPiece, form: { diameter: number; height: number; panels: number }, unit: number) {
  const count = Math.floor(piece.verticesMm.length / 2);
  const points = piece.verticesMm.slice(0, count + 1);
  const radial = form.diameter / 2 * unit;
  const height = form.height * unit;
  const flatWidth = piece.widthMm * unit;
  const step = 12;
  const vertex: number[] = [], index: number[] = [];
  const map = (row: number, t: number) => {
    const latitude = Math.PI * row / count;
    // The actual half-gore width at this station establishes the surface's
    // circumference. Reciprocally each flat sample maps to its own shell slice.
    const width = Math.max(0, points[row].x - piece.widthMm / 2) * unit;
    const radius = width * form.panels / Math.PI;
    const angle = t * Math.PI / form.panels;
    return new THREE.Vector3(radius * Math.sin(angle), height * (1 + Math.cos(latitude)) / 2, radius * Math.cos(angle));
  };
  if (points.length < 3 || Math.abs(flatWidth * form.panels / (2*Math.PI) - radial) > 0.1 * unit)
    return;
  for (let row = 0; row <= count; row++)
    for (let column = 0; column <= step; column++) {
      const point = map(row, 2 * column / step - 1);
      vertex.push(point.x, point.y, point.z);
    }
  for (let row = 0; row < count; row++)
    for (let column = 0; column < step; column++) {
      const a = row * (step + 1) + column, b = a + step + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertex, 3)).setIndex(index);
  geometry.computeVertexNormals();
  const edge = points.map((_, i) => map(i, -1));
  edge.push(...points.map((_, i) => map(i, 1)).reverse(), edge[0]);
  const instances: FabricPose[] = Array.from({ length: piece.cutQty }, (_, i) => {
    const angle = i / piece.cutQty * Math.PI * 2;
    return { position: new THREE.Vector3(0, 0.22, 0), rotation: new THREE.Euler(0, angle, 0),
      explode: new THREE.Vector3(0.28 * Math.sin(angle), 0.1, 0.28 * Math.cos(angle)) };
  });
  return { geometry, seamLineGeometry: new THREE.BufferGeometry().setFromPoints(edge), instances, scale: new THREE.Vector3(1, 1, 1) };
}

/** Show a single developed wall and any complete, graph-joined round cap.
 * The radii and slant are remeasured on the canonical stitch edges. Other
 * compositions use the app's labelled schematic view of their physical cuts. */
const developedCache = new WeakMap<UniversalPatternBundle, {faces:ReturnType<typeof loftSurfaces>;base:number} | null>();
function developedFaces(pattern:UniversalPatternBundle){
  if(developedCache.has(pattern))return developedCache.get(pattern);
  const plan=supportedLoft(pattern);
  const result=plan?{faces:loftSurfaces(plan),base:plan.target.stations[0].height}:null;
  developedCache.set(pattern,result);
  return result;
}

export function componentAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  if (pattern.draftSpec?.options?.atelierKind === 'program') {
    const surface = programAssembly(pattern, piece, unit);
    if (surface) return surface;
    const design = pattern.draftSpec.componentDesign;
    if (design?.panels.length === 1 && design.panels[0].form.kind === 'gore') {
      // A cap with finished or twisted edges is not a closed radial shell.
      const ring = design.joins;
      if (ring.length !== piece.cutQty || ring.some(j => j.orientation !== 'opposite' ||
          j.mode !== 'match' || j.a.edge === j.b.edge || j.a.window || j.b.window)) return;
    }
  }
  const composed=composedAssembly(pattern,piece,unit);
  if(composed)return composed;
  const developed=developedFaces(pattern);
  if(developed){
    const face=developed.faces.find(f=>f.key===piece.pieceKey);
    if(face){
      const y0=developed.base;
      const vector=(p:number[])=>new THREE.Vector3(p[0]*unit,(p[1]-y0)*unit,p[2]*unit);
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(face.vertices.flatMap(p=>vector(p).toArray()),3)).setIndex(face.indices);
      geometry.computeVertexNormals();
      const center=face.vertices.reduce((sum,p)=>sum.add(vector(p)),new THREE.Vector3()).divideScalar(face.vertices.length);
      return {geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(face.outline.map(i=>vector(face.vertices[i]))),
        instances:[{position:new THREE.Vector3(0,0.28,0),rotation:new THREE.Euler(),explode:center.normalize().multiplyScalar(0.35)}],
        scale:new THREE.Vector3(1,1,1)};
    }
  }
  const components = pattern.draftSpec?.componentDesign?.panels;
  const graph = pattern.constructionGraph?.sizes.find(s => s.size === pattern.baseSize);
  if (!components || !graph || !piece.geometry || !pattern.validation.passed) return;
  const selected = components.find(p => p.id === piece.pieceKey)?.form;
  if (components.length === 1 && selected?.kind === 'gore') return goreAssembly(piece, selected, unit);
  if (piece.cutQty !== 1) return;
  const walls = components.filter(p => p.form.kind === 'frustum');
  if (walls.length !== 1) return;
  const wall = pattern.pieces.find(p => p.pieceKey === walls[0].id);
  if (!wall?.geometry || wall.cutQty !== 1) return;
  const ranges = sampleGeometry(wall.geometry).ranges;
  const ref = (edge: string) => {
    const range = ranges.get(edge)!;
    return rim(wall.pieceKey, 0, range.start, range.end);
  };
  const closed = graph.joins.some(j => j.a.kind === 'rim' && j.b.kind === 'rim' && j.a.piece === wall.pieceKey && j.b.piece === wall.pieceKey &&
    ((j.a.start === ref('seamStart').start && j.b.start === ref('seamEnd').start) ||
      (j.b.start === ref('seamStart').start && j.a.start === ref('seamEnd').start)));
  if (!closed) return;
  const bigRim = [ref('largeRimA'), ref('largeRimB')];
  const smallRim = ranges.has('smallRimA') ? [ref('smallRimA'), ref('smallRimB')] : [];
  const radius = (refs: typeof bigRim) => refs.reduce((sum, e) => sum + measureRef(e, wall), 0) * unit / (2 * Math.PI);
  const big = radius(bigRim), small = radius(smallRim);
  const slant = measureRef(ref('seamStart'), wall) * unit;
  const height = Math.sqrt(Math.max(0, slant * slant - (big-small)*(big-small)));
  const poses: FabricPose[] = [{
    position: new THREE.Vector3(0, 0.3, 0), rotation: new THREE.Euler(),
    explode: new THREE.Vector3(0, 0.22, 0),
  }];
  const scale = new THREE.Vector3(1, 1, 1);
  if (wall.pieceKey === piece.pieceKey) {
    const geometry = new THREE.CylinderGeometry(small, big, height, 96, 1, true).translate(0, height / 2, 0);
    const outline = [];
    for (const [radius, y, sign] of [[big, 0, 1], [small, height, -1]])
      for (let i = 0; i <= 96; i++) {
        const theta = sign * i * Math.PI / 48;
        outline.push(new THREE.Vector3(radius * Math.sin(theta), y, radius * Math.cos(theta)));
      }
    return { geometry, seamLineGeometry: new THREE.BufferGeometry().setFromPoints(outline), instances: poses, scale };
  }
  const form = components.find(p => p.id === piece.pieceKey)?.form;
  if (form?.kind !== 'circle') return;
  const joins = graph.joins.filter(j => [j.a.piece, j.b.piece].includes(wall.pieceKey) && [j.a.piece, j.b.piece].includes(piece.pieceKey));
  if (joins.length !== 2 || joins.some(j => j.easeRatio !== 1)) return;
  const wallRefs = joins.map(j => j.a.piece === wall.pieceKey ? j.a : j.b);
  const uses = (refs: typeof bigRim) => refs.length && refs.every(r => wallRefs.some(e => e.kind === 'rim' && e.start === r.start && e.end === r.end));
  const y = uses(smallRim) ? height : uses(bigRim) ? 0 : undefined;
  if (y === undefined) return;
  const cx = piece.widthMm / 2, cy = piece.heightMm / 2;
  const boundary = piece.verticesMm.map(p => new THREE.Vector3((p.x-cx)*unit, y, (p.y-cy)*unit));
  const raw = [0,y,0, ...boundary.flatMap(p => [p.x,p.y,p.z])];
  const faces = boundary.flatMap((_, i) => [0, 1 + (i + 1) % boundary.length, i+1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(raw, 3)).setIndex(faces);
  geometry.computeVertexNormals();
  poses[0].explode.y = y ? 0.48 : -0.28;
  return { geometry, seamLineGeometry: new THREE.BufferGeometry().setFromPoints([...boundary, boundary[0]]), instances: poses, scale };
}
