import assert from 'node:assert/strict';
import test from 'node:test';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';
import { exportBlockers } from '../src/utils/exportReadiness';
import bodies from '../docs/qa/campaign-bodies.json';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

const shirt: ConfirmedDraftSpec = {
  objectName: 'Poplin shirt',
  constructionId: 'simon',
  category: 'Shirt',
  subSilhouette: 'Fitted button shirt',
  unitSystem: 'mm',
  baseSize: 'Measured',
  scaleMm: { width: 400, height: 550 },
  targetDimensionsSummary: 'Measured body',
  fabricType: 'Cotton poplin',
  primaryColor: 'Navy',
  closures: [],
  seamAllowanceMm: 10,
  gradingStyle: 'single-size',
  sourceType: 'prompt',
  additionalNotes: '',
  measurements: {
    biceps: 370,
    chest: 1100,
    hips: 1050,
    hpsToBust: 292,
    hpsToWaistBack: 465,
    neck: 405,
    shoulderToShoulder: 465,
    shoulderSlope: 15,
    waistToArmpit: 215,
    waistToHips: 205,
    waist: 920,
    shoulderToWrist: 645,
    shoulderToElbow: 370,
    wrist: 184,
  },
};

test('the poplin shirt walks the complete cap, wrist and neck, including the laminated collar plies', () => {
  const b = draftLocalPattern(shirt),
    q = checkConstruction(b);
  assert.deepEqual(q.blockers, []);
  assert.deepEqual(exportBlockers(b), []);
  const checks = q.checks.filter((c) => c.category === 'dimensions');
  assert.ok(
    Math.abs(checks.find((c) => c.name.includes('standard cuff button'))!.actual! - 220.8) < 0.02,
  );
  const cap = checks.find((c) => c.name.includes('sleeve cap minus eased armhole'));
  assert.ok(cap && Math.abs(cap.actual!) < 0.05);
  assert.deepEqual(
    b.pieces
      .filter((p) => p.fabricZone === 'Interfacing')
      .map((p) => p.cutQty)
      .sort(),
    [1, 1, 2, 2],
  );
  const piece = (name: string) => b.pieces.find((p) => p.name === name)!;
  assert.notEqual(piece('Undercollar').pathD, piece('Collar').pathD);
  assert.equal(piece('Cuff').cutQty, 4);
  assert.equal(piece('Back').darts.length, 2);
  const cuff = piece('Cuff'),
    damaged = structuredClone(b);
  const broken = damaged.pieces.find((p) => p.pieceKey === cuff.pieceKey)!;
  // Shift a real cuff sewing corner while preserving the original graph and intended fit.
  broken.verticesMm[2].x += 7;
  assert.ok(
    checkConstruction(damaged).checks.some(
      (c) => !c.passed && c.category === 'seams' && c.name.includes('wrist to cuff'),
    ),
  );
});

test('a different shirt yoke construction requires its own seam map', () => {
  const variant = draftLocalPattern({ ...shirt, options: { splitYoke: true } });
  assert.ok(!variant.validation.passed);
  assert.match(checkConstruction(variant).blockers.join(' '), /variant|yoke/i);
});

test('the narrow stand end retains a simple printable 8 mm allowance for the fabric and fusible', () => {
  const measured = Object.fromEntries(
    Object.entries(bodies.A).map(([key, a]) => [
      key,
      Math.round((a * 1.05 - (bodies.B as Record<string, number>)[key] * 0.05) * 10) / 10,
    ]),
  );
  const draft = draftLocalPattern({ ...shirt, measurements: measured, seamAllowanceMm: 8 });
  assert.deepEqual(exportBlockers(draft), []);
  const outer = draft.pieces.find((p) => p.name === 'Collar Stand')!;
  const inner = draft.pieces.find((p) => p.name === 'Collar Stand interfacing')!;
  assert.equal(inner.seamAllowancePathD, outer.seamAllowancePathD);
});
