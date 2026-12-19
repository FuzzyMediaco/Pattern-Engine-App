import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { localDesign } from '../src/atelier/localDesign';
import { paperPlan } from '../src/atelier/Worktable';
import { paperManifest } from '../src/utils/patternExporter';
import { planStitches, stitchMotion } from '../src/engineering/stitchMotion';
import { advance, frameAt, resumeTime, retimeStitch, singleStep } from '../src/stitch/playback';
import { assignActions } from '../src/stitch/operationBinding';
import { constructionTimeline, copyId } from '../src/stitch/timeline';
import { inspectAttempt, practiceSetup, practiceLine } from '../src/stitch/rehearsal';
import { practicePlan } from '../src/stitch/practicePlan';
import { impact, physical, updatePhysical } from '../src/stitch/progress';
import { loadLessons, saveLessons } from '../src/stitch/lesson';
import { portableProject, resumeImported } from '../src/stitch/continuity';
import { routeDefault, baysDefault } from '../src/stitch/actions';
import { unnamedDraft, referenceSpan } from './fixtures/unnamedStudy';
import { lining, machineryDraft, pocketDraft, zipper } from './fixtures/machinery';

const storage = new Map<string, string>();
Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
});
const jacket = draftLocalPattern(
  localDesign('A tan canvas bomber jacket with a corduroy collar, silk lining and an inner zipper pocket'),
);
const t = constructionTimeline(jacket);
const sew = t.actions.find((a) => a.join?.id === 'Sew box' && a.kind === 'sew')!;
const corner = sew.events.find((e) => e.label === 'Pivot')!;
const transport = { direction: 1 as const, loop: false, speed: 1, pauseEach: false };

test('stable physical operations survive translated headings and captions', () => {
  const renamed = structuredClone(jacket);
  renamed.techPack.assemblySteps.forEach((step, i) => {
    step.title = 'Étape ' + i;
    step.instruction = 'Faites les coutures.';
  });
  const again = constructionTimeline(renamed);
  assert.deepEqual(
    again.actions.map((a) => a.id),
    t.actions.map((a) => a.id),
  );
  assert.equal(new Set(t.actions.map((a) => a.id)).size, t.actions.length);
  assert.equal(t.actions[0].kind, 'calibrate');
  assert.equal(t.actions.at(-1)?.kind, 'finish');
  assert.deepEqual(t.problems, []);
  const seen = new Set<string>();
  for (const a of t.actions) {
    assert.ok(
      a.requires.every((id) => seen.has(id)),
      a.id,
    );
    seen.add(a.id);
    if (a.index) assert.equal(a.before, t.actions[a.index - 1].after);
  }
  const pocket = t.actions.filter(
    (a) => a.join?.id.includes('Pocket ') && a.kind === 'sew' && a.protectedEdges.length,
  );
  assert.deepEqual([...new Set(pocket.map((a) => a.protectedEdges[0].copy.copy))], [0, 1]);
  assert.equal(pocket[0].copies[0].copy, 0);
  assert.equal(pocket.at(-1)!.copies[0].copy, 1);
});

test('zipper travel follows the actual opening and excludes start and stop registration ticks', () => {
  const routes = t.actions.filter((a) => a.hardware === 'zip');
  assert.equal(routes.length, 5);
  assert.ok(routes.every((a) => !/\b(start|end|stop)\b/i.test(a.opening!.label)));
  const zipper = jacket.draftSpec!.componentDesign!.bomber!;
  for (const side of ['Left', 'Right']) {
    const parts = routes.filter((a) => a.opening!.label.startsWith(side));
    assert.equal(parts.length, 2);
    assert.ok(Math.abs(parts.reduce((s, a) => s + a.tools[0].total, 0) - zipper.zipperMm) < 0.001);
  }
  assert.equal(routes.find((a) => a.opening!.label === 'Inside zipper window')!.tools[0].total, 146.05);
});

test('printed tile identities, grain-aware stock and cutting paths drive the table', () => {
  const us = paperPlan(jacket, 'letter', false),
    metric = paperPlan(jacket, 'a4', false);
  const manifest = paperManifest(jacket, 'letter', {
    reuseTemplates: false,
    showSeamAllowance: true,
    multiSize: false,
  });
  assert.deepEqual(
    us.tiles.map((x) => [x.code, x.x, x.y]),
    manifest.tiles.map((x) => [x.code, x.left, x.top]),
  );
  assert.notEqual(metric.h, us.h);
  const cuts = t.actions.filter((a) => a.kind === 'cut');
  assert.equal(
    cuts.length,
    jacket.pieces.reduce((n, p) => n + p.cutQty, 0),
  );
  assert.equal(new Set(cuts.map((a) => copyId(a.copies[0]))).size, cuts.length);
  for (const a of cuts) {
    const piece = a.copies[0].piece;
    assert.ok(us.sheetsFor(piece.pieceKey).length);
    if (!piece.cutOnFold) assert.deepEqual(a.paths[0].slice(0, -1), piece.seamAllowanceVerticesMm);
  }
  const short = constructionTimeline(jacket, { stock: { widths: { Main: 100 }, shrink: 3 } });
  assert.ok(short.problems.some((s) => /width|roll/i.test(s)));
});

