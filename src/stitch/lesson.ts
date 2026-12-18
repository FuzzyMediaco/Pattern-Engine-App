import { guideIdentity, guideOperation, loadGuideProgress } from '../local/sewingGuide';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { canonicalJson } from './issue';
import { windowIds, windowTitles } from './jacketWindow';

type Workspace = string | null | undefined;
type Operation = ReturnType<typeof guideOperation>;
export type Lesson = {
  id: string;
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
};

function hash(value: unknown) {
  let n = 2166136261;
  for (const char of canonicalJson(value)) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  return (n >>> 0).toString(36);
}

export const pocketWindow = (pattern: Pattern) =>
  pattern.draftSpec?.stitch?.window ?? pattern.draftSpec?.componentDesign?.bomber?.window;

// Hash each operation's inputs, never its page number, order or selected teaching level.
// The same seam on an unaffected piece can stay checked across a project revision.
export function lessons(pattern: Pattern): Lesson[] {
  const carryChains = [
    [
      'Back the pass-through',
      'Sew both exit boxes',
      'Clip and turn the cord openings',
      'Align the removable exit',
    ],
    ['Sew the wipe window', 'Turn the wipe opening', 'Set the wipe pouch'],
  ];
  const instances = new Map<string, number>();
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
  const list: Lesson[] = pattern.techPack.assemblySteps.map((step) => {
    const operation = guideOperation(pattern, step);
    const windowIndex = windowTitles.findIndex((title) => title === step.title);
    if (windowIndex >= 0) {
      // Only the wearer's left lining receives the opening. A mirrored cutting
      // pair is never an instruction to clip the opposite lining.
      operation.pieces = Object.values(windowIds).flatMap((key) => {
        const piece = pattern.pieces.find((p) => p.pieceKey === key);
        return piece ? [{ piece, copies: [1] }] : [];
      });
    }
    const identity = hash([
      pattern.baseSize,
      step.title,
      step.sourceInstruction ?? step.instruction,
      operation.pieces
        .map(({ piece, copies }) => [piece.pieceKey, signatures.get(piece.pieceKey), copies])
        .sort(),
      operation.joins,
      windowIndex >= 0 ? pocketWindow(pattern) : null,
    ]);
    const serial = (instances.get(identity) ?? 0) + 1;
    instances.set(identity, serial);
    return {
      id: 'op-' + identity + '-' + serial,
      title:
        /^Sew seam S[0-9]+$/.test(step.title) && step.piecesUsed.length === 2
          ? step.piecesUsed.join(' + ') + ' · ' + step.title.slice(9)
          : step.title,
      operation,
      windowIndex,
      requires: [],
      inspectFaces:
        windowIndex === 2 ||
        step.title === 'Clip and turn the cord openings' ||
        step.title === 'Turn the wipe opening',
    };
  });
  for (const item of list) {
    if (item.windowIndex < 0) {
      const chain = carryChains.find((c) => c.includes(item.title));
      if (chain)
        item.requires = chain
          .slice(0, chain.indexOf(item.title))
          .map((title, i) => list.find((l) => l.title === title)?.id ?? 'missing-' + i);
      continue;
    }
    item.requires = windowTitles
      .slice(0, item.windowIndex)
      .map((_, i) => list.find((l) => l.windowIndex === i)?.id ?? 'missing-' + i);
    if (!pocketWindow(pattern) || item.operation.pieces.length !== Object.values(windowIds).length)
      item.requires.push('missing-draft');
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
        return resolveLessons(list, saved.cursor, saved.checked, saved.inspected);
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

export function saveLessons(pattern: Pattern, workspace: Workspace, progress: LessonProgress) {
  if (workspace === null) return false;
  try {
    const { cursor, checked, inspected } = progress;
    localStorage.setItem(key(pattern, workspace), JSON.stringify({ version: 2, cursor, checked, inspected }));
    return true;
  } catch {
    return false;
  }
}
