import assert from 'node:assert/strict';
import test from 'node:test';
import bodies from '../docs/qa/campaign-bodies.json';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction';
import { planCuttingLayout } from '../src/local/geometryTools';
import { exportBlockers } from '../src/utils/exportReadiness';
import { getCatalogDesign } from '../src/local/catalogInfo';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

const spec: ConfirmedDraftSpec = {
  constructionId: 'tracksuit',
  objectName: 'Hoodie and jogger set',
  category: 'Clothing',
  subSilhouette: 'Tracksuit',
  primaryColor: 'Navy',
  unitSystem: 'mm',
  scaleMm: { height: 550, width: 400 },
  targetDimensionsSummary: 'Measured wearer',
  seamAllowanceMm: 10,
  baseSize: 'Measured',
  gradingStyle: 'single-size',
  fabricType: 'Sweatshirt fleece',
  closures: [],
  sourceType: 'prompt',
  additionalNotes: '',
  measurements: bodies.A,
  options: { fabricWidthMm: 1450 },
  proficiencyLevel: 4,
};

test('the tracksuit keeps two sewn articles, certified component geometry, separated guide steps and combined yardage', () => {
  const tracksuit = draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(tracksuit), []);
  const sg = tracksuit.constructionGraph!.sizes[0];
  assert.equal(sg.separateItems?.length, 1);
  for (const [id, garment] of [
    ['hugo', 'Hoodie'],
    ['paco', 'Joggers'],
  ]) {
    const one = draftLocalPattern({ ...spec, constructionId: id, objectName: garment });
    for (const p of one.pieces) {
      const combined = tracksuit.pieces.find((c) => c.pieceKey === p.pieceKey)!;
      assert.ok(combined.name.startsWith(garment));
      assert.equal(combined.pathD, p.pathD);
      assert.equal(combined.seamAllowancePathD, p.seamAllowancePathD);
    }
    const source = one.constructionGraph!.sizes[0];
    assert.equal(source.joins.length, sg.joins.filter((j) => j.id.startsWith(garment)).length);
    assert.ok(
      tracksuit.techPack.assemblySteps
        .filter((st) => st.title.startsWith(garment))
        .every((step) => step.pieceKeysUsed?.every((key) => key.startsWith(id))),
    );
  }
  assert.equal(
    new Set(tracksuit.techPack.notions.map((n) => n.item)).size,
    tracksuit.techPack.notions.length,
  );
  const main = planCuttingLayout(tracksuit.pieces, 1450).find((row) => row.zone === 'Main')!;
  const qty = tracksuit.techPack.materials.find((m) => m.item === 'Main fabric')!.quantity;
  assert.equal(Number(qty.split(' ')[0]) * 1000, Math.ceil(main.lengthMm / 50) * 50);
  const expert = updateLocalGuide(tracksuit, 10);
  assert.deepEqual(expert.constructionGraph, tracksuit.constructionGraph);
  assert.notEqual(
    expert.techPack.assemblySteps[0].instruction,
    tracksuit.techPack.assemblySteps[0].instruction,
  );
});
test('the tracksuit exposes separate fit options for both garments', () => {
  const fields = getCatalogDesign('tracksuit')!.options;
  assert.ok(
    ['hugo.lengthBonus', 'paco.lengthBonus', 'paco.frontPockets'].every((key) =>
      fields.some((f) => f.key === key),
    ),
  );
  const baseline = draftLocalPattern(spec);
  const variant = draftLocalPattern({
    ...spec,
    options: { ...spec.options, 'paco.frontPockets': false },
  });
  assert.deepEqual(
    variant.pieces.filter((p) => p.pieceKey.startsWith('hugo')).map((p) => p.pathD),
    baseline.pieces.filter((p) => p.pieceKey.startsWith('hugo')).map((p) => p.pathD),
  );
  assert.ok(!variant.pieces.some((p) => p.name.includes('Front Pocket Bag')));
  assert.deepEqual(exportBlockers(variant), []);
});