test('needle cycle, feed, hook, grip and corner stay synchronized in measured millimetres', () => {
  const path = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 20 },
  ];
  const plan = planStitches(path, 2.5);
  assert.equal(plan.marks.length, 49);
  assert.equal(planStitches(path, 4).marks.length, 31);
  const entry = plan.starts[40] + plan.cycle * 0.4;
  const pivot = stitchMotion(plan, entry + 0.5 * plan.hold);
  assert.equal(pivot.height, -9);
  assert.ok(pivot.pivot && pivot.foot > 3);
  assert.equal(pivot.distance, 100);
  assert.ok(Math.abs(pivot.angle - Math.PI / 4) < 0.01);
  assert.ok(stitchMotion(plan, plan.cycle * 0.53).loop > 0.5);
  assert.equal(stitchMotion(plan, plan.cycle * 0.4).distance, 0);
  assert.ok(stitchMotion(plan, plan.cycle * 0.85).distance > 0);
  for (let i = 0; i < 500; i++) {
    const p = stitchMotion(plan, (i * plan.duration) / 500);
    assert.ok(p.hands.every((hand) => Math.abs(hand.x) > 30 && hand.curl <= 0.34));
    if (p.height < 0) assert.equal(p.distance, plan.marks[p.index]);
  }
});

test('absolute seeks restore the same pivot, checked layers, angle and penetration', () => {
  const when = sew.start + corner.at + 0.54;
  const frame = frameAt(t, when);
  assert.equal(frame.cue.label, 'Pivot');
  assert.equal(frame.machine?.pivot, true);
  frameAt(t, t.duration);
  frameAt(t, 0);
  assert.deepEqual(frameAt(t, when), frame);
  const backward = advance(t, when + 0.12, 0.03, { ...transport, direction: -1, speed: 4 });
  assert.ok(Math.abs(backward.time - when) < 0.000001);
  const paused = advance(t, sew.start, sew.duration + 1, { ...transport, pauseEach: true });
  assert.ok(paused.stopped);
  assert.equal(paused.time, t.actions[sew.index + 1].start);
  const loop = advance(t, sew.start, 0.5, { ...transport, direction: -1, loop: true });
  assert.ok(!loop.stopped && Math.abs(loop.time - (sew.start + sew.duration - 0.5)) < 1e-7);
  const one = singleStep(t, sew.start, 1),
    two = singleStep(t, one, 1);
  assert.equal(frameAt(t, two).machine?.index, 1);
  assert.equal(singleStep(t, two, -1), one);
});

test('a stitch-length edit preserves a parked corner and the stop cue', () => {
  const revised = constructionTimeline(jacket, { stitchMm: 4 });
  const action = revised.actions.find((a) => a.id === sew.id)!;
  const plan = action.stitches!;
  const pose = frameAt(t, sew.start + corner.at + 0.73);
  const parked = frameAt(revised, action.start + retimeStitch(pose, plan));
  assert.ok(parked.machine?.pivot);
  assert.deepEqual(parked.machine?.point, pose.machine?.point);
  assert.ok(Math.abs(parked.machine!.angle - pose.machine!.angle) < 1e-7);
  const ending = frameAt(t, sew.start + sew.duration - 1);
  assert.equal(frameAt(revised, action.start + retimeStitch(ending, plan)).cue.label, 'Stop');
});

test('portable playback stores an exact bookmark without inferring a cut or completion', () => {
  const a = 'member-a',
    b = 'member-b';
  const watch = {
    id: sew.id,
    offset: corner.at + 0.65,
    paper: 'letter' as const,
    stitchMm: 2.5,
    camera: {
      eye: [8, -14, 65] as [number, number, number],
      at: [0, -11, 0] as [number, number, number],
      zoom: 2,
      under: true,
      peel: true,
    },
  };
  assert.ok(saveLessons(jacket, a, { ...loadLessons(jacket, a), watch }));
  assert.equal(loadLessons(jacket, b).watch, undefined);
  const portable = readProjectJson(JSON.stringify(portableProject(jacket, a)));
  assert.ok(resumeImported(portable, b));
  const state = loadLessons(portable, b);
  assert.deepEqual(state.watch, watch);
  assert.deepEqual(state.checked, []);
  assert.deepEqual(physical(portable, b), []);
  assert.equal(resumeTime(constructionTimeline(portable), state.watch), sew.start + watch.offset);
});

