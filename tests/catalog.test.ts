import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser, DOMImplementation, XMLSerializer } from '@xmldom/xmldom';
import {
  DESIGNS,
  measurementLabel,
  optionsFor,
} from '../archive/pattern-engine/studio/catalog.mjs';
import { draftLocalPattern } from '../src/local/construction';
import { exportBlockers } from '../src/utils/exportReadiness';
import { readProjectJson } from '../src/local/libraryFormat';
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
    assert.deepEqual(
      info.measurements,
      ['teagan', 'sven', 'tamiko'].includes(info.id)
        ? [...new Set([...source.measurements, 'head'])]
        : source.measurements,
      info.id,
    );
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
  assert.match(a.pieces.find((p) => p.name === 'Front canvas')!.sewingNotes, /canvas.*bias/i);
  assert.match(a.pieces.find((p) => p.name === 'Back lining')!.sewingNotes, /lining/i);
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
    assert.match(piece.pathD, /z$/i);
    // The implicit last-to-first segment closes the tooth outline without duplicating its first vertex.
    assert.ok(piece.verticesMm.length > 8);
    assert.notEqual(piece.seamAllowancePathD, piece.pathD);
  }
});

test('sewn and printed catalog parts share calibrated contours and reviewed construction intervals', () => {
  for (const [id, patch] of [
    ['hugo', {}],
    ['teagan', { options: { neckbandRatio: 80 } }],
    ['sven', {}],
    ['paco', { options: { frontPockets: true, backPockets: true } }],
    ['octoplushy', { options: { size: 70 } }],
  ] as [string, Partial<ConfirmedDraftSpec>][]) {
    const b = draftLocalPattern(spec(id, patch));
    assert.deepEqual(exportBlockers(b), [], id);
    assert.ok(b.constructionGraph!.sizes[0].joins.length > 8, id);
    if (id === 'paco') {
      const welt = b.pieces.find((p) => p.name === 'Back Pocket Welt')!;
      const interfacing = b.pieces.find((p) => p.name === 'Back Pocket Welt Interfacing')!;
      const fusing = b.constructionGraph!.sizes[0].joins.filter((j) => j.id.startsWith('Fuse welt backing'));
      assert.equal(fusing.length, 8);
      for (const join of fusing) {
        assert.equal(join.a.piece, interfacing.pieceKey);
        assert.equal(join.b.piece, welt.pieceKey);
        assert.equal(join.orientation, 'same');
        assert.equal(join.overlay, 'b');
      }
      const marks = welt.constructionMarks!;
      assert.ok(marks.some((m) => m.kind === 'notch' && m.label.startsWith('Sew welt lips')));
      assert.ok(!marks.some((m) => m.label.startsWith('Fuse welt backing') && m.kind === 'placement'));
      const step = b.techPack.assemblySteps.find((s) => s.title === 'Construct the back welt pockets')!;
      assert.match(step.instruction, /wrong side of its matching welt.*Fuse it flat/);
    }
    assert.ok(
      b.pieces.some((p) => p.constructionMarks?.length),
      id,
    );
    if (id === 'sven' || id === 'hugo') {
      const rib = b.pieces.filter((p) => p.materialGroup === 'Ribbing');
      assert.ok(rib.length >= 2);
      for (const trim of rib) {
        // Hugo cuff uses its second side along the wrist; all other rib strips attach on the first.
        const i = id === 'hugo' && trim.name === 'Cuff' ? 1 : 0;
        const a = trim.verticesMm[i],
          c = trim.verticesMm[i + 1],
          u = trim.grainlineStart,
          v = trim.grainlineEnd;
        assert.ok(Math.abs((v.x - u.x) * (c.x - a.x) + (v.y - u.y) * (c.y - a.y)) < 0.1, trim.name);
      }
    }
    assert.ok(b.validation.maxDeltaMm <= 1.5);
  }
});
test('a pullover pattern places a measured physical slit on the back and retains it after import', () => {
  Object.assign(globalThis, {
    DOMParser,
    XMLSerializer,
    document: { implementation: new DOMImplementation() },
  });
  const b = draftLocalPattern(
    spec('teagan', { options: { neckbandRatio: 80 }, proficiencyLevel: 2 }),
  );
  const back = b.pieces.find((p) => p.name === 'Back')!;
  assert.ok(b.pieces.some((p) => p.name === 'Back opening binding'));
  assert.ok(
    back.constructionMarks?.some((m) => m.kind === 'opening' && /head clearance/.test(m.label)),
  );
  const imported = readProjectJson(JSON.stringify(b));
  assert.deepEqual(imported.constructionGraph, JSON.parse(JSON.stringify(b.constructionGraph)));
  assert.deepEqual(exportBlockers(imported), []);
  const size = imported.constructionGraph!.sizes[0];
  size.joins.splice(
    size.joins.findIndex((j) => j.id.startsWith('Back slash binding')),
    1,
  );
  assert.ok(exportBlockers(imported).some((m) => m.includes('boundaries assigned')));
});
test('authored free edges need explicit finishes before a two-panel shell can be printed', () => {
  const panels = spec('panel', {
    customPieces: ['Front', 'Back'].map((name) => ({
      name,
      shape: 'rectangle',
      width: 180,
      height: 210,
      count: 1,
    })),
    panelJoins: [
      { a: 0, edgeA: 1, b: 1, edgeB: 3 },
      { a: 0, edgeA: 2, b: 1, edgeB: 2 },
      { a: 0, edgeA: 3, b: 1, edgeB: 1 },
    ],
  });
  assert.ok(
    exportBlockers(draftLocalPattern(panels)).some((m) => m.includes('boundaries assigned')),
  );
  panels.customPieces!.forEach((p) => (p.edgeTreatments = { 0: 'opening' }));
  const b = draftLocalPattern(panels);
  assert.deepEqual(exportBlockers(b), []);
  b.pieces[0].pathD = b.pieces[0].pathD.replace(/\d+/, (n) => String(Number(n) + 3));
  assert.ok(exportBlockers(b).length);
});
