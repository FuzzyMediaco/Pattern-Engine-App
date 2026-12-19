import { guideIdentity, guideOperation, loadGuideProgress } from '../local/sewingGuide';
import type { ConstructionSize, UniversalPatternBundle as Pattern } from '../types/pattern';
import { windowIds } from './jacketWindow';
import { actionHash as hash, finishId, openingId, operationBinding } from './operationBinding';
import { watchSchema, type WatchBookmark } from './record';

type Workspace = string | null | undefined;
type Operation = ReturnType<typeof guideOperation> & {
  finishes: ConstructionSize['finishes'];
  openings: ConstructionSize['openings'];
  techniques: string[];
};
export type Lesson = {
  id: string;
  legacyId: string;
  title: string;
  operation: Operation;
  windowIndex: number;
  requires: string[];
  inspectFaces: boolean;
};
export type LessonProgress = {
  index: number;
  completed: number[];
  cursor: string;
  checked: string[];
  inspected: string[];
  watch?: WatchBookmark;
};

export const pocketWindow = (pattern: Pattern) =>
  pattern.draftSpec?.stitch?.window ?? pattern.draftSpec?.componentDesign?.bomber?.window;

// Only the special physical work ledger still needs this ordinal. Motion is
// driven by paths and operations, never the displayed step name or number.
function insidePocket(operation: Operation) {
  if (!Object.values(windowIds).every((key) => operation.pieces.some((p) => p.piece.pieceKey === key)))
    return -1;
  const has = (id: string) => operation.joins.some((j) => j.id === id);
  if (has('Support outline')) return 0;
  if (has('Sew box')) return 1;
  if (has('Close bag top')) return 5;
  // Installing a zipper may also sew the retaining perimeter and end bars.
  if (operation.openings.some((o) => o.refs.some((r) => r.piece === windowIds.lining))) return 4;
  if (operation.joins.length) return -1;
  if (operation.techniques.includes('clip')) return 2;
  if (operation.techniques.includes('turn')) return 3;
  return -1;
}

