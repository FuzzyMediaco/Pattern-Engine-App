import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildExpanded, declareExpanded } from '../src/local/expandedRecipes';
import { expandedRecipeInfo, type ExpandedId } from '../src/local/expandedInfo';
import { GraphBuilder } from '../src/local/graphBuilder';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';
import { finalizeAndValidatePatternPieces } from '../src/local/geometryTools';
import { validateRecipeSpec } from '../src/local/recipeInfo';
import type { Plan } from '../src/local/blocks';
import type { ConfirmedDraftSpec, ConstructionRef } from '../src/types/pattern';

function draft(id: ExpandedId, overrides: Partial<ConfirmedDraftSpec> = {}) {
  const info = expandedRecipeInfo.find((r) => r.id === id)!;
  const spec: ConfirmedDraftSpec = {
    objectName: info.name,
    constructionId: id,
    scaleMm: info.defaultScaleMm,
    measurements: { head: 565 },
    unitSystem: 'mm',
    seamAllowanceMm: 10,
    category: 'Example',
    subSilhouette: info.name,
    primaryColor: 'Blue',
    targetDimensionsSummary: 'Measured',
    baseSize: 'Custom',
    fabricType: 'Cotton',
    closures: [],
    gradingStyle: 'single-size',
    sourceType: 'prompt',
    additionalNotes: '',
    ...overrides,
  };
  validateRecipeSpec(spec, info);
  const plan: Plan = { blocks: [], steps: [], cutting: [], notions: [] };
  assert.ok(buildExpanded(plan, spec, id));
  const { pieces, validation } = finalizeAndValidatePatternPieces(plan.blocks, spec.seamAllowanceMm);
  assert.ok(validation.passed);
  const steps = plan.steps.map(({ keys, ...s }, i) => ({
    ...s,
    stepNumber: i + 1,
    piecesUsed: keys,
    pieceKeysUsed: keys,
    diagramSvg: '',
  }));
  const g = new GraphBuilder(pieces, steps, spec, 'Custom');
  declareExpanded(g, spec);
  return g;
}

test('every cut instance of each expanded family classifies its entire perimeter once', () => {
  for (const recipe of expandedRecipeInfo) {
    const g = draft(recipe.id as ExpandedId);
    const refs: ConstructionRef[] = [];
    for (const join of g.data.joins) {
      assert.ok(Math.abs(g.length(join.a) - g.length(join.b)) <= 1.5, recipe.name + ' / ' + join.id);
      assert.ok(g.steps.some((step) => step.title === join.step));
      if (join.overlay !== 'both') refs.push(join.a);
      if (join.overlay !== 'b' && join.overlay !== 'both') refs.push(join.b);
    }
    refs.push(...g.data.finishes.map((f) => f.ref));
    for (const piece of g.pieces) {
      for (let copy = 0; copy < piece.cutQty; copy++) {
        const n = piece.verticesMm.length,
          coverage = new Array<number>(n).fill(0);
        for (const ref of refs)
          if (ref.kind === 'rim' && ref.piece === piece.pieceKey && ref.copy === copy) {
            const end = ref.end < ref.start ? ref.end + n : ref.end;
            for (let i = ref.start; i < end; i++) coverage[i % n]++;
          }
        assert.deepEqual(
          coverage,
          new Array(n).fill(1),
          recipe.name + ' / ' + piece.name + ' / ' + copy,
        );
      }
    }
    for (const measure of g.data.measures) {
      assert.ok(
        Math.abs(
          measure.terms.reduce((s, t) => s + g.length(t.ref) * (t.factor ?? 1), 0) - measure.targetMm,
        ) <= 1,
        measure.label,
      );
    }
    for (const opening of g.data.openings)
      assert.ok(
        opening.refs.reduce((sum, r) => sum + g.length(r), 0) >= opening.minimumMm - 0.05,
        opening.label,
      );
  }
});

test('the cylinder and box transform requested dimensions into distinct developable surfaces', () => {
  const cylinder = draft('bolster', { scaleMm: { width: 500, height: 200 } });
  assert.equal(cylinder.p('cap').cutQty, 2);
  assert.ok(Math.abs(cylinder.p('wall').widthMm - 200 * Math.PI) < 1);
  assert.equal(cylinder.p('wall').heightMm, 500);
  const box = draft('boxed-cushion', {
    scaleMm: { width: 460, height: 400, depth: 60 },
  });
  assert.ok(box.p('side-wall').cutQty === 2);
  assert.equal(box.p('rear-wall').heightMm, 60);
  assert.equal(box.p('top').widthMm, box.p('rear-wall').widthMm);
  assert.ok(box.data.openings[0] && box.length(box.data.openings[0].refs[0]) > 360);
  assert.throws(
    () => draft('boxed-cushion', { scaleMm: { width: 50, height: 30, depth: 22 } }),
    /opening/,
  );
});

test('hat band uses the wearer’s measured circumference and tetrahedral height changes the slant, not its base', () => {
  const small = draft('bucket-hat', { measurements: { head: 545 } }),
    big = draft('bucket-hat', { measurements: { head: 590 } });
  assert.ok(Math.abs(big.p('band').widthMm - small.p('band').widthMm - 45) < 0.15);
  assert.throws(() => draft('beret', { measurements: {} }), /head circumference/);
  const low = draft('triangle-ball', { scaleMm: { width: 200, height: 140 } }),
    high = draft('triangle-ball', { scaleMm: { width: 200, height: 190 } });
  assert.deepEqual(low.p('base').verticesMm, high.p('base').verticesMm);
  assert.ok(high.p('face').heightMm > low.p('face').heightMm + 45);
});

test('a 110 mm coaster retains the exact 50 mm turning gap between collinear registration marks', () => {
  const g = draft('placemat', { scaleMm: { width: 110, height: 110 } });
  assert.equal(g.length(g.data.openings[0].refs[0]), 50);
  const actual = draftLocalPattern(g.spec);
  const result = checkConstruction(actual);
  assert.deepEqual(result.blockers, []);
  assert.ok(result.passed);
});

test('a narrow finished beret band and fractional coaster width retain their actual fit and opening', () => {
  const beret = draft('beret', {
    scaleMm: { width: 242.8, height: 18.5 },
    measurements: { head: 588.2 },
  });
  assert.deepEqual(checkConstruction(draftLocalPattern(beret.spec)).blockers, []);
  const coaster = draft('placemat', { scaleMm: { width: 104.13, height: 99.7 } });
  const result = checkConstruction(draftLocalPattern(coaster.spec));
  assert.deepEqual(result.blockers, []);
  assert.ok(
    result.checks.some(
      (c) => c.category === 'openings' && c.actual !== undefined && Math.abs(c.actual - 50) < 0.01,
    ),
  );
});
