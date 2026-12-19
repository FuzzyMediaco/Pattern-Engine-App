import type { z } from 'zod';
import type { ConstructionRef, UniversalPatternBundle as Pattern, PatternPiece } from '../types/pattern';
import { traceRef } from '../local/graphBuilder';
import { issueCode, canonicalJson } from './issue';
import { windowIds } from './jacketWindow';
import { record, pieceRecords, type Stage, type PocketState } from './record';

export { stages, journeySchema } from './record';
type Entry = z.infer<typeof record>;
type Workspace = string | null | undefined;
export const physicalChanged = 'pattern-engine:physical-changed';
const key = (p: Pattern, w: Workspace) =>
  'pe:cut:v1:' + JSON.stringify([w ?? 'legacy', p.atelier?.project ?? p.id]);
export const pieceFingerprint = (p: PatternPiece, copy: number) => {
  return fingerprint([
    p.pieceKey,
    p.pathD,
    p.seamAllowancePathD,
    p.cutOnFold,
    p.mirror,
    p.materialGroup,
    p.fabricZone,
    p.materialSpec,
    p.constructionMarks?.filter((m) => m.copy === undefined || m.copy === copy),
    p.grainlineStart,
    p.grainlineEnd,
    p.darts,
    p.notches,
  ]);
};
function fingerprint(value: unknown) {
  const data = canonicalJson(value);
  let x = 2166136261;
  for (let i = 0; i < data.length; i++) x = Math.imul(x ^ data.charCodeAt(i), 16777619);
  return (x >>> 0).toString(36) + '-' + data.length;
}

function outline(p: PatternPiece) {
  return fingerprint([
    p.seamAllowancePathD,
    p.mirror,
    p.cutOnFold,
    p.foldEdgeStart,
    p.foldEdgeEnd,
    p.grainlineStart,
    p.grainlineEnd,
    p.fabricZone,
    p.materialGroup,
    p.materialSpec,
  ]);
}

// Describe only the intervals actually touching this copy. Including the
// partner's entire panel would invalidate a completed cuff when an unrelated
// sleeve mark moved. Reordering instructions also leaves the work intact.
function operations(p: Pattern, piece: string, copy: number) {
  const graph = p.constructionGraph?.sizes.find((g) => g.size === p.baseSize);
  const touches = (r: ConstructionRef) => r.piece === piece && r.copy === copy;
  const path = (r: ConstructionRef) => {
    const panel = p.pieces.find((q) => q.pieceKey === r.piece);
    if (panel)
      try {
        return [r.piece, r.copy, traceRef(r, panel)];
      } catch {
        /* A broken imported seam always needs another check. */
      }
    return ['missing', r];
  };
  return fingerprint(
    [
      ...(graph?.joins ?? [])
        .filter((j) => touches(j.a) || touches(j.b))
        .map((j) =>
          canonicalJson([path(j.a), path(j.b), j.orientation, j.mechanics, j.easeRatio, j.lane, j.overlay]),
        ),
      ...(graph?.finishes ?? [])
        .filter((f) => touches(f.ref))
        .map((f) => canonicalJson([f.kind, path(f.ref), f.allowanceMm])),
      ...(graph?.openings ?? [])
        .filter((o) => o.refs.some(touches))
        .map((o) => canonicalJson([o.refs.map(path), o.minimumMm])),
    ].sort(),
  );
}

// An unreadable entry must never be implicitly overwritten with a fresh list.
// An empty list is a deliberate clear and takes priority over a stale backup.
function read(p: Pattern, w: Workspace) {
  if (w === null) return;
  try {
    const raw = localStorage.getItem(key(p, w));
    return { exists: raw !== null, entries: raw === null ? [] : pieceRecords.parse(JSON.parse(raw)) };
  } catch {
    return;
  }
}
export function physical(p: Pattern, w: Workspace): Entry[] {
  return read(p, w)?.entries ?? [];
}
export function progressUnavailable(p: Pattern, w: Workspace) {
  return read(p, w) === undefined;
}

function store(p: Pattern, w: Workspace, entries: Entry[]) {
  if (w === null) return false;
  try {
    localStorage.setItem(key(p, w), JSON.stringify(pieceRecords.parse(entries)));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(physicalChanged));
    return true;
  } catch {
    return false;
  }
}
export function restorePhysical(p: Pattern, w: Workspace, entries: Entry[]) {
  const existing = read(p, w);
  if (!existing || existing.exists) return false;
  return store(p, w, entries);
}
export function liningStatus(p: Pattern, w: Workspace) {
  return physical(p, w).find((e) => e.piece === windowIds.lining && e.copy === 0);
}