export function lessons(pattern: Pattern): Lesson[] {
  const graph = pattern.constructionGraph?.sizes.find((g) => g.size === pattern.baseSize);
  const signatures = new Map(
    pattern.pieces.map((p) => [
      p.pieceKey,
      hash([
        p.pathD,
        p.seamAllowancePathD,
        p.cutQty,
        p.mirror,
        p.cutOnFold,
        p.notches,
        p.constructionMarks,
        p.materialGroup,
        p.materialSpec,
        p.fabricZone,
      ]),
    ]),
  );
  const byCopy = new Map(
    pattern.pieces.map((p) => [
      p.pieceKey,
      Array.from({ length: p.cutQty }, (_, copy) =>
        hash([
          p.pathD,
          p.seamAllowancePathD,
          p.cutOnFold,
          p.mirror,
          p.notches,
          p.grainlineStart,
          p.grainlineEnd,
          p.constructionMarks?.filter((m) => m.copy === undefined || m.copy === copy),
          p.materialGroup,
          p.materialSpec,
          p.fabricZone,
        ]),
      ),
    ]),
  );
  const instances = new Map<string, number>();
  function serial(key: string) {
    const n = (instances.get(key) ?? 0) + 1;
    instances.set(key, n);
    return 'op-' + key + '-' + n;
  }
  const list: Lesson[] = pattern.techPack.assemblySteps.map((step) => {
    const binding = step.binding ?? operationBinding(step, graph);
    const finishes = graph?.finishes.filter((f) => binding.finishes.includes(finishId(f))) ?? [];
    const openings = graph?.openings.filter((o) => binding.openings.includes(openingId(o))) ?? [];
    const joins = step.joinIds
      ? (graph?.joins.filter((j) => step.joinIds!.includes(j.id)) ?? [])
      : guideOperation(pattern, step).joins;
    const refs = [
      ...joins.flatMap((j) => [j.a, j.b]),
      ...finishes.map((f) => f.ref),
      ...openings.flatMap((o) => o.refs),
    ];
    const keys = new Set([...(step.pieceKeysUsed ?? []), ...refs.map((r) => r.piece)]);
    const pieces = pattern.pieces
      .filter((p) => keys.has(p.pieceKey) || (!step.pieceKeysUsed && step.piecesUsed.includes(p.name)))
      .map((piece) => ({
        piece,
        copies: [
          ...new Set(
            refs
              .filter((r) => r.piece === piece.pieceKey && r.copy >= 0 && r.copy < piece.cutQty)
              .map((r) => r.copy + 1),
          ),
        ].sort((a, b) => a - b),
      }));
    const operation = { joins, pieces, finishes, openings, techniques: binding.techniques };
    const windowIndex = insidePocket(operation);
    if (windowIndex >= 0) {
      operation.pieces = Object.values(windowIds).flatMap((key) => {
        const piece = pattern.pieces.find((p) => p.pieceKey === key);
        return piece ? [{ piece, copies: [1] }] : [];
      });
    }
    const window = windowIndex >= 0 ? pocketWindow(pattern) : null;
    const participants = operation.pieces
      .map(({ piece, copies }) => [piece.pieceKey, signatures.get(piece.pieceKey), copies])
      .sort();
    const legacyId = serial(
      hash([
        pattern.baseSize,
        step.title,
        step.sourceInstruction ?? step.instruction,
        participants,
        joins,
        window,
      ]),
    );
    const registered = operation.pieces
      .map(({ piece, copies }) => {
        const ids = byCopy.get(piece.pieceKey)!;
        return [piece.pieceKey, copies.length ? copies.map((n) => [n, ids[n - 1]]) : ids];
      })
      .sort();
    const id = hash([
      pattern.baseSize,
      registered,
      binding,
      joins.map(({ step, ...geometry }) => geometry),
      window,
    ]);
    return {
      id,
      legacyId,
      title:
        /^Sew seam S[0-9]+$/.test(step.title) && step.piecesUsed.length === 2
          ? step.piecesUsed.join(' + ') + ' · ' + step.title.slice(9)
          : step.title,
      operation,
      windowIndex,
      requires: [],
      inspectFaces: binding.techniques.includes('clip'),
    };
  });
  // Count duplicates from the end so inserting an identical introductory
  // exercise cannot transfer a previous completion onto the new first row.
  for (const item of [...list].reverse()) item.id = serial(item.id);
  const bySeam = (id: string) => list.find((l) => l.operation.joins.some((j) => j.id === id));
  const clipFor = (piece: string) =>
    list.find(
      (l) =>
        l.inspectFaces &&
        includesPiece(l, pattern.draftSpec?.componentDesign?.insertFrame ? 'at-' + piece : piece),
    );
  const chain = (nodes: (Lesson | undefined)[]) =>
    nodes.forEach((lesson, index) => {
      if (lesson) lesson.requires = nodes.slice(0, index).map((l, i) => l?.id ?? 'missing-' + i);
    });
  chain(Array.from({ length: 6 }, (_, i) => list.find((l) => l.windowIndex === i)));
  chain([
    bySeam('Exit support'),
    bySeam('Exit rectangle 1'),
    clipFor('lead-facing'),
    bySeam('Align both openings'),
  ]);
  chain([bySeam('Wipe window'), clipFor('bay-wipe-facing'), bySeam('Wipe pocket U')]);
  for (const [index, item] of list.entries()) {
    const prior = list[index - 1];
    if (prior && !item.requires.length && item.windowIndex < 0) {
      const sameStack =
        prior.operation.pieces.length > 1 &&
        prior.operation.pieces.every((p) => includesPiece(item, p.piece.pieceKey));
      const followsClip =
        prior.inspectFaces &&
        (item.operation.techniques.includes('turn') || item.operation.techniques.includes('zip'));
      const followsTurn =
        prior.operation.techniques.includes('turn') &&
        item.operation.techniques.includes('zip') &&
        !!prior.requires.length;
      // When two matched layers are turned, the temporary opening has a
      // matching closing seam. Keep the perimeter, turn and host attachment
      // in that order even when the maker jumps directly to an attachment.
      const closesGap = ({ operation }: Lesson) =>
        operation.openings.some((o) => operation.joins.some((join) => join.id === o.label));
      if (sameStack && (followsClip || followsTurn || closesGap(item) || closesGap(prior)))
        item.requires = [prior.id];
    }
    if (item.windowIndex >= 0 && !pocketWindow(pattern)) item.requires.push('missing-draft');
    if (item.inspectFaces && !item.requires.length) {
      const boxed = list
        .slice(0, list.indexOf(item))
        .reverse()
        .find((l) =>
          l.operation.joins.some((j) =>
            [j.a, j.b].some(
              (r) => r.kind === 'line' && r.points.length >= 5 && includesPiece(item, r.piece, r.copy),
            ),
          ),
        );
      item.requires.push(boxed?.id ?? 'missing-box');
    }
  }
  return list;
}

export function includesPiece(lesson: Lesson, piece: string, copy?: number) {
  return lesson.operation.pieces.some(
    ({ piece: p, copies }) =>
      p.pieceKey === piece &&
      (copy == null || (copy >= 0 && copy < p.cutQty && (!copies.length || copies.includes(copy + 1)))),
  );
}

