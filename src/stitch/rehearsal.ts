import { measurePath } from '../engineering/stitchMotion';
import { mm, type ConstructionAction } from './timeline';

export function practiceSetup(action: ConstructionAction) {
  return {
    x: 0,
    y: 0,
    rotation: 0,
    face: action.face,
    reversed: false,
    pinned: false,
    fold: 'under' as 'under' | 'over',
    allowance: action.allowanceMm ?? 0,
    start: 0,
    stop: 0,
    mouth: false,
    clipExtension: 0,
  };
}
export type Attempt = ReturnType<typeof practiceSetup>;
export type Correction = { message: string; consequence: string; fix: string; patch: Partial<Attempt> };
export function inspectAttempt(a: ConstructionAction, v: Attempt): Correction | undefined {
  const fail = (message: string, consequence: string, fix: string, patch: Partial<Attempt>) => ({
    message,
    consequence,
    fix,
    patch,
  });
  if (v.face !== a.face)
    return fail(
      'The faces are reversed.',
      'The raw allowance could show on the outside.',
      'Reset the pieces to ' + a.face + '.',
      { face: a.face },
    );
  if (v.reversed || Math.abs(v.rotation % 360) > 1)
    return fail(
      'The seam runs the wrong way.',
      'The front and back match points would swap and twist the piece.',
      'Turn the piece so matching start circles meet.',
      { rotation: 0, reversed: false },
    );
  if (Math.hypot(v.x, v.y) > (a.join?.toleranceMm ?? 1))
    return fail(
      'The registration points miss by ' + mm(Math.hypot(v.x, v.y)) + '.',
      'The next notch would land on the wrong part of the curve.',
      'Bring the matching marks directly together.',
      { x: 0, y: 0 },
    );
  if (v.fold === 'over')
    return fail(
      'The fold is facing out.',
      'The unfinished edge would show.',
      'Fold the allowance underneath the piece.',
      { fold: 'under' },
    );
  if (a.kind === 'clip') {
    const path = a.paths.at(-1),
      box = a.opening?.path;
    if (!path || !box)
      return fail(
        'Missing corner marks.',
        'There is no reliable stop.',
        'Confirm the printed box first.',
        {},
      );
    const end = path.at(-1)!;
    const gap = Math.min(...box.map((p) => Math.hypot(end.x - p.x, end.y - p.y)));
    if (v.clipExtension >= gap - 0.001)
      return fail(
        'The clip crossed the corner.',
        'A cut thread can let the window unravel.',
        'Stop ' + mm(gap) + ' before the corner stitch.',
        { clipExtension: 0 },
      );
    if (Math.abs(v.clipExtension) > 0.25)
      return fail(
        'The clip misses its printed end.',
        'A short clip bunches at the corner.',
        'Follow the marked diagonal to its endpoint.',
        { clipExtension: 0 },
      );
    return;
  }
  if (v.mouth && a.protectedEdges.length)
    return fail(
      'You crossed ' + a.protectedEdges[0].label + '.',
      'The opening would be sewn shut.',
      'Sew the highlighted attachment only. Leave the coral edge free.',
      { mouth: false },
    );
  if (a.allowanceMm !== undefined && Math.abs(v.allowance - a.allowanceMm) > 0.5)
    return fail(
      'The seam allowance has changed.',
      'The finished dimensions would shift.',
      'Return to the marked ' + mm(a.allowanceMm) + ' allowance.',
      { allowance: a.allowanceMm },
    );
  if (Math.abs(v.start) > 0.75 || Math.abs(v.stop) > 0.75)
    return fail(
      'The ' + (Math.abs(v.start) > 0.75 ? 'start' : 'stop') + ' is off its mark.',
      'The seam could miss a corner or run into an opening.',
      'Match the start circle and finish square.',
      { start: 0, stop: 0 },
    );
  if (a.kind !== 'fold' && !v.pinned)
    return fail(
      'The layers are loose.',
      'The material can shift as it feeds.',
      'Pin the matching marks, then remove the pins before the foot reaches them.',
      { pinned: true },
    );
}
export function practiceMarks(a: ConstructionAction) {
  return a.tools.slice(0, 2).map((p, i) => {
    const copy = a.copies[i];
    const marks =
      copy?.piece.constructionMarks
        ?.filter((m) => m.kind === 'notch' && (m.copy === undefined || m.copy === copy.copy))
        .flatMap((m) => m.points) ?? [];
    const notches = [...marks, ...(copy?.piece.notches ?? [])];
    const matches = notches.filter((n) =>
      p.points.some((q, j) => {
        if (!j) return false;
        const u = p.points[j - 1],
          dx = q.x - u.x,
          dy = q.y - u.y;
        const along = Math.min(1, Math.max(0, ((n.x - u.x) * dx + (n.y - u.y) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(n.x - u.x - along * dx, n.y - u.y - along * dy) < 2;
      }),
    );
    return [p.at(0), ...(matches.length ? matches : [p.at(p.total / 2)]), p.at(p.total)];
  });
}
export function practiceLine(a: ConstructionAction, v: Attempt) {
  const clipping = a.kind === 'clip';
  const path = clipping ? a.paths.at(-1)! : a.paths[0];
  const tool = measurePath(path);
  const shift = v.allowance - (a.allowanceMm ?? 0);
  return Array.from({ length: 81 }, (_, i) => {
    const along = v.start + ((tool.total + (clipping ? v.clipExtension : v.stop) - v.start) * i) / 80;
    const { x, y, angle } = tool.at(along),
      extra = along < 0 ? along : Math.max(0, along - tool.total);
    return {
      x: x + Math.cos(angle) * extra - Math.sin(angle) * shift,
      y: y + Math.sin(angle) * extra + Math.cos(angle) * shift,
    };
  });
}
