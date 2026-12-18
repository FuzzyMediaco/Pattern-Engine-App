import {ShapeUtils, Vector2} from 'three';
import type {
  ConstructionJoin,
  ConstructionRef,
  PatternPiece,
  Point2D,
  UniversalPatternBundle,
} from '../types/pattern';
import {joinPath, selectionRole} from './unfoldAssembly';
import {triangulateSeam, type SeamOutline} from '../local/developable/clothMesh';

export type LayerFilter = 'all' | 'pair' | PatternPiece['fabricZone'];
export function inLayer(
  piece: PatternPiece,
  copy: number,
  filter: LayerFilter,
  selected: string | null,
  join?: ConstructionJoin,
) {
  if (filter === 'all') return true;
  if (filter === 'pair') return !selected || !!selectionRole(piece.pieceKey, copy, selected, join);
  return piece.fabricZone === filter;
}

export function rehearsalAvailable(join: ConstructionJoin) {
  return (
    join.a.kind === 'rim' &&
    join.b.kind === 'rim' &&
    !join.overlay &&
    !join.insertion &&
    (join.a.piece !== join.b.piece || join.a.copy !== join.b.copy)
  );
}

const distance = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);
function pathInfo(points: Point2D[]) {
  if (points.length < 2 || points.length > 4096) throw Error('Missing or dense boundary.');
  const arcs = [0];
  for (let i = 1; i < points.length; i++) arcs.push(arcs[i - 1] + distance(points[i], points[i - 1]));
  const length = arcs.at(-1)!;
  if (!(length > 0.5 && length <= 20000)) throw Error('Unusable dimensions.');
  function sample(f: number) {
    if (f <= 0) return points[0];
    if (f >= 1) return points[points.length - 1];
    const d = length * f;
    const n = arcs.findIndex((a) => a >= d);
    const t = (d - arcs[n - 1]) / (arcs[n] - arcs[n - 1]);
    const a = points[n - 1],
      b = points[n];
    return {x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y)};
  }
  // Keep corners in addition to evenly spaced stations. The same fractions
  // are inserted into both seam paths to preserve correspondence on curves.
  function fractions(intervals: number, limit: number) {
    const pending = [[0, points.length - 1]],
      candidates: number[] = [];
    while (pending.length) {
      const [start, end] = pending.pop()!;
      const a = points[start],
        b = points[end],
        dx = b.x - a.x,
        dy = b.y - a.y;
      let pivot = -1,
        worst = Math.max(0.35, length / 700);
      for (let i = start + 1; i < end; i++) {
        const p = points[i];
        const s = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(a.x + s * dx - p.x, a.y + s * dy - p.y);
        if (d > worst) {
          worst = d;
          pivot = i;
        }
      }
      if (pivot !== -1) {
        if (candidates.length >= limit) throw Error('Too many turns for a compact cloth study.');
        candidates.push(arcs[pivot] / length);
        pending.push([start, pivot], [pivot, end]);
      }
    }
    for (let i = 0; i <= intervals; i++) {
      const f = i / intervals;
      if (!candidates.some((other) => Math.abs(other - f) < 0.25 / intervals)) candidates.push(f);
    }
    return candidates;
  }
  return {length, sample, fractions};
}

function rail(piece: PatternPiece, ref: ConstructionRef, reverse: boolean) {
  if (ref.kind !== 'rim' || ref.copy >= piece.cutQty || ref.copy < 0) throw Error('No matching cut.');
  const end = ref.end % piece.verticesMm.length;
  const own = joinPath(ref, piece);
  const other = joinPath({...ref, start: end, end: ref.start}, piece);
  if (reverse) {
    own.reverse();
    other.reverse();
  }
  const path = pathInfo(own);
  const dx = own.at(-1)!.x - own[0].x,
    dy = own.at(-1)!.y - own[0].y;
  const chord = Math.hypot(dx, dy);
  // A nearly closed rim needs a mandrel, not a flat table.
  if (chord < 0.42 * path.length || path.length < 12) throw Error('Closed or narrow seam.');
  const back = pathInfo(other);
  function polygon(fractions: number[]) {
    const front = fractions.map((f) => path.sample(f));
    const backFractions = back
      .fractions(24, 38)
      .filter((f) => f > 0 && f < 1)
      .sort((a, b) => a - b);
    const points = [...front, ...backFractions.map((f) => back.sample(f))];
    const origin = {x: own[0].x + dx * 0.5, y: own[0].y + dy * 0.5};
    const facing = points.map((p) => {
      const x = p.x - origin.x,
        y = p.y - origin.y;
      return new Vector2((x * dx + y * dy) / chord, (dx * y - dy * x) / chord);
    });
    // Orient both fabric silhouettes to lie on the same side of the join.
    // This is a contact demonstration. The guide specifies face orientation.
    if (ShapeUtils.isClockWise(facing)) for (const p of facing) p.y *= -1;
    return facing;
  }
  return {polygon, path};
}

export function seamOutline(
  pattern: UniversalPatternBundle,
  join: ConstructionJoin,
  primary: string | null,
): SeamOutline | undefined {
  if (!rehearsalAvailable(join)) return;
  try {
    const a = pattern.pieces.find((piece) => piece.pieceKey === join.a.piece);
    const b = pattern.pieces.find((piece) => piece.pieceKey === join.b.piece);
    if (!a || !b) return;
    const first = rail(a, join.a, false),
      second = rail(b, join.b, join.orientation === 'opposite');
    const [low, high] = primary === b.pieceKey && a.pieceKey !== b.pieceKey ? [second, first] : [first, second];
    const spacing = Math.min(low.path.length, high.path.length);
    const fractions = [0, ...low.path.fractions(16, 24), ...high.path.fractions(16, 24), 1]
      .sort((x, y) => x - y)
      .filter((x, i, all) => !i || (x - all[i - 1]) * spacing > 0.25);
    if (fractions.at(-1)! < 1) fractions[fractions.length - 1] = 1;
    const lift = Math.max(18, Math.min(185, Math.max(a.widthMm, a.heightMm, b.widthMm, b.heightMm) * 0.26));
    return {lower: low.polygon(fractions), upper: high.polygon(fractions), fractions, lift};
  } catch {
    return;
  }
}

// Synchronous entry point for offline diagnostics and tests.
export function seamRig(pattern: UniversalPatternBundle, join: ConstructionJoin, primary: string | null) {
  const outline = seamOutline(pattern, join, primary);
  try {
    return outline ? triangulateSeam(outline) : undefined;
  } catch {
    return;
  }
}

export function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return false;
  }
}
