import { guideIdentity, loadGuideProgress } from '../local/sewingGuide';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { actionHash as hash } from './operationBinding';
import { watchSchema, type WatchBookmark } from './record';
import { lessons, type Lesson } from './operationLessons';
export { lessons, includesPiece, pocketWindow, type Lesson } from './operationLessons';

type Workspace = string | null | undefined;
export type LessonProgress = {
  index: number;
  completed: number[];
  cursor: string;
  checked: string[];
  inspected: string[];
  watch?: WatchBookmark;
};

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
