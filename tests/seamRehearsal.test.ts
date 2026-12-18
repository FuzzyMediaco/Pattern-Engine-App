import assert from 'node:assert/strict';
import {test} from 'node:test';
import {draftLocalPattern} from '../src/local/construction';
import {localDesign} from '../src/atelier/localDesign';
import {inLayer, rehearsalAvailable, seamRig} from '../src/utils/seamStudy';
import {settleSeam, type PinPanel} from '../src/local/developable/clothSeam';
import type {ConstructionJoin} from '../src/types/pattern';

const shell = draftLocalPattern(
  localDesign('Tan canvas bomber jacket with contrasting collar and green silk lining'),
);
const joins = shell.constructionGraph!.sizes[0].joins;
const shoulder = joins.find((j) => j.a.piece === 'bomber-front' && j.b.piece === 'bomber-back')!;

function edgeLength(panel: PinPanel, stations: number) {
  const v = panel.vertices;
  let length = 0;
  for (let i = 3; i < stations * 3; i += 3) length += Math.hypot(v[i] - v[i - 3], v[i + 2] - v[i - 1]);
  return length;
}

test('Layer isolation follows the selected material or exactly the two physical cuts', () => {
  assert.ok(shoulder);
  const pieces = shell.pieces.flatMap((piece) => Array.from({length: piece.cutQty}, (_, copy) => ({piece, copy})));
  const visible = (layer: Parameters<typeof inLayer>[2]) =>
    pieces.filter(({piece, copy}) => inLayer(piece, copy, layer, shoulder.a.piece, shoulder));
  assert.equal(visible('all').length, pieces.length);
  assert.equal(visible('pair').length, 2);
  for (const side of [shoulder.a, shoulder.b]) {
    const selected = visible('pair').filter(({piece, copy}) => piece.pieceKey === side.piece && side.copy === copy);
    assert.equal(selected.length, 1);
  }
  assert.ok(visible('Lining').length > 0);
  assert.ok(visible('Lining').every(({piece}) => piece.fabricZone === 'Lining'));
});

test('Shoulder study uses the real stitch length, preserves seam direction and never mutates the draft', () => {
  const before = JSON.stringify(shell);
  const rig = seamRig(shell, shoulder, shoulder.a.piece)!;
  const reverse = seamRig(shell, shoulder, shoulder.b.piece)!;
  assert.ok(rig && reverse);
  for (const [side, panel] of [
    [shoulder.a, rig.lower],
    [shoulder.b, rig.upper],
  ] as const) {
    assert.ok(side.kind === 'rim');
    const points = shell.pieces.find((piece) => piece.pieceKey === side.piece)!.verticesMm;
    const a = points[side.start],
      b = points[side.end % points.length];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(Math.abs(distance - edgeLength(panel, rig.fractions.length)) < 0.1);
    assert.ok(Math.abs(distance - 124) < 2);
    assert.deepEqual(new Set(panel.triangles).size, panel.vertices.length / 3);
  }
  assert.deepEqual(rig.lower.triangles, reverse.upper.triangles);
  assert.deepEqual(rig.upper.triangles, reverse.lower.triangles);
  assert.equal(before, JSON.stringify(shell));
});

test('A curved seam progressively fastens from the first dot, observes table contact and responds to stiffness', () => {
  const trousers = draftLocalPattern(localDesign('Adjustable maternity trousers'));
  const rise = trousers.constructionGraph!.sizes[0].joins.find((j) => j.id === 'Front rise')!;
  const rig = seamRig(trousers, rise, null)!;
  assert.ok(rig);
  assert.ok(rig.fractions.length > 17);
  assert.ok(rig.fractions.every((f, i) => i === 0 || f > rig.fractions[i - 1]));
  const start = rig.upper.vertices.slice();
  const soft = settleSeam(rig, 'soft');
  const firm = settleSeam(rig, 'firm');
  assert.equal(soft.joined[0], 0);
  assert.equal(soft.joined.at(-1), rig.fractions.length);
  assert.deepEqual(soft.frames[0], start);
  assert.deepEqual(rig.upper.vertices, start);
  assert.ok(Number.isFinite(soft.maxStrain));
  assert.notDeepEqual(soft.frames[24], firm.frames[24]);
  assert.deepEqual(soft.frames.at(-1), settleSeam(rig, 'soft').frames.at(-1));
  for (const [i, frame] of soft.frames.entries()) {
    assert.ok(!i || soft.joined[i] >= soft.joined[i - 1]);
    assert.ok(frame.every((v, index) => Number.isFinite(v) && (index % 3 !== 1 || v >= 1)));
    for (let j = 0; j < soft.joined[i] * 3; j += 3) {
      assert.equal(frame[j], rig.lower.vertices[j]);
      assert.equal(frame[j + 1], 1);
      assert.equal(frame[j + 2], rig.lower.vertices[j + 2]);
    }
  }
});

test('No invented panels on self, insert, overlay, interior, closed or missing edges', () => {
  const alternate = {
    ...shoulder.a,
    kind: 'line' as const,
    points: [
      {x: 0, y: 0},
      {x: 50, y: 0},
    ],
  };
  for (const invalid of [{a: shoulder.b}, {insertion: 'strap'}, {overlay: 'both' as const}, {a: alternate}]) {
    const join = {...shoulder, ...invalid};
    assert.equal(rehearsalAvailable(join), false);
    assert.equal(seamRig(shell, join, null), undefined);
  }
  const a = shoulder.a;
  assert.ok(a.kind === 'rim');
  for (const ref of [
    {...a, copy: 99},
    {...a, piece: 'unavailable'},
    {...a, end: a.start},
  ]) {
    const invalid: ConstructionJoin = {...shoulder, a: ref};
    assert.equal(seamRig(shell, invalid, null), undefined);
  }
});

test('Plush and bag boundaries use the same rehearsal and reject broken constraint indices', () => {
  for (const brief of ['An orange octopus, 12 inches tall', 'A backpack with a battery pocket']) {
    const pattern = draftLocalPattern(localDesign(brief));
    const seam = pattern.constructionGraph!.sizes[0].joins.find((j) => seamRig(pattern, j, null))!;
    const rig = seamRig(pattern, seam, null)!;
    assert.ok(rig);
    const result = settleSeam(rig, 'woven');
    assert.equal(result.joined.at(-1), rig.fractions.length);
    rig.upper.triangles[0] = 6000;
    assert.throws(() => settleSeam(rig, 'woven'), /Missing panel landmark/);
  }
});
