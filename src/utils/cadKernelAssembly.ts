import * as THREE from 'three';
import { locateRef, measureRef } from '../local/graphBuilder';
import type { ConstructionJoin, ConstructionRef, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';

type Triangle = [number, number, number];
type Anchor = { vertices: number[]; weights: number[] };
type Mesh = {
  piece: PatternPiece; copy: number; flat: Point2D[]; position: THREE.Vector3[];
  border: number; triangles: Triangle[]; springs: [number, number, number][];
  placed: boolean; padded: boolean; layer: number;
};
const key = (piece: string, copy: number) => piece + '@' + copy;
const tuple = (a: number, b: number, c: number): Triangle => [a, b, c];
const centroid = (values: THREE.Vector3[]) => values.reduce((sum, v) => sum.add(v), new THREE.Vector3()).multiplyScalar(1 / values.length);

function mirror(point: Point2D, piece: PatternPiece, copy: number): Point2D {
  if (!(copy % 2)) return point;
  if (piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd) {
    const a = piece.foldEdgeStart, b = piece.foldEdgeEnd;
    const dx = b.x - a.x, dy = b.y - a.y;
    const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    return { x: 2 * (a.x + along * dx) - point.x, y: 2 * (a.y + along * dy) - point.y };
  }
  return piece.mirror ? { x: piece.widthMm - point.x, y: point.y } : point;
}

function initialize(piece: PatternPiece, copy: number, padded: boolean, layer: number): Mesh {
  const flat = piece.verticesMm.map(point => mirror(point, piece, copy)), border = flat.length;
  const vecs = flat.map(p => new THREE.Vector2(p.x, p.y));
  const raw = THREE.ShapeUtils.triangulateShape(vecs, []);
  if (!raw.length) throw Error('The draft could not be triangulated.');
  const triangles: Triangle[] = [];
  for (const [a, b, c] of raw) {
    const center = flat.length;
    flat.push({ x: (flat[a].x + flat[b].x + flat[c].x) / 3, y: (flat[a].y + flat[b].y + flat[c].y) / 3 });
    triangles.push(tuple(a, b, center), tuple(b, c, center), tuple(c, a, center));
  }
  const seen = new Set<string>(), springs: Mesh['springs'] = [];
  for (const [a, b, c] of triangles) for (const [i, j] of [[a, b], [a, c], [b, c]]) {
    const id = Math.min(i, j) + ':' + Math.max(i, j);
    if (seen.has(id)) continue;
    seen.add(id);
    springs.push([i, j, Math.hypot(flat[i].x - flat[j].x, flat[i].y - flat[j].y)]);
  }
  return { piece, copy, flat, border, triangles, springs, position: flat.map(p => new THREE.Vector3(p.x, -p.y, 0)), placed: false, padded, layer };
}

function anchor(mesh: Mesh, ref: ConstructionRef, fraction: number): Anchor {
  const station = locateRef(ref, mesh.piece, fraction);
  if (ref.kind === 'rim') {
    const i = Math.floor(station.index), t = station.index - i;
    return t < 1e-8 ? { vertices: [i % mesh.border], weights: [1] } :
      { vertices: [i % mesh.border, (i + 1) % mesh.border], weights: [1 - t, t] };
  }
  const p = mirror(station.point, mesh.piece, ref.copy);
  for (const [i, j, k] of mesh.triangles) {
    const a = mesh.flat[i], b = mesh.flat[j], c = mesh.flat[k];
    const x = b.x - a.x, y = b.y - a.y, u = c.x - a.x, v = c.y - a.y;
    const det = x * v - y * u;
    if (Math.abs(det) < 1e-9) continue;
    const s = ((p.x - a.x) * v - (p.y - a.y) * u) / det, t = (x * (p.y - a.y) - y * (p.x - a.x)) / det;
    if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6)
      return { vertices: [i, j, k], weights: [1 - s - t, s, t] };
  }
  throw Error('A placement station is outside the preview mesh.');
}

function position(mesh: Mesh, anchor: Anchor, out: THREE.Vector3) {
  out.set(0, 0, 0);
  for (const [i, vertex] of anchor.vertices.entries()) out.addScaledVector(mesh.position[vertex], anchor.weights[i]);
  return out;
}

function samplePair(join: ConstructionJoin, a: Mesh, b: Mesh) {
  const oriented = (f: number) => join.orientation === 'opposite' ? 1 - f : f;
  const landmarks = [{ a: 0, b: oriented(0) }, ...(join.correspondence ?? []), { a: 1, b: oriented(1) }];
  const stations = Math.max(4, Math.min(30, Math.ceil(Math.max(measureRef(join.a, a.piece), measureRef(join.b, b.piece)) / 14)));
  return landmarks.slice(1).flatMap((right, i) => {
    const left = landmarks[i], count = Math.max(1, Math.ceil(stations * (right.a - left.a)));
    return Array.from({ length: count + 1 }, (_, j) => {
      if (i && j === 0) return undefined;
      const t = j / count;
      return { a: anchor(a, join.a, left.a + t * (right.a - left.a)), b: anchor(b, join.b, left.b + t * (right.b - left.b)) };
    }).filter(pair => pair !== undefined);
  });
}

