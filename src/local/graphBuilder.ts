import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  ConstructionFinish,
  ConstructionJoin,
  ConstructionMeasure,
  ConstructionRef,
  ConstructionSize,
  PatternPiece,
  Point2D,
} from '../types/pattern.ts';
import { cornerFillet, distance } from './geometryTools.ts';

export type EdgeRef = ConstructionRef;
export const rim = (piece: string, copy: number, start: number, end: number): Extract<EdgeRef, { kind: 'rim' }> => ({
  kind: 'rim',
  piece,
  copy,
  start,
  end,
});
export const line = (piece: string, copy: number, points: Point2D[]): EdgeRef => ({
  kind: 'line',
  piece,
  copy,
  points,
});
const lerp = (a: Point2D, b: Point2D, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const quad = (a: Point2D, b: Point2D, c: Point2D, t: number) => lerp(lerp(a, b, t), lerp(b, c, t), t);

interface TracedEdge {
  points: Point2D[];
  lengths: number[];
  length: number;
}
const cache = new WeakMap<Point2D[], TracedEdge[]>();
function trace(points: Point2D[]): TracedEdge {
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  return { points, lengths, length: lengths.at(-1) || 0 };
}
function boundary(piece: PatternPiece) {
  const points = piece.verticesMm;
  let edges = cache.get(points);
  if (edges) return edges;
  const corners = points.map((_, i) => cornerFillet(points, i));
  edges = points.map((p, i) => {
    const j = (i + 1) % points.length;
    if (piece.catalogDrawing || piece.geometry) return trace([p, points[j]]);
    const a = corners[i],
      b = corners[j];
    const pts = Array.from({ length: 9 }, (_, k) => quad(a.start, a.mid, a.end, 0.5 + k / 16));
    pts.push(...Array.from({ length: 9 }, (_, k) => quad(b.start, b.mid, b.end, k / 16)));
    return trace(pts);
  });
  cache.set(points, edges);
  return edges;
}
function at(t: TracedEdge, d: number) {
  const i = t.lengths.findIndex((length) => length >= d - 1e-10);
  if (i <= 0) return i === 0 ? t.points[0] : t.points.at(-1)!;
  return lerp(
    t.points[i - 1],
    t.points[i],
    (d - t.lengths[i - 1]) / (t.lengths[i] - t.lengths[i - 1] || 1),
  );
}
export function rangeEnd(start: number, end: number, n: number) {
  return end < start ? end + n : end;
}
function sections(ref: EdgeRef, p: PatternPiece) {
  if (ref.kind === 'line') {
    const edge = trace(ref.points);
    return [{ edge, from: 0, length: edge.length, start: 0 }];
  }
  const b = boundary(p),
    n = b.length,
    end = rangeEnd(ref.start, ref.end, n);
  if (
    !n ||
    !Number.isFinite(end) ||
    !Number.isFinite(ref.start) ||
    ref.start < 0 ||
    ref.start >= n ||
    end <= ref.start ||
    end - ref.start > n + 1e-6
  )
    throw new Error(`Invalid boundary interval on ${p.name}: ${ref.start}–${ref.end}.`);
  const segments = [];
  for (let i = Math.floor(ref.start); i < end; i++) {
    const edge = b[i % n],
      t0 = Math.max(0, ref.start - i),
      t1 = Math.min(1, end - i);
    segments.push({ edge, from: t0 * edge.length, length: (t1 - t0) * edge.length, start: i + t0 });
  }
  return segments;
}
export function measureRef(ref: EdgeRef, p: PatternPiece) {
  return sections(ref, p).reduce((sum, s) => sum + s.length, 0);
}
export function locateRef(ref: EdgeRef, p: PatternPiece, fraction: number) {
  const parts = sections(ref, p);
  let d = parts.reduce((sum, s) => sum + s.length, 0) * Math.max(0, Math.min(1, fraction));
  for (const part of parts) {
    if (d <= part.length + 1e-8 || part === parts.at(-1)) {
      const index = part.start + Math.min(part.length, Math.max(0, d)) / (part.edge.length || 1);
      return {
        point: at(part.edge, part.from + d),
        index: Math.abs(index - Math.round(index)) < 1e-9 ? Math.round(index) : index,
      };
    }
    d -= part.length;
  }
  throw new Error('Empty seam interval.');
}
/** Sample an actual seam, including precise positions at fractional endpoints. */
export function traceRef(ref: EdgeRef, piece: PatternPiece) {
  return sections(ref, piece).flatMap(({ edge, from, length }, i) => [
    ...(i ? [] : [at(edge, from)]),
    ...edge.points.filter((_, n) => edge.lengths[n] > from + 1e-9 && edge.lengths[n] < from + length - 1e-9),
    at(edge, from + length),
  ]);
}

export class GraphBuilder {
  readonly data: ConstructionSize;
  constructor(
    readonly pieces: PatternPiece[],
    readonly steps: AssemblyStep[],
    readonly spec: ConfirmedDraftSpec,
    size: string,
  ) {
    this.data = {
      size,
      brief: {
        constructionId: spec.constructionId,
        ...(spec.componentDesign && { componentDesign: structuredClone(spec.componentDesign) }),
        options: { ...spec.options },
        features: [...(spec.features || [])],
        closures: [...(spec.closures || [])],
        dimensions: { ...spec.scaleMm },
        measurements: { ...spec.measurements },
        fabric: spec.fabricType,
        fabricWidthMm: Number(spec.options?.fabricWidthMm ?? 1400),
        seamAllowanceMm: spec.seamAllowanceMm,
      },
      joins: [],
      finishes: [],
      measures: [],
      openings: [],
      blockers: [],
    };
  }
  p(key: string) {
    const p = this.pieces.find((p) => p.pieceKey === key);
    if (!p) throw new Error('Missing construction surface ' + key);
    return p;
  }
  n(key: string) {
    return this.p(key).verticesMm.length;
  }
  length(ref: EdgeRef) {
    return measureRef(ref, this.p(ref.piece));
  }
  point(ref: EdgeRef, fraction: number) {
    return locateRef(ref, this.p(ref.piece), fraction).point;
  }
  index(ref: EdgeRef, fraction: number) {
    return locateRef(ref, this.p(ref.piece), fraction).index;
  }
  join(
    label: string,
    a: EdgeRef,
    b: EdgeRef,
    step: string,
    options: Partial<
      Pick<ConstructionJoin, 'easeRatio' | 'orientation' | 'insertion' | 'overlay' | 'lane' | 'toleranceMm' | 'mechanics' | 'registerEnds' | 'correspondence' | 'connection'>
    > = {},
  ) {
    this.data.joins.push({ id: label, a, b, step, orientation: 'opposite', easeRatio: 1, ...options });
  }
  finish(
    ref: EdgeRef,
    kind: ConstructionFinish['kind'],
    label: string,
    step: string,
    allowanceMm?: number,
  ) {
    this.data.finishes.push({ ref, kind, label, step, allowanceMm });
  }
  dimension(
    label: string,
    targetMm: number,
    terms: ConstructionMeasure['terms'],
    comparison: ConstructionMeasure['comparison'] = 'exact',
    markLabel?: string,
  ) {
    this.data.measures.push({ label, targetMm, comparison, terms, ...(markLabel && {markLabel}) });
  }
  span(label: string, key: string, axis: 'width' | 'height', targetMm: number) {
    this.data.measures.push({
      label,
      targetMm,
      comparison: 'exact',
      terms: [],
      span: { piece: key, axis },
    });
  }
  opening(label: string, refs: EdgeRef[], minimumMm: number, step: string) {
    this.data.openings.push({ label, refs, minimumMm, step });
  }
  separateItem(piece: string, copy = 0) {
    (this.data.separateItems ??= []).push({ piece, copy });
  }
  block(reason: string) {
    this.data.blockers.push(reason);
  }
}