function writeCopy(
  p: Pattern,
  id: string,
  copy: number,
  stage: Stage | 'clear',
  w: Workspace,
  opening?: PocketState,
) {
  const existing = read(p, w);
  if (!existing || !Number.isInteger(copy) || copy < 0) return false;
  const piece = p.pieces.find((i) => i.pieceKey === id);
  const entries = existing.entries.filter((e) => e.piece !== id || e.copy !== copy);
  if (stage === 'clear') return entries.length < existing.entries.length && store(p, w, entries);
  if (!piece || copy >= piece.cutQty) return false;
  const previous = existing.entries.find((e) => e.piece === id && e.copy === copy);
  if (previous) {
    if (previous.opening === 'slit' && opening !== 'slit') return false;
    if (previous.fingerprint !== pieceFingerprint(piece, copy) && previous.stage !== 'marked') return false;
  }
  const width = p.draftSpec?.stitch?.window?.widthMm;
  entries.push({
    piece: id,
    copy,
    stage,
    name: piece.name,
    issue: issueCode(p),
    fingerprint: pieceFingerprint(piece, copy),
    outline: outline(piece),
    operations: operations(p, id, copy),
    ...(opening ? { opening } : {}),
    ...(id === windowIds.lining && copy === 0 && width ? { windowWidthMm: width } : {}),
  });
  return store(p, w, entries);
}
export function updatePhysical(p: Pattern, id: string, copy: number, stage: Stage | 'clear', w?: Workspace) {
  return writeCopy(p, id, copy, stage, w);
}

// This records one explicit maker report only. It does not complete any
// lessons or infer work on the mirrored lining, support or pocket bag.
export function reportPocket(p: Pattern, w: Workspace, opening: PocketState) {
  const current = liningStatus(p, w);
  const lining = p.pieces.find((i) => i.pieceKey === windowIds.lining);
  if (!lining || !p.draftSpec?.stitch?.window) return false;
  if (current && current.fingerprint !== pieceFingerprint(lining, 0)) return false;
  if (current?.opening === 'slit' && opening !== 'slit') return false;
  return writeCopy(
    p,
    windowIds.lining,
    0,
    opening === 'boxed' ? 'sewn' : opening === 'marked' ? 'marked' : 'cut',
    w,
    opening,
  );
}

export function impact(p: Pattern, w: Workspace) {
  return physical(p, w).map((entry) => {
    const piece = p.pieces.find((i) => i.pieceKey === entry.piece && i.cutQty > entry.copy);
    const recut = !piece || (!!entry.outline && outline(piece) !== entry.outline);
    const partner = !!entry.operations && operations(p, entry.piece, entry.copy) !== entry.operations;
    const changed = recut || partner || !piece || pieceFingerprint(piece, entry.copy) !== entry.fingerprint;
    const lining = entry.piece === windowIds.lining && entry.copy === 0;
    const width = p.draftSpec?.stitch?.window?.widthMm;
    const dimensions =
      entry.windowWidthMm && width && width !== entry.windowWidthMm
        ? 'Opening ' + entry.windowWidthMm + ' → ' + width + ' mm. '
        : '';
    const slit = entry.opening === 'slit' || (lining && entry.stage === 'cut' && !entry.opening);
    const disposition = !changed
      ? 'keep'
      : !piece || slit || (recut && entry.stage !== 'marked')
        ? 'replace'
        : 'recheck';
    const advice = !piece
      ? 'This copy is missing from this revision. Set it aside and keep its original pattern.'
      : !changed
        ? entry.operations
          ? 'The cut, marks and matching seams still agree.'
          : 'Outline and marks match. Recheck the join with its partner.'
        : slit
          ? 'A slit cannot shrink. Keep the opening and taper the bag below it, test a covering welt on scraps, or recut this lining. Keep the opposite front.'
          : recut && entry.stage !== 'marked'
            ? 'Check the new paper against the cut cloth. Replace this copy unless all edges, folds, allowances and grain still fit.'
            : entry.opening === 'panel'
              ? 'Check the paper against the cut panel. Move the marks only if the new stitching and allowance fit.'
              : entry.stage === 'marked'
                ? 'Test mark removal on a scrap before transferring new marks.'
                : entry.stage === 'sewn'
                  ? 'Check needle holes and seam allowance before unpicking. Make a test seam first.'
                  : 'Lay the new paper over the cut piece. Reuse only if all edges, grain, folds and allowances still fit.';
    return { ...entry, changed, disposition, advice: dimensions + advice };
  });
}
