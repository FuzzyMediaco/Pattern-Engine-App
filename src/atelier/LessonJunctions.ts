import type { Point2D as Point } from '../types/pattern';
import { measurePath, planStitches } from '../engineering/stitchMotion';
import { copyId, type ConstructionAction as Action, type Copy, type Timeline } from '../stitch/timeline';

const same = (a: Copy, b: Copy) => copyId(a) === copyId(b);
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
const straight = (path: Point[]) =>
  path.length >= 2 &&
  Math.abs(measurePath(path).total - Math.hypot(path[0].x - path.at(-1)!.x, path[0].y - path.at(-1)!.y)) <
    0.03;
const previous = (t: Timeline, a: Action) => t.actions.slice(0, a.index).filter((s) => !s.incomplete);
function orient(p: Point[], start: Point) {
  if (near(p[0], start)) return p;
  if (near(p.at(-1)!, start)) return [...p].reverse();
}

function closeTo(t: Timeline, a: Action, c: Copy) {
  return previous(t, a).flatMap((s) => {
    if (s.kind !== 'sew') return [];
    const segments = s.crossing ? [s.crossing.from, s.crossing.to] : [s];
    return segments.flatMap((r) => {
      if (
        !r.join ||
        r.join.overlay ||
        r.copies.length !== 2 ||
        r.paths.length !== 2 ||
        r.paths.some((p) => p.length < 2) ||
        !a.before.joins.has(r.join.id)
      )
        return [];
      return r.copies.flatMap((p, i) =>
        same(c, p) ? [{ copy: r.copies[1 - i], path: r.paths[i], mate: r.paths[1 - i], id: r.join!.id }] : [],
      );
    });
  });
}

// A stretch seam may be a flat band. Only a previously sewn loop with a
// registered half-depth fold can be presented as a double circular cuff.
export function cuffJunction(t: Timeline, a: Action) {
  if (
    !['pair', 'pin', 'sew'].includes(a.kind) ||
    a.incomplete ||
    a.join?.mechanics !== 'stretch' ||
    a.copies.length !== 2 ||
    a.paths.length !== 2 ||
    !a.paths.every(straight)
  )
    return;
  const [cuff, sleeve] = a.copies;
  const fold = previous(t, a).find((s) => s.loop && same(s.copies[0], cuff));
  if (!fold?.loop) return;
  const { width, depth } = fold.loop;
  const size = a.tools[1].total;
  if (width < 20 || depth < 4 || Math.abs(a.tools[0].total - width) > 0.05 || size <= width) return;
  const edges = closeTo(t, a, cuff);
  if (!edges.some((e) => same(e.copy, cuff) && Math.abs(measurePath(e.path).total - depth * 2) < 0.05))
    return;
  const left = a.paths[1][0],
    right = a.paths[1].at(-1)!;
  if (
    !closeTo(t, a, sleeve).some((e) => same(e.copy, sleeve) && orient(e.path, left) && orient(e.mate, right))
  )
    return;
  const previousEdge = edges.find(
    (e) =>
      !same(e.copy, cuff) &&
      !same(e.copy, sleeve) &&
      Math.abs(measurePath(e.path).total - width) < 0.05 &&
      Math.abs(Math.abs(e.path[0].y - a.paths[0][0].y) - 2 * depth) < 0.05,
  );
  const pin = t.actions.find((s) => s.join?.id === a.join?.id && s.kind === 'pin' && !s.incomplete);
  const marks = pin?.pins?.filter((n) => n >= 0 && n < 1);
  if (!marks || ![0, 0.25, 0.5, 0.75].every((n) => marks.includes(n))) return;
  return { cuff, sleeve, width, depth, size, marks, previousEdge };
}
export type CuffJunction = NonNullable<ReturnType<typeof cuffJunction>>;

function zipPair(a: Action) {
  return (
    !a.incomplete &&
    ['pair', 'pin', 'sew'].includes(a.kind) &&
    a.join &&
    !a.join.overlay &&
    a.copies.length === 2 &&
    a.zipTape &&
    a.paths.length === 2 &&
    a.paths.every((p) => straight(p) && Math.abs(p[0].x - p.at(-1)!.x) < 0.05 && p[0].y > p.at(-1)!.y)
  );
}

