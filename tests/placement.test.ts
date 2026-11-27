import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containsPlacement } from '../src/local/surfaceContainment';
import { buildIntakeSpec } from '../src/local/intake';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';

test('internal attachment lines stay on fabric between their endpoints', () => {
  const outline = [
    [0, 0],
    [60, 0],
    [60, 60],
    [40, 60],
    [40, 20],
    [20, 20],
    [20, 60],
    [0, 60],
  ].map(([x, y]) => ({ x, y }));
  assert.equal(
    containsPlacement(outline, [
      { x: 10, y: 45 },
      { x: 50, y: 45 },
    ]),
    false,
  );
  assert.equal(
    containsPlacement(outline, [
      { x: 10, y: 45 },
      { x: 10, y: 10 },
      { x: 50, y: 10 },
    ]),
    true,
  );
});
test('a printable pattern with a displaced pocket placement is blocked even when the seam length is unchanged', () => {
  const s = buildIntakeSpec('tote', 'canvas tote with a pocket', 'cm');
  const p = draftLocalPattern({ ...s, features: ['pocket'] });
  assert.equal(checkConstruction(p).passed, true);
  const join = p.constructionGraph!.sizes[0].joins.find(
    (j) => j.b.kind === 'line',
  )!;
  assert.ok(join.b.kind === 'line');
  join.b.points = join.b.points.map((q) => ({ x: q.x + 2000, y: q.y }));
  assert.ok(
    checkConstruction(p).checks.some(
      (c) => !c.passed && c.name.includes(join.id),
    ),
  );
});

test('a single measured catalog size cannot certify an unresolved nested-size request', () => {
  const spec = buildIntakeSpec('sandy', '', 'cm');
  const draft = draftLocalPattern({
    ...spec,
    gradingStyle: 'single-size',
    measurements: {
      waist: 740,
      hips: 920,
      waistToHips: 190,
      waistToKnee: 610,
      waistToFloor: 1000,
    },
  });
  draft.draftSpec!.gradingStyle = 'multi-size';
  assert.ok(
    checkConstruction(draft).checks.some(
      (c) => c.category === 'grading' && !c.passed && c.name.includes('nested'),
    ),
  );
});
