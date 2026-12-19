import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import type { LibraryWorkspace } from '../local/library';
import {
  journeySchema,
  physical,
  restorePhysical,
  impact,
  liningStatus,
  progressUnavailable,
} from './progress';
import type { PocketState } from './record';
import { loadLessons, saveLessons, lessons, resolveLessons } from './lesson';

export function portableProject(p: Pattern, w: LibraryWorkspace) {
  if (progressUnavailable(p, w))
    throw Error(
      'The physical work record is unavailable. Restore browser storage before exporting your project.',
    );
  const { checked, inspected, cursor, watch } = loadLessons(p, w);
  const work = journeySchema.parse({ version: 1, pieces: physical(p, w), checked, inspected, cursor, watch });
  return { ...p, work };
}

export function resumeImported(p: Pattern, w: LibraryWorkspace) {
  if (!p.work || w === null) return false;
  const parsed = journeySchema.safeParse(p.work);
  if (!parsed.success) return false;
  const record = parsed.data;
  const previous = loadLessons(p, w);
  // Never merge a different maker's checkmarks over local progress. A cleared
  // physical record also counts as local work. Restore only a fresh import.
  if (
    previous.checked.length ||
    previous.inspected.length ||
    previous.index > 0 ||
    previous.watch ||
    !restorePhysical(p, w, record.pieces)
  )
    return false;
  const valid = resolveLessons(lessons(p), record.cursor, record.checked, record.inspected);
  return saveLessons(p, w, { ...valid, watch: record.watch });
}
export function workReview(p: Pattern, w: LibraryWorkspace) {
  if (progressUnavailable(p, w))
    return 'Physical work record unavailable. Check any cut fabric before revising.';
  const affected = impact(p, w).filter((a) => a.changed);
  if (!affected.length) return '';
  const focus = affected.find((r) => r.stage === 'cut') ?? affected[0];
  return (
    'Recheck ' +
    focus.name +
    ' (copy ' +
    (focus.copy + 1) +
    ')' +
    (affected.length > 1 ? ' and ' + (affected.length - 1) + ' more' : '') +
    ' before cutting. ' +
    focus.advice
  );
}

type PocketResponse = { reply: string; report?: PocketState; ask?: boolean };
export const pocketChoices: Record<PocketState, string> = {
  panel: 'Only the panel is cut',
  marked: 'I marked the box',
  boxed: 'I stitched the box',
  slit: 'I cut the slit',
};
const advice: Record<PocketState, string> = {
  panel:
    'Keep the left lining panel. Lay the shorter paper window over it and check the zipper stops, pocket bag and seam allowance before transferring any marks.',
  marked:
    'Keep the panel flat. Test mark removal on a scrap of the same fabric first. If the old marks clear, transfer the revised window to the lining and bag together.',
  boxed:
    'Leave the box intact for now. Test unpicking on a matching scrap and look for needle holes. Keep this opening if holes show, or use a fresh left lining for a shorter one.',
  slit: 'The slit cannot shrink. Keep the opening and taper the bag below it for a smaller pocket. For a visibly shorter opening, check a covering welt on scraps or use a replacement left lining. Keep the right lining and shell.',
};
export const liningQuestion =
  'Did you cut only the left lining panel, mark the box, stitch it, or cut the slit too? A slit cannot shrink. I’ve kept your pattern as it is.';
const replacement = (text: string) =>
  /\b(?:(?:replacement|fresh|new) (?:left |front |silk )*lining|re-?cut (?:the |a |this |my )?(?:left |silk |front )*lining)\b/i.test(
    text,
  ) &&
  !/\b(?:no|never|avoid|without|don['’]?t|do not|can['’]?t)\b.{0,32}\b(?:re-?cut|replacement|new|fresh)/i.test(
    text,
  );

// Only explicit checks can support these cautions. Never use elapsed playback
// time, the selected lesson or a speculative assistant message as sewing evidence.
function windowState(p: Pattern, w: LibraryWorkspace) {
  const entry = liningStatus(p, w);
  const list = lessons(p);
  const done = loadLessons(p, w, list).checked;
  const finished = (i: number) => list.some((l) => l.windowIndex === i && done.includes(l.id));
  if (finished(2) || entry?.opening === 'slit') return 'slit';
  if (entry?.stage === 'cut' && !entry.opening) return 'slit';
  if (finished(1) || entry?.stage === 'sewn') return 'boxed';
  return entry?.opening;
}