// Require both ends of a distinct tab to have already been sewn, both
// tape segments basted under one opening, and the fold at the tape stop.
export function tabJunction(t: Timeline, a: Action) {
  if (!zipPair(a)) return;
  const [shell, facing] = a.copies;
  const prior = previous(t, a);
  const tapes = prior.filter((s) => s.kind === 'baste' && s.zipTape && s.opening && s.temporary);
  const anchor = tapes.find(
    (s) =>
      same(s.copies[0], shell) &&
      near(s.zipTape![0], a.paths[0][0]) &&
      near(s.zipTape!.at(-1)!, a.zipTape!.at(-1)!),
  );
  if (!anchor) return;
  const extension = tapes.filter(
    (s) => s.opening!.label === anchor.opening!.label && !same(s.copies[0], shell),
  );
  if (extension.length !== 1) return;
  const tab = extension[0].copies[0];
  const { widthMm: width, heightMm: height } = tab.piece,
    depth = height / 2;
  if (
    same(tab, facing) ||
    width < 8 ||
    depth < 8 ||
    !near(extension[0].paths[0][0], { x: 0, y: 0 }) ||
    !near(extension[0].paths[0].at(-1)!, { x: 0, y: depth })
  )
    return;
  const fold = prior.find(
    (s) =>
      s.kind === 'fold' &&
      same(s.copies[0], tab) &&
      s.paths.some(
        (path) =>
          straight(path) &&
          Math.abs(measurePath(path).total - width) < 0.05 &&
          path.every((p) => Math.abs(p.y - depth) < 0.05),
      ),
  );
  if (!fold) return;
  const ends = [shell, facing].map((c, i) =>
    closeTo(t, a, c).find((e) => {
      if (!same(e.copy, tab) || Math.abs(measurePath(e.path).total - width) > 0.05 || !straight(e.mate))
        return false;
      const j = near(e.path[0], a.paths[i][0]) ? 0 : near(e.path.at(-1)!, a.paths[i][0]) ? -1 : undefined;
      return (
        j !== undefined &&
        near(e.mate.at(j)!, { x: 0, y: i * height }) &&
        near(e.mate.at(j === 0 ? -1 : 0)!, { x: width, y: i * height })
      );
    }),
  );
  if (!ends[0] || !ends[1]) return;
  return { shell, facing, tab, width, depth, joins: [ends[0].id, ends[1].id], length: anchor.tools[0].total };
}
export type TabJunction = NonNullable<ReturnType<typeof tabJunction>>;

function portion(path: Point[], length: number) {
  const walk = measurePath(path);
  const { x, y } = walk.at(length);
  return [...walk.points.filter((_, i) => walk.distances[i] < length - 0.0001), { x, y }];
}

// This is an optional exercise on scraps, separate from the issued
// stitches. The corner and both short arms are traced from the project.
// The second layer has to match the same corner before offering it.
export function cornerStudy(t: Timeline, a: Action) {
  if (!zipPair(a) || !(t.stitchMm >= 0.5 && t.stitchMm <= 12)) return;
  const arms = a.copies.map((c, i) => {
    const path = a.paths[i],
      end = path.at(-1)!;
    const hits = closeTo(t, a, c).flatMap((e) => {
      if (a.copies.some((copy) => same(copy, e.copy))) return [];
      const edge = orient(e.path, end);
      if (!edge || measurePath(edge).total < 30) return [];
      return [portion(edge, 30)];
    });
    if (hits.length !== 1 || a.tools[i].total < 30) return;
    const from = portion([...path].reverse(), 30).reverse();
    return [...from, ...hits[0].slice(1)];
  });
  const [first, second] = arms;
  if (!first || !second) return;
  const tools = [measurePath(first), measurePath(second)];
  for (let d = 0; d <= 60; d += 1) {
    const p = tools[0].at(d),
      q = tools[1].at(d);
    if (!near({ x: p.x - first[0].x, y: p.y - first[0].y }, { x: q.x - second[0].x, y: q.y - second[0].y }))
      return;
  }
  const stitches = planStitches(first, t.stitchMm);
  if (stitches.pivots.size !== 1) return;
  const pivot = [...stitches.pivots][0];
  if (Math.abs(stitches.marks[pivot] - 30) > 0.05) return;
  const angle = tools[0].at(30.001).angle - tools[0].at(29.999).angle;
  const degrees = Math.round((Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180) / Math.PI);
  return { first, second, tools, pivot, stitches, degrees };
}
