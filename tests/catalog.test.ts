import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import {
  DESIGNS,
  measurementLabel,
  optionsFor,
} from '../archive/pattern-engine/studio/catalog.mjs';
import { draftCatalogPattern } from '../src/local/catalog';
import {
  catalogDesigns,
  catalogMeasurement,
  getCatalogDesign,
  matchCatalogDesign,
} from '../src/local/catalogInfo';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

// A sample body and hand, supplied only by the test. A real wearer must measure their own body.
const measurements = {
  biceps: 350,
  chest: 1000,
  hips: 840,
  hpsToBust: 280,
  hpsToWaistBack: 470,
  neck: 380,
  shoulderToShoulder: 450,
  shoulderSlope: 13,
  waistToArmpit: 210,
  waistToHips: 130,
  waist: 810,
  shoulderToWrist: 630,
  shoulderToElbow: 360,
  wrist: 175,
  head: 590,
  crossSeam: 870,
  crossSeamFront: 410,
  knee: 410,
  seat: 1020,
  seatBack: 560,
  waistBack: 410,
  waistToFloor: 1160,
  waistToKnee: 640,
  waistToSeat: 270,
  waistToUpperLeg: 340,
  heel: 360,
  hand: 200,
  palmLength: 100,
  indexLength: 75,
  middleLength: 82,
  ringLength: 76,
  littleLength: 58,
  thumbLength: 62,
  fingerCirc: 65,
  garmentLength: 1100,
};
const spec = (id: string, patch: Partial<ConfirmedDraftSpec> = {}): ConfirmedDraftSpec => ({
  constructionId: id,
  objectName: getCatalogDesign(id)?.name || id,
  category: 'Clothing',
  subSilhouette: 'Measured sample',
  primaryColor: 'Navy',
  targetDimensionsSummary: 'User measurements',
  scaleMm: { height: 400, width: 300 },
  unitSystem: 'mm',
  baseSize: 'My size',
  seamAllowanceMm: getCatalogDesign(id)?.defaultSa || 10,
  fabricType: 'Cotton',
  closures: [],
  gradingStyle: 'single-size',
  sourceType: 'prompt',
  additionalNotes: '',
  measurements,
  customPieces: [{ name: 'Side panel', shape: 'rectangle', width: 120, height: 150, count: 2 }],
  ...patch,
});
test('lightweight intake manifest agrees with the actual selected catalog constructions', () => {
  for (const info of catalogDesigns) {
    const source = DESIGNS.find((d) => d.id === info.id)!;
    assert.deepEqual(info.measurements, source.measurements, info.id);
    for (const field of info.measurements)
      assert.equal(catalogMeasurement(field).label, measurementLabel(field));
    for (const opt of optionsFor(source))
      assert.equal(info.options.find((o) => o.key === opt.key)?.value, opt.value);
  }
  assert.equal(matchCatalogDesign('a hooded sweatshirt'), 'hugo');
  assert.equal(matchCatalogDesign('a button-down shirt'), 'simon');
});
test('every local catalog design returns normalized, printable vectors and explicit cut instructions', () => {
  for (const info of catalogDesigns) {
    const bundle = draftCatalogPattern(spec(info.id))!;
    assert.ok(bundle.pieces.length > 0, info.id);
    assert.ok(bundle.techPack.assemblySteps.length >= 2);
    const ids = new Set<string>();
    for (const p of bundle.pieces) {
      const svg = new DOMParser().parseFromString(
        p.catalogDrawing!.svg,
        'image/svg+xml',
      ).documentElement!;
      const box = svg.getAttribute('viewBox')!.split(' ').map(Number);
      assert.deepEqual(box, [0, 0, p.widthMm, p.heightMm]);
      assert.ok(
        p.verticesMm.length >= 3 && p.catalogDrawing!.cutInstructions.includes('Cut'),
        p.name,
      );
      assert.ok(!svg.getElementsByTagName('style').length);
      assert.doesNotMatch(p.seamAllowancePathD, /NaN|Infinity/);
      for (const el of Array.from(svg.getElementsByTagName('*'))) {
        const id = el.getAttribute('id');
        if (id) {
          assert.ok(!ids.has(id), id);
          ids.add(id);
        }
      }
    }
  }
});
test('fit input changes curved jacket pieces and preserves fabric, bias canvas and lining instructions', () => {
  const a = draftCatalogPattern(spec('jaeger'))!;
  const b = draftCatalogPattern(
    spec('jaeger', { measurements: { ...measurements, chest: 1120, waist: 930, hips: 940 } }),
  )!;
  const front = a.pieces.find((p) => p.name === 'Front')!;
  assert.notEqual(front.pathD, b.pieces.find((p) => p.name === 'Front')!.pathD);
  assert.match(front.pathD, /C/);
  assert.match(front.sewingNotes, /mirrored on the bias from canvas/);
  assert.match(a.pieces.find((p) => p.name === 'Back')!.sewingNotes, /mirrored from lining/);
  assert.equal(a.validation.seamParityChecks.length, 0);
  assert.match(a.validation.summaryNotes.join(' '), /No independent seam-pair/);
});
test('invalid or missing measurements are never replaced by a clothing size guess', () => {
  assert.throws(
    () => draftCatalogPattern(spec('hugo', { measurements: undefined })),
    /circumference/,
  );
  assert.throws(() => draftCatalogPattern(spec('glove', { seamAllowanceMm: 10 })), /3–5 mm/);
  assert.throws(
    () => draftCatalogPattern(spec('paco', { measurements: { ...measurements, waistBack: 900 } })),
    /must be smaller/,
  );
  assert.equal(draftCatalogPattern(spec('unmatched')), undefined);
});
test('a knit band follows the measured neckline and honors the selected ribbing ratio', () => {
  const a = draftCatalogPattern(spec('teagan', { options: { neckbandRatio: 80 } }))!;
  const b = draftCatalogPattern(spec('teagan', { options: { neckbandRatio: 95 } }))!;
  const band = (p: typeof a) => p.pieces.find((x) => x.name === 'Neckband')!;
  assert.ok(band(b).widthMm > band(a).widthMm);
  assert.match(band(a).sewingNotes, /80% of the/);
  assert.deepEqual(a.pieces[0].pathD, b.pieces[0].pathD);
});
test('authored pieces retain exact stitch corners, counts and fold information', () => {
  const project = spec('panel', {
    customPieces: [
      {
        name: 'Fold side',
        shape: 'polygon',
        count: 2,
        width: 160,
        height: 260,
        fold: true,
        points: [
          [0, 0],
          [40, 20],
          [20, 80],
          [0, 80],
        ],
      },
    ],
  });
  const p = draftCatalogPattern(project)!.pieces[0];
  assert.equal(p.pieceKey, 'panel-1');
  assert.equal(p.cutQty, 2);
  assert.equal(p.cutOnFold, true);
  assert.equal(p.verticesMm.length, 4);
  assert.equal(p.verticesMm[1].x - p.verticesMm[0].x, 160);
  assert.equal(p.verticesMm[2].y - p.verticesMm[0].y, 260);
  assert.equal(p.foldEdgeStart?.x, p.foldEdgeEnd?.x);
  assert.throws(
    () =>
      draftCatalogPattern(
        spec('panel', {
          customPieces: [
            {
              ...project.customPieces![0],
              points: [
                [0, 0],
                [20, 30],
                [40, 0],
                [0, 23],
                [40, 23],
              ],
            },
          ],
        }),
      ),
    /fold|cross/i,
  );
  assert.throws(
    () =>
      draftCatalogPattern(
        spec('panel', { customPieces: [{ ...project.customPieces![0], shape: 'ellipse' }] }),
      ),
    /fold/i,
  );
});

test('shark mouth and unhemmed tooth details preserve the full cut contours', () => {
  const pattern = draftCatalogPattern(spec('hi'))!;
  const mouth = pattern.pieces.find((p) => p.name === 'Mouth')!;
  assert.match(mouth.pathD, /z$/i);
  for (const piece of pattern.pieces.filter((p) => p.name.includes('Teeth'))) {
    assert.match(piece.seamAllowancePathD, /z$/i);
    const a = piece.verticesMm[0],
      b = piece.verticesMm.at(-1)!;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01);
    assert.ok(piece.seamAllowancePathD.length > piece.pathD.length);
  }
});
