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
import { stockRows, type KitStock } from './stockPlan';
import { seamWalk } from '../local/sewingGuide';
import { measurePath, planStitches, type StitchPlan, type ToolPath } from '../engineering/stitchMotion';
import { lessons, type Lesson } from './operationLessons';
import {
  pairedAdjustment,
  swatches,
  teachingPaths,
  type FitMeasure,
  type Swatch,
  type Adjustment,
} from './timelineTeaching';
import {across,boundEdge,connectedLayers,crossingOrder,fuseStations,type Grade,type Crossing} from './timelineFinishing';
import {cordLessons,type CordLesson} from './drawcordLesson';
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
  paperCut: 'Cut out the paper',
  swatch: 'Test stretch and return',
  adjust: 'Adjust paper length',
  fit: 'Check the fit',
  baste: 'Baste the seam',
  nest: 'Settle the lining',
  layout: 'Lay out fabric',
  cut: 'Cut fabric',
  mark: 'Transfer marks',
  pair: 'Align the pieces',
  pin: 'Pin the layers',
  sew: 'Sew the seam',
  hand: 'Hand stitch',
  fold: 'Fold the edge',
  press: 'Press through a cloth',
  fuse:'Fuse the support',
  grade:'Grade the allowances',
  roll:'Turn and roll the edge',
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
  cord?: CordLesson;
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
  swatch?: Swatch;
  adjustment?: Adjustment;
  fit?: FitMeasure[];
  temporary?: boolean;
  zipTape?: Point[];
  zipFoot?: boolean;
  window?: { outlines: Point[][]; coil: Point[] };
  loop?: { width: number; depth: number };
  ladder?: boolean;
  stayWidthMm?: number;
  fixedStitchMm?: number;
  rolled?: boolean;
  pins?: number[];
  help?: string;
  access?:{sides:Copy[],length:number,location?:string};
  fused?:ConstructionJoin[];
  grade?:Grade;
  crossing?:Crossing;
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

function eventsFor(spec: ActionSpec, seconds: number, stitches?: StitchPlan) {
  const events: Cue[] = [
    { at: 0, label: actionNames[spec.kind], text: spec.caption, hint: spec.warning ?? '' },
  ];
  if (spec.fit)
    spec.fit.forEach((measure, i) => {
      events.push({
        at: (seconds * (i + 1)) / (spec.fit!.length + 1),
        label: measure.label,
        text:
          'Finished measure · ' +
          mm(measure.targetMm) +
          ' · ' +
          measure.runs.map((r) => mm(r.length)).join(' + '),
        hint: /sleeve/i.test(measure.label)
          ? 'Reach forward and bend both elbows. Check the wrist position.'
          : /chest|bust/i.test(measure.label)
            ? 'Wear the intended layers. Sit down and reach across your body.'
            : 'Check the hem and shoulder position as you move.',
      });
    });
  if (spec.swatch) {
    events.push(
      {
        at: seconds * 0.26,
        label: 'Stretch',
        text: 'Extend the marks to ' + mm(spec.swatch.stretched) + ' along the printed arrow.',
        hint: 'Stop if the fabric distorts.',
      },
      {
        at: seconds * 0.63,
        label: 'Release',
        text: 'Let the strip relax. Check it returns to ' + mm(spec.swatch.length) + '.',
        hint: 'Test a fresh strip if the first reading is uncertain.',
      },
    );
  }
  if (spec.adjustment)
    events.push(
      {
        at: seconds * 0.36,
        label: 'Match lengths',
        text: 'Move the lower sections equally. Keep the grain arrows aligned.',
        hint: 'Keep the cuff depth unchanged.',
      },
      {
        at: seconds * 0.78,
        label: 'True the side seams',
        text: 'Blend both edges smoothly. Walk the two seams again on paper.',
        hint: 'Recheck the sample before cutting.',
      },
    );
  if(spec.access)events.push({at:seconds*.32,label:'Guide the work',text:'Ease a small bundle through the '+mm(spec.access.length)+' opening. Support the ends with your fingers.',hint:'Stop if it catches. A drawing cannot confirm bulk clearance.'},
    {at:seconds*.78,label:'Smooth the edges',text:'Draw out the corners without tugging at the seam ends.',hint:'Keep the opening accessible for the fitting.'});
  if(spec.kind==='fuse')events.push({at:seconds*.28,label:'Set the adhesive',text:'Press through the cloth in overlapping sections. Lift the iron before moving it.',hint:'Follow the adhesive supplier’s time and heat limits.'},{at:seconds*.9,label:'Let it cool',text:'Leave the fused layer flat until cool. Check for bubbles and loose edges.',hint:'Do not stretch the bonded layer.'});
  if(spec.crossing&&stitches){
    const index=stitches.marks.findIndex(m=>m>=spec.crossing!.offset);
    events.push({at:stitches.starts[Math.max(0,index-5)],label:'Cross the underarm',text:'Keep the intersection aligned. Continue directly down the side seam.',hint:'Support the thickness without pulling.'});
  }
  if (spec.kind === 'nest')
    events.push({
      at: seconds * 0.54,
      label: 'Check for twists',
      text: 'Match each underarm and wrist. Smooth the lining into the shell.',
      hint: 'Leave the turning gap open until the fit check.',
    });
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
  return events.sort((a,b)=>a.at-b.at);
}

