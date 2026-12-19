import { distance, pt, type Point } from '../local/developable/geometry';
import { movePath, splitCurve, tangent, type Curve } from './curves';

const eps = 1e-7;
export const along = (q: Point, origin: Point, axis: Point) =>
  (q.x - origin.x) * axis.x + (q.y - origin.y) * axis.y;

// Project onto the given axis. Extrema bound monotone spans, so bracketing
// each span finds every root, even when a curve doubles back between samples.
function extrema({ start, edge: e }: Curve, axis: Point) {
  const p = (q: Point) => along(q, start, axis);
  if (e.kind === 'line') return [];
  if (e.kind === 'arc') {
    const angle = Math.atan2(axis.y, axis.x) - Math.atan2(start.y - e.center.y, start.x - e.center.x);
    return [-3, -2, -1, 0, 1, 2, 3].map(k => (angle + k * Math.PI) / e.radians);
  }
  if (e.kind === 'quadratic') return [p(e.control) / (2 * p(e.control) - p(e.to))];
  const a = p(e.control1), b = p(e.control2) - a, d = p(e.to) - p(e.control2);
  // First derivative, divided by 3, is A t² + 2 B t + a.
  const A = a - 2 * b + d, B = b - a;
  if (Math.abs(A) < 1e-12) return [-a / (2 * B)];
  const disc = B * B - A * a;
  if (disc < 0) return [];
  const q = -B - (B < 0 ? -1 : 1) * Math.sqrt(disc);
  return q ? [q / A, a / q] : [0];
}

function cuts(c: Curve, origin: Point, axis: Point, at: number) {
  const stops = [0, ...extrema(c, axis).filter(t => t > 0 && t < 1).sort((a, b) => a - b), 1];
  const height = (t: number) => along(splitCurve(c, t)[0].edge.to, origin, axis) - at;
  const roots: number[] = [];
  for (const [i, t] of stops.entries()) {
    const y = height(t);
    if (Math.abs(y) <= eps) roots.push(t);
    if (!i) continue;
    let lo = stops[i - 1], hi = t;
    const x = height(lo);
    if (Math.abs(x) <= eps || Math.abs(y) <= eps || x * y >= 0) continue;
    for (let j = 0; j < 52; j++) {
      const mid = (lo + hi) / 2;
      if (x * height(mid) > 0) lo = mid;
      else hi = mid;
    }
    roots.push((lo + hi) / 2);
  }
  return roots;
}

function slope(c: Curve, t: number, axis: Point) {
  const v = tangent(c, t);
  return (v.x * axis.x + v.y * axis.y) / (Math.hypot(v.x, v.y) || 1);
}

/** A slash must traverse a single continuous strip of cloth. Reject a
 * re-entrant edge, grazing contact and ambiguous exits through a corner. */
export function slashExit(path: Curve[], index: number, origin: Point, u: Point, v: Point, at: number) {
  const hits = path.flatMap((c, k) => k === index ? [] : cuts(c, origin, u, at).map(t => {
    const [before, after] = splitCurve(c, t);
    return { k, t, before, after, depth: along(after.start, origin, v) };
  })).filter(hit => hit.depth > eps);
  const h = hits[0];
  if (hits.length !== 1 || h.t <= eps || h.t >= 1 - eps || slope(path[h.k], h.t, u) >= -eps)
    throw Error('Move the station so the slash crosses one exit edge clear of corners and tangencies.');
  return h;
}

// A rigid turn-up mark intersects both sides at its actual sewing depth.
// Check the entire allowance fits, even though the stitching is shallower.
export function turnHit(c: Curve, origin: Point, v: Point, depth: number, allowance: number) {
  const roots = cuts(c, origin, v, depth);
  const limit = cuts(c, origin, v, allowance);
  if (roots.length !== 1 || limit.length !== 1 || Math.abs(slope(c, roots[0], v)) <= eps ||
      Math.abs(slope(c, limit[0], v)) <= eps)
    throw Error('Shorten the turn-up to meet both adjacent seams once, clear of tangencies.');
  return splitCurve(c, roots[0])[0].edge.to;
}

/** Preserve the side's native shape and sweep relative to its chord.
 * Its new walk is measured again when the panel is registered. */
export function refitSide(c: Curve, from: Point, to: Point) {
  const x = c.edge.to.x - c.start.x, y = c.edge.to.y - c.start.y;
  const X = to.x - from.x, Y = to.y - from.y;
  if (distance(from, to) < eps || x * x + y * y < eps)
    throw Error('Keep the shaped side clear of its far endpoint.');
  const cos = (X * x + Y * y) / (x * x + y * y);
  const sin = (Y * x - X * y) / (x * x + y * y);
  const moved = movePath([c], q => pt(
    from.x + cos * (q.x - c.start.x) - sin * (q.y - c.start.y),
    from.y + sin * (q.x - c.start.x) + cos * (q.y - c.start.y),
  ))[0];
  return { ...moved.edge, to };
}
