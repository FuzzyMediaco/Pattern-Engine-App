import assert from 'node:assert/strict';
import test from 'node:test';
import { draftLocalPattern } from '../src/local/construction';
import { hasCrossingBoundary } from '../src/local/offsetBoundaries';
import { exportBlockers } from '../src/utils/exportReadiness';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

const request: ConfirmedDraftSpec = {
  constructionId: 'hi',
  objectName: 'Shark soft toy',
  subSilhouette: 'Shark',
  category: 'Plush',
  primaryColor: 'Blue',
  unitSystem: 'mm',
  baseSize: 'Custom',
  scaleMm: { width: 400, height: 550 },
  targetDimensionsSummary: '75% of the Hi design',
  seamAllowanceMm: 10,
  fabricType: 'Cotton fleece',
  closures: [],
  features: [],
  gradingStyle: 'single-size',
  sourceType: 'prompt',
  proficiencyLevel: 4,
  additionalNotes: '',
  options: { size: 75, fabricWidthMm: 1500 },
};

test('shark develops mating fins, cuttable tooth bases and separate four-colour fabric requirements', () => {
  const b = draftLocalPattern(request),
    sg = b.constructionGraph!.sizes[0];
  assert.deepEqual(b.validation.blockers, []);
  assert.equal(b.pieces.length, 9);
  assert.equal(b.techPack.materials.length, 4);
  assert.ok(b.techPack.materials.some((m) => m.spec === 'Non-fraying felt'));
  assert.equal(sg.joins.filter((j) => j.id.startsWith('Pectoral fin outline')).length, 2);
  assert.equal(sg.joins.filter((j) => j.id.endsWith('Teeth attachment')).length, 2);
  assert.equal(sg.openings[0].label, 'Under-tail turning opening');
});

test('an enlarged fin keeps its stitched contour and a single non-crossing cut allowance', () => {
  const b = draftLocalPattern({
    ...request,
    seamAllowanceMm: 10.1,
    options: { size: 113.8, fabricWidthMm: 1513.3 },
  });
  const fin = b.pieces.find((p) => p.name === 'Top Of Fin')!;
  assert.equal(hasCrossingBoundary(fin.verticesMm), false);
  assert.equal(hasCrossingBoundary(fin.seamAllowanceVerticesMm!), false);
  assert.notEqual(fin.seamAllowancePathD, fin.pathD);
  assert.deepEqual(exportBlockers(b), []);
});

test('the zero-waste top uses a continuous folded piece, three internal seams and adequate head clearance', () => {
  const spec = {
    ...request,
    constructionId: 'tamiko',
    objectName: 'Zero-waste top',
    category: 'Top',
    fabricType: 'Linen plain weave',
    options: { fabricWidthMm: 1500 },
    measurements: {
      chest: 1100,
      head: 595,
      hpsToWaistBack: 465,
      waistToHips: 205,
      shoulderSlope: 15,
      shoulderToShoulder: 465,
    },
  };
  const b = draftLocalPattern(spec);
  assert.deepEqual(b.validation.blockers, []);
  const p = b.pieces[0],
    sg = b.constructionGraph!.sizes[0];
  assert.equal(p.cutOnFold, true);
  assert.equal(sg.joins.length, 3);
  assert.ok(sg.joins.every((j) => j.a.kind === 'line' && j.b.kind === 'line' && j.a.copy !== j.b.copy));
  assert.ok(sg.openings.some((o) => o.minimumMm === 620));
  assert.match(p.sewingNotes, /crosswise fabric fold/i);
  const stripe = draftLocalPattern({ ...spec, fabricType: 'Linen directional stripe' });
  assert.ok(stripe.validation.blockers?.some((b) => b.includes('Material fits usable width')));
});
