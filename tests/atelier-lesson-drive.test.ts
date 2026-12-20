import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { lockThread } from '../src/atelier/LessonThread';
import { traceTime, traceMove, tracingFrame } from '../src/atelier/LessonTrace';
import { planStitches, stitchMotion } from '../src/engineering/stitchMotion';

const path = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 30 },
  { x: 0, y: 30 },
  { x: 0, y: 0 },
];
const plan = planStitches(path, 3.5);

test('gesture training follows the current arc, catches drift, backtracking and jumps on a closed seam', () => {
  assert.equal(traceMove(plan, 0, { x: 15, y: 0 }, 4, true).slip, 'start');
  assert.equal(traceMove(plan, 0, { x: 0, y: 0 }, 4, true).distance, 0);
  assert.equal(traceMove(plan, 0, { x: 0, y: 1 }, 4).distance, 0);
  assert.equal(traceMove(plan, 20, { x: 24, y: 6 }, 4).slip, 'drift');
  assert.equal(traceMove(plan, 20, { x: 15, y: 0 }, 4).slip, 'back');
  assert.equal(traceMove(plan, 20, { x: 80, y: 0 }, 4).slip, 'skip');
  assert.equal(traceMove(plan, 20, { x: 26, y: 2 }, 4).distance, 26);
  assert.equal(traceMove(plan, 117, { x: 120, y: 4 }, 4).distance, 120);
  assert.equal(traceMove(plan, 298, { x: 0, y: 0.5 }, 4).distance, 300);
  assert.equal(tracingFrame(plan, true).box, tracingFrame(plan).box);
  assert.match(tracingFrame(plan, true).transform, /scale\(1 -1\)/);
  assert.ok(tracingFrame(plan).box.split(' ').map(Number).every(Number.isFinite));
});

test('tracing derives the same real seam millimetre position as the machine, parking at a corner before the turn', () => {
  const corner = stitchMotion(plan, traceTime(plan, 120));
  const turned = stitchMotion(plan, traceTime(plan, 120, true));
  assert.ok(corner.pivot);
  assert.equal(corner.height, -9);
  assert.equal(corner.angle, 0);
  assert.ok(Math.abs(turned.angle - Math.PI / 2) < 0.0001);
  assert.equal(turned.height, -9);
  for (let n = 0; n <= 1000; n++) {
    const d = (plan.path.total * n) / 1000;
    assert.ok(Math.abs(stitchMotion(plan, traceTime(plan, d)).distance - d) < 0.000001);
  }
  assert.equal(stitchMotion(plan, traceTime(plan, 300)).count, plan.marks.length);
});

test('the upper loop passes on opposite sides of the bobbin, stays continuous at the needle eye and retracts', () => {
  const thread = Array.from({ length: 65 }, () => new Vector3());
  for (let i = 0; i <= 100; i++) {
    const p = stitchMotion(plan, (i * plan.cycle) / 100);
    lockThread(p, thread);
    assert.ok(thread.every((q) => Number.isFinite(q.x + q.y + q.z)));
    assert.equal(thread[0].y, p.height + 1.7);
    if (i === 58) {
      assert.ok(thread.some((q) => q.z > 5.5));
      assert.ok(thread.some((q) => q.z < -5.5));
      assert.ok(thread.some((q) => q.y < -25));
    }
    if (i === 75) assert.equal(p.loop, 0);
  }
});