test('practice identifies the first physical error, and retries do not mutate the action', () => {
  const pocket = t.actions.find((a) => a.join?.id === 'Pocket 1 inside' && a.kind === 'sew')!;
  const clip = t.actions.find((a) => a.kind === 'clip')!;
  const sleeve = t.actions.find(
    (a) => a.kind === 'sew' && a.copies.some((c) => c.piece.name.toLowerCase().includes('sleeve')),
  )!;
  const attempt = practiceSetup(sleeve);
  assert.match(inspectAttempt(sleeve, { ...attempt, reversed: true })!.consequence, /twist/);
  assert.match(inspectAttempt(sleeve, { ...attempt, face: 'wrong side', x: 8 })!.message, /reversed/);
  assert.match(inspectAttempt(sleeve, { ...attempt, x: 8 })!.message, /registration/);
  assert.match(inspectAttempt(sleeve, { ...attempt, stop: 5 })!.message, /stop/);
  assert.match(inspectAttempt(pocket, { ...practiceSetup(pocket), mouth: true })!.consequence, /shut/);
  const wrong = { ...practiceSetup(clip), clipExtension: 1 };
  const failed = inspectAttempt(clip, wrong)!;
  assert.match(failed.message, /corner/);
  assert.notDeepEqual(practiceLine(clip, wrong).at(-1), clip.paths.at(-1)!.at(-1));
  assert.equal(inspectAttempt(clip, { ...wrong, ...failed.patch }), undefined);
  assert.equal(inspectAttempt(sleeve, { ...attempt, pinned: true }), undefined);
});

test('custom curves, independent zipper windows and insert stacks use their own measured work', () => {
  const p = unnamedDraft(),
    plan = practicePlan(p);
  assert.ok(plan.pair && Math.abs(plan.pair.length - referenceSpan(32)) < 0.02);
  assert.ok(plan.pair.left.path.length > 20);
  const hinged = constructionTimeline(unnamedDraft(32, 32));
  assert.deepEqual(hinged.problems, []);
  assert.equal(hinged.actions.filter((a) => a.kind === 'clip').length, 2);
  const zipped = constructionTimeline(pocketDraft());
  assert.deepEqual(zipped.problems, []);
  const window = zipped.actions.find(
    (a) => a.kind === 'clip' && a.copies.some((c) => c.piece.pieceKey === 'at-4-bag'),
  )!;
  assert.ok(window);
  assert.equal(window.copies[0].copy, 1);
  const turn = zipped.actions.find((a) => a.kind === 'turn' && a.opening?.label === window.opening?.label)!;
  assert.ok(turn.before.openings.has(window.opening!.label));
  assert.ok(turn.lessonIndex > window.lessonIndex);
  const insert = machineryDraft([
    lining,
    zipper,
    { kind: 'route', ...routeDefault() },
    { kind: 'organizer', ...baysDefault() },
  ]);
  const inserts = constructionTimeline(insert);
  assert.deepEqual(inserts.problems, []);
  assert.equal(
    inserts.actions.filter(
      (a) => a.kind === 'clip' && a.copies.some((c) => c.piece.pieceKey === 'at-lead-facing'),
    ).length,
    2,
  );
  assert.ok(practicePlan(insert).cuts.some((c) => c.zone === 'Insulation'));
});

test('all plush limb seams precede turning, filling and closure, with no substituted gap', () => {
  const plush = draftLocalPattern(localDesign('Round 12 inch plush octopus'));
  const seq = constructionTimeline(plush);
  assert.deepEqual(seq.problems, []);
  const stuff = seq.actions.find((a) => a.kind === 'stuff')!;
  const graph = plush.constructionGraph!.sizes[0];
  const required = graph.joins.filter((j) => j.a.piece.startsWith('limb-') || j.b.piece.startsWith('limb-'));
  assert.ok(required.length >= 32);
  assert.ok(required.every((j) => stuff.before.joins.has(j.id)));
  assert.ok(stuff.before.openings.has(stuff.opening!.label));
  assert.equal(seq.actions.at(-1)!.before.openings.has(stuff.opening!.label), false);
  const invalid = structuredClone(plush);
  invalid.constructionGraph!.sizes[0].openings[0].minimumMm += 10000;
  assert.ok(constructionTimeline(invalid).problems.some((s) => s.includes('changed')));
  assignActions(invalid);
  assert.ok(constructionTimeline(invalid).problems.some((s) => s.includes('too short')));
});