export function canTeach(item: Lesson, progress: Pick<LessonProgress, 'checked' | 'inspected'>) {
  return (
    item.requires.every((id) => progress.checked.includes(id)) &&
    (!item.inspectFaces || progress.inspected.includes(item.id))
  );
}

export function resolveLessons(
  list: Lesson[],
  cursor: string,
  completed: string[],
  confirmed: string[] = [],
): LessonProgress {
  const migrated = new Map(list.map((l) => [l.legacyId, l.id]));
  const resolve = (id: string) => migrated.get(id) ?? id;
  cursor = resolve(cursor);
  completed = completed.map(resolve);
  confirmed = confirmed.map(resolve);
  const index = Math.max(
    0,
    list.findIndex((l) => l.id === cursor),
  );
  const checked: string[] = [],
    inspected: string[] = [];
  for (const item of list) {
    if (item.inspectFaces && confirmed.includes(item.id) && item.requires.every((id) => checked.includes(id)))
      inspected.push(item.id);
    if (completed.includes(item.id) && canTeach(item, { checked, inspected })) checked.push(item.id);
  }
  return {
    index,
    cursor: list[index]?.id ?? '',
    checked,
    inspected,
    completed: list.flatMap((item, i) => (checked.includes(item.id) ? [i] : [])),
  };
}

export function changeLesson(
  list: Lesson[],
  from: LessonProgress,
  index: number,
  action: 'visit' | 'toggle' | 'inspect' = 'visit',
) {
  const current = list[index];
  if (!current) return from;
  const toggle = (ids: string[]) =>
    ids.includes(current.id) ? ids.filter((id) => id !== current.id) : [...ids, current.id];
  return resolveLessons(
    list,
    current.id,
    action === 'toggle' ? toggle(from.checked) : from.checked,
    action === 'inspect' ? toggle(from.inspected) : from.inspected,
  );
}

function key(pattern: Pattern, workspace: Workspace) {
  return (
    (workspace ? 'pattern-engine.member.' + workspace + '.' : 'pattern-engine.') +
    'lessons.v2.' +
    (pattern.atelier?.project ?? pattern.id)
  );
}

export function loadLessons(pattern: Pattern, workspace: Workspace, list = lessons(pattern)): LessonProgress {
  if (workspace !== null)
    try {
      const raw = localStorage.getItem(key(pattern, workspace));
      const saved = raw && JSON.parse(raw);
      if (saved?.version === 2 && Array.isArray(saved.checked) && Array.isArray(saved.inspected)) {
        const revision = hash(list.map((l) => l.id));
        const last = saved.positions?.[revision] ?? saved;
        const state = resolveLessons(list, last.cursor, saved.checked, saved.inspected);
        const bookmark = watchSchema.safeParse(last.watch);
        if (bookmark.success) state.watch = bookmark.data;
        return state;
      }
      // Only migrate an exact match from the legacy, whole-draft-fingerprinted guide.
      const legacy = loadGuideProgress(localStorage.getItem(guideIdentity(pattern, workspace)), list.length);
      return resolveLessons(
        list,
        list[legacy.index]?.id ?? '',
        legacy.completed.map((i) => list[i].id),
      );
    } catch {
      /* blocked storage or damaged data */
    }
  return resolveLessons(list, '', []);
}

export function saveLessons(
  pattern: Pattern,
  workspace: Workspace,
  progress: LessonProgress,
  list = lessons(pattern),
) {
  if (workspace === null) return false;
  try {
    const { cursor, watch } = progress;
    const k = key(pattern, workspace);
    const raw = localStorage.getItem(k);
    const previous = raw === null ? undefined : JSON.parse(raw);
    if (
      previous &&
      (previous.version !== 2 || !Array.isArray(previous.checked) || !Array.isArray(previous.inspected))
    )
      return false;
    const active = new Set(list.flatMap((l) => [l.id, l.legacyId]));
    // Keep unrelated operation IDs so opening an edited design cannot
    // silently reset the original branch. Removing an active check still
    // revokes every dependent confirmation in that revision.
    const merge = (saved: string[] = [], live: string[]) =>
      [...new Set([...saved.filter((id) => typeof id === 'string' && !active.has(id)), ...live])].slice(
        -4096,
      );
    const checked = merge(previous?.checked, progress.checked);
    const inspected = merge(previous?.inspected, progress.inspected);
    const revision = hash(list.map((l) => l.id));
    const positions = Object.fromEntries(
      Object.entries(previous?.positions ?? {})
        .filter(([id]) => id !== revision)
        .slice(-31),
    );
    positions[revision] = { cursor, watch };
    localStorage.setItem(k, JSON.stringify({ version: 2, cursor, checked, inspected, watch, positions }));
    return true;
  } catch {
    return false;
  }
}
