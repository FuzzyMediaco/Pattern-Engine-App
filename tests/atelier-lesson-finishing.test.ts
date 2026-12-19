import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { EllipseCurve } from 'three';
import { localDesign } from '../src/atelier/localDesign';
import { openingAxes } from '../src/atelier/LessonAccess';
import { draftLocalPattern } from '../src/local/construction';
import { measurePath } from '../src/engineering/stitchMotion';
import { constructionTimeline, copyId } from '../src/stitch/timeline';
import { boundEdge, connectedLayers, crossingOrder, gradeAllowance } from '../src/stitch/timelineFinishing';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
const prompt = 'A denim bomber with silk lining and corduroy collar.';
const draft = (details: string) => draftLocalPattern(localDesign(prompt + ' ' + details));
const pattern = draft(
  'Add fusible interfacing on both front facings and an 8 inch turning gap in the left lining side seam.',
);
const graph = pattern.constructionGraph!.sizes.find((g) => g.size === pattern.baseSize)!;
const timeline = constructionTimeline(pattern);
const { actions } = timeline;

test('turn through the issued left side seam, settle and fit, press the gap and close both edges', () => {
  assert.deepEqual(timeline.problems, []);
  const turn = actions.find((a) => a.access)!;
  const access = turn.access!;
  assert.equal(access.location, 'left lining side seam');
  assert.ok(Math.abs(access.length - 203.2) < 0.01);
  assert.equal(new Set(access.sides.map(copyId)).size, 2);
  assert.deepEqual(connectedLayers(graph, new Set(), turn.opening!.copy, turn.copies).map(copyId), [
    copyId(turn.opening!.copy),
  ]);
  assert.equal(
    turn.copies.length,
    pattern.pieces.reduce((n, p) => n + p.cutQty, 0),
  );
  const { y, z } = openingAxes(access.length);
  const lip = new EllipseCurve(0, 0, y, z, 0, Math.PI, false, 0);
  assert.ok(Math.abs(lip.getLength() - access.length) < 0.02);
  const closing = actions.find((a) => a.ladder && a.opening === turn.opening)!;
  assert.deepEqual(
    actions.slice(turn.index, closing.index + 1).map((a) => a.kind),
    ['turn', 'nest', 'fit', 'press', 'pair', 'pin', 'hand'],
  );
  assert.ok(closing.tools.every((p) => Math.abs(p.total - access.length) < 0.05));
  assert.ok(closing.before.openings.has(turn.opening!.label));
  assert.ok(!closing.after.openings.has(turn.opening!.label));
});

test('a right sleeve opening uses the same copy twice and sew-in supports receive no heat', () => {
  const other = draft(
    'Add sew-in interfacing on both front facings and a 150 mm turning gap in the right sleeve lining.',
  );
  const t = constructionTimeline(other);
  assert.deepEqual(t.problems, []);
  const access = t.actions.find((a) => a.access)!.access!;
  assert.match(access.location!, /right sleeve/i);
  assert.equal(new Set(access.sides.map(copyId)).size, 1);
  assert.ok(Math.abs(access.length - 150) < 0.05);
  assert.ok(!t.actions.some((a) => a.fused));
  const basted = t.actions.filter(
    (a) => a.kind === 'hand' && a.copies.some((c) => /sew-in interfacing/i.test(c.piece.materialSpec ?? '')),
  );
  assert.ok(basted.length >= 2);
});

test('protect the opening if the registered mate ends prematurely', () => {
  const bad = structuredClone(pattern);
  const changed = bad.constructionGraph!.sizes.find((g) => g.size === bad.baseSize)!;
  const mate = changed.joins.find((j) => j.id.endsWith(' gap'))!;
  assert.equal(mate.b.kind, 'rim');
  if (mate.b.kind === 'rim') mate.b.end -= 0.5;
  const t = constructionTimeline(bad);
  assert.ok(t.problems.length);
  assert.ok(!t.actions.at(-1)!.after.joins.has(mate.id));
  assert.ok(!t.actions.some((a) => a.kind === 'nest'));
});

test('fusing uses each actual pair once and refuses a different cut outline', () => {
  const fused = actions.filter((a) => a.fused);
  assert.equal(fused.length, 2);
  for (const a of fused) {
    assert.equal(a.face, 'wrong side');
    assert.equal(a.stitches, undefined);
    assert.equal(a.copies[0].copy, a.copies[1].copy);
    assert.ok(a.paths[0].length > 2);
    assert.ok(a.fused!.every((j) => !a.before.joins.has(j.id) && a.after.joins.has(j.id)));
    assert.ok(!actions.some((x) => x.stitches && a.fused!.some((j) => x.join?.id === j.id)));
  }
  const bad = structuredClone(pattern);
  bad.pieces.find((p) => p.pieceKey === fused[0].copies[1].piece.pieceKey)!.seamAllowanceVerticesMm![0].x +=
    2;
  const changed = constructionTimeline(bad);
  assert.ok(changed.problems.some((p) => p.includes('adhesive')));
  assert.ok(!changed.actions.at(-1)!.after.joins.has(fused[0].join!.id));
});

test('a registered junction feeds both rails continuously, and removing the proof separates the starts', () => {
  const a = actions.find((a) => a.crossing)!;
  const { from, to, offset } = a.crossing!;
  assert.ok(!a.before.joins.has(from.join.id) && a.after.joins.has(from.join.id));
  assert.ok(!a.before.joins.has(to.join.id) && a.after.joins.has(to.join.id));
  assert.equal(a.stitches!.path.total, a.tools[0].total);
  assert.equal(offset, measurePath(from.paths[0]).total);
  for (const [i, tool] of a.tools.entries()) {
    assert.ok(
      Math.abs(tool.total - measurePath(from.paths[i]).total - measurePath(to.paths[i]).total) < 0.01,
    );
  }
  assert.equal(crossingOrder(pattern, [to.join, from.join], []).through.size, 0);
  const prior = actions.slice(0, a.index);
  assert.equal(crossingOrder(pattern, [to.join, from.join], prior).through.get(to.join.id), from.join.id);
  const moved = prior.map((x) => ({
    ...x,
    paths: x.paths.map((path) => path.map((p) => ({ ...p, x: p.x + 1 }))),
  }));
  assert.equal(crossingOrder(pattern, [to.join, from.join], moved).through.size, 0);
});

test('each graded path lies inside the actual cut outline and outside its completed seam', () => {
  const grades = actions.filter((a) => a.grade);
  assert.equal(grades.length, 2);
  assert.ok(grades[0].grade!.retained > grades[1].grade!.retained);
  const joins = timeline.list[grades[0].lessonIndex].operation.joins;
  assert.ok(boundEdge(pattern, [...joins].reverse()));
  assert.equal(boundEdge(pattern, joins.slice(1)), undefined);
  for (const a of grades) {
    const { trim, seam, outside, outline, retained } = a.grade!;
    assert.ok(joins.every((j) => a.before.joins.has(j.id)));
    assert.ok(outline.length > trim.length + 2);
    for (const [i, p] of seam.entries()) {
      assert.ok(Math.abs(Math.hypot(trim[i].x - p.x, trim[i].y - p.y) - retained) < 0.01);
      assert.ok(Math.hypot(outside[i].x - p.x, outside[i].y - p.y) > retained);
    }
    assert.equal(
      gradeAllowance({ ...a.copies[0].piece, seamAllowanceVerticesMm: [] }, seam, retained),
      undefined,
    );
  }
  assert.deepEqual(
    actions.slice(grades[1].index + 1, grades[1].index + 3).map((a) => a.kind),
    ['roll', 'press'],
  );
});