test('one altered partner rechecks just its sewn copy and undo preserves both cuffs', () => {
  const id = 'cuff-test',
    cuff = jacket.pieces.find((p) => p.cutQty === 2 && /cuff/i.test(p.name))!;
  assert.ok(updatePhysical(jacket, cuff.pieceKey, 0, 'sewn', id));
  assert.ok(updatePhysical(jacket, cuff.pieceKey, 1, 'sewn', id));
  const revised = structuredClone(jacket);
  const join = revised
    .constructionGraph!.sizes.find((g) => g.size === revised.baseSize)!
    .joins.find((j) => [j.a, j.b].some((r) => r.piece === cuff.pieceKey && r.copy === 0))!;
  join.easeRatio += 0.25;
  assert.deepEqual(
    impact(revised, id).map((r) => r.disposition),
    ['recheck', 'keep'],
  );
  assert.deepEqual(
    impact(jacket, id).map((r) => r.disposition),
    ['keep', 'keep'],
  );
});

test('revisiting the original branch restores its own watch position and valid checks', () => {
  const w = 'revision-history',
    original = structuredClone(jacket);
  const revised = draftLocalPattern(
    localDesign('Make the inside pocket opening half an inch shorter.', original.draftSpec),
  );
  revised.id = original.id;
  const support = t.list.find((l) => l.windowIndex === 0)!;
  const watch = { id: sew.id, offset: 1.05, paper: 'a4' as const, stitchMm: 2.5 };
  assert.ok(saveLessons(original, w, { ...loadLessons(original, w), checked: [support.id], watch }));
  const after = loadLessons(revised, w);
  assert.deepEqual(after.checked, []);
  const next = constructionTimeline(revised).actions.find((a) => a.join?.id === 'Sew box')!;
  assert.ok(saveLessons(revised, w, { ...after, watch: { ...watch, id: next.id, offset: 0.45 } }));
  assert.deepEqual(loadLessons(original, w).watch, watch);
  assert.deepEqual(loadLessons(original, w).checked, [support.id]);
  assert.equal(loadLessons(revised, w).watch?.id, next.id);
});

test('a backed pocket turns through its temporary gap before the diagonal becomes a protected hand opening', () => {
  const p = draftLocalPattern(
    localDesign(
      'Tan canvas bomber jacket with two slanted patch hand pockets backed with cotton poplin, silk lining, corduroy collar and inside zipper pocket',
    ),
  );
  const course = constructionTimeline(p);
  assert.deepEqual(course.problems, []);
  for (const copy of [1, 2]) {
    const prefix = 'Pocket ' + copy + ' ';
    const gap = prefix + 'turning gap';
    const mouth = 'Open pocket mouth ' + copy;
    const seam = (id: string) => course.actions.find((a) => !!a.stitches && a.join?.id === prefix + id)!;
    const perimeter = seam('backing mouth');
    const turn = course.actions.filter((a) => a.kind === 'turn' && a.opening?.label === gap);
    const close = seam('turning gap');
    const top = seam('mouth topstitch');
    assert.deepEqual(
      perimeter.protectedEdges.map((e) => e.label),
      [gap],
    );
    assert.equal(turn.length, 1);
    assert.ok(turn[0].index > seam('backing bottom end').index);
    assert.equal(turn[0].copies.length, 2);
    assert.equal(course.actions[turn[0].index + 1].kind, 'press');
    assert.ok(close.before.openings.has(gap) && !close.after.openings.has(gap));
    assert.equal(close.kind, 'hand');
    assert.equal(top.kind, 'sew');
    assert.ok(top.index > close.index);
    assert.ok(course.list[close.lessonIndex].requires.includes(course.list[perimeter.lessonIndex].id));
    for (const edge of ['upper', 'inside', 'bottom', 'outside']) {
      const attached = seam(edge);
      assert.ok(attached.index > top.index);
      assert.equal(attached.face, 'right side');
      assert.ok(attached.copies.every((c) => c.copy === copy - 1));
      assert.ok(course.list[attached.lessonIndex].requires.includes(course.list[close.lessonIndex].id));
      assert.deepEqual(
        attached.protectedEdges.map((e) => e.label),
        [mouth],
      );
      const [start, end] = [attached.protectedEdges[0].path[0], attached.protectedEdges[0].path.at(-1)!];
      assert.ok(start.x !== end.x && start.y !== end.y);
      assert.match(
        inspectAttempt(attached, { ...practiceSetup(attached), mouth: true })!.message,
        new RegExp(mouth),
      );
    }
  }
});
