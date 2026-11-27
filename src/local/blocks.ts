import type { RawPieceInput } from '../server/geometryTools.ts';
import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  PatternPiece,
  Point2D,
  TechPack,
} from '../types/pattern.ts';

export type Block = RawPieceInput;
export type Step = Omit<AssemblyStep, 'diagramSvg' | 'piecesUsed' | 'stepNumber'> & { keys: string[] };
export interface Plan {
  blocks: Block[];
  steps: Step[];
  notions: TechPack['notions'];
  cutting: string[];
}
export const round = (n: number) => Math.round(n * 100) / 100;
export const mm = (n: number) => String(Math.round(n * 10) / 10) + ' mm';
export const pt = (x: number, y: number): Point2D => ({ x: round(x), y: round(y) });
export const rect = (w: number, h: number) => [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)];
export const ellipse = (w: number, h: number, segments = 48) =>
  Array.from({ length: segments }, (_, i) => {
    const angle = (i * 2 * Math.PI) / segments - Math.PI / 2;
    return pt(((1 + Math.cos(angle)) * w) / 2, ((1 + Math.sin(angle)) * h) / 2);
  });
export function numeric(value: unknown, def: number, min: number, max: number): number {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return def;
  return Math.min(max, Math.max(min, Number(value)));
}
export function selected(spec: ConfirmedDraftSpec, ...terms: string[]): boolean {
  const choices = [
    ...(spec.features || []),
    ...(spec.closures || []),
    ...Object.keys(spec.options || {}).filter((k) => spec.options?.[k] === true),
  ].map((s) => s.toLowerCase().replace(/[-_]/g, ' '));
  return terms.some((term) => choices.some((s) => s === term || s.split(/\W+/).includes(term)));
}
export function block(
  key: string,
  name: string,
  points: Point2D[],
  cutQty = 1,
  fabricZone: PatternPiece['fabricZone'] = 'Main',
): Block {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys),
    w = Math.max(...xs) - left,
    h = Math.max(...ys) - top;
  return {
    pieceKey: key,
    name,
    cutQty,
    cutOnFold: false,
    mirror: false,
    fabricZone,
    verticesMm: points,
    grainlineStart: pt(left + w / 2, top + h * 0.3),
    grainlineEnd: pt(left + w / 2, top + h * 0.7),
    notches: [],
    darts: [],
    seamEdges: [],
    sewingNotes: 'Transfer the grainline and match marks before removing the template.',
  };
}
export function step(
  plan: Plan,
  title: string,
  instruction: string,
  keys: string[],
  stitchEdgeHint: Step['stitchEdgeHint'] = 'perimeter',
) {
  plan.steps.push({ title, instruction, keys, stitchEdgeHint, actionCaption: title });
}
export function notch(block: Block, index: number, angleDeg = 90) {
  block.notches.push({ ...block.verticesMm[index], angleDeg, type: 'single' });
}
export function mate(
  a: Block,
  aName: string,
  aStart: number,
  aEnd: number,
  b: Block,
  bName: string,
  bStart: number,
  bEnd: number,
) {
  const add = (
    piece: Block,
    name: string,
    start: number,
    end: number,
    other: Block,
    otherName: string,
  ) => {
    piece.seamEdges.push({
      edgeName: name,
      startVertexIdx: start,
      endVertexIdx: end,
      matingPieceKey: other.pieceKey,
      matingEdgeName: otherName,
    });
  };
  add(a, aName, aStart, aEnd, b, bName);
  if (a !== b || aName !== bName) add(b, bName, bStart, bEnd, a, aName);
}
export function addPocket(plan: Plan, spec: ConfirmedDraftSpec, front: Block, w: number, h: number) {
  if (!selected(spec, 'pocket', 'pockets')) return;
  const pw = w * 0.42,
    ph = h * 0.36;
  const pocket = block('patch-pocket', 'Patch pocket', rect(pw, ph), 2, 'Contrast');
  plan.blocks.push(pocket);
  step(
    plan,
    'Attach the patch pocket',
    'Put the pocket pieces right sides together. Sew around them, leaving a gap along the bottom. Turn, press, and topstitch the opening edge. Centre the pocket on the outside front, clear of all seams. Stitch its sides and bottom to the panel, closing the turning gap and reinforcing the top corners.',
    [pocket.pieceKey, front.pieceKey],
  );
}
export function addApplique(
  plan: Plan,
  spec: ConfirmedDraftSpec,
  front: Block,
  width: number,
  height: number,
) {
  if (!selected(spec, 'applique', 'appliqué', 'badge', 'patch')) return;
  const badge = block('applique', 'Oval appliqué', ellipse(width * 0.18, height * 0.12), 1, 'Contrast');
  plan.blocks.push(badge);
  step(
    plan,
    'Apply the contrast motif',
    'Turn the motif allowance under around its curved stitch line and baste, or trim to the stitch line for non-fraying felt. Position on the outward face clear of all future seams and edge-stitch all the way around.',
    [badge.pieceKey, front.pieceKey],
  );
}

export function notchOnEdge(piece: Block, start: number, fraction = 0.5) {
  const a = piece.verticesMm[start],
    b = piece.verticesMm[(start + 1) % piece.verticesMm.length];
  const p = pt(a.x + fraction * (b.x - a.x), a.y + fraction * (b.y - a.y));
  piece.notches.push({
    ...p,
    angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90,
    type: 'single',
  });
}
