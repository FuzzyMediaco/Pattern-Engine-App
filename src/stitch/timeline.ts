import type {
  ConstructionJoin,
  ConstructionRef,
  PaperFormat,
  PatternPiece,
  Point2D as Point,
  UniversalPatternBundle as Pattern,
} from '../types/pattern';
import { traceRef } from '../local/graphBuilder';
import { planCuttingLayout, type LayoutPlacement } from '../local/materialLayout';
import { stockRows, type KitStock } from './shopping';
import { seamWalk } from '../local/sewingGuide';
import { measurePath, planStitches, type StitchPlan, type ToolPath } from '../engineering/stitchMotion';
import { lessons, type Lesson } from './lesson';
import { actionHash } from './operationBinding';

export type Copy = { piece: PatternPiece; copy: number };
export const copyId = ({ piece, copy }: Copy) => piece.pieceKey + '/' + copy;
export const copyName = ({ piece, copy }: Copy) => piece.name + (piece.cutQty > 1 ? ' · ' + (copy + 1) : '');
export const mm = (n: number) => +n.toFixed(3) + ' mm';
export const actionNames = {
  calibrate: 'Check print scale',
  trim: 'Trim the tiles',
  tape: 'Tape the pattern',
  trace: 'Trace the size',
  sample: 'Check the sample',
  layout: 'Lay out fabric',
  cut: 'Cut fabric',
  mark: 'Transfer marks',
  pair: 'Align the pieces',
  pin: 'Pin the layers',
  sew: 'Sew the seam',
  hand: 'Hand stitch',
  fold: 'Fold the edge',
  press: 'Press the fold',
  clip: 'Clip the opening',
  turn: 'Turn through the gap',
  stuff: 'Add filling',
  hardware: 'Fit the hardware',
  check: 'Check the work',
  finish: 'Final inspection',
};
export type ActionKind = keyof typeof actionNames;
type Edge = { label: string; copy: Copy; path: Point[] };
export type Cue = { at: number; label: string; text: string; hint: string };
export type ActionSpec = {
  kind: ActionKind;
  copies: Copy[];
  paths: Point[][];
  caption: string;
  warning?: string;
  face?: 'right sides together' | 'wrong sides together' | 'wrong side' | 'right side';
  join?: ConstructionJoin;
  protectedEdges?: Edge[];
  placement?: LayoutPlacement;
  layoutIndex?: number;
  opening?: Edge;
  facingPath?: Point[];
  hardware?: 'zip' | 'thread' | 'fastener';
  allowanceMm?: number;
  incomplete?: string;
  reference?: string;
};
export type ConstructionAction = ActionSpec & {
  id: string;
  index: number;
  start: number;
  duration: number;
  lessonIndex: number;
  tools: ToolPath[];
  stitches?: StitchPlan;
  events: Cue[];
  requires: string[];
  warning: string;
  protectedEdges: Edge[];
  face: NonNullable<ActionSpec['face']>;
  before: Checkpoint;
  after: Checkpoint;
};
export type Checkpoint = {
  pieces: ReadonlyMap<string, ActionKind>;
  joins: ReadonlySet<string>;
  openings: ReadonlySet<string>;
};
export type TimelineOptions = { paper?: PaperFormat; widthMm?: number; stitchMm?: number; stock?: KitStock };
export type Timeline = ReturnType<typeof constructionTimeline>;
const closed = (points: Point[]) => (points.length ? [...points, points[0]] : []);
const matches = (c: Copy, r: ConstructionRef) => c.piece.pieceKey === r.piece && c.copy === r.copy;
const cuts = (p: PatternPiece) =>
  closed(p.seamAllowanceVerticesMm?.length ? p.seamAllowanceVerticesMm : p.verticesMm);
const marks = ({ piece, copy }: Copy) =>
  (piece.constructionMarks ?? []).filter((m) => m.copy == null || m.copy === copy);
const slits = (copy: Copy) =>
  marks(copy)
    .filter((m) => /clip after sewing|cut only after sewing/i.test(m.label))
    .map((m) => m.points);
const foldLines = (copy: Copy) =>
  marks(copy)
    .filter((m) => /fold|crease/i.test(m.label))
    .map((m) => m.points);