type Sew = { join: ConstructionJoin; a: Mesh; b: Mesh; pairs: ReturnType<typeof samplePair> };

function seedNeighbor(sew: Sew, swap: boolean, closed: boolean) {
  const { a, b, pairs } = sew;
  const source = swap ? b : a, target = swap ? a : b;
  const left = swap ? 'b' : 'a', right = swap ? 'a' : 'b';
  const middle = Math.floor(pairs.length / 2), p = pairs[middle];
  const sourcePoint = position(source, p[left], new THREE.Vector3()), targetPoint = position(target, p[right], new THREE.Vector3());
  const head = Math.min(pairs.length - 1, middle + 1), tail = Math.max(0, middle - 1);
  const tangent = (mesh: Mesh, side: 'a' | 'b') =>
    position(mesh, pairs[head][side], new THREE.Vector3()).sub(position(mesh, pairs[tail][side], new THREE.Vector3())).normalize();
  const sourceAxis = tangent(source, left), targetAxis = tangent(target, right);
  if (!sourceAxis.lengthSq() || !targetAxis.lengthSq()) return false;
  const rotation = new THREE.Quaternion().setFromUnitVectors(targetAxis, sourceAxis);
  const offset = (mesh: Mesh, origin: THREE.Vector3, axis: THREE.Vector3) => {
    const result = centroid(mesh.position).sub(origin);
    return result.addScaledVector(axis, -axis.dot(result)).normalize();
  };
  const intoSource = offset(source, sourcePoint, sourceAxis);
  const intoTarget = offset(target, targetPoint, targetAxis).applyQuaternion(rotation);
  if (intoSource.lengthSq() > .5 && intoTarget.lengthSq() > .5 && sew.join.connection !== 'overlay') {
    const desired = intoSource.clone().multiplyScalar(-1);
    if (closed) desired.applyAxisAngle(sourceAxis, source.padded || target.padded ? Math.PI * .65 : Math.PI / 2);
    const twist = Math.atan2(sourceAxis.dot(intoTarget.clone().cross(desired)), intoTarget.dot(desired));
    rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(sourceAxis, twist));
  }
  for (const point of target.position) point.sub(targetPoint).applyQuaternion(rotation).add(sourcePoint);
  target.placed = true;
  return true;
}

function relax(meshes: Mesh[], seams: Sew[]) {
  const delta = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const budget = meshes.reduce((total, mesh) => total + mesh.springs.length, 0) + seams.reduce((total, sew) => total + sew.pairs.length, 0);
  const steps = Math.min(80, Math.max(14, Math.floor(650_000 / Math.max(1, budget))));
  for (let iteration = 0; iteration < steps; iteration++) {
    for (const mesh of meshes) for (const [i, j, rest] of mesh.springs) {
      const u = mesh.position[i], v = mesh.position[j];
      const length = delta.subVectors(v, u).length();
      if (length < 1e-9) continue;
      delta.multiplyScalar(.47 * (length - rest) / length);
      u.add(delta);
      v.sub(delta);
    }
    for (const sew of seams) for (const pair of sew.pairs) {
      position(sew.a, pair.a, a);
      position(sew.b, pair.b, b);
      delta.subVectors(b, a);
      const mobility = [...pair.a.weights, ...pair.b.weights].reduce((sum, weight) => sum + weight * weight, 0);
      for (const [mesh, anchor, side] of [[sew.a, pair.a, 1], [sew.b, pair.b, -1]] as const)
        for (const [i, v] of anchor.vertices.entries()) mesh.position[v].addScaledVector(delta, side * .82 * anchor.weights[i] / mobility);
    }
  }
  let maxGapMm = 0;
  for (const sew of seams) for (const pair of sew.pairs)
    maxGapMm = Math.max(maxGapMm, position(sew.a, pair.a, a).distanceTo(position(sew.b, pair.b, b)));
  const strain = meshes.flatMap(mesh => mesh.springs.filter(([, , length]) => length >= 1).map(([i, j, length]) =>
    Math.abs(mesh.position[i].distanceTo(mesh.position[j]) / length - 1)));
  strain.sort((a, b) => a - b);
  return { maxGapMm, strain95: strain[Math.floor(strain.length * .95)] ?? 0 };
}

