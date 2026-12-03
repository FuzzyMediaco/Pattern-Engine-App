import type { z } from 'zod';
import { computePolygonAreaSigned } from '../geometryTools';
import { hasCrossingBoundary } from '../offsetBoundaries';
import { containsPlacement } from '../surfaceContainment';
import { curveLength, curves, walkCurve, type Curve } from './cadCurves';
import type { CadCut, CadJoint, CadProgram, EdgeHandle, EdgeInterval, OutlineExpression, PointExpression, Scalar, stockSchema } from './cadProgramSchema';
import { geometrySchema, pt, sampleGeometry, type Edge, type Geometry, type Point } from './geometry';

export class CadConstraint extends Error {
  constructor(
    readonly constraint: string,
    message: string,
    readonly details: { operation?: string; piece?: string; actual?: number; expected?: number; repair?: string[] } = {},
  ) {
    super(message);
    this.name = 'CadConstraint';
  }
}

export function uniqueById<T extends { id: string }>(items: T[], kind: string): Map<string, T> {
  const result = new Map(items.map(value => [value.id, value]));
  if (result.size !== items.length) throw new CadConstraint('duplicate-id', 'Assign a distinct ID to each ' + kind + '.');
  return result;
}

export function parameterResolver(parameters: CadProgram['parameters']) {
  const inputs = uniqueById(parameters, 'measurement parameter');
  const values = new Map<string, number>();
  const active = new Set<string>();
  const resolve = (input: Scalar): number => {
    if (typeof input === 'number') return input;
    const value = lookup(input.ref) * (input.scale ?? 1) + (input.offset ?? 0);
    if (!Number.isFinite(value) || Math.abs(value) > 30_000)
      throw new CadConstraint('parameter-range', 'The resolved dimension for ' + input.ref + ' is outside ±30,000 mm.');
    return value;
  };
  function lookup(id: string): number {
    const known = values.get(id);
    if (known !== undefined) return known;
    const parameter = inputs.get(id);
    if (!parameter) throw new CadConstraint('unknown-parameter', 'There is no measurement parameter called ' + id + '.');
    if (active.has(id)) throw new CadConstraint('parameter-cycle', 'Measurement parameters contain a dependency cycle at ' + id + '.');
    if (parameter.locked && typeof parameter.value !== 'number')
      throw new CadConstraint('locked-dependency', 'A locked measurement needs a recorded numeric value.');
    active.add(id);
    const value = resolve(parameter.value);
    active.delete(id);
    values.set(id, value);
    return value;
  }
  for (const id of inputs.keys()) lookup(id);
  return resolve;
}

export interface CadMark {
  id: string;
  type: 'placement' | 'fold' | 'opening' | 'slit' | 'hem-fold';
  points: Point[];
  copy?: number;
  label?: string;
}
export interface ResolvedCut {
  definition: CadCut;
  geometry: Geometry;
  points: Point[];
  ranges: ReturnType<typeof sampleGeometry>['ranges'];
  chain: Curve[];
  lengths: Map<string, number>;
  intervals: Map<string, EdgeInterval>;
  marks: Map<string, CadMark>;
  origin: Point;
  grain?: [Point, Point];
}

export const cutInstances = (definition: CadCut) => definition.quantity * (definition.foldEdge ? 2 : 1);
export interface FeatureEvidence {
  id: string;
  operation: string;
  pieces: string[];
  edges?: EdgeHandle[];
  marks?: string[];
  details?: string;
  lengthMm?: number;
  takeUpMm?: number;
  hardware?: { item: string; spec: string; quantity: number };
  instruction?: string;
  stage?: 'flat-prep' | 'after-joins';
  dart?: { edge: EdgeHandle; leg1: Point; leg2: Point; tip: Point };
  allowance?: { edge: EdgeHandle; mm: number; hem: boolean; turns: 1 | 2 };
  autoHems?: { edge: EdgeHandle; mm: number }[];
  sharedDart?: boolean;
  automaticJoints?: CadJoint[];
  automaticFinishes?: CadProgram['finishes'];
  opening?: EdgeHandle;
}

export class CadState {
  readonly pieces = new Map<string, ResolvedCut>();
  readonly reports = new Map<string, FeatureEvidence>();
  readonly materials: Map<string, z.infer<typeof stockSchema>>;
  readonly mm: (scalar: Scalar) => number;
  constructor(program: Pick<CadProgram, 'parameters' | 'materials'>) {
    this.materials = uniqueById(program.materials, 'material');
    if (new Set(program.materials.map(material=>material.label.toLowerCase())).size !== this.materials.size)
      throw new CadConstraint('duplicate-stock-name','Give each distinct fabric or reinforcement stock its own material label.');
    this.mm = parameterResolver(program.parameters);
  }

  point = (p: PointExpression): Point => pt(this.mm(p.x), this.mm(p.y));

  geometry(expression: OutlineExpression): Geometry {
    return {
      version: 1, start: this.point(expression.start),
      edges: expression.edges.map((edge): Edge => {
        const to = this.point(edge.to);
        if (edge.kind === 'arc') return { ...edge, to, center: this.point(edge.center) };
        if (edge.kind === 'quadratic') return { ...edge, to, control: this.point(edge.control) };
        if (edge.kind === 'cubic') return { ...edge, to, control1: this.point(edge.control1), control2: this.point(edge.control2) };
        return { ...edge, to };
      }),
    };
  }

  piece(id: string, copy = 0) {
    const piece = this.pieces.get(id);
    if (!piece || copy < 0 || copy >= cutInstances(piece.definition))
      throw new CadConstraint('unknown-instance', 'No physical copy ' + (copy + 1) + ' for ' + id + '.', { piece: id });
    return piece;
  }

