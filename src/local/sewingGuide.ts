import type {
  AssemblyStep,
  ConstructionJoin,
  ConstructionRef,
  PatternPiece,
  UniversalPatternBundle,
} from '../types/pattern';
import { locateRef, measureRef, traceRef } from './graphBuilder';

export function guideOperation(pattern: UniversalPatternBundle, step: AssemblyStep) {
  const graph = pattern.constructionGraph?.sizes.find((size) => size.size === pattern.baseSize);
  const joins =
    graph?.joins.filter((join) => join.step === step.title || step.joinIds?.includes(join.id)) ?? [];
  const refs = [
    ...joins.flatMap((join) => [join.a, join.b]),
    ...(graph?.finishes.filter((f) => f.step === step.title).map((f) => f.ref) ?? []),
    ...(graph?.openings.filter((o) => o.step === step.title).flatMap((o) => o.refs) ?? []),
  ];
  const keys = new Set([...(step.pieceKeysUsed ?? []), ...refs.map((ref) => ref.piece)]);
  const pieces = pattern.pieces
    .filter((piece) => keys.has(piece.pieceKey) || step.piecesUsed.includes(piece.name))
    .map((piece) => ({
      piece,
      copies: [
        ...new Set(
          refs
            .filter((ref) => ref.piece === piece.pieceKey && ref.copy >= 0 && ref.copy < piece.cutQty)
            .map((ref) => ref.copy + 1),
        ),
      ].sort((a, b) => a - b),
    }));
  return { joins, pieces };
}

export function copyLabel({ piece, copies }: ReturnType<typeof guideOperation>['pieces'][number]) {
  const qty = copies.length
    ? (copies.length === 1 ? 'copy ' : 'copies ') + copies.join(', ') + ' of ' + piece.cutQty
    : 'cutting list ×' + piece.cutQty;
  return (
    piece.name +
    ' · ' +
    qty +
    ' · ' +
    (piece.materialGroup || piece.fabricZone) +
    (piece.cutOnFold ? ' · on fold' : '') +
    (piece.mirror ? ' · mirrored pair' : '')
  );
}

export function seamWalk(pattern: UniversalPatternBundle, join: ConstructionJoin) {
  function side(ref: ConstructionRef, reverse: boolean) {
    const piece = pattern.pieces.find((p) => p.pieceKey === ref.piece);
    if (!piece || !Number.isInteger(ref.copy) || ref.copy < 0 || ref.copy >= piece.cutQty) return;
    const length = measureRef(ref, piece);
    const path = traceRef(ref, piece);
    if (!(length > 0) || !Number.isFinite(length) || path.length < 2) return;
    return {
      piece,
      copy: ref.copy + 1,
      path,
      length,
      at: (fraction: number) => locateRef(ref, piece, reverse ? 1 - fraction : fraction).point,
    };
  }
  // Imports with broken edge intervals remain readable in the guide. Export
  // readiness continues to determine whether their cutting files may print.
  try {
    const a = side(join.a, false),
      b = side(join.b, join.orientation === 'opposite');
    if (a && b) return { a, b };
  } catch {
    return;
  }
}

export function guideIdentity(pattern: UniversalPatternBundle, workspace?: string | null) {
  let hash = 2166136261;
  const add = (value: string) => {
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  };
  add(pattern.baseSize);
  for (const p of pattern.pieces) {
    add(p.pieceKey);
    add(p.pathD);
    add(p.seamAllowancePathD);
    add(String(p.cutQty));
  }
  for (const s of pattern.techPack.assemblySteps)
    add(JSON.stringify([s.title, s.sourceInstruction ?? s.instruction, s.pieceKeysUsed, s.joinIds]));
  const graph = pattern.constructionGraph?.sizes.find((size) => size.size === pattern.baseSize);
  add(JSON.stringify([graph?.joins, graph?.finishes, graph?.openings]));
  return (
    (workspace
      ? 'pattern-engine.member.' + workspace + '.sewing-guide.v1.'
      : 'pattern-engine.sewing-guide.v1.') +
    pattern.id +
    '.' +
    (hash >>> 0).toString(16)
  );
}

export interface SewingProgress {
  index: number;
  completed: number[];
  focused: boolean;
}
export function loadGuideProgress(raw: string | null, count: number): SewingProgress {
  const empty = { index: 0, completed: [], focused: false };
  try {
    const state = raw && JSON.parse(raw);
    if (
      !state ||
      !Number.isInteger(state.index) ||
      state.index < 0 ||
      state.index >= count ||
      !Array.isArray(state.completed)
    )
      return empty;
    return {
      index: state.index,
      focused: state.focused === true,
      completed: [
        ...new Set<number>(state.completed.filter((i: number) => Number.isInteger(i) && i >= 0 && i < count)),
      ],
    };
  } catch {
    return empty;
  }
}
