import test from 'node:test';
import assert from 'node:assert/strict';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction';
import { recipeInfo, type RecipeId } from '../src/local/recipeInfo';
import { finalizeAndValidatePatternPieces, planCuttingLayout } from '../src/local/geometryTools';
import { block, rect } from '../src/local/blocks';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

function spec(id: RecipeId, update: Partial<ConfirmedDraftSpec> = {}): ConfirmedDraftSpec {
  const info = recipeInfo.find((recipe) => recipe.id === id)!;
  return {
    constructionId: id,
    objectName: info.name,
    category: id,
    subSilhouette: info.name,
    scaleMm: info.defaultScaleMm,
    unitSystem: 'mm',
    baseSize: 'L',
    seamAllowanceMm: 10,
    primaryColor: 'teal',
    fabricType: 'Cotton',
    sourceType: 'prompt',
    closures: [],
    gradingStyle: 'multi-size',
    proficiencyLevel: 4,
    additionalNotes: '',
    targetDimensionsSummary: '',
    ...(id === 'skirt' ? { measurements: { waist: 800, hip: 1020 } } : ['beret','bucket-hat'].includes(id) ? {measurements:{head:570,headCircumference:570}} : {}),
    ...update,
  };
}

test('every standard recipe builds finite, closed, measurable parts, instructions and graded outlines', () => {
  for (const info of recipeInfo) {
    for (const features of [[], info.features]) {
      const bundle = draftLocalPattern(spec(info.id, { features }));
      assert.ok(bundle.validation.passed, info.id + ' ' + bundle.validation.summaryNotes.join(' '));
      assert.ok(bundle.validation.seamParityChecks.length > 0);
      assert.ok(bundle.validation.maxDeltaMm <= 0.1);
      assert.ok(bundle.techPack.assemblySteps.length >= 3);
      for (const p of bundle.pieces) {
        assert.ok(p.verticesMm.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)));
        assert.ok(p.cutQty > 0 && p.pathD.endsWith('Z') && p.seamAllowancePathD.endsWith('Z'));
        assert.ok(p.assembly3D);
        assert.deepEqual(p.gradedContours.find((g) => g.sizeLabel === 'L')?.points, p.verticesMm);
        assert.ok(
          bundle.techPack.cuttingInstructions.some((instruction) => instruction.includes(p.name)),
        );
        assert.ok(
          bundle.techPack.assemblySteps.some((s) => s.pieceKeysUsed?.includes(p.pieceKey)),
          p.name,
        );
      }
      for (const s of bundle.techPack.assemblySteps) {
        assert.ok(s.diagramSvg.startsWith('<svg') && s.piecesUsed.length > 0);
      }
    }
  }
});

test('octopus has matched gores, base and paired tentacles, a workable turning sequence and stable skill changes', () => {
  const request = spec('octopus', {
    options: { limbs: 10, gores: 8 },
    sourceType: 'quiz',
    baseSize: '18 in',
  });
  const first = draftLocalPattern(request);
  const get = (k: string) => first.pieces.find((p) => p.pieceKey === k)!;
  assert.equal(get('head-gore').cutQty, 8);
  assert.equal(get('head-gore').assembly3D?.radialInstances, 8);
  assert.equal(get('tentacle').cutQty, 20);
  assert.equal(get('tentacle').assembly3D?.radialInstances, 10);
  assert.equal(get('base').cutQty, 1);
  assert.match(first.techPack.assemblySteps.at(-1)!.instruction, /ladder stitch/);
  const simple = updateLocalGuide(first, 1),
    advanced = updateLocalGuide(simple, 10);
  assert.strictEqual(simple.pieces, first.pieces);
  assert.strictEqual(simple.validation, first.validation);
  assert.equal(simple.id, advanced.id);
  assert.notEqual(
    simple.techPack.assemblySteps[1].instruction,
    advanced.techPack.assemblySteps[1].instruction,
  );
  assert.deepEqual(updateLocalGuide(advanced, 1), simple);
  assert.deepEqual(draftLocalPattern({ ...request, proficiencyLevel: 10 }).pieces, first.pieces);
});

