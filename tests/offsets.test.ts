import test from 'node:test';
import assert from 'node:assert/strict';
import { hasCrossingBoundary, offsetBoundaries } from '../src/local/offsetBoundaries.ts';

test('a sloped side matches its turned-up hem after folding across the hem line', () => {
  const p = [
    { x: 20, y: 0 },
    { x: 80, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const cut = offsetBoundaries(p, [5, 5, 20, 5], new Set([2]));
  const lower = cut.filter((p) => p.y === 120);
  const pivots = cut.filter((p) => p.y === 100);
  assert.equal(lower.length, 2);
  assert.equal(pivots.length, 2);
  const right = Math.max(...pivots.map((p) => p.x));
  assert.ok(Math.abs(Math.max(...lower.map((p) => p.x)) - (right - 4)) < 0.001);
  assert.equal(hasCrossingBoundary(cut), false);
});

test('zero allowance on the fold preserves the fold axis, and winding is equivalent', () => {
  const p = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 150 },
    { x: 0, y: 150 },
  ];
  const forward = offsetBoundaries(p, [5, 10, 15, 0], new Set([2]));
  const reverse = offsetBoundaries([...p].reverse(), [15, 10, 5, 0], new Set([0]));
  for (const c of [forward, reverse]) {
    assert.equal(Math.min(...c.map((p) => p.x)), 0);
    assert.equal(Math.max(...c.map((p) => p.x)), 110);
    assert.equal(Math.max(...c.map((p) => p.y)), 165);
  }
});

test('rejects a collapsed re-entrant channel, self-crossing outline and nonfinite allowance', () => {
  const u = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 30 },
    { x: 24, y: 30 },
    { x: 24, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 50 },
    { x: 0, y: 50 },
  ];
  assert.throws(
    () =>
      offsetBoundaries(
        u,
        u.map(() => 3),
      ),
    /collapses|overlaps/,
  );
  assert.throws(() => offsetBoundaries([u[0], u[6], u[1], u[7]], [1, 1, 1, 1]), /crosses/);
  assert.throws(
    () =>
      offsetBoundaries(
        u,
        u.map(() => NaN),
      ),
    /finite/,
  );
});
