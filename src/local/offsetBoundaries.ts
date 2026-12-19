import type { Point2D } from '../types/pattern';

const epsilon = 1e-7;
const cross = (a: Point2D, b: Point2D) => a.x * b.y - a.y * b.x;
const minus = (a: Point2D, b: Point2D) => ({ x: a.x - b.x, y: a.y - b.y });
const along = (a: Point2D, d: Point2D, t: number) => ({ x: a.x + d.x * t, y: a.y + d.y * t });
const dot = (a: Point2D, b: Point2D) => a.x * b.x + a.y * b.y;

function lineIntersection(a: Point2D, u: Point2D, b: Point2D, v: Point2D) {
  const det = cross(u, v);
  return Math.abs(det) < epsilon ? undefined : along(a, u, cross(minus(b, a), v) / det);
}

function signedArea(points: Point2D[]) {
  return points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0) / 2;
}

export function hasCrossingBoundary(points: Point2D[]) {
  // Sweep actual edge boxes from left to right. Long native curves may contain
  // thousands of samples, most of which cannot touch the current edge.
  const edges = points
    .map((a, i) => {
      const b = points[(i + 1) % points.length];
      return {
        a,
        b,
        i,
        x0: Math.min(a.x, b.x),
        x1: Math.max(a.x, b.x),
        y0: Math.min(a.y, b.y),
        y1: Math.max(a.y, b.y),
      };
    })
    .sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i],
      { a, b } = edge,
      ab = minus(b, a);
    for (let j = i + 1; j < edges.length; j++) {
      const other = edges[j];
      if (other.x0 > edge.x1 + epsilon) break;
      const diff = Math.abs(edge.i - other.i);
      if (
        diff === 1 ||
        diff === points.length - 1 ||
        edge.y1 < other.y0 - epsilon ||
        other.y1 < edge.y0 - epsilon
      )
        continue;
      const c = other.a,
        d = other.b;
      const cd = minus(d, c);
      const s = cross(ab, minus(c, a)),
        t = cross(ab, minus(d, a));
      const u = cross(cd, minus(a, c)),
        v = cross(cd, minus(b, c));
      if (
        ((s <= epsilon && t >= -epsilon) || (t <= epsilon && s >= -epsilon)) &&
        ((u <= epsilon && v >= -epsilon) || (v <= epsilon && u >= -epsilon))
      )
        return true;
    }
  }
  return false;
}

type Corner = { incoming: Point2D; outgoing: Point2D; between?: Point2D[] };

/** Reflect the actual offset side up to the turn depth. A single reflected
 * endpoint tangent only fits when the whole turn fits on one straight span.
 * Use the unmodified corners so one turn cannot become another's side. */
function trueTurn(
  corners: Corner[],
  i: number,
  step: 1 | -1,
  outward: Point2D,
  depth: number,
  hems: ReadonlySet<number>,
): Corner {
  const n = corners.length, corner = corners[i];
  const pivot = step === 1 ? corner.outgoing : corner.incoming;
  const height = (q: Point2D) => dot(minus(pivot, q), outward);
  const between: Point2D[] = [];
  let previous = pivot, h = 0;
  for (let m = 1; m < n; m++) {
    const j = (i + step * m + n) % n;
    const { incoming, outgoing } = corners[j];
    const points = step === 1 ? [incoming, outgoing] : [outgoing, incoming];
    for (const q of points) {
      const y = height(q);
      if (Math.hypot(q.x - previous.x, q.y - previous.y) < epsilon) continue;
      if (y <= h + epsilon)
        throw Error('The side turns back inside the hem allowance. Reduce the turn depth.');
      if (y >= depth - epsilon) {
        const hit = along(previous, minus(q, previous), (depth - h) / (y - h));
        const tip = along(hit, outward, 2 * depth);
        return step === 1
          ? { incoming: tip, between: between.reverse(), outgoing: pivot }
          : { incoming: pivot, between, outgoing: tip };
      }
      between.push(along(q, outward, 2 * y));
      previous = q;
      h = y;
    }
    if (hems.has(step === 1 ? j : (j + n - 1) % n)) break;
  }
  throw Error('Shorten the turn-up to stay clear of the next hem.');
}

/** Develop cut edges from stitch segments. Along a turn-up, the side edge of the hem
 * reflects across its fold so its width matches the garment when pressed up. */
