import { distance, polar, pt, type Edge, type Geometry, type Point } from './geometry';

export type Curve = { start: Point; edge: Edge };

const lerp = (a: Point, b: Point, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

export function curves(g: Geometry): Curve[] {
  return g.edges.map((edge, i) => ({ start: i ? g.edges[i - 1].to : g.start, edge }));
}

function controls({ start, edge }: Curve): Point[] {
  if (edge.kind === 'cubic') return [start, edge.control1, edge.control2, edge.to];
  if (edge.kind === 'quadratic') return [start, edge.control, edge.to];
  return [start, edge.to];
}

function divide(row: Point[], t: number) {
  const left = [row[0]], right = [row.at(-1)!];
  while (row.length > 1) {
    row = row.slice(1).map((p, i) => lerp(row[i], p, t));
    left.push(row[0]);
    right.unshift(row.at(-1)!);
  }
  return { left, right, at: left.at(-1)! };
}

export function curvePoint(curve: Curve, t: number): Point {
  if (t === 0) return curve.start;
  if (t === 1) return curve.edge.to;
  const { start, edge } = curve;
  if (edge.kind === 'arc') {
    return polar(edge.center, distance(start, edge.center),
      Math.atan2(start.y - edge.center.y, start.x - edge.center.x) + edge.radians * t);
  }
  return divide(controls(curve), t).at;
}

export function splitCurve(curve: Curve, t: number): [Curve, Curve] {
  if (!Number.isFinite(t) || t <= 0 || t >= 1) throw Error('Split must be inside the curve.');
  const { edge, start } = curve;
  if (edge.kind === 'arc') {
    const at = curvePoint(curve, t);
    return [{ start, edge: { ...edge, to: at, radians: edge.radians * t } },
      { start: at, edge: { ...edge, radians: edge.radians * (1 - t) } }];
  }
  const { left, right } = divide(controls(curve), t);
  const apply = (points: Point[]): Curve => {
    const to = points.at(-1)!;
    const next = edge.kind === 'cubic' ? { ...edge, control1: points[1], control2: points[2], to }
      : edge.kind === 'quadratic' ? { ...edge, control: points[1], to } : { ...edge, to };
    return { start: points[0], edge: next };
  };
  return [apply(left), apply(right)];
}

export function trimCurve(curve: Curve, from: number, to: number): Curve {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > 1 || from >= to) throw Error('Invalid curve interval.');
  const right = from > 0 ? splitCurve(curve, from)[1] : curve;
  return to < 1 ? splitCurve(right, (to - from) / (1 - from))[0] : right;
}

/** Bound Bézier arc length by chord and control polygon lengths. */
export function curveLength(curve: Curve, tolerance = .01): number {
  const { start, edge } = curve;
  if (edge.kind === 'line') return distance(start, edge.to);
  if (edge.kind === 'arc') return distance(start, edge.center) * Math.abs(edge.radians);
  function length(points: Point[], budget: number, depth: number): number {
    const lo = distance(points[0], points.at(-1)!);
    const hi = points.slice(1).reduce((sum, point, i) => sum + distance(point, points[i]), 0);
    if (hi - lo <= 2 * budget) return (lo + hi) / 2;
    if (depth >= 16) throw Error('Curve length did not converge inside drafting tolerance.');
    const { left, right } = divide(points, .5);
    return length(left, budget / 2, depth + 1) + length(right, budget / 2, depth + 1);
  }
  return length(controls(curve), tolerance, 0);
}

export function walkCurve(chain: Curve[], mm: number): Point {
  if (!chain.length || !Number.isFinite(mm) || mm < -1e-7) throw Error('Curve station is outside its edge.');
  let remaining = Math.max(0, mm);
  for (const [i, curve] of chain.entries()) {
    const length = curveLength(curve);
    if (remaining <= length + 1e-7) {
      if (curve.edge.kind === 'line' || curve.edge.kind === 'arc') return curvePoint(curve, Math.min(1, remaining / length));
      if (!remaining) return curve.start;
      if (Math.abs(length - remaining) <= 1e-7) return curve.edge.to;
      let lo = 0, hi = 1;
      for (let step = 0; step < 22; step++) {
        const mid = (lo + hi) / 2;
        if (curveLength(trimCurve(curve, 0, mid)) < remaining) lo = mid;
        else hi = mid;
      }
      return curvePoint(curve, (lo + hi) / 2);
    }
    remaining -= length;
    if (i === chain.length - 1 && remaining <= 1e-6) return curve.edge.to;
  }
  throw Error('Curve station is outside its edge.');
}

export function mapOutline(geometry: Geometry, point: (p: Point) => Point, reflected = false): Geometry {
  return {
    version: 1, start: point(geometry.start),
    edges: geometry.edges.map(edge => {
      const to = point(edge.to);
      switch (edge.kind) {
        case 'arc': return { ...edge, to, center: point(edge.center), radians: reflected ? -edge.radians : edge.radians };
        case 'cubic': return { ...edge, to, control1: point(edge.control1), control2: point(edge.control2) };
        case 'quadratic': return { ...edge, to, control: point(edge.control) };
        case 'line': return { ...edge, to };
      }
    }),
  };
}