const unique = (pieces: Copy[]) => [...new Map(pieces.map((c) => [copyId(c), c])).values()];
const copiesOf = (l: Lesson) =>
  l.operation.pieces.flatMap(({ piece, copies }) =>
    (copies.length ? copies.map((n) => n - 1) : Array.from({ length: piece.cutQty }, (_, i) => i)).map(
      (copy) => ({ piece, copy }),
    ),
  );
function protectedEdge(pattern: Pattern, ref: ConstructionRef, label: string): Edge[] {
  const piece = pattern.pieces.find((p) => p.pieceKey === ref.piece);
  if (!piece || ref.copy < 0 || ref.copy >= piece.cutQty) return [];
  try {
    return [{ label, copy: { piece, copy: ref.copy }, path: traceRef(ref, piece) }];
  } catch {
    return [];
  }
}

function eventsFor(spec: ActionSpec, stitches?: StitchPlan) {
  const events: Cue[] = [
    { at: 0, label: actionNames[spec.kind], text: spec.caption, hint: spec.warning ?? '' },
  ];
  if (stitches) {
    for (const corner of stitches.pivots) {
      const at = stitches.starts[corner] + 0.4 * stitches.cycle;
      events.push({
        at,
        label: 'Pivot',
        text: 'Needle down. Lift the foot, pivot, then lower the foot.',
        hint: 'Keep the corner on the needle.',
      });
      events.push({
        at: at + stitches.hold,
        label: 'Continue',
        text: 'Follow the next edge.',
        hint: spec.warning ?? '',
      });
    }
    events.push({
      at: stitches.duration,
      label: 'Stop',
      text: 'Stop on the last mark. Raise the needle.',
      hint: 'Keep fingers clear until the machine stops.',
    });
  }
  return events;
}

const durations: Partial<Record<ActionKind, number>> = {
  calibrate: 5,
  trim: 4,
  tape: 5,
  trace: 4,
  sample: 5,
  layout: 4,
  cut: 4,
  mark: 3,
  pair: 3.5,
  pin: 3,
  clip: 7,
  turn: 5,
  press: 3.5,
  finish: 5,
};