  addCut(definition: CadCut, geometry: Geometry, aliases: EdgeInterval[] = []) {
    const { id } = definition;
    if (this.pieces.has(id)) throw new CadConstraint('duplicate-piece', 'Piece ' + id + ' is already defined.', { piece: id });
    if (this.pieces.size >= 64) throw new CadConstraint('piece-limit', 'A program may draft up to 64 distinct cut outlines.');
    if (!this.materials.has(definition.material))
      throw new CadConstraint('unknown-material', 'Assign a declared material to ' + id + '.', { piece: id });
    if (definition.mirror && (definition.quantity % 2 || definition.foldEdge))
      throw new CadConstraint('cut-quantity', 'Mirror pairs require even cut quantity and a full template.', { piece: id });
    const parsed = geometrySchema.safeParse(geometry);
    if (!parsed.success) throw new CadConstraint('outline-schema', 'Piece ' + id + ' has an outline outside the drafting limits.', { piece: id });
    let sampled: ReturnType<typeof sampleGeometry>;
    try { sampled = sampleGeometry(parsed.data); }
    catch (error) {
      throw new CadConstraint('outline-curve', String((error as Error).message), { piece: id, repair: ['inspect outline joints and control points'] });
    }
    const { points, ranges } = sampled;
    if (Math.abs(computePolygonAreaSigned(points)) < 10 || hasCrossingBoundary(points))
      throw new CadConstraint('outline-boundary', 'The stitch outline crosses itself or encloses too little material.', { piece: id });
    const chain = curves(parsed.data);
    const grain = definition.grain?.map(this.point) as [Point, Point] | undefined;
    if (grain && !containsPlacement(points, grain, .15))
      throw new CadConstraint('grain-outside', 'The specified grainline lies outside ' + id + '.', { piece: id });
    const piece: ResolvedCut = {
      definition, geometry: parsed.data, points, ranges, chain, grain,
      lengths: new Map(), intervals: new Map(), marks: new Map(),
      origin: pt(Math.min(...points.map(p => p.x)), Math.min(...points.map(p => p.y))),
    };
    this.pieces.set(id, piece);
    for (const interval of aliases) this.addInterval(id, interval);
    return piece;
  }

  addInterval(id: string, interval: EdgeInterval) {
    const piece = this.piece(id);
    if (piece.intervals.has(interval.id) || piece.ranges.has(interval.id) || piece.marks.has(interval.id))
      throw new CadConstraint('duplicate-edge', 'The edge handle ' + interval.id + ' is already used on ' + id + '.', { piece: id });
    this.interval(piece, interval.first, interval.last);
    piece.intervals.set(interval.id, interval);
  }

  addMark(id: string, mark: CadMark) {
    const piece = this.piece(id, mark.copy ?? 0);
    if (piece.marks.has(mark.id) || piece.ranges.has(mark.id) || piece.intervals.has(mark.id))
      throw new CadConstraint('duplicate-mark', 'A handle for ' + mark.id + ' is already defined on ' + id + '.', { piece: id });
    const length = mark.points.slice(1).reduce((sum,point,i)=>sum+Math.hypot(point.x-mark.points[i].x,point.y-mark.points[i].y),0);
    if (length < .05) throw new CadConstraint('mark-degenerate','A construction mark must have measured length.',{piece:id});
    // A generated hem guide lies in the cut extension. Its complete span
    // is checked against the independently recomputed cutting boundary.
    if (mark.type!=='hem-fold' && !containsPlacement(piece.points, mark.points, .12))
      throw new CadConstraint('mark-outside', 'The ' + mark.id + ' mark leaves the fabric on ' + id + '.', { piece: id });
    piece.marks.set(mark.id, mark);
  }

  interval(piece: ResolvedCut, first: string, last = first) {
    const a = piece.chain.findIndex(c => c.edge.id === first);
    const b = piece.chain.findIndex(c => c.edge.id === last);
    if (a < 0 || b < 0) throw new CadConstraint('unknown-edge', 'No outlined edge ' + (a < 0 ? first : last) + ' on ' + piece.definition.id + '.', { piece: piece.definition.id });
    return b >= a ? piece.chain.slice(a, b + 1) : [...piece.chain.slice(a), ...piece.chain.slice(0, b + 1)];
  }

  edge(handle: EdgeHandle) {
    const piece = this.piece(handle.piece, handle.copy);
    const mark = piece.marks.get(handle.edge);
    if (mark) {
      if (mark.copy !== undefined && mark.copy !== handle.copy)
        throw new CadConstraint('wrong-copy', 'This mark is registered to a different physical copy.', { piece: handle.piece });
      const chain = mark.points.slice(1).map((to, i): Curve => ({
        start: mark.points[i], edge: { id: mark.id, kind: 'line', to },
      }));
      const length = chain.reduce((sum, curve) => sum + curveLength(curve), 0);
      return { piece, mark, chain, length, at: (fraction: number) => walkCurve(chain, length * fraction) };
    }
    const span = piece.intervals.get(handle.edge);
    const chain = this.interval(piece, span?.first ?? handle.edge, span?.last);
    let whole = piece.lengths.get(handle.edge);
    if (whole === undefined) {
      whole = chain.reduce((sum, curve) => sum + curveLength(curve), 0);
      piece.lengths.set(handle.edge, whole);
    }
    const from = span?.from ?? 0, to = span?.to ?? 1;
    return { piece, span, chain, length: whole * (to - from), at: (fraction: number) => walkCurve(chain, whole * (from + (to - from) * fraction)) };
  }
}
