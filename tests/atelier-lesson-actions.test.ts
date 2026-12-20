import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { draftLocalPattern } from '../src/local/construction';
import { constructionTimeline, copyId } from '../src/stitch/timeline';
import { pairedAdjustment, swatchResult, teachingPaths } from '../src/stitch/timelineTeaching';
import { frameAt } from '../src/stitch/playback';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
const pattern = draftLocalPattern(
  localDesign(
    'Lined canvas bomber jacket with two slanted patch pockets backed with poplin, silk lining, inside zipper pocket, corduroy collar, 45% recovery rib cuffs and waistband, 40 mm canvas end tabs.',
  ),
);
const graph = pattern.constructionGraph!.sizes.find((g) => g.size === pattern.baseSize)!;
const timeline = constructionTimeline(pattern);
const { actions } = timeline;

test('sample seams use walked partners and leave all permanent checkpoints unchanged', () => {
  assert.deepEqual(timeline.problems, []);
  const sample = actions.find((a) => a.kind === 'sample')!;
  const fit = actions.find((a) => a.kind === 'fit' && a.temporary)!;
  const trial = actions.slice(sample.index + 1, fit.index);
  assert.ok(trial.length > 2 && trial.every((a) => a.kind === 'baste' && a.temporary));
  for (const a of trial) {
    const binding = graph.joins.find((j) => j.id === a.reference)!;
    assert.deepEqual(
      a.copies.map(copyId),
      [binding.a, binding.b].map((r) => r.piece + '/' + r.copy),
    );
    assert.equal(a.stitches?.stitchMm, 4);
    assert.deepEqual(a.before, a.after);
    assert.equal(a.before.joins.size, 0);
    assert.ok(!a.before.pieces.size);
  }
  for (const [i, m] of fit.fit!.entries()) {
    assert.ok(Math.abs(m.targetMm - m.runs.reduce((sum, r) => sum + r.length, 0)) < 0.05);
    const frame = frameAt(timeline, fit.start + fit.events[i + 1].at + 0.01);
    assert.equal(frame.cue.label, m.label);
  }
  assert.ok(actions.find((a) => a.kind === 'cut')!.index > fit.index);
});

test('matched adjustment requires two actual paper intersections and a common finished extension', () => {
  const action = actions.find((a) => a.adjustment)!;
  assert.equal(action.copies.length, 2);
  for (const line of action.paths) {
    assert.equal(line[0].y, line[1].y);
    assert.ok(line[1].x > line[0].x);
  }
  const { fit } = teachingPaths(pattern, graph);
  const revised = structuredClone(graph);
  for (const m of revised.measures)
    if (m.label.includes('lining') && m.label.includes('cuff')) m.targetMm += 8;
  assert.ok(pairedAdjustment(fit));
  assert.equal(pairedAdjustment(teachingPaths(pattern, revised).fit), undefined);
  assert.deepEqual(teachingPaths(pattern, { ...graph, measures: [] }).seams, []);
});

test('a directional swatch is checked before cutting and never treats extension as recovery', () => {
  const test = actions.find((a) => a.kind === 'swatch')!,
    target = test.swatch!;
  assert.equal(target.stretched, 145);
  assert.ok(test.index < actions.find((a) => a.kind === 'layout')!.index);
  assert.match(swatchResult(target, 144, 100), /Too little/);
  assert.match(swatchResult(target, 145, 110), /did not return/);
  assert.match(swatchResult(target, 145, 100), /reached the target/);
  assert.equal(swatchResult(target, 0, 0), '');
  const unmarked = structuredClone(pattern);
  for (const p of unmarked.pieces)
    p.constructionMarks = p.constructionMarks?.filter((m) => m.kind !== 'stretch');
  assert.ok(!constructionTimeline(unmarked).actions.some((a) => a.swatch));
});