export function constructionTimeline(pattern: Pattern, options: TimelineOptions = {}) {
  const paper = options.paper ?? 'letter';
  const widthMm = options.widthMm ?? Number(pattern.draftSpec?.options?.fabricWidthMm ?? 1400);
  const stitchMm = options.stitchMm ?? 2.5;
  const list = lessons(pattern);
  const graph = pattern.constructionGraph?.sizes.find((g) => g.size === pattern.baseSize);
  const layouts =
    options.stock && !options.widthMm
      ? stockRows(pattern, options.stock)
      : planCuttingLayout(pattern.pieces, widthMm).map((row) => ({ ...row, width: widthMm, problem: '' }));
  const actions: ConstructionAction[] = [];
  const problems: string[] = [];
  let before: Checkpoint = { pieces: new Map(), joins: new Set(), openings: new Set() };
  let duration = 0;
  const previousByCopy = new Map<string, string>(),
    lastByLesson = new Map<string, string>();
  const instances = new Map<string, number>();
  function add(lessonIndex: number, spec: ActionSpec) {
    const lesson = list[lessonIndex];
    const tools = spec.paths.map(measurePath);
    let stitches: StitchPlan | undefined;
    if (spec.kind === 'sew' || spec.kind === 'hand') {
      try {
        stitches = planStitches(spec.paths[0], spec.kind === 'hand' ? Math.max(3, stitchMm) : stitchMm);
      } catch {
        spec.incomplete = 'The needle needs a measured path.';
      }
    }
    const seconds = stitches ? stitches.duration + 1.8 : (durations[spec.kind] ?? 4.4);
    const identity =
      (lesson?.id ?? 'table') +
      '-' +
      spec.kind +
      '-' +
      actionHash([spec.copies.map(copyId), spec.join?.id, spec.reference, spec.paths]);
    const serial = (instances.get(identity) ?? 0) + 1;
    instances.set(identity, serial);
    const id = identity + '-' + serial;
    const requires = new Set<string>();
    for (const dep of lesson?.requires ?? []) {
      const prior = lastByLesson.get(dep);
      if (prior) requires.add(prior);
      else spec.incomplete = 'A prerequisite for this action is missing.';
    }
    for (const c of unique(spec.copies)) {
      const prev = previousByCopy.get(copyId(c));
      if (prev) requires.add(prev);
      previousByCopy.set(copyId(c), id);
    }
    if (lesson) lastByLesson.set(lesson.id, id);
    const pieces = new Map(before.pieces);
    const joins = new Set(before.joins),
      openings = new Set(before.openings);
    if (!spec.incomplete) {
      for (const c of spec.copies) pieces.set(copyId(c), spec.kind);
      if (spec.join && (stitches || spec.kind === 'press')) joins.add(spec.join.id);
      if ((spec.kind === 'clip' || spec.kind === 'hardware') && spec.opening)
        openings.add(spec.opening.label);
      if (spec.kind === 'turn' && spec.opening) openings.add(spec.opening.label);
      if (stitches && spec.opening) openings.delete(spec.opening.label);
    } else problems.push((lesson?.title ?? actionNames[spec.kind]) + ' · ' + spec.incomplete);
    const after = { pieces, joins, openings };
    const action: ConstructionAction = {
      ...spec,
      id,
      index: actions.length,
      start: duration,
      duration: seconds,
      lessonIndex,
      before,
      after,
      face: spec.face ?? 'right side',
      protectedEdges: spec.protectedEdges ?? [],
      warning: spec.warning ?? '',
      events: eventsFor(spec, stitches),
      tools,
      stitches,
      requires: [...requires],
    };
    actions.push(action);
    before = after;
    duration += seconds;
  }
  const paperStep = (kind: ActionKind, caption: string, warning = '') =>
    add(-1, { kind, copies: [], paths: [], caption, warning });
  paperStep(
    'calibrate',
    'Print at actual size. Measure both sides of the 100 mm square.',
    'Stop if either side is off. Turn off scaling in the print dialog.',
  );
  paperStep('trim', 'Trim along the registration lines. Keep the mating margins intact.');
  paperStep('tape', 'Match row and column codes. Overlap by 5 mm and tape the joins.');
  paperStep('trace', 'Trace the outer cutting line and transfer the grain arrows and size marks.');
  const prep = list.findIndex(
    (l) =>
      l.operation.techniques.includes('mark') &&
      !l.operation.joins.length &&
      l.operation.pieces.length === pattern.pieces.length,
  );
  const firstSew = list.findIndex((l) => l.operation.joins.length > 0);
  const prelim = list
    .map((l, i) => i)
    .filter((i) => i !== prep && i < firstSew && list[i].operation.techniques.includes('sample'));
  const sample = (i: number) => {
    const copies = i < 0 ? layouts.flatMap((l) => l.placements).slice(0, 2) : copiesOf(list[i]);
    add(i, {
      kind: 'sample',
      copies,
      paths: copies.slice(0, 2).map((c) => cuts(c.piece)),
      caption: 'Baste a sample in similar fabric. Check size and movement before cutting the final cloth.',
      warning: 'Transfer corrections to the paper pattern first.',
    });
  };
  if (prelim.length) prelim.forEach(sample);
  else sample(-1);
  for (const [layoutIndex, layout] of layouts.entries()) {
    const positions = layout.placements;
    const tooWide = !!layout.problem || positions.some((p) => p.bounds.right > layout.width + 0.01);
    add(prep, {
      kind: 'layout',
      layoutIndex,
      copies: positions,
      paths: [],
      caption: layout.zone + ' · ' + mm(layout.width) + ' · Align the grain arrows parallel to the selvage.',
      incomplete: tooWide ? layout.problem || 'The roll is too narrow.' : undefined,
      warning: tooWide
        ? 'This piece exceeds the roll width. Stop and choose wider fabric.'
        : 'Keep mirrored pairs opposite. Reserve both halves of each fold.',
    });
    for (const placement of positions) {
      const { piece } = placement;
      const ref = { copies: [placement], placement, layoutIndex };
      const line = cuts(piece);
      const onFold = piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd;
      const cutting = onFold ? freeEdges(line, piece.foldEdgeStart!, piece.foldEdgeEnd!) : [line];
      add(prep, {
        ...ref,
        kind: 'cut',
        paths: cutting,
        caption: 'Cut ' + copyName(placement) + ' on the outside line.',
        warning: onFold
          ? 'Keep the folded edge intact.'
          : 'The seam allowance is included. Leave interior slits closed.',
      });
      const targets = marks(placement)
        .filter((m) => m.kind !== 'opening' && !/clip|slit|cut only/i.test(m.label))
        .map((m) => m.points);
      for (const n of piece.notches) targets.push([{ x: n.x - 1.5, y: n.y }, n]);
      add(prep, {
        ...ref,
        kind: 'mark',
        paths: targets.length ? targets : [[piece.grainlineStart, piece.grainlineEnd]],
        caption: targets.length
          ? 'Transfer the printed marks to this copy with chalk or thread.'
          : 'Mark the grain direction and identify this copy on the reverse.',
        warning: 'Check the fabric face. Test the marking tool on a scrap first.',
      });
    }
  }
  const edges =
    graph?.openings.flatMap((o) => o.refs.flatMap((r) => protectedEdge(pattern, r, o.label))) ?? [];

  // A backing seam can include a future hand opening. Keep only its
  // temporary turning gap clear until the backed piece is attached.
  const openingStep = new Map(list.flatMap((l, i) => l.operation.openings.map((o) => [o.label, i] as const)));
  const closures = new Set(graph?.joins.map((j) => j.id));
  const turnedCopies = new Set(edges.filter((e) => closures.has(e.label)).map((e) => copyId(e.copy)));
  for (const [i, l] of list.entries()) {
    if (i === prep || prelim.includes(i)) continue;
    const { techniques, joins, finishes, openings } = l.operation;
    const has = (kind: string) => techniques.includes(kind);
    const participating = copiesOf(l);
    const insert = (spec: ActionSpec) => add(i, spec);
    const start = actions.length;
    const issued = pattern.techPack.assemblySteps[i].binding;
    if (
      issued &&
      (issued.openings.length !== openings.length || issued.finishes.length !== finishes.length)
    ) {
      insert({
        kind: 'check',
        copies: participating,
        paths: [],
        caption: 'Review this revision.',
        incomplete: 'Opening or finish changed. Regenerate these instructions.',
      });
      continue;
    }
    const relevant = edges.filter((e) => openings.some((o) => o.label === e.label));
    const gaps = relevant.filter((e) => /turn(ing)? (opening|gap)|stuffing|unsewn/i.test(e.label));
    const primaryFace = has('stack')
      ? 'wrong sides together'
      : has('back') || l.windowIndex === 0
        ? 'wrong side'
        : has('front')
          ? 'right side'
          : 'right sides together';
    const isWindow = l.windowIndex >= 0;
    const stitchFace = isWindow && l.windowIndex === 1 ? 'right sides together' : primaryFace;
    const fold = (c: Copy, line: Point[], allowanceMm?: number) => {
      const base = { copies: [c], paths: [line], face: 'wrong side' as const, allowanceMm };
      insert({
        ...base,
        kind: 'fold',
        caption: 'Fold ' + copyName(c) + ' to the wrong side along the marked line.',
      });
      insert({
        ...base,
        kind: 'press',
        caption: 'Set the fold in short presses. Lift and move the iron.',
        warning: 'Test the heat on a scrap and use a press cloth.',
      });
    };
    const protectedFor = (active: Copy[]) =>
      edges.filter(
        (e) =>
          active.some((c) => copyId(c) === copyId(e.copy)) &&
          (!turnedCopies.has(copyId(e.copy)) ||
            (closures.has(e.label) ? !before.joins.has(e.label) : (openingStep.get(e.label) ?? 0) <= i)) &&
          !/clearance|path|setting|measurement/i.test(e.label),
      );
    for (const finish of finishes) {
      const edge = protectedEdge(pattern, finish.ref, finish.label)[0];
      if (!edge || finish.kind === 'opening') continue;
      const { path, copy } = edge;
      if (finish.kind === 'fold' || finish.kind === 'hem') fold(copy, path, finish.allowanceMm);
      if (finish.kind === 'hem')
        insert({
          kind: 'sew',
          copies: [copy],
          paths: [path],
          face: 'wrong side',
          allowanceMm: finish.allowanceMm,
          caption: 'Follow the folded hem, keeping the free layers clear.',
          warning: 'Remove pins before the foot reaches them.',
        });
      if (finish.kind === 'finish')
        insert({
          kind: 'check',
          copies: [copy],
          paths: [path],
          caption: finish.label + '. Inspect this edge before enclosing it.',
        });
    }
    if (has('fold') && !finishes.some((f) => f.kind === 'fold' || f.kind === 'hem'))
      for (const c of participating) for (const line of foldLines(c)) fold(c, line);
    const afterClip =
      has('turn') && l.requires.some((id) => list.some((prior) => prior.id === id && prior.inspectFaces));
    const nextStepTurns =
      list[i + 1]?.requires.includes(l.id) && list[i + 1].operation.techniques.includes('turn');
    if (l.inspectFaces || afterClip) {
      // One clip through a stitched stack. Locate it by the registered
      // rectangle on its host, even when two windows share a single copy.
      const used = new Set<string>();
      const candidates = (graph?.joins ?? []).filter((j) => j.a.kind === 'line' && j.b.kind === 'line');
      const supports = (j: ConstructionJoin) =>
        Number(
          participating.some(
            (c) =>
              (matches(c, j.a) || matches(c, j.b)) &&
              /support|interfacing|stabiliz/i.test(c.piece.materialGroup + ' ' + c.piece.fabricZone),
          ),
        );
      candidates.sort((a, b) => supports(a) - supports(b));
      for (const pair of candidates) {
        if (pair.a.kind !== 'line' || pair.b.kind !== 'line') continue;
        const left = participating.find((c) => matches(c, pair.a));
        const right = participating.find((c) => matches(c, pair.b));
        if (!left || !right || pair.a.points.length !== 5 || pair.b.points.length !== 5) continue;
        const area = (c: Copy) => c.piece.widthMm * c.piece.heightMm;
        const [host, facing, box, local] =
          area(left) >= area(right)
            ? [left, right, pair.a.points, pair.b.points]
            : [right, left, pair.b.points, pair.a.points];
        const xs = box.map((p) => p.x),
          ys = box.map((p) => p.y);
        if (box[0].x !== box[4].x || box[0].y !== box[4].y) continue;
        const within = (p: Point) =>
          p.x >= Math.min(...xs) &&
          p.x <= Math.max(...xs) &&
          p.y >= Math.min(...ys) &&
          p.y <= Math.max(...ys);
        let lines = slits(host).filter((points) => points.every(within));
        if (!lines.length)
          lines = slits(facing)
            .map((path) =>
              path.map((q) => ({ x: q.x + box[0].x - local[0].x, y: q.y + box[0].y - local[0].y })),
            )
            .filter((points) => points.every(within));
        if (
          !lines.length ||
          !box
            .slice(0, 4)
            .every((corner) =>
              lines.some((path) => path.some((q) => Math.hypot(q.x - corner.x, q.y - corner.y) < 2)),
            )
        )
          continue;
        const keys = [copyId(host) + actionHash(box), copyId(facing) + actionHash(local)];
        if (keys.some((key) => used.has(key))) continue;
        keys.forEach((key) => used.add(key));
        const edge = { copy: host, label: pair.id, path: box };
        const parts = [host, facing];
        const complete = before.joins.has(pair.id);
        if (l.inspectFaces) {
          insert({
            kind: 'clip',
            copies: parts,
            paths: lines,
            opening: edge,
            protectedEdges: [edge],
            caption: 'Cut the center first. Snip toward each corner in turn.',
            warning: 'Inspect both faces. Stop short of the stitches.',
            incomplete: complete ? undefined : 'The stitched perimeter could not be verified.',
          });
        }
        if (afterClip || (!nextStepTurns && !isWindow)) {
          const ready = complete && before.openings.has(edge.label);
          const through = { copies: parts, paths: [box], opening: edge, facingPath: local };
          insert({
            ...through,
            kind: 'turn',
            caption:
              'Draw ' +
              copyName(facing) +
              ' through the opening to the wrong side. Roll the corners out gently.',
            incomplete: ready ? undefined : 'Open the measured slit before turning.',
          });
          insert({
            ...through,
            kind: 'press',
            face: 'wrong side',
            caption: 'Press the window flat through a cloth. Check every corner for a tuck.',
          });
        }
      }
      if (!used.size)
        insert({
          kind: 'check',
          copies: participating,
          paths: [],
          caption: 'Keep this stack intact.',
          incomplete: 'A stitched rectangle and matching clip marks are required.',
        });
    }
    const turn = (gap: Edge, sides: Copy[] = [gap.copy], paths: Point[][] = [gap.path]) => {
      const copies = unique(sides);
      const base = { copies, paths: paths.slice(0, copies.length), opening: gap };
      const requirement = graph?.openings.find((o) => o.label === gap.label)?.minimumMm ?? 0;
      const incomplete =
        measurePath(gap.path).total + 0.01 < requirement ? 'The turning gap is too short.' : undefined;
      insert({
        ...base,
        kind: 'turn',
        caption: 'Turn the work through ' + gap.label + '. Ease one section through at a time.',
        incomplete,
      });
      if (has('press') && copies.length > 1)
        insert({
          ...base,
          kind: 'press',
          caption: 'Press the turned edges, tucking the gap allowances inside before closing them.',
          warning: 'Lift the iron between presses. Protect the face with a pressing cloth.',
          incomplete,
        });
      if (has('stuff'))
        insert({
          ...base,
          kind: 'stuff',
          caption: 'Push small tufts into the ends first. Fill the middle evenly.',
          warning: 'Keep filling clear of the closing seam.',
          incomplete,
        });
    };
    if (!joins.length && gaps.length)
      for (const gap of gaps) {
        turn(gap);
        insert({
          kind: 'hand',
          copies: [gap.copy],
          paths: [gap.path],
          opening: gap,
          caption: 'Bring the folded edges together and close the turning gap by hand.',
        });
      }
    if (has('turn') && !afterClip && !gaps.length && !l.inspectFaces && !isWindow && !joins.length) {
      const access = edges.find(
        (e) =>
          participating.some((c) => copyId(c) === copyId(e.copy)) &&
          /zipped opening|permanent access|turning opening|turning gap/i.test(e.label) &&
          actions.some((a) => a.kind === 'hardware' && a.opening?.label === e.label),
      );
      if (access) turn(access);
    }
    if (
      l.windowIndex === 4 ||
      (has('zip') && relevant.some((e) => /zipped opening|permanent access/i.test(e.label))) ||
      (!joins.length &&
        !gaps.length &&
        !l.inspectFaces &&
        l.windowIndex !== 3 &&
        (has('zip') || has('thread') || has('adjust')))
    ) {
      const zipped = has('zip') && !has('thread');
      // Zipper stop ticks and opening registration marks are only landmarks.
      // A slider must follow the registered opening or an explicit zipper line,
      // never an incidental seam from a finishing step that mentions the tape.
      const runs = zipped
        ? relevant.length
          ? relevant
          : participating.flatMap((copy) =>
              marks(copy)
                .filter(
                  (m) =>
                    m.kind === 'opening' &&
                    /zip/i.test(m.label) &&
                    !/\b(start|end|stop|tick|notch)\b/i.test(m.label) &&
                    m.points.length > 1,
                )
                .map((m) => ({ copy, label: m.label, path: m.points })),
            )
        : participating.slice(0, 2).map((c) => {
            const mark = marks(c).find((m) => /button|pleat|casing|route|elastic|cable/i.test(m.label));
            const seam = graph?.joins.flatMap((j) => [j.a, j.b]).find((r) => matches(c, r));
            return {
              copy: c,
              label: mark?.label ?? copyName(c),
              path: mark?.points ?? (seam && protectedEdge(pattern, seam, '')[0]?.path) ?? [],
            };
          });
      for (const edge of runs)
        insert({
          kind: 'hardware',
          hardware: zipped ? 'zip' : has('thread') ? 'thread' : 'fastener',
          copies: [edge.copy],
          paths: [edge.path],
          opening: edge,
          caption: zipped
            ? 'Center the zipper on the marked opening. Check the slider end to end.'
            : has('thread')
              ? 'Feed the tape or cord along its route. Keep it flat.'
              : 'Test each fastening position before securing the ends.',
          warning: zipped
            ? 'Keep the needle clear of hard stops.'
            : 'Check the full range of movement without forcing it.',
          incomplete: edge.path.length < 2 ? 'This hardware has no measured route.' : undefined,
        });
    }
    for (const [jIndex, join] of joins.entries()) {
      const walk = seamWalk(pattern, join);
      if (!walk) {
        insert({
          kind: 'check',
          copies: participating,
          paths: [],
          join,
          caption: 'Review the printed seam.',
          incomplete: 'No matching pair of measured edges.',
        });
        continue;
      }
      const { a, b } = walk;
      const sides = [
        { piece: a.piece, copy: a.copy - 1 },
        { piece: b.piece, copy: b.copy - 1 },
      ];
      const paths = [a.path, join.orientation === 'opposite' ? [...b.path].reverse() : b.path];
      const gap = gaps.find(
        (e) =>
          sides.some((c) => copyId(c) === copyId(e.copy)) &&
          (closures.has(e.label)
            ? join.id === e.label
            : join.id.includes(' gap') || jIndex === joins.length - 1),
      );
      if (gap) turn(gap, sides, paths);
      const exclusions = protectedFor(sides).filter((e) => e.label !== gap?.label);
      const hand = (has('hand') && !gaps.length) || !!gap || l.windowIndex === 0;
      const missingGap = !gap && has('turn') && join.id.endsWith(' gap');
      const pair = {
        copies: sides,
        paths,
        join,
        face: gap || (gaps.length && join.overlay) ? 'right side' : stitchFace,
        protectedEdges: exclusions,
        opening: gap,
        incomplete: missingGap ? 'This closure requires a measured turning gap.' : undefined,
        allowanceMm: join.a.kind === 'rim' ? pattern.seamAllowanceMm : undefined,
      } satisfies Partial<ActionSpec>;
      const same = copyId(sides[0]) === copyId(sides[1]) && join.overlay === 'both';
      const ease = Math.abs(a.length - b.length);
      const warning = exclusions.length
        ? 'Keep ' + exclusions[0].label.replace(/^Open /, '').replace(/^./, (s) => s.toLowerCase()) + ' open.'
        : 'Remove pins before sewing. Keep fingers beside the foot.';
      if (!same) {
        insert({
          ...pair,
          kind: 'pair',
          caption: 'Match ' + copyName(sides[0]) + ' and ' + copyName(sides[1]) + ', ' + stitchFace + '.',
          warning: join.insertion ?? (exclusions.length ? warning : 'Match corresponding ends and notches.'),
        });
        insert({
          ...pair,
          kind: 'pin',
          caption:
            ease > 1
              ? 'Distribute ' + mm(ease) + ' of difference between the match points.'
              : 'Pin the ends first, then secure the middle.',
          warning,
        });
      }
      insert({
        ...pair,
        kind: hand ? 'hand' : 'sew',
        caption: (hand ? 'Hand stitch ' : 'Sew ') + mm(a.length) + ' along the highlighted line.',
        warning: hand ? 'Protect your supporting hand with a thimble.' : warning,
      });
      if (has('press') && !gaps.length && !l.inspectFaces)
        insert({
          ...pair,
          kind: 'press',
          caption: 'Press the joined edge in sections through a cloth.',
          warning: 'Lift the iron between presses to avoid stretching.',
        });
    }
    if (actions.length === start) {
      const paths = participating.slice(0, 2).map((c) => cuts(c.piece));
      insert({
        kind: has('sample') ? 'sample' : 'check',
        copies: participating,
        paths,
        caption: pattern.techPack.assemblySteps[i].instruction.split(/(?<=[.!?])\s/)[0],
        incomplete:
          !paths.length || (has('turn') && !gaps.length) || has('clip') || has('stuff')
            ? 'Check the written instruction. A verified motion path is missing.'
            : undefined,
      });
    }
  }
  add(-1, {
    kind: 'finish',
    copies: unique(layouts.flatMap((l) => l.placements)),
    paths: [],
    caption: 'Inspect both faces, check the openings and remove loose thread. Test fit before use.',
  });
  for (const join of graph?.joins ?? [])
    if (!before.joins.has(join.id)) problems.push('Missing seam motion for ' + join.id + '.');
  return { list, actions, duration, problems: [...new Set(problems)], layouts, widthMm, paper, stitchMm };
}

// Split the cutter path at a folded edge. Joining the two ends of the
// remaining path would instruct a maker to cut through the fold.
function freeEdges(points: Point[], a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const near = (p: Point) => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) < 0.15 * Math.hypot(dx, dy);
  const paths: Point[][] = [];
  let run: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1],
      q = points[i];
    if (near(p) && near(q)) {
      run = [];
      continue;
    }
    if (!run.length) paths.push((run = [p]));
    run.push(q);
  }
  return paths;
}

export function timelineBlockers(pattern: Pattern) {
  try {
    return constructionTimeline(pattern).problems;
  } catch {
    return ['The construction timeline needs a valid assembly and measured tool paths.'];
  }
}
