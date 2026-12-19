import { seamWalk } from '../local/sewingGuide';
import { materialGroup } from '../local/materialLayout';
import type { Point2D as Point, UniversalPatternBundle as Pattern } from '../types/pattern';
import { carryLayout } from './carryLayout';
import { windowPractice, windowIds } from './jacketWindow';
import { waistPlan } from './trouserWaist';

export type PracticeCut = {
  zone: string;
  width: number;
  height: number;
  purpose: string;
};

// Extract a real seam interval and rotate the trace for paper without scaling
// it. Reserve its grain-aligned footprint on the fabric, including room for pins.
function trace(points: Point[], length: number, start: Point, end: Point, margin: number) {
  const out = [points[0]];
  let left = length;
  for (let i = 1; i < points.length && left > 0; i++) {
    const a = points[i - 1],
      b = points[i],
      n = Math.hypot(b.x - a.x, b.y - a.y);
    if (!n) continue;
    const u = Math.min(1, left / n);
    out.push({ x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) });
    left -= n;
  }
  if (left > 0.02 || out.length < 2) return;
  function rotate(a: number) {
    const c = Math.cos(a),
      s = Math.sin(a),
      origin = out[0];
    const path = out.map(({ x, y }) => ({
      x: (x - origin.x) * c + (y - origin.y) * s,
      y: (y - origin.y) * c - (x - origin.x) * s,
    }));
    const xs = path.map((p) => p.x),
      ys = path.map((p) => p.y);
    const lo = Math.min(...xs),
      top = Math.min(...ys);
    const w = Math.max(...xs) - lo,
      h = Math.max(...ys) - top;
    return { w, h, path: path.map((p) => ({ x: p.x - lo, y: p.y - top - h / 2 })) };
  }
  const paper = rotate(Math.atan2(out.at(-1)!.y - out[0].y, out.at(-1)!.x - out[0].x));
  if (paper.h > 36) return;
  const grain = rotate(Math.atan2(end.y - start.y, end.x - start.x));
  return {
    path: paper.path,
    width: Math.ceil(grain.h + margin * 2),
    height: Math.ceil(grain.w + margin * 2),
  };
}

function seamPair(p: Pattern) {
  const graph = p.constructionGraph?.sizes.find((g) => g.size === p.baseSize);
  const margin = Math.max(16, p.seamAllowanceMm + 5);
  // Prefer a shaped panel with a real mating edge to a short strip end.
  const joins = (graph?.joins ?? []).filter((j) => !j.overlay && (!j.mechanics || j.mechanics === 'match'));
  // A compiler can partition one smooth curve into many joins. A sample
  // may cross an interval boundary only when both walks continue at the
  // very same point on the same physical copies.
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const walks = joins.flatMap((join) => {
    const w = seamWalk(p, join);
    return w
      ? [
          {
            ...w,
            join,
            left: w.a.path,
            right: join.orientation === 'opposite' ? [...w.b.path].reverse() : w.b.path,
          },
        ]
      : [];
  });
  const programmed = p.draftSpec?.options?.atelierKind === 'program';
  const curvy = (path: Point[]) =>
    path.length > 2 &&
    path.some((q, i) => {
      if (!i || i === path.length - 1) return false;
      const a = path[0],
        b = path.at(-1)!;
      return Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) > 0.004 * distance(a, b);
    });
  const shaped = (w: (typeof walks)[number]) => curvy(w.left) || curvy(w.right);
  const candidates = walks.map((w, i) => {
    const left = [...w.left],
      right = [...w.right],
      ids = [w.join.id];
    let span = Math.min(w.a.length, w.b.length);
    if (programmed && shaped(w))
      for (const next of walks.slice(i + 1)) {
        if (
          span >= 240 ||
          !shaped(next) ||
          next.a.piece !== w.a.piece ||
          next.b.piece !== w.b.piece ||
          next.a.copy !== w.a.copy ||
          next.b.copy !== w.b.copy ||
          distance(left.at(-1)!, next.left[0]) > 0.01 ||
          distance(right.at(-1)!, next.right[0]) > 0.01
        )
          break;
        left.push(...next.left.slice(1));
        right.push(...next.right.slice(1));
        span += Math.min(next.a.length, next.b.length);
        ids.push(next.join.id);
      }
    return { ...w, left, right, span, ids, shaped: shaped(w) };
  });
  if (programmed) candidates.sort((a, b) => Number(b.shaped) - Number(a.shaped) || b.span - a.span);
  for (const w of candidates) {
    const { a, b, join, span, ids } = w;
    if (span < 30) continue;
    for (const limit of programmed ? [240, 150, 100] : [100]) {
      const length = Math.min(limit, span);
      const left = trace(w.left, length, a.piece.grainlineStart, a.piece.grainlineEnd, margin);
      const right = trace(w.right, length, b.piece.grainlineStart, b.piece.grainlineEnd, margin);
      if (left && right)
        return {
          join,
          a,
          b,
          left,
          right,
          length,
          ids,
          label: ids.length === 1 ? join.id : ids[0] + ' to ' + ids.at(-1),
        };
    }
  }
}

