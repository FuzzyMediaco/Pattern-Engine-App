import { z } from 'zod';

const coordinate = z.number().min(-30000).max(30000);
const point = z.object({ x: coordinate, y: coordinate }).strict();
const virtualCoordinate = z.number().min(-1e9).max(1e9);
const arcCenter = z.object({ x: virtualCoordinate, y: virtualCoordinate }).strict();
const edgeId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const edge = { id: edgeId, to: point };
const segment = z.discriminatedUnion('kind', [
  z.object({ ...edge, kind: z.literal('line') }).strict(),
  z.object({ ...edge, kind: z.literal('quadratic'), control: point }).strict(),
  z.object({ ...edge, kind: z.literal('cubic'), control1: point, control2: point }).strict(),
  z.object({ ...edge, kind: z.literal('arc'), center: arcCenter, radians: z.number().min(-Math.PI).max(Math.PI) }).strict(),
]);
export const geometrySchema = z.object({
  version: z.literal(1),
  start: point,
  edges: z.array(segment).min(2).max(120),
}).strict();

export type Geometry = z.infer<typeof geometrySchema>;
export type Edge = Geometry['edges'][number];
export type Point = Geometry['start'];
export const pt = (x: number, y: number): Point => ({ x, y });
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const lerp = (a: Point, b: Point, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const polar = (c: Point, r: number, t: number) => pt(c.x + r * Math.cos(t), c.y + r * Math.sin(t));
const precision = (n: number) => Number(n.toFixed(7));
const xy = (p: Point) => precision(p.x) + ' ' + precision(p.y);
const epsilon = 1e-5;

/** SVG is a derived view of the stored, ordered stitch curves. */
export function geometryPath(g: Geometry) {
  let from = g.start;
  const commands = g.edges.map((e) => {
    let command: string;
    if (e.kind === 'line') command = 'L';
    else if (e.kind === 'quadratic') command = 'Q ' + xy(e.control);
    else if (e.kind === 'cubic') command = 'C ' + xy(e.control1) + ' ' + xy(e.control2);
    else {
      const r = precision(distance(from, e.center));
      command = `A ${r} ${r} 0 0 ${e.radians > 0 ? 1 : 0}`;
    }
    from = e.to;
    return command + ' ' + xy(e.to);
  });
  return ['M ' + xy(g.start), ...commands, 'Z'].join(' ');
}

export function polygonPath(points: Point[]) {
  return 'M ' + points.map(xy).join(' L ') + ' Z';
}

/** Adaptive stitch samples are shared by seam walking, offsets, layout and preview.
 * Each curve gets a 0.025 mm length budget. Arcs also have a 0.015 mm sagitta limit. */
export function sampleGeometry(g: Geometry) {
  const maxVertices = 8192;
  const points: Point[] = [];
  const ranges = new Map<string, { start: number; end: number }>();
  function save(p: Point) {
    if (points.length >= maxVertices) throw new Error('This outline is too detailed. Split it into simpler panels.');
    points.push(p);
  }
  function bezier(control: Point[], lengthBudget: number, depth = 0) {
    const chord = distance(control[0], control.at(-1)!);
    const length = control.slice(1).reduce((sum, p, i) => sum + distance(p, control[i]), 0);
    const bend = control.slice(1, -1).reduce((max, p) => Math.max(max,
      Math.abs((control.at(-1)!.x - control[0].x) * (p.y - control[0].y) -
        (control.at(-1)!.y - control[0].y) * (p.x - control[0].x)) / Math.max(chord, epsilon)), 0);
    if (length - chord <= lengthBudget && bend <= 0.015 && chord > epsilon) {
      save(control[0]);
      return;
    }
    if (depth >= 16) throw new Error('A curve collapses or doubles back within the drafting tolerance.');
    const left = [control[0]], right = [control.at(-1)!];
    let row = control;
    while (row.length > 1) {
      row = row.slice(1).map((p, i) => lerp(row[i], p, 0.5));
      left.push(row[0]);
      right.unshift(row.at(-1)!);
    }
    bezier(left, lengthBudget / 2, depth + 1);
    bezier(right, lengthBudget / 2, depth + 1);
  }
  let from = g.start;
  for (const e of g.edges) {
    if (ranges.has(e.id)) throw new Error('Duplicate outline edge ' + e.id + '.');
    if (distance(from, e.to) < epsilon) throw new Error('Outline edge ' + e.id + ' has coincident endpoints.');
    const start = points.length;
    if (e.kind === 'line') save(from);
    else if (e.kind === 'arc') {
      const r = distance(from, e.center), angle = Math.atan2(from.y - e.center.y, from.x - e.center.x);
      const sweep = Math.abs(e.radians);
      if (r < epsilon || sweep < epsilon || distance(polar(e.center, r, angle + e.radians), e.to) > epsilon)
        throw new Error('Arc ' + e.id + ' has inconsistent endpoints or radius.');
      const angleMax = Math.sqrt(24 * 0.025 / (sweep * r));
      const sagittaMax = 2 * Math.acos(1 - Math.min(0.015 / r, 1));
      const n = 2 * Math.max(1, Math.ceil(sweep / (2 * Math.min(angleMax, sagittaMax))));
      for (let i = 0; i < n; i++) save(i ? polar(e.center, r, angle + e.radians * i / n) : from);
    } else {
      bezier(e.kind === 'quadratic' ? [from, e.control, e.to] : [from, e.control1, e.control2, e.to], 0.025);
    }
    ranges.set(e.id, { start, end: points.length });
    from = e.to;
  }
  if (distance(from, g.start) > epsilon) throw new Error('The stitch outline is open. Its last edge must end at its start.');
  return { points, ranges };
}

export function translateGeometry(g: Geometry, dx: number, dy: number): Geometry {
  const move = (p: Point) => pt(p.x + dx, p.y + dy);
  return {
    version: g.version,
    start: move(g.start),
    edges: g.edges.map((e): Edge => {
      const to = move(e.to);
      switch (e.kind) {
        case 'arc': return { ...e, to, center: move(e.center) };
        case 'quadratic': return { ...e, to, control: move(e.control) };
        case 'cubic': return { ...e, to, control1: move(e.control1), control2: move(e.control2) };
        case 'line': return { ...e, to };
      }
    }),
  };
}

export function geometryMatches(g: Geometry, points: Point[], path: string) {
  const sample = sampleGeometry(g).points;
  return geometryPath(g) === path && sample.length === points.length &&
    sample.every((p, i) => distance(p, points[i]) <= epsilon);
}