function solve(pattern: UniversalPatternBundle) {
  const program = pattern.draftSpec?.componentDesign?.kernel;
  const graph = pattern.constructionGraph?.sizes.find(size => size.size === pattern.baseSize);
  if (!program || !graph?.finishedItems) return;
  const source = new Map(pattern.pieces.map(piece => [piece.pieceKey, piece]));
  const layers = new Map(program.assemblies.flatMap(group => group.members.flatMap(member =>
    member.kind === 'piece' ? [[key(member.piece, member.copy), member.layer ?? 0] as const] : [])));
  const meshes = new Map<string, Mesh>();
  let offset = 0, pointCount = 0, maxGapMm = 0, strain95 = 0;
  const padded = program.assemblies.filter(group => group.purpose === 'finished').map(group => group.construction === 'padded');
  for (const [item, group] of graph.finishedItems.entries()) {
    const local = group.map(member => {
      const piece = source.get(member.piece)!;
      pointCount += piece.verticesMm.length;
      if (pointCount > 21_000) throw Error('These outlines exceed the seam preview mesh budget.');
      const id = key(member.piece, member.copy), mesh = initialize(piece, member.copy, padded[item], layers.get(id) ?? 0);
      meshes.set(id, mesh);
      return mesh;
    });
    const set = new Set(local);
    const seams = graph.joins.flatMap(join => {
      const a = meshes.get(key(join.a.piece, join.a.copy)), b = meshes.get(key(join.b.piece, join.b.copy));
      if (!a || !b || !set.has(a) || !set.has(b) || a === b && (join.a.kind !== 'rim' || join.b.kind !== 'rim') || join.connection === 'hardware' || join.connection === 'removable') return [];
      return [{ join, a, b, pairs: samplePair(join, a, b) }];
    });
    // Fold halves begin as opposite physical copies reflected across the fold.
    // Join them on the actual fold line for the whole solve.
    for (const a of local) if (a.piece.cutOnFold && !(a.copy % 2)) {
      const b = meshes.get(key(a.piece.pieceKey, a.copy + 1));
      const fa = graph.finishes.find(f => f.kind === 'fold' && f.ref.piece === a.piece.pieceKey && f.ref.copy === a.copy);
      const fb = graph.finishes.find(f => f.kind === 'fold' && f.ref.piece === a.piece.pieceKey && f.ref.copy === a.copy + 1);
      if (!b || !fa || !fb) throw Error('An unfolded cut has no paired fold edge.');
      const join: ConstructionJoin = { id: 'fold', a: fa.ref, b: fb.ref, step: fa.step, orientation: 'same', easeRatio: 1 };
      seams.push({ join, a, b, pairs: samplePair(join, a, b) });
    }
    for (const root of local) {
      if (root.placed) continue;
      root.placed = true;
      const queue = [root];
      for (const current of queue) for (const sew of seams) {
        if (sew.a === current && !sew.b.placed && seedNeighbor(sew, false, padded[item])) queue.push(sew.b);
        else if (sew.b === current && !sew.a.placed && seedNeighbor(sew, true, padded[item])) queue.push(sew.a);
      }
      if (root !== local[0]) throw Error('One layer has no usable preview constraint.');
    }
    const result = relax(local, seams);
    maxGapMm = Math.max(maxGapMm, result.maxGapMm);
    strain95 = Math.max(strain95, result.strain95);
    const bounds = new THREE.Box3().setFromPoints(local.flatMap(mesh => mesh.position));
    if (bounds.isEmpty() || !Number.isFinite(maxGapMm) || !Number.isFinite(strain95))
      throw Error('Seam simulation diverged.');
    for (const mesh of local) for (const point of mesh.position) point.add(new THREE.Vector3(offset - bounds.min.x, -bounds.min.y, mesh.layer * .08));
    offset += bounds.max.x - bounds.min.x + 35;
  }
  return { meshes, maxGapMm, strain95 };
}

type Solved = ReturnType<typeof solve>;
const cache = new WeakMap<UniversalPatternBundle, Solved>();
function prepared(pattern: UniversalPatternBundle) {
  if (!cache.has(pattern)) {
    try { cache.set(pattern, solve(pattern)); }
    catch { cache.set(pattern, undefined); }
  }
  return cache.get(pattern);
}

export function kernelAssemblyEvidence(pattern: UniversalPatternBundle) {
  const solved = prepared(pattern);
  if (!solved) return { status: 'unresolved' } as const;
  return {
    status: (solved.maxGapMm <= 2 && solved.strain95 <= .08 ? 'seam-constrained' : 'unresolved') as 'seam-constrained' | 'unresolved',
    maxGapMm: solved.maxGapMm, strain95: solved.strain95,
  };
}

export function cadKernelAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const solved = prepared(pattern);
  if (!solved) return;
  const copies = [...solved.meshes.values()].filter(mesh => mesh.piece.pieceKey === piece.pieceKey);
  if (!copies.length) return;
  const render = copies.map(mesh => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.position.flatMap(point => [point.x * unit, point.y * unit, point.z * unit]), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.flat.flatMap(point => [point.x / 100, point.y / 100]), 2));
    geometry.setIndex(mesh.triangles.flat());
    geometry.computeVertexNormals();
    return {
      geometry, seamLineGeometry: new THREE.BufferGeometry().setFromPoints(
        [...mesh.position.slice(0, mesh.border), mesh.position[0]].map(point => point.clone().multiplyScalar(unit))),
    };
  });
  const instances = copies.map((mesh, i) => ({
    position: new THREE.Vector3(), rotation: new THREE.Euler(),
    explode: new THREE.Vector3((i % 3 - 1) * .18, .1 + Math.abs(mesh.layer) * .035, (mesh.layer >= 0 ? 1 : -1) * .15),
  }));
  return { ...render[0], render, instances, scale: new THREE.Vector3(1, 1, 1) };
}
