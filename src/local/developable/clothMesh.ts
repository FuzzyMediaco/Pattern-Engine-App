import {ShapeUtils, Vector2} from 'three';
import type {PinPanel, SeamRig} from './clothSeam';
import type {Point2D} from '../../types/pattern';

export type SeamOutline = {lower: Point2D[]; upper: Point2D[]; fractions: number[]; lift: number};
const distance = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);
const twiceArea = (a: Vector2, b: Vector2, c: Vector2) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

// Reconnect interior diagonals only. Flipping a convex pair when the
// opposite angles exceed 180° avoids skinny triangles stretching across
// the whole panel. Boundary stations never move during refinement.
function fair(ring: Vector2[], faces: number[][]) {
  for (let round = 0; round < 12; round++) {
    let changed = false;
    const edge = new Map<number, {point: number; face: number}>();
    const edited = new Set<number>();
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i];
      for (let j = 0; j < 3; j++) {
        const a = face[j],
          b = face[(j + 1) % 3],
          c = face[(j + 2) % 3];
        const key = Math.min(a, b) * ring.length + Math.max(a, b),
          other = edge.get(key);
        if (!other) {
          edge.set(key, {face: i, point: c});
          continue;
        }
        if (edited.has(other.face)) continue;
        const d = other.point;
        const A = ring[a],
          B = ring[b],
          C = ring[c],
          D = ring[d];
        if (twiceArea(C, D, A) * twiceArea(C, D, B) >= -1e-6) continue;
        const dot = (p: Vector2) => (A.x - p.x) * (B.x - p.x) + (A.y - p.y) * (B.y - p.y);
        const cross = (p: Vector2) => Math.abs(twiceArea(A, B, p));
        if (dot(C) * cross(D) + dot(D) * cross(C) >= -1e-5) continue;
        faces[i] = [a, d, c];
        faces[other.face] = [b, c, d];
        edited.add(i);
        edited.add(other.face);
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
}

/** Adaptively split shared diagonals without adding or dropping rail
 * vertices. A single midpoint belongs to both faces of each refined edge. */
function panel(ring: Vector2[], lift: number): PinPanel {
  const rimCount = ring.length;
  // Keep enough room for interior loads on dense curves. Edge keys use
  // the current vertex count as their stride while each map is populated.
  const limit=Math.max(280,rimCount+150);
  const source = ring.slice();
  const faces = ShapeUtils.triangulateShape(source, []);
  const area = Math.abs(ShapeUtils.area(ring));
  const areaSum = faces.reduce((sum, [a, b, c]) => sum + Math.abs(twiceArea(ring[a], ring[b], ring[c])) / 2, 0);
  if (area < 5 || Math.abs(areaSum - area) > area * 0.001 || source.length !== rimCount)
    throw Error('Invalid triangulation.');
  // Ear clipping may skip collinear points. Insert them back into the
  // boundary so gravity and tensile forces reach every registration point.
  const used = new Set(faces.flat());
  for (let i = 0; i < rimCount; i++) {
    if (used.has(i)) continue;
    const p = ring[i];
    let inserted = false;
    for (let j = 0; j < faces.length && !inserted; j++) {
      for (let side = 0; side < 3; side++) {
        const face = faces[j],
          a = face[side],
          b = face[(side + 1) % 3],
          c = face[(side + 2) % 3];
        if (Math.abs(distance(ring[a], p) + distance(ring[b], p) - distance(ring[a], ring[b])) > 1e-5) continue;
        faces[j] = [a, i, c];
        faces.push([i, b, c]);
        inserted = true;
        break;
      }
    }
    if (!inserted) throw Error('Registration point not on boundary.');
  }
  fair(ring, faces);
  const size = Math.max(10, Math.sqrt(area) / 6);
  for (let pass = 0; pass < 5 && ring.length < limit; pass++) {
    const leaders = new Map<number, [number, number, number]>();
    for (const [i, j, k] of faces) {
      for (const [a, b] of [
        [i, j],
        [j, k],
        [k, i],
      ]) {
        const d = ring[a].distanceTo(ring[b]);
        if (d <= size || (a < rimCount && b < rimCount && [1, rimCount - 1].includes(Math.abs(a - b)))) continue;
        leaders.set(Math.min(a, b) * ring.length + Math.max(a, b), [a, b, d]);
      }
    }
    for (const [u, v] of [...leaders.values()].sort((a, b) => b[2] - a[2])) {
      if (ring.length >= limit) break;
      const middle = ring[u].clone().lerp(ring[v], 0.5);
      // Skip only prospective interior vertices. Closely spaced folds can
      // put adjacent midpoints a fraction of a mm apart, making artificial
      // high-strain slivers. Never merge the real boundary landmarks.
      if (ring.some((existing) => existing.distanceToSquared(middle) < size * size * 0.06)) continue;
      const m = ring.length;
      ring.push(middle);
      const count = faces.length;
      for (let i = 0; i < count; i++) {
        const t = faces[i];
        if (!t.includes(u) || !t.includes(v)) continue;
        const start = t[(t.indexOf(u) + 1) % 3] === v ? t.indexOf(u) : t.indexOf(v);
        const a = t[start],
          b = t[(start + 1) % 3],
          c = t[(start + 2) % 3];
        faces[i] = [a, m, c];
        faces.push([m, b, c]);
      }
    }
    fair(ring, faces);
  }
  return {
    vertices: Float32Array.from(ring.flatMap((p) => [p.x, lift, p.y])),
    rimCount,
    triangles: Uint16Array.from(faces.flat()),
  };
}

export function triangulateCut(points:Point2D[]){
  return panel(points.map(p=>new Vector2(p.x,p.y)),0);
}

// Worker messages contain plain coordinates, never projects or image data.
export function triangulateSeam({lower, upper, fractions, lift}: SeamOutline): SeamRig {
  const vectors = (points: Point2D[]) => points.map((p) => new Vector2(p.x, p.y));
  return {lower: panel(vectors(lower), 0), upper: panel(vectors(upper), lift), fractions, lift};
}
