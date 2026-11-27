import { computeEdgeArcLength } from '../server/geometryTools.ts';
import type { PatternPiece, Point2D, SeamEdgeDef, UniversalPatternBundle } from '../types/pattern';

const round = (value: number) => Math.round(value * 100) / 100;
const distance = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);

// Preserve printed scale and axis orientation; translation, vertex order, and
// extra vertices on a straight edge do not represent a change in shape.
function outline(points: Point2D[]) {
  const anchor = points.reduce((best, p, i) => {
    const q = points[best];
    return p.x < q.x || (p.x === q.x && p.y < q.y) ? i : best;
  }, 0);
  const ordered = points.slice(anchor).concat(points.slice(0, anchor));
  const lengths = [0];
  let twiceArea = 0;
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i],
      b = ordered[(i + 1) % ordered.length];
    lengths.push(lengths[i] + distance(a, b));
    twiceArea += a.x * b.y - a.y * b.x;
  }
  const perimeter = lengths[lengths.length - 1];
  let edge = 0;
  const samples = Array.from({ length: 96 }, (_, i) => {
    const at = (i * perimeter) / 96;
    while (edge < ordered.length - 1 && lengths[edge + 1] <= at) edge++;
    const start = ordered[edge],
      end = ordered[(edge + 1) % ordered.length];
    const portion = (at - lengths[edge]) / (lengths[edge + 1] - lengths[edge] || 1);
    return {
      x: start.x - ordered[0].x + (end.x - start.x) * portion,
      y: start.y - ordered[0].y + (end.y - start.y) * portion,
    };
  });
  return { area: Math.abs(twiceArea / 2), perimeter, samples };
}

function measuredSeam(piece: PatternPiece, edge: SeamEdgeDef): number | null {
  const vertices = piece.verticesMm;
  if (!vertices[edge.startVertexIdx] || !vertices[edge.endVertexIdx]) return null;
  if (!piece.catalogDrawing) return computeEdgeArcLength(vertices, edge.startVertexIdx, edge.endVertexIdx);
  // Authored panels retain the exact native polygon edges. Follow the declared
  // direction, including a seam that travels more than halfway around a piece.
  let length = 0;
  for (let i = edge.startVertexIdx; i !== edge.endVertexIdx; ) {
    const next = (i + 1) % vertices.length;
    length += distance(vertices[i], vertices[next]);
    i = next;
  }
  return length;
}

function seamDifferences(a: PatternPiece, b: PatternPiece) {
  const makeMap = (piece: PatternPiece) =>
    new Map(piece.seamEdges.map((edge) => [edge.edgeName, measuredSeam(piece, edge)]));
  const current = makeMap(a),
    reference = makeMap(b);
  return Array.from(new Set([...current.keys(), ...reference.keys()])).map((name) => {
    const activeMm = current.get(name) ?? null;
    const referenceMm = reference.get(name) ?? null;
    return {
      name,
      activeMm: activeMm === null ? null : round(activeMm),
      referenceMm: referenceMm === null ? null : round(referenceMm),
      deltaMm: activeMm === null || referenceMm === null ? null : round(activeMm - referenceMm),
    };
  });
}

export function compareOutlines(active: Point2D[], reference: Point2D[]) {
  const a = outline(active),
    b = outline(reference);
  let forward = 0,
    reversed = 0;
  for (let i = 0; i < a.samples.length; i++) {
    forward = Math.max(forward, distance(a.samples[i], b.samples[i]));
    reversed = Math.max(
      reversed,
      distance(a.samples[i], b.samples[(b.samples.length - i) % b.samples.length]),
    );
  }
  return {
    perimeterDeltaMm: round(a.perimeter - b.perimeter),
    areaDeltaMm2: round(a.area - b.area),
    maxOutlineDeviationMm: round(Math.min(forward, reversed)),
  };
}

function measurePair(active: PatternPiece, reference: PatternPiece) {
  return {
    name: active.name,
    referenceName: reference.name,
    pieceKey: active.pieceKey,
    widthDeltaMm: round(active.widthMm - reference.widthMm),
    heightDeltaMm: round(active.heightMm - reference.heightMm),
    ...compareOutlines(active.verticesMm, reference.verticesMm),
    cutCountDelta: active.cutQty - reference.cutQty,
    foldChanged: active.cutOnFold !== reference.cutOnFold,
    notchCountDelta: active.notches.length - reference.notches.length,
    dartCountDelta: active.darts.length - reference.darts.length,
    seams: seamDifferences(active, reference),
  };
}

export function comparePatterns(active: UniversalPatternBundle, reference: UniversalPatternBundle) {
  const remaining = new Map(reference.pieces.map((piece) => [piece.pieceKey, piece]));
  const added: string[] = [];
  const matched: ReturnType<typeof measurePair>[] = [];
  const normalizeName = (name: string) => name.trim().toLowerCase();
  const activeKeys = new Set(active.pieces.map((piece) => piece.pieceKey));
  for (const piece of active.pieces) {
    let other = remaining.get(piece.pieceKey);
    if (!other) {
      const candidates = Array.from(remaining.values()).filter(
        (item) => !activeKeys.has(item.pieceKey) && normalizeName(item.name) === normalizeName(piece.name),
      );
      if (
        candidates.length === 1 &&
        active.pieces.filter((p) => normalizeName(p.name) === normalizeName(piece.name)).length === 1
      )
        other = candidates[0];
    }
    if (other) {
      matched.push(measurePair(piece, other));
      remaining.delete(other.pieceKey);
    } else added.push(piece.name);
  }
  return {
    format: 'pattern-engine-geometry-comparison-v1',
    activeId: active.id,
    activeTitle: active.title,
    referenceId: reference.id,
    referenceTitle: reference.title,
    method:
      'Active minus reference, in millimetres. Sampled stitch-line polygons are aligned at their leftmost, uppermost vertex. Named seam lengths use the shorter boundary arc between their endpoints.',
    allowanceDeltaMm: round(active.seamAllowanceMm - reference.seamAllowanceMm),
    added,
    removed: Array.from(remaining.values(), (p) => p.name),
    matched,
  };
}