export function offsetBoundaries(
  points: Point2D[],
  edgeAllowances: number[],
  mirroredHemEdges: ReadonlySet<number> = new Set(),
): Point2D[] {
  const n = points.length;
  if (
    n < 3 ||
    n !== edgeAllowances.length ||
    points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
    edgeAllowances.some((a) => !Number.isFinite(a) || a < 0)
  )
    throw new Error('Define a finite, nonnegative allowance for every boundary segment.');
  const area = signedArea(points);
  if (Math.abs(area) < epsilon || hasCrossingBoundary(points))
    throw new Error('The stitching outline crosses itself or encloses no area.');
  const direction = points.map((p, i) => {
    const v = minus(points[(i + 1) % n], p),
      length = Math.hypot(v.x, v.y);
    if (length <= epsilon) throw new Error('Remove repeated corners from the stitching outline.');
    return { x: v.x / length, y: v.y / length };
  });
  const normal = direction.map((u) => (area > 0 ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x }));
  const offset = points.map((p, i) => along(p, normal[i], edgeAllowances[i]));

  const turns: {i: number; hem: number; side: number; step: 1 | -1}[] = [];
  const rawCorners = points.map((p, i): Corner => {
    const prev = (i + n - 1) % n;
    const first = along(p, normal[prev], edgeAllowances[prev]),
      second = offset[i];
    const previousHem = edgeAllowances[prev] > 0 && mirroredHemEdges.has(prev);
    const nextHem = edgeAllowances[i] > 0 && mirroredHemEdges.has(i);
    if (previousHem !== nextHem) {
      const hem = previousHem ? prev : i,
        side = previousHem ? i : prev;
      const u = direction[hem],
        v = direction[side];
      const pivot = lineIntersection(p, u, offset[side], v);
      if (!pivot) throw new Error('A turned hem needs a distinct side seam at its end.');
      turns.push({ i, hem, side, step: previousHem ? 1 : -1 });
      return { incoming: pivot, outgoing: pivot };
    }
    const meet = lineIntersection(first, direction[prev], second, direction[i]);
    if (!meet) {
      if (dot(direction[prev], direction[i]) < 0)
        throw new Error('The outline doubles back at a corner.');
      return { incoming: first, outgoing: second };
    }
    // Bevel a long outward spike at an acute point. A concave intersection must
    // stay on its adjacent offset edges, where it can be checked for collapse.
    const convex = cross(direction[prev], direction[i]) * Math.sign(area) > 0;
    if (
      convex &&
      Math.hypot(meet.x - p.x, meet.y - p.y) >
        4 * Math.max(edgeAllowances[i], edgeAllowances[prev], epsilon)
    ) {
      return { incoming: first, outgoing: second };
    }
    return { incoming: meet, outgoing: meet };
  });

  // A curved offset can meet the fold several samples past the side's
  // endpoint. Clip only a monotone run of the same allowance outside the
  // fold. Otherwise a tangent extension could reverse a short cut segment.
  for (const { i, side, hem, step } of turns) {
    const height = (q: Point2D) => dot(minus(points[i], q), normal[hem]);
    let p = along(points[i], normal[side], edgeAllowances[side]);
    if (height(p) >= -epsilon) continue;
    const clipped = [i];
    for (let m = 1; m < n; m++) {
      const j = (i + step * m + n) % n;
      const { incoming, outgoing } = rawCorners[j];
      const q = step === 1 ? incoming : outgoing;
      const y = height(q), h = height(p);
      if (y <= h + epsilon)
        throw Error('A cutting edge collapses where the side meets the turn-up.');
      if (y >= 0) {
        const pivot = along(p, minus(q, p), -h / (y - h));
        for (const index of clipped) rawCorners[index] = { incoming: pivot, outgoing: pivot };
        break;
      }
      const beyond = step === 1 ? j : (j + n - 1) % n;
      if (mirroredHemEdges.has(beyond) || edgeAllowances[beyond] !== edgeAllowances[side] ||
          Math.hypot(incoming.x - outgoing.x, incoming.y - outgoing.y) > epsilon ||
          height(points[j]) >= edgeAllowances[hem])
        throw Error('Keep changes in the side allowance clear of the turn-up.');
      clipped.push(j);
      p = q;
    }
  }
  const corners = [...rawCorners];
  for (const { i, step, hem } of turns)
    corners[i] = trueTurn(rawCorners, i, step, normal[hem], edgeAllowances[hem], mirroredHemEdges);
  const cut: Point2D[] = [];
  function append(point: Point2D) {
    const last = cut.at(-1);
    if (!last || Math.hypot(last.x - point.x, last.y - point.y) > epsilon) cut.push(point);
  }
  for (let i = 0; i < n; i++) {
    const corner = corners[i],
      next = corners[(i + 1) % n];
    if (dot(minus(next.incoming, corner.outgoing), direction[i]) < -epsilon)
      throw new Error(
        'A cutting edge collapses at this allowance. Reduce the allowance or widen the curve.',
      );
    append(corner.incoming);
    corner.between?.forEach(append);
    append(corner.outgoing);
  }
  // A clipped span may wrap through the starting vertex.
  if (cut.length > 1 && cut[0] === cut.at(-1)) cut.pop();
  if (
    cut.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
    signedArea(cut) * area <= 0 ||
    hasCrossingBoundary(cut)
  )
    throw new Error(
      'The cutting outline overlaps itself. Reduce the allowance or widen the curve.',
    );
  return cut.map((p) => ({ x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) }));
}