test('staystitching uses single-layer transfer marks, and registered curves are basted before sewing', () => {
  const stays = actions.filter((a) => a.kind === 'sew' && a.reference?.startsWith('Staystitch'));
  assert.ok(stays.length > 0);
  for (const a of stays) {
    assert.equal(a.stitches?.stitchMm,2);
    const c = a.copies[0];
    assert.equal(a.copies.length, 1);
    assert.ok(
      c.piece.constructionMarks?.some(
        (m) =>
          m.label === a.reference &&
          m.points.length === a.paths[0].length &&
          m.points.every((p, i) => Math.hypot(p.x - a.paths[0][i].x, p.y - a.paths[0][i].y) < 0.02),
      ),
    );
  }
  const curved = actions.filter((a) => a.kind === 'baste' && a.join && a.temporary && !a.window);
  assert.ok(curved.length > 0);
  for (const a of curved) {
    assert.ok(!a.after.joins.has(a.join!.id));
    assert.ok(actions[a.index + 1].after.joins.has(a.join!.id));
  }
});

test('a turned window retains its measured coil and a protected opening during edging', () => {
  const slider = actions.find((a) => a.hardware === 'zip' && a.window)!;
  const edge = actions.find((a) => a.window && a.kind === 'sew')!;
  assert.ok(slider.index < edge.index);
  assert.equal(edge.face, 'right side');
  assert.equal(edge.stitches!.pivots.size, 3);
  assert.equal(edge.zipFoot, true);
  assert.equal(actions[edge.index - 1].kind, 'baste');
  assert.ok(!actions[edge.index - 1].after.joins.has(edge.join!.id));
  assert.ok(edge.after.openings.has(slider.opening!.label));
  const [left, right] = edge.window!.coil;
  assert.ok(Math.hypot(left.x - right.x, left.y - right.y) > slider.tools[0].total);
  assert.equal(actions.filter((a) => a.window && a.kind === 'hand').length, 2);
});

test('zipper basting occurs only at the matching edge, once per registered run', () => {
  const taped = actions.filter((a) => a.kind === 'baste' && a.zipTape);
  assert.ok(taped.length > 1);
  for (const a of taped) {
    assert.ok(a.temporary);
    assert.deepEqual(a.before, a.after);
    assert.deepEqual(a.zipTape, a.paths[0]);
    assert.ok(
      actions.some(
        (prior) => prior.index < a.index && prior.hardware === 'zip' && prior.opening === a.opening,
      ),
    );
    assert.ok(
      !actions.slice(0, a.index).some((prior) => prior.kind === 'baste' && prior.opening === a.opening),
    );
  }
  const seams = actions.filter((a) => a.kind === 'sew' && a.zipFoot && !a.window);
  assert.ok(seams.length > 0 && seams.every((a) => a.face === 'right side'));
});

test('folding a closed rib ring preserves its issued circumference and short seams', () => {
  const rings = actions.filter((a) => a.loop);
  assert.ok(rings.length >= 2);
  for (const a of rings) {
    assert.equal(a.loop!.width, a.tools[0].total);
    const copy = copyId(a.copies[0]);
    assert.ok(
      actions.some(
        (prior) =>
          prior.kind === 'sew' &&
          prior.index < a.index &&
          prior.copies.length === 2 &&
          prior.copies.every((c) => copyId(c) === copy) &&
          prior.tools[0].total === a.loop!.depth * 2,
      ),
    );
  }
  const stretch = actions.filter((a) => a.kind === 'pin' && a.join?.mechanics === 'stretch');
  assert.ok(stretch.length > 0);
  assert.ok(stretch.every((a) => a.pins?.length === 5 && a.pins.includes(0.25) && a.pins.includes(0.75)));
});

test('the inner layer settles and the user can fit it before the measured closure and final press', () => {
  const nest = actions.find((a) => a.kind === 'nest')!;
  const fit = actions[nest.index + 1];
  const closing = actions.find((a) => a.ladder && a.opening?.label === nest.opening?.label)!;
  assert.equal(fit.kind, 'fit');
  assert.ok(fit.index < closing.index);
  assert.ok(nest.before.openings.has(nest.opening!.label));
  assert.ok(fit.after.openings.has(nest.opening!.label));
  assert.ok(!closing.after.openings.has(nest.opening!.label));
  const presses = actions.filter((a) => a.reference === 'final');
  assert.ok(presses.length > 0 && presses.every((a) => a.index > closing.index && a.rolled));
  assert.equal(actions.at(-1)!.kind, 'finish');
});
