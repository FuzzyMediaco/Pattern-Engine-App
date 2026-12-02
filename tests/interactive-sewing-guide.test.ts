import { test } from 'node:test';
import { stepContext } from '../src/ai/sewingStep';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  guideOperation,
  copyLabel,
  guideIdentity,
  seamWalk,
  loadGuideProgress,
} from '../src/local/sewingGuide';
import type { UniversalPatternBundle, ConstructionJoin } from '../src/types/pattern';
import { rim, line } from '../src/local/graphBuilder';

const example = JSON.parse(
  gunzipSync(readFileSync('docs/qa/live-provider-gallery/bomber/project.json.gz')).toString(),
) as UniversalPatternBundle;

test('the instruction and printable list use physical copy IDs across a measured gathered seam', () => {
  const [left, right] = structuredClone(example.pieces);
  left.pieceKey = 'cuff';
  left.cutQty = 2;
  left.mirror = true;
  right.pieceKey = 'sleeve';
  right.cutQty = 2;
  const step = {
    ...example.techPack.assemblySteps[0],
    title: 'Join test cuff',
    piecesUsed: [left.name, right.name],
    pieceKeysUsed: ['cuff', 'sleeve'],
    joinIds: ['cuff-to-sleeve'],
  };
  const join: ConstructionJoin = {
    id: 'cuff-to-sleeve',
    step: step.title,
    a: line('cuff', 1, [
      { x: 10, y: 20 },
      { x: 10, y: 80 },
    ]),
    b: line('sleeve', 0, [
      { x: 30, y: 100 },
      { x: 30, y: 10 },
    ]),
    orientation: 'opposite',
    mechanics: 'gather',
    easeRatio: 1.5,
  };
  const draft = {
    ...example,
    pieces: [left, right],
    constructionGraph: {
      version: 1 as const,
      sizes: [{ ...example.constructionGraph!.sizes[0], joins: [join], finishes: [], openings: [] }],
    },
  };
  const op = guideOperation(draft, step);
  assert.deepEqual(
    op.pieces.map((c) => c.copies),
    [[2], [1]],
  );
  assert.match(copyLabel(op.pieces[0]), /copy 2 of 2.*mirrored/);
  const walk = seamWalk(draft, join)!;
  assert.equal(walk.a.length, 60);
  assert.equal(walk.b.length, 90);
  assert.deepEqual(walk.a.at(0), { x: 10, y: 20 });
  assert.deepEqual(walk.b.at(0), { x: 30, y: 10 });
  assert.deepEqual(walk.b.at(0.5), { x: 30, y: 55 });
  assert.deepEqual(walk.b.at(1), { x: 30, y: 100 });
  assert.equal(seamWalk(draft, { ...join, a: rim('cuff', 1, 999999, 3) }), undefined);
  assert.equal(seamWalk(draft, { ...join, a: { ...join.a, copy: 2 } }), undefined);
});

test('assistive settings preserve sewing progress and revised geometry starts its own progress', () => {
  const d = structuredClone(example),
    original = guideIdentity(d);
  d.proficiencyLevel = 10;
  d.techPack.assemblySteps[0].instruction = 'Different presentation of the same operation.';
  assert.equal(guideIdentity(d), original);
  d.pieces[0].seamAllowancePathD += ' l 2,0';
  assert.notEqual(guideIdentity(d), original);
  assert.deepEqual(loadGuideProgress('bad', 3), { index: 0, completed: [], focused: false });
  assert.deepEqual(loadGuideProgress('{"index":7,"completed":[],"focused":true}', 3), {
    index: 0,
    completed: [],
    focused: false,
  });
  assert.deepEqual(loadGuideProgress('{"index":1,"completed":[1,1,-2,9,0],"focused":true}', 3), {
    index: 1,
    completed: [1, 0],
    focused: true,
  });
});

test('provider help binds only the selected seam and its actual piece copies', () => {
  const pocket = JSON.parse(gunzipSync(readFileSync('docs/qa/live-provider-gallery/mixer-cover/project.json.gz')).toString()) as UniversalPatternBundle;
  const steps = pocket.techPack.assemblySteps;
  const i = steps.findIndex((s) => (s.joinIds?.length ?? 0) > 1);
  assert.ok(i >= 0);
  const seam = steps[i].joinIds![1];
  const context = stepContext(pocket, i, seam);
  assert.deepEqual(
    context.seams.map((s) => s.id),
    [seam],
  );
  assert.equal(context.skill, pocket.proficiencyLevel);
  assert.throws(() => stepContext(pocket, i, 'absent'), /does not belong/);
});