test('bag options add physical components, materials and steps while preserving the boxed base', () => {
  const p = draftLocalPattern(
    spec('tote', {
      features: ['pocket', 'lining', 'zipper'],
      options: { strapLengthMm: 720, strapWidthMm: 35 },
    }),
  );
  assert.equal(p.pieces.find((b) => b.pieceKey === 'strap')?.heightMm, 720);
  assert.equal(p.pieces.find((b) => b.pieceKey === 'strap')?.widthMm, 70);
  assert.equal(p.pieces.find((b) => b.pieceKey === 'patch-pocket')?.cutQty, 2);
  assert.equal(p.pieces.find((b) => b.pieceKey === 'lining-front')?.fabricZone, 'Lining');
  assert.ok(p.techPack.assemblySteps.some((s) => /open the zipper halfway/i.test(s.instruction)));
  assert.ok(p.techPack.assemblySteps.some((s) => /turning gap/i.test(s.instruction)));
  const zones = planCuttingLayout(p.pieces);
  assert.deepEqual(zones.map((z) => z.zone).sort(), ['Contrast', 'Lining', 'Main']);
  assert.equal(
    zones.flatMap((z) => z.placements).length,
    p.pieces.reduce((n, p) => n + p.cutQty, 0),
  );
});

test('envelope cushion differs from zipper variant and made-to-measure skirt grades retain length', () => {
  const envelope = draftLocalPattern(spec('cushion'));
  assert.ok(envelope.pieces.some((p) => p.pieceKey === 'back-upper'));
  assert.match(envelope.techPack.assemblySteps.at(-1)!.instruction, /envelope opening/);
  const zipped = draftLocalPattern(spec('cushion', { features: ['zipper'] }));
  assert.ok(zipped.pieces.some((p) => p.pieceKey === 'back'));
  assert.ok(zipped.techPack.notions.some((n) => n.item.toLowerCase().includes('zipper')));
  const skirt = draftLocalPattern(spec('skirt', { measurements: { waist: 800, hip: 1100 } }));
  const front = skirt.pieces.find((p) => p.pieceKey === 'skirt-front')!;
  const height = (points: typeof front.verticesMm) =>
    Math.max(...points.map((v) => v.y)) - Math.min(...points.map((v) => v.y));
  assert.ok(front.gradedContours.every((g) => Math.abs(height(g.points) - front.heightMm) < 0.01));
});

test('orphan seams, duplicate keys, invalid indices, one-copy self matches, and genuinely unmeasured joins never pass', () => {
  const a = block('a', 'Front', rect(80, 100));
  assert.equal(finalizeAndValidatePatternPieces([a], 10).validation.passed, false);
  a.seamEdges.push({
    edgeName: 'side',
    startVertexIdx: 0,
    endVertexIdx: 1,
    matingPieceKey: 'missing',
    matingEdgeName: 'side',
  });
  assert.equal(finalizeAndValidatePatternPieces([a], 10).validation.passed, false);
  a.seamEdges[0].matingPieceKey = 'a';
  assert.equal(finalizeAndValidatePatternPieces([a], 10).validation.passed, false);
  a.cutQty = 2;
  assert.equal(finalizeAndValidatePatternPieces([a], 10).validation.passed, true);
  assert.equal(finalizeAndValidatePatternPieces([a, a], 10).validation.passed, false);
  a.seamEdges[0].startVertexIdx = NaN;
  assert.equal(finalizeAndValidatePatternPieces([a], 10).validation.passed, false);
});

test('invalid measurements and unbuildable inputs are reported instead of silently resized', () => {
  assert.throws(() => draftLocalPattern(spec('skirt', { measurements: {} })), /waist circumference/);
  assert.throws(
    () => draftLocalPattern(spec('skirt', { measurements: { waist: 800 } })),
    /hip circumference/,
  );
  assert.throws(() => draftLocalPattern(spec('octopus', { options: { limbs: 2.5 } })), /tentacles/);
  assert.throws(
    () => draftLocalPattern(spec('tote', { scaleMm: { height: 200, width: 200, depth: 190 } })),
    /depth/,
  );
  assert.throws(() => draftLocalPattern(spec('cushion', { seamAllowanceMm: 40 })), /seam allowance/);
});

test('each cloth panel in the four flat constructions has a finite sewn surface and matching outline', async () => {
  const { flatSewnForm } = await import('../src/utils/flatSewnForms');
  for (const id of ['plush', 'cushion', 'skirt', 'roll'] as const) {
    const info = recipeInfo.find((recipe) => recipe.id === id)!;
    for (const features of [[], info.features]) {
      const pattern = draftLocalPattern(spec(id, { features }));
      for (const piece of pattern.pieces) {
        const result = flatSewnForm(pattern, piece, 0.001);
        assert.ok(result, piece.pieceKey);
        assert.ok(result.instances.length > 0);
        assert.ok(
          Array.from(result.geometry.attributes.position.array).every(Number.isFinite),
          piece.name,
        );
        assert.ok(result.seamLineGeometry.attributes.position.count >= 4);
        if (piece.pieceKey === 'ear') assert.equal(result.instances.length, 2);
        if (piece.pieceKey === 'waistband') assert.equal(result.instances.length, 2);
        result.geometry.dispose();
        result.seamLineGeometry.dispose();
      }
    }
  }
});