const durations: Partial<Record<ActionKind, number>> = {
  calibrate: 5,
  trim: 8,
  paperCut: 9,
  adjust: 9,
  swatch: 9,
  nest: 7,
  fuse: 11,grade:6,roll:6,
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
    if (spec.kind === 'sew' || spec.kind === 'hand' || spec.kind === 'baste') {
      try {
        stitches = planStitches(
          spec.paths[0],
          spec.kind === 'baste' ? 4 : spec.kind === 'hand' ? Math.max(3, stitchMm) : spec.fixedStitchMm ?? stitchMm,
        );
      } catch {
        spec.incomplete = 'The needle needs a measured path.';
      }
    }
    const seconds = stitches
      ? stitches.duration + 1.8
      : spec.access?10:spec.fit
        ? (spec.fit.length + 1) * 4.5
        : (durations[spec.kind] ?? 4.4);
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
      if (!spec.temporary) for (const c of spec.copies) pieces.set(copyId(c), spec.kind);
      if (spec.join && !spec.temporary && stitches) joins.add(spec.join.id);
      if(spec.crossing&&stitches)joins.add(spec.crossing.from.join.id);
      if(spec.kind==='fuse')for(const seam of spec.fused??[])joins.add(seam.id);
      if ((spec.kind === 'clip' || spec.kind === 'hardware') && spec.opening)
        openings.add(spec.opening.label);
      if (spec.kind === 'turn' && spec.opening) openings.add(spec.opening.label);
      if (stitches && spec.opening && !spec.temporary) openings.delete(spec.opening.label);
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
      events: eventsFor(spec, seconds, stitches),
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
  paperStep(
    'paperCut',
    'Cut the traced paper templates on the outside line. Preserve the master for corrections.',
  );
  const pieces = unique(layouts.flatMap((l) => l.placements));
  const { fit, shellKeys, seams, stitching } = teachingPaths(pattern, graph);
  const shell = pieces.filter((c) => shellKeys.has(c.piece.pieceKey));
  const fitCheck = (i: number, temporary: boolean) => {
    const checks = temporary ? fit.filter((m) => m.runs[0].copy.piece.fabricZone === 'Main') : fit;
    if (!checks.length) return;
    const copies = temporary ? shell : pieces.filter((c) => before.pieces.has(copyId(c)));
    add(i, {
      kind: 'fit',
      copies,
      temporary,
      fit: checks,
      paths: checks.flatMap((m) => m.runs.map((r) => r.path)),
      caption: temporary
        ? 'Try on the basted sample over the intended layers. Sit, lift your arms and reach forward.'
        : 'Try on the work before closing the gap. Check ease and length with the fastenings closed.',
      help: temporary
        ? 'Use a test fabric with similar weight. The highlighted pieces show which finished measurements to check. Allow for the finished folds when checking the sample.'
        : 'Ask a helper to check the back and sleeves. Untwist the lining and correct tightness before closing the opening.',
      warning: 'These are pattern dimensions. Only a physical fitting can confirm comfort.',
    });
  };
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
    const copies = seams.length
      ? shell
      : i < 0
        ? layouts.flatMap((l) => l.placements).slice(0, 2)
        : copiesOf(list[i]);
    add(i, {
      kind: 'sample',
      temporary: true,
      copies,
      paths: copies.slice(0, 2).map((c) => cuts(c.piece)),
      caption: 'Baste a sample in similar fabric. Check size and movement before cutting the final cloth.',
      warning: 'Transfer corrections to the paper pattern first.',
    });
    if (!seams.length) return;
    for (const join of seams) {
      const walk = seamWalk(pattern, join);
      if (!walk) continue;
      const { a, b } = walk;
      add(i, {
        kind: 'baste',
        temporary: true,
        reference: join.id,
        copies: [
          { piece: a.piece, copy: a.copy - 1 },
          { piece: b.piece, copy: b.copy - 1 },
        ],
        paths: [a.path, join.orientation === 'opposite' ? [...b.path].reverse() : b.path],
        face: 'right sides together',
        caption: 'Baste the sample · ' + join.id + ' · ' + mm(a.length) + ' on the seam line.',
        warning: 'Use a long removable stitch. Keep the final fabric uncut.',
      });
    }
    fitCheck(i, true);
    const pair = pairedAdjustment(fit);
    if (pair)
      add(i, {
        kind: 'adjust',
        temporary: true,
        ...pair,
        caption: 'Optional correction on tracing paper. Cut both lines perpendicular to the grain.',
        warning:
          'Make changes only after fitting. This exercise leaves your pattern and print files unchanged.',
      });
  };
  if (prelim.length) prelim.forEach(sample);
  else sample(-1);
  for (const test of swatches(pieces))
    add(prelim[0] ?? -1, {
      ...test,
      kind: 'swatch',
      temporary: true,
      reference: String(test.swatch.stretched),
      caption:
        'Mark ' +
        mm(test.swatch.length) +
        ' across a scrap of ' +
        (test.copies[0].piece.materialGroup ?? 'stretch fabric') +
        '. Follow the stretch arrow.',
      help: 'Use two marks well inside the scrap. Measure between the same points while stretched and again after resting. Do this before cutting the project fabric.',
    });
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
  const stitched = new Set<(typeof stitching)[number]>();
  const tapes = new Set<Edge>();
  const shellSeams = new Set(seams.map((j) => j.id));
  const channels=cordLessons(pattern,list);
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
    const channel=channels.get(i);
    if(channel){channel.forEach(insert);continue;}
    if (
      !joins.length &&
      !finishes.length &&
      !openings.length &&
      !l.inspectFaces &&
      !has('turn') &&
      !has('zip')
    ) {
      for (const item of stitching) {
        const { run, label } = item;
        if (stitched.has(item) || !participating.some((c) => copyId(c) === copyId(run.copy))) continue;
        const temporary = /^baste/i.test(label);
        insert({
          kind: temporary ? 'baste' : 'sew',
          temporary,
          copies: [run.copy],
          paths: [run.path],
          reference: label,
          // Registered stabilizing runs use the guide's 2 mm staystitch
          // even when the user experiments with longer joining stitches.
          fixedStitchMm: temporary ? undefined : 2,
          caption:
            label +
            ' · ' +
            copyName(run.copy) +
            ' · ' +
            mm(run.length) +
            '. Follow the printed line in one layer.',
          warning: 'Support the curve. Keep the fabric relaxed as it feeds.',
        });
        stitched.add(item);
      }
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
    const fold = (c: Copy, line: Point[], allowanceMm?: number, loop?: ActionSpec['loop']) => {
      const base = { copies: [c], paths: [line], face: 'wrong side' as const, allowanceMm };
      insert({
        ...base,
        kind: 'fold',
        loop,
        caption: loop
          ? 'Turn the ring back on itself. Put wrong sides together, match the seam and align both raw edges.'
          : 'Fold ' + copyName(c) + ' to the wrong side along the marked line.',
      });
      if (loop) return;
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
    const loops = joins.filter(
      (j) =>
        j.a.piece === j.b.piece &&
        j.a.copy === j.b.copy &&
        j.a.kind === 'rim' &&
        j.b.kind === 'rim' &&
        participating.some((c) => matches(c, j.a) && marks(c).some((m) => m.kind === 'stretch')),
    );
    if (
      has('fold') &&
      !joins.some((j) => j.overlay && has('zip')) &&
      !finishes.some((f) => f.kind === 'fold' || f.kind === 'hem')
    )
      for (const c of participating)
        if (!loops.some((j) => matches(c, j.a))) for (const line of foldLines(c)) fold(c, line);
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
      const lining=gap.copy.piece.fabricZone==='Lining'&&!gap.copy.piece.materialGroup&&sides.every(c=>c.piece.fabricZone==='Lining');
      const connected=lining?connectedLayers(graph,before.joins,gap.copy,pieces):[];
      const lined=shell.length>0&&shell.every(c=>connected.some(t=>copyId(t)===copyId(c)))&&sides.every(c=>connected.some(t=>copyId(t)===copyId(c)));
      const length=measurePath(gap.path).total;
      const issuedOpening=graph?.openings.find((o) => o.label === gap.label);
      const location=lined?graph?.measures.find(m=>m.comparison==='exact'&&Math.abs(m.targetMm-length)<.05&&
        /^turning opening on /i.test(m.label)&&m.terms.length===1&&issuedOpening?.refs.some(r=>actionHash(r)===actionHash(m.terms[0].ref)))?.label.replace(/^turning opening on /i,''):undefined;
      const access=lined?{sides,length,location}:undefined;
      const base = { copies, paths: paths.slice(0, copies.length), opening: gap };
      const requirement = issuedOpening?.minimumMm ?? 0;
      const incomplete = length + 0.01 < requirement ? 'The turning gap is too short.'
          : access&&paths.some(p=>Math.abs(measurePath(p).total-length)>.05)
          ? 'The two unsewn edges must match the registered opening.' : undefined;
      insert({
        ...base,
        copies:access?connected:base.copies,
        access,
        kind: 'turn',
        caption: access?'Locate the '+mm(length)+' opening in '+(location?'the '+location:copyName(gap.copy))+'. Open the fastenings before turning.':'Turn the work through ' + gap.label + '. Ease one section through at a time.',
        help:access?'This cutaway shows the connected layers passing through a measured opening. Try the real bundle gently. If it resists, stop and recheck the gap.':undefined,
        incomplete,
      });
      if (has('press') && copies.length > 1 && !access)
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
      return access&&!incomplete?connected:undefined;
    };
    if (!joins.length && gaps.length)
      for (const gap of gaps) {
        turn(gap);
        insert({
          kind: 'hand',
          copies: [gap.copy],
          paths: [gap.path],
          opening: gap,
          incomplete:before.openings.has(gap.label)?undefined:'Confirm the measured opening before closing.',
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
    const through = actions.find(
      (a) =>
        a.kind === 'turn' &&
        a.facingPath &&
        a.opening &&
        relevant.some((e) => copyId(e.copy) === copyId(a.opening!.copy) && /zip/i.test(e.label)),
    );
    const coil =
      through &&
      graph?.measures.find(
        (m) =>
          /^Hardware length/i.test(m.label) &&
          m.terms.length === 1 &&
          matches(through.copies[0], m.terms[0].ref),
      )?.terms[0].ref;
    const window =
      through && coil?.kind === 'line' && coil.points.length === 2 && through.facingPath
        ? { outlines: [through.paths[0], through.facingPath], coil: coil.points }
        : undefined;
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
      for (const edge of runs) {
        const tape = pattern.techPack.notions.find((n) => /fusible stay tape/i.test(n.item));
        const width = Number(tape?.spec?.match(/(\d+(?:\.\d+)?) mm wide/i)?.[1]);
        if (
          zipped &&
          width > 0 &&
          width <= edge.copy.piece.widthMm / 2 &&
          shellKeys.has(edge.copy.piece.pieceKey) &&
          /zipper path/i.test(edge.label)
        ) {
          insert({
            kind: 'press',
            face: 'wrong side',
            copies: [edge.copy],
            paths: [edge.path],
            stayWidthMm: width,
            caption:
              'Stabilize ' +
              copyName(edge.copy) +
              ' with ' +
              mm(width) +
              ' fusible stay tape on the wrong side. Cover it before pressing.',
            warning: 'Test the adhesive on a scrap. Follow the tape supplier’s heat and dwell instructions.',
          });
        }
        insert({
          kind: 'hardware',
          hardware: zipped ? 'zip' : has('thread') ? 'thread' : 'fastener',
          window,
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
    }
    const {order,through:crossings}=has('crossing')?crossingOrder(pattern,joins,actions):{order:joins,through:new Map<string,string>()};
    const pending=new Map<string,ActionSpec&{join:ConstructionJoin}>();
    const finishEdge=has('grade-turn')?boundEdge(pattern,joins):undefined;
    const supports=new Set<string>();
    for (const [jIndex, join] of order.entries()) {
      if(supports.has(join.id))continue;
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
      if(/^fuse\b/i.test(join.insertion??'')&&join.overlay){
        const support=sides.find(c=>c.piece.fabricZone==='Interfacing'&&/fusible/i.test(c.piece.materialSpec??''));
        const host=sides.find(c=>c!==support);
        const fused=joins.filter(j=>j.overlay&&/^fuse\b/i.test(j.insertion??'')&&matches(sides[0],j.a)&&matches(sides[1],j.b));
        fused.forEach(j=>supports.add(j.id));
        const stations=support?fuseStations(support.piece):[];
        const sameShape=(p:Point[],q:Point[])=>p.length===q.length&&p.every(({x,y},i)=>Math.hypot(x-q[i].x,y-q[i].y)<.05);
        const incomplete=!support||!host||!stations.length||!sameShape(support.piece.verticesMm,host.piece.verticesMm)||!sameShape(cuts(support.piece),cuts(host.piece))
          ?'Verify the shape and adhesive side of this support before applying heat.':undefined;
        insert({kind:'fuse',join,fused,copies:host&&support?[host,support]:sides,paths:[stations],face:'wrong side',incomplete,reference:fused.map(j=>j.id).join('/'),
          caption:'Place the adhesive against the wrong side of '+copyName(host??sides[0])+'. Match the cut edges.',
          warning:'Test a scrap first. Do not sew through the adhesive to apply it.'});
        continue;
      }
      const gap = gaps.find(
        (e) =>
          sides.some((c) => copyId(c) === copyId(e.copy)) &&
          (closures.has(e.label)
            ? join.id === e.label
            : join.id.includes(' gap') || jIndex === joins.length - 1),
      );
      if (gap) {
        const connected=turn(gap, sides, paths);
        if(connected){
          insert({
            kind:'nest',
            copies:connected,
            paths: [gap.path],
            opening: gap,
            caption: 'Settle the lining inside the shell. Guide each sleeve into the matching side.',
            warning: 'Keep the opening accessible and check the lining hangs freely.',
          });
          fitCheck(i, false);
          if (has('press'))insert({
            copies:unique(sides),paths:paths.slice(0,unique(sides).length),opening:gap,kind:'press',
            caption:'Turn both allowances inside along the marked seam. Press the opening edges flat before closing them.',
            warning:'Keep the outer fabric clear. Use a press cloth and lift between positions.',
          });
        }
      }
      if (has('zip') && !join.overlay && !gap && join.a.kind === 'rim' && join.b.kind === 'rim') {
        const routes = edges.filter(
          (e) =>
            /zipper path/i.test(e.label) &&
            sides.some((c, side) => {
              if (copyId(c) !== copyId(e.copy)) return false;
              // An adjoining seam may involve the same piece but run across or
              // parallel to the tape elsewhere. Require overlap at both ends.
              const seam = measurePath(paths[side]);
              const near = (p: Point) =>
                seam.points.slice(1).some((q, i) => {
                  const origin = seam.points[i],
                    dx = q.x - origin.x,
                    dy = q.y - origin.y;
                  const t = Math.max(
                    0,
                    Math.min(1, ((p.x - origin.x) * dx + (p.y - origin.y) * dy) / (dx * dx + dy * dy)),
                  );
                  return Math.hypot(p.x - origin.x - t * dx, p.y - origin.y - t * dy) < 0.1;
                });
              return e.path.length > 1 && e.path.every(near);
            }),
        );
        for (const edge of edges.filter((e) => routes.some((r) => r.label === e.label))) {
          if (tapes.has(edge) || !actions.some((a) => a.hardware === 'zip' && a.opening === edge)) continue;
          tapes.add(edge);
          insert({
            kind: 'baste',
            temporary: true,
            zipTape: edge.path,
            copies: [edge.copy],
            paths: [edge.path],
            opening: edge,
            caption:
              'Baste the tape face down on ' +
              copyName(edge.copy) +
              '. Point the teeth toward the fabric body.',
            warning: 'Match the marked ends. Keep the needle outside the teeth and stops.',
          });
        }
      }
      const exclusions = protectedFor(sides).filter((e) => e.label !== gap?.label);
      const hand =
        (has('hand') && !gaps.length && l.windowIndex !== 4) ||
        /^hand[- ](stitch|tack|bar)/i.test(join.insertion ?? '') ||
        !!gap ||
        l.windowIndex === 0;
      const missingGap = gap ? !before.openings.has(gap.label) : has('turn') && join.id.endsWith(' gap');
      const pair = {
        copies: sides,
        paths,
        join,
        face: gap || (join.overlay && (gaps.length || has('zip'))) ? 'right side' : stitchFace,
        window,
        protectedEdges: exclusions,
        opening: gap,
        incomplete: missingGap ? 'This closure requires a measured turning gap.' : undefined,
        allowanceMm: join.a.kind === 'rim' ? pattern.seamAllowanceMm : undefined,
        zipTape: has('zip')
          ? [...tapes].find((e) => copyId(e.copy) === copyId(sides[0]) && e.path.length === 2)?.path
          : undefined,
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
          caption: gap
            ? 'Bring the two folded edges of ' + gap.label + ' together. Keep the outer layers clear.'
            : window
              ? 'Keep the turned opening flat over the zipper. Match the marked stitch line.'
              : 'Match ' + copyName(sides[0]) + ' and ' + copyName(sides[1]) + ', ' + pair.face + '.',
          warning: join.insertion ?? (exclusions.length ? warning : 'Match corresponding ends and notches.'),
        });
        insert({
          ...pair,
          kind: 'pin',
          pins: join.mechanics === 'stretch' ? [0, 1, 0.5, 0.25, 0.75] : [0, 1, 0.5],
          caption:
            join.mechanics === 'stretch'
              ? 'Match ends, midpoint and quarters. Stretch the shorter edge evenly between pins.'
              : ease > 1
                ? 'Distribute ' + mm(ease) + ' of difference between the match points.'
                : 'Pin the ends first, then secure the middle.',
          warning,
        });
      }
      const registeredCurve = sides.some((c, s) =>
        stitching.some(({ label, run }) => {
          if (
            !/^stay[- ]?stitch/i.test(label) ||
            copyId(c) !== copyId(run.copy) ||
            !shellKeys.has(c.piece.pieceKey)
          )
            return false;
          const d = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
          const a = paths[s],
            b = run.path;
          return (
            Math.min(d(a[0], b[0]) + d(a.at(-1)!, b.at(-1)!), d(a[0], b.at(-1)!) + d(a.at(-1)!, b[0])) < 5
          );
        }),
      );
      if (window && !hand && join.overlay && paths.every((path) => path.length === 5)) {
        insert({
          ...pair,
          kind: 'baste',
          temporary: true,
          zipFoot: true,
          caption: 'Baste the tape to the turned opening. Keep the coil centered and the slider clear.',
          warning: 'Remove the temporary thread after the permanent seam.',
        });
      }
      if (registeredCurve && !hand && !join.overlay && !shellSeams.has(join.id)) {
        insert({
          ...pair,
          kind: 'baste',
          temporary: true,
          caption:
            'Baste the shaped edge to the stabilized curve. Match the ends and notches before stitching.',
          warning: 'Hold the curved edge in shape. Do not stretch the neckline.',
        });
      }
      const ladder =
        !!gap &&
        hand &&
        (sides[0].piece === sides[1].piece || sides.every(c=>c.piece.fabricZone==='Lining'&&!c.piece.materialGroup)) &&
        Math.abs(a.length - b.length) < 0.05 &&
        paths.every(
          (p, k) =>
            Math.abs(Math.hypot(p[0].x - p.at(-1)!.x, p[0].y - p.at(-1)!.y) - measurePath(paths[k]).total) <
            0.05,
        );
      if([...crossings.values()].includes(join.id)){
        pending.set(join.id,{...pair,kind:'sew',caption:''});
        continue;
      }
      const startId=crossings.get(join.id);
      const from=startId?pending.get(startId):undefined;
      const continuous=from?across(from,pair):undefined;
      if(startId)pending.delete(startId);
      const basting = !hand && /^baste\b/i.test(join.insertion ?? '');
      insert({
        ...pair,
        ...continuous,kind: hand ? 'hand' : basting ? 'baste' : 'sew',
        ladder,
        zipFoot: l.windowIndex === 4 || /zipper foot/i.test(join.insertion ?? ''),
        caption:
          continuous?'Sew from the first mark to the underarm, then continue to the end of the side section without breaking the thread.':has('zip') && join.insertion && /zipper foot|hand tack/i.test(join.insertion)
            ? join.insertion
            : ladder
              ? 'Ladder stitch the ' +
                mm(a.length) +
                ' opening. Take alternating short bites inside the two folds, then draw them together.'
              : (hand ? 'Hand stitch ' : basting ? 'Baste ' : 'Sew ') +
                mm(a.length) +
                ' along the highlighted line.',
        warning: hand ? 'Protect your supporting hand with a thimble.' : warning,
      });
      const structural = shellSeams.has(join.id);
      if(from&&(has('press')||structural))insert({...from,kind:'press',rolled:true,caption:'Open the first section over a roll before pressing the side.',warning:'Lift the iron before moving to the next section.'});
      if ((has('press') || structural) && !gaps.length && !l.inspectFaces&&!finishEdge)
        insert({
          ...pair,
          kind: 'press',
          rolled: structural,
          caption: structural
            ? join.mechanics === 'ease'
              ? 'Support the eased curve on a pressing roll. Set the seam without flattening the fullness.'
              : 'Open the allowances on a rolled towel. Press in sections through a cloth.'
            : 'Press the joined edge in sections through a cloth.',
          warning: 'Test heat on a scrap. Lift the iron between presses.',
        });
      if (loops.includes(join) && has('fold'))
        for (const line of foldLines(sides[0])) {
          const { widthMm: w, heightMm: h, verticesMm } = sides[0].piece;
          const loop =
            verticesMm.length === 4 &&
            Math.abs(a.length - h) < 0.05 &&
            Math.abs(measurePath(line).total - w) < 0.05 &&
            line.every((p) => Math.abs(p.y - h / 2) < 0.05)
              ? { width: w, depth: h / 2 }
              : undefined;
          fold(sides[0], line, undefined, loop);
        }
    }
    if(finishEdge&&joins.every(j=>before.joins.has(j.id))){
      for(const [part,grade] of finishEdge.graded.entries())insert({
        kind:'grade',copies:[finishEdge.copies[part]],grade,paths:[grade.trim],face:'wrong side',
        caption:'Trim '+copyName(finishEdge.copies[part])+' to about '+mm(grade.retained)+' outside the stitching. Bevel the two corners.',
        warning:'Protect the other layer and every stitch. Leave more width on fabrics that fray.'});
      insert({kind:'roll',copies:finishEdge.copies,paths:finishEdge.paths,caption:'Turn through the long unsewn edge. Ease both corners out with a blunt point.',
        warning:'Roll the seam just inside. Keep the open attachment edge flat.'});
      insert({kind:'press',copies:[finishEdge.copies[0]],paths:[finishEdge.paths[0]],rolled:true,caption:'Press the turned edge through a cloth. Support the pile on a towel.',warning:'Lift between presses. Test heat and pressure first.'});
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
  const pressed = new Set<string>();
  for (const member of shell) {
    if (pressed.has(copyId(member))) continue;
    const seam = actions
      .filter(
        (a) =>
          a.kind === 'sew' &&
          a.join &&
          before.joins.has(a.join.id) &&
          shellSeams.has(a.join.id) &&
          a.copies.some((c) => copyId(c) === copyId(member)),
      )
      .sort((a, b) => b.tools[0].total - a.tools[0].total)[0];
    if (!seam) continue;
    const side = seam.copies.findIndex((c) => copyId(c) === copyId(member));
    pressed.add(copyId(member));
    add(list.length - 1, {
      kind: 'press',
      reference: 'final',
      copies: [member],
      paths: [seam.crossing?[...seam.crossing.from.paths,...seam.crossing.to.paths][side]:seam.paths[side]],
      rolled: true,
      caption:
        'Final press · ' + copyName(member) + '. Use a clean pressing cloth and lift between positions.',
      warning: 'Test the heat first. Avoid fasteners and let each section cool flat.',
    });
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
