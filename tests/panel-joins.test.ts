import test from 'node:test';
import assert from 'node:assert/strict';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction.ts';
import { joinError, panelEdges, panelJoinsAfterRemoval } from '../src/local/panelJoins.ts';
import type { ConfirmedDraftSpec } from '../src/types/pattern.ts';

const spec: ConfirmedDraftSpec = {
  constructionId: 'panel',
  objectName: 'Two-panel cover',
  category: 'Custom',
  subSilhouette: 'Panels',
  primaryColor: 'Plum',
  targetDimensionsSummary: '200 × 180 mm',
  scaleMm: { width: 200, height: 180 },
  unitSystem: 'mm',
  baseSize: 'Custom',
  seamAllowanceMm: 10,
  fabricType: 'Cotton',
  closures: [],
  gradingStyle: 'single-size',
  sourceType: 'prompt',
  additionalNotes: '',
  customPieces: ['Front', 'Back'].map((name) => ({
    name,
    shape: 'rectangle',
    width: 200,
    height: 180,
    count: 1,
  })),
  panelJoins: [{ a: 0, edgeA: 1, b: 1, edgeB: 3 }],
};

test('maker-defined joins label both drawings, measure actual stitch lines and survive guide updates', () => {
  const draft = draftLocalPattern(spec);
  const audit = draft.validation.seamParityChecks;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].lengthAMm, 180);
  assert.equal(audit[0].lengthBMm, 180);
  for (const piece of draft.pieces) {
    assert.match(piece.catalogDrawing!.svg, />J1<\/text>/);
    const edge = piece.seamEdges[0];
    const a = piece.verticesMm[edge.startVertexIdx],
      b = piece.verticesMm[edge.endVertexIdx];
    assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 180) < 0.02);
  }
  assert.match(draft.techPack.assemblySteps.at(-1)!.instruction, /180 mm/);
  const revised = updateLocalGuide(draft, 2);
  assert.deepEqual(revised.pieces, draft.pieces);
  assert.equal(revised.id, draft.id);
  assert.match(revised.techPack.assemblySteps.at(-1)!.title, /J1/);
});

test('custom seam graph rejects incompatible lengths, reused edges and folds', () => {
  const panels = spec.customPieces!,
    join = spec.panelJoins![0];
  assert.match(joinError(panels, [], { ...join, edgeB: 0 })!, /lengths differ/);
  assert.match(joinError(panels, [join], join)!, /already belongs/);
  assert.match(joinError([panels[0], { ...panels[1], fold: true }], [], join)!, /folded edge/);
  assert.throws(() => draftLocalPattern({ ...spec, panelJoins: [join, join] }), /already belongs/);
  assert.deepEqual(panelJoinsAfterRemoval([{ a: 1, b: 3, edgeA: 0, edgeB: 0 }], 0), [
    { a: 0, b: 2, edgeA: 0, edgeB: 0 },
  ]);
});

test('quarter-ellipse joins use curve length and polygon labels use scaled author coordinates', () => {
  const base = spec.customPieces![0];
  assert.ok(
    Math.abs(
      panelEdges({ ...base, shape: 'ellipse', width: 200, height: 200 })[0].mm - Math.PI * 50,
    ) < 0.04,
  );
  const polygon = panelEdges({
    ...base,
    shape: 'polygon',
    width: 300,
    height: 400,
    points: [
      [0, 0],
      [3, 0],
      [3, 4],
    ],
  });
  assert.equal(polygon[2].mm, 500);
});