export function pocketAdvice(
  p: Pattern,
  w: LibraryWorkspace,
  text: string,
  pending = false,
): PocketResponse | undefined {
  if (!p.draftSpec?.stitch?.window) return;
  const s = text.toLowerCase().replaceAll('’', "'").trim();
  const topic = /\b(?:pockets?|window|opening|slit|lining|box|silk)\b/.test(s);
  const edit =
    /\b(?:shorter|shorten|shrink|smaller|narrow(?:er)?|reduce|move|resize|closer|remove|omit|wider|widen|larger|lengthen|longer)\b|\b(?:width|opening) (?:to |of )?\d/.test(
      s,
    );
  const hypothetical = /\bif (?:i|we)|haven't|have not|didn't|did not|before (?:i |we )?cut/.test(s);
  const intact =
    /\b(?:only|just) (?:the )?(?:left )?(?:lining|panel)|no slit|(?:slit|lining|silk) (?:is )?intact|haven't (?:cut|opened) (?:the )?slit|(?:haven't|didn't) slit/.test(
      s,
    );
  let report: PocketState | undefined;
  if (
    (pending || topic) &&
    !/\bif (?:i|we)\b|\b(?:can|should|could) (?:i|we) (?:cut|mark|stitch|open)\b/.test(s) &&
    !/\b(?:haven't|didn't|did not|have not|never) (?:yet )?(?:sewn|sewed|stitched|chalked|marked)\b/.test(s)
  ) {
    if (
      !intact &&
      !hypothetical &&
      /\b(?:i |we |already |have |just |i've |we've )(?:already )?(?:cut|opened|slashed|made) (?:open )?(?:the |my |a |this )?(?:pocket )?(?:slit|opening|window)|\b(?:slit|window|opening) (?:is |was |has been )?(?:already )?(?:cut|opened|slashed)|\b(?:already |i |we )slit (?:the )?(?:lining|silk)/.test(
        s,
      )
    )
      report = 'slit';
    else if (
      /\b(?:stitched|sewed|sewn) (?:the )?(?:window )?box|\bbox (?:is |was )?(?:already )?(?:stitched|sewn)/.test(
        s,
      )
    )
      report = 'boxed';
    else if (/\b(?:marked|chalked) (?:the )?(?:window|box|lining)|\b(?:marks|chalk) only/.test(s))
      report = 'marked';
    else if (intact && (pending || /\b(?:panel|lining|cut)\b/.test(s))) report = 'panel';
  }
  const panelCut =
    !hypothetical &&
    /\b(?:i(?:'ve)?|we(?:'ve)?|already|have|just) (?:already )?cut (?:out )?(?:(?:the|this|my|left|silk|front) )*(?:lining|panel|silk)\b|\b(?:panel|lining|silk) (?:is |was |has been )?(?:already )?cut/.test(
      s,
    );
  const entry = liningStatus(p, w);
  const stored = windowState(p, w) ?? (entry?.stage === 'marked' ? 'marked' : undefined);
  if (
    !report &&
    !panelCut &&
    (replacement(s) || /\b(?:outside|outer|exterior|patch|hand) pockets?\b/.test(s))
  )
    return;
  if (!report && !panelCut && !(edit && topic && stored)) return;
  if (stored === 'slit' && report && report !== 'slit' && entry?.opening === 'slit')
    return {
      reply:
        'I still have a slit recorded on this left lining. If this is a replacement, correct the physical copy under Supplies first. The previous opening stays on record.',
    };
  if (!report && panelCut && !stored) return { reply: liningQuestion, ask: true };
  const state = report ?? stored;
  if (!state) return;
  // A shorter window is possible on intact fabric. Preserve explicit measurements
  // when the maker asks again after checking and confirming that stage.
  if (!report && !panelCut && (state === 'panel' || state === 'marked')) return;
  const note =
    state === 'slit' && !entry?.opening && !report
      ? 'If the recorded cut is only the panel, tell me “Only the panel is cut.” '
      : '';
  return {
    report,
    reply:
      note +
      advice[state] +
      (state === 'panel' || state === 'marked' ? ' Tell me how much shorter to make the opening.' : ''),
  };
}

// Enforce this after generation as well. An unexpected provider edit, fit
// control or retry must not silently replace a sewn or opened window.
export function windowConflict(before: Pattern, after: Pattern, w: LibraryWorkspace, text: string) {
  if (replacement(text) || after.atelier?.parent !== before.id || !before.draftSpec?.stitch?.window) return;
  const stored = windowState(before, w);
  if (stored !== 'slit' && stored !== 'boxed') return;
  const windowAt = (p: Pattern) => {
    const width = p.draftSpec?.stitch?.window;
    const site = p.draftSpec?.componentDesign?.bomber?.window;
    return [width?.widthMm, width?.heightMm, site?.cx, site?.cy];
  };
  if (windowAt(before).every((value, i) => value === windowAt(after)[i])) return;
  return stored === 'boxed' ? advice.boxed : advice.slit;
}
