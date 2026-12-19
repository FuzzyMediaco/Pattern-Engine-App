import type {
  ConstructionSize,
  ConstructionMeasure,
  PatternPiece,
  Point2D as Point,
  UniversalPatternBundle as Pattern,
} from '../types/pattern';
import { traceRef } from '../local/graphBuilder';
import { measurePath } from '../engineering/stitchMotion';
import type { Copy } from './timeline';

export type MeasuredRun = { copy: Copy; path: Point[]; length: number };
export type FitMeasure = { label: string; targetMm: number; runs: MeasuredRun[] };
export type Adjustment = { targetMm: number; limitMm: number };
export type Swatch = { length: number; stretched: number };

// A filled-in dimension or a piece's bounding box alone never authorizes
// a demonstration. Re-walk each contributor in the selected size.
function registered(pattern: Pattern, m: ConstructionMeasure): MeasuredRun[] | undefined {
  if (m.comparison !== 'exact' || !m.terms.length || !Number.isFinite(m.targetMm) || m.targetMm <= 0) return;
  const runs: MeasuredRun[] = [];
  for (const { ref, factor } of m.terms) {
    const piece = pattern.pieces.find((p) => p.pieceKey === ref.piece);
    if (!piece || ref.copy < 0 || ref.copy >= piece.cutQty || (factor ?? 1) !== 1) return;
    try {
      const path = traceRef(ref, piece),
        length = measurePath(path).total;
      if (length <= 0) return;
      runs.push({ path, length, copy: { piece, copy: ref.copy } });
    } catch {
      return;
    }
  }
  if (Math.abs(runs.reduce((sum, r) => sum + r.length, 0) - m.targetMm) <= 0.05) return runs;
}

export function teachingPaths(pattern: Pattern, graph?: ConstructionSize) {
  const fit: FitMeasure[] = [],
    stitching: { label: string; run: MeasuredRun }[] = [];
  for (const m of graph?.measures ?? []) {
    const stitch = m.markLabel && /^(stay[- ]?stitch|baste)\b/i.test(m.markLabel);
    if (!stitch && !/\b(chest|bust|shoulder|sleeve|inseam|hip)\b/i.test(m.label)) continue;
    const runs = registered(pattern, m);
    if (!runs) continue;
    if (stitch) {
      for (const run of runs) {
        const { piece, copy } = run.copy;
        if (
          piece.constructionMarks?.some(
            (mark) =>
              mark.label === m.markLabel &&
              (mark.copy == null || mark.copy === copy) &&
              mark.points.length === run.path.length &&
              mark.points.every((p, i) => Math.hypot(run.path[i].x - p.x, run.path[i].y - p.y) < 0.02),
          )
        )
          stitching.push({ label: m.markLabel!, run });
      }
    } else if (runs.length >= 2 && /finished/i.test(m.label))
      fit.push({ label: m.label, targetMm: m.targetMm, runs });
  }
  const shellKeys = new Set(
    fit.flatMap((m) =>
      m.runs.filter((r) => r.copy.piece.fabricZone === 'Main').map((r) => r.copy.piece.pieceKey),
    ),
  );
  const seams =
    graph?.joins.filter(
      (j) =>
        !j.overlay &&
        j.a.kind === 'rim' &&
        j.b.kind === 'rim' &&
        shellKeys.has(j.a.piece) &&
        shellKeys.has(j.b.piece) &&
        (!j.mechanics || ['ease', 'match'].includes(j.mechanics)),
    ) ?? [];
  return { fit, stitching, shellKeys, seams };
}

// Intersect a straight cross-grain line with a paper outline. Skip forks,
// shaped gussets and ambiguous intersections. Keep seam allowances on both sides.
export function crossLine(piece: PatternPiece, run: MeasuredRun) {
  const edge = piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : piece.verticesMm;
  if (
    run.path.length !== 2 ||
    Math.abs(run.path[0].x - run.path[1].x) > 0.05 ||
    Math.abs(piece.grainlineStart.x - piece.grainlineEnd.x) > 0.05 ||
    run.length < 150
  )
    return;
  const y = Math.min(run.path[0].y, run.path[1].y) + run.length * 0.65;
  const points = edge
    .flatMap((a, i) => {
      const b = edge[(i + 1) % edge.length];
      if (a.y > y === b.y > y) return [];
      return [{ x: a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), y }];
    })
    .sort((a, b) => a.x - b.x);
  if (points.length === 2 && points[0].x < run.path[0].x && points[1].x > run.path[0].x) return points;
}

export function pairedAdjustment(measures: FitMeasure[]) {
  // Both measured lengths must end at the very same fixed extension (for
  // example, the folded cuff). Never change this extension or a zipper edge.
  const candidates = measures.filter((m) => m.runs.length === 2 && /sleeve/i.test(m.label));
  const shell = candidates.find((m) => m.runs[0].copy.piece.fabricZone === 'Main');
  if (!shell) return;
  const fixed = shell.runs[1];
  const lining = candidates.find(
    (m) =>
      m.runs[0].copy.piece.fabricZone === 'Lining' &&
      m.runs[1].copy.piece === fixed.copy.piece &&
      m.runs[1].copy.copy === fixed.copy.copy &&
      Math.abs(m.runs[1].length - fixed.length) < 0.05 &&
      Math.abs(m.targetMm - shell.targetMm) < 0.05,
  );
  if (!lining) return;
  const pair = [shell.runs[0], lining.runs[0]];
  const paths = pair.map((r) => crossLine(r.copy.piece, r));
  if (paths.some((p) => !p)) return;
  return {
    copies: pair.map((r) => r.copy),
    paths: paths as Point[][],
    adjustment: { targetMm: shell.targetMm, limitMm: Math.min(30, Math.floor(pair[0].length * 0.08)) },
  };
}

export function swatches(copies: Copy[]) {
  const samples = new Map<string, { copies: Copy[]; swatch: Swatch; paths: Point[][] }>();
  for (const copy of copies) {
    const { piece } = copy;
    const label = piece.materialSpec ?? '';
    const stretch = Number(label.match(/(\d+(?:\.\d+)?)%\s+(?:recoverable\s+)?crosswise stretch/i)?.[1]);
    const mark = piece.constructionMarks?.find(
      (m) =>
        m.kind === 'stretch' &&
        (m.copy == null || m.copy === copy.copy) &&
        m.points.length >= 2 &&
        measurePath(m.points).total > 0,
    );
    if (!mark || !(stretch > 0 && stretch <= 300)) continue;
    const key = piece.materialGroup + '|' + label;
    const sample = samples.get(key) ?? {
      copies: [],
      swatch: { length: 100, stretched: 100 + stretch },
      paths: [],
    };
    sample.copies.push(copy);
    sample.paths.push(mark.points);
    samples.set(key, sample);
  }
  return [...samples.values()];
}

export function swatchResult(target: Swatch, stretched: number, released: number) {
  if (!(Number.isFinite(stretched) && Number.isFinite(released) && stretched > 0 && released > 0)) return '';
  if (stretched < target.stretched)
    return 'Too little stretch. Stop before cutting and choose a more elastic fabric.';
  if (Math.abs(released - target.length) > 0.5)
    return 'The marks did not return to the starting length. Retest after resting the swatch.';
  return 'This swatch reached the target and returned to its starting length within half a millimetre.';
}