/** One source for the exercise cards and the additional cloth to buy. */
export function practicePlan(p: Pattern) {
  const spec = p.draftSpec,
    sa = p.seamAllowanceMm;
  const programmed = spec?.options?.atelierKind === 'program';
  const plan = spec?.stitch;
  const frame = spec?.componentDesign?.insertFrame;
  const windowFeature = spec?.componentDesign?.features?.findIndex((f) => f.kind === 'window') ?? -1;
  const window = programmed && windowFeature < 0 ? undefined : plan?.window;
  const insert = (key: string) =>
    !frame ? key : key === 'bag-front' ? frame.host : key === 'lining-front' ? frame.lining : 'at-' + key;
  const cuts: PracticeCut[] = [];
  function add(key: string, width: number, height: number, purpose: string, count = 1) {
    const piece = p.pieces.find((x) => x.pieceKey === key);
    if (!piece)
      throw Error('Missing ' + key + ' for the ' + purpose + ' practice sheet. Restore this layer.');
    for (let i = 0; i < count; i++) cuts.push({ zone: materialGroup(piece), width, height, purpose });
  }
  if (window) {
    const w = windowPractice(window);
    const bag = programmed ? 'at-' + (windowFeature + 1) + '-bag' : windowIds.bag;
    const support = programmed ? 'at-' + (windowFeature + 1) + '-support' : windowIds.support;
    const join = p.constructionGraph?.sizes
      .find((s) => s.size === p.baseSize)
      ?.joins.find(
        (j) => (j.a.piece === bag && j.b.piece !== bag) || (j.b.piece === bag && j.a.piece !== bag),
      );
    const lining = join ? (join.a.piece === bag ? join.b.piece : join.a.piece) : windowIds.lining;
    add(lining, w.sheetWidthMm, w.sheetHeightMm, 'Turn a zipper window');
    add(bag, w.sheetWidthMm, w.sheetHeightMm, 'Turn a zipper window');
    add(support, w.supportWidthMm, w.supportHeightMm, 'Support the window');
  }
  const trousers = plan?.trousers;
  if (trousers && trousers.adjuster !== 'none') {
    const w = waistPlan(trousers);
    if (trousers.adjuster === 'buttons') {
      add('waistBack', 2 * (w.depth + sa), 80 + sa, 'Thread the adjustable band', 2);
    } else {
      const length = 40 + (Math.min(3, w.settings.length) - 1) * w.pitch + 2 * sa;
      add('waistTab', w.tabWidth + 2 * sa, length, 'Test the buttonhole', 2);
      add('tabBacking', w.tabWidth + 2 * sa, length, 'Back the buttonhole');
    }
  }
  const { route, bays } = spec && (plan?.route || plan?.bays) ? carryLayout(spec) : {};
  if (route) {
    for (const id of ['bag-front', 'lining-front', 'lead-facing', 'lead-backing'])
      add(insert(id), route.patchW, route.patchH, 'Pass the plug through', id === 'lead-facing' ? 2 : 1);
  }
  if (bays?.bottle) {
    for (const id of ['bay-shell', 'bay-lining', ...(bays.foam ? ['bay-core'] : [])])
      add(insert(id), 75, 48, 'Bind a loaded rim');
    add(insert('bay-rim'), 75, bays.rimWidth + 2 * sa, 'Bind a loaded rim');
  }
  if (bays?.wipes) {
    for (const id of ['bay-wipes', 'bay-wipe-facing'])
      add(insert(id), bays.wipeSlotW + 24 + 2 * sa, bays.wipeSlotH + 22 + 2 * sa, 'Turn the wipe opening');
  }
  const pair = !cuts.length ? seamPair(p) : undefined;
  if (pair) {
    for (const [side, trace] of [
      [pair.a, pair.left],
      [pair.b, pair.right],
    ] as const)
      add(side.piece.pieceKey, trace.width, trace.height, 'Match seam ' + pair.label);
  } else if (!cuts.length) {
    const main = p.pieces.find((piece) => piece.fabricZone === 'Main') ?? p.pieces[0];
    if (main) add(main.pieceKey, 120, 52, 'Test your fabric layers', 2);
  }
  return { cuts, pair, window, trousers, route, bays };
}
