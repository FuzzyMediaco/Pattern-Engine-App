import test from 'node:test';
import assert from 'node:assert/strict';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';
import { line } from '../src/local/graphBuilder';
import { planCuttingLayout, transformPoint } from '../src/local/materialLayout';
import type { ConfirmedDraftSpec, UniversalPatternBundle } from '../src/types/pattern';

const request: ConfirmedDraftSpec = {
  constructionId: 'tote',
  objectName: 'Pocketed grocery tote',
  category: 'Bags',
  subSilhouette: 'Tote',
  scaleMm: { width: 345, height: 385, depth: 100 },
  unitSystem: 'mm',
  baseSize: 'Custom',
  seamAllowanceMm: 10,
  primaryColor: 'Ochre',
  fabricType: 'Cotton corduroy',
  sourceType: 'prompt',
  closures: [],
  features: ['pocket'],
  gradingStyle: 'multi-size',
  proficiencyLevel: 4,
  additionalNotes: '',
  targetDimensionsSummary: '',
};
const original = draftLocalPattern(request);
const fresh = () => structuredClone(original);
function failed(b: UniversalPatternBundle, category: string, contains: string) {
  const r = checkConstruction(b);
  assert.equal(r.passed, false);
  assert.ok(
    r.checks.some((c) => !c.passed && c.category === category && c.name.includes(contains)),
    r.blockers.join('\n'),
  );
}

test('all three independently rebuilt sizes verify the pocket, load-bearing handles and pile direction', () => {
  assert.deepEqual(checkConstruction(original).blockers, []);
  const graphs = original.constructionGraph!.sizes;
  assert.equal(graphs.length, 3);
  assert.equal(new Set(graphs.map((g) => g.brief.dimensions.width)).size, 3);
  assert.ok(original.pieces.every((p) => p.constructionMarks?.some((m) => m.kind === 'nap')));
});

test('changing only the brief, printed plot or grade blocks a previously passed project', () => {
  let b = fresh();
  b.draftSpec!.scaleMm.width += 95;
  failed(b, 'dimensions', 'Editable brief');
  b = fresh();
  b.pieces[0].pathD = 'M0 0 L30 0 L0 30Z';
  failed(b, 'geometry', 'Base printable');
  b = fresh();
  b.pieces[0].gradedContours[0].cutPoints![0].x += 2;
  failed(b, 'geometry', 'Printable contour');
  b = fresh();
  b.pieces[0].gradedContours.pop();
  failed(b, 'grading', 'Exactly one');
  b = fresh();
  delete b.constructionGraph;
  assert.equal(checkConstruction(b).passed, false);
});

test('unassigned, double-bound, disconnected and unmarked cut copies are blocked', () => {
  let b = fresh();
  b.constructionGraph!.sizes[0].joins.shift();
  failed(b, 'topology', 'All boundaries assigned');
  b = fresh();
  const extra = structuredClone(b.constructionGraph!.sizes[0].joins[0]);
  extra.id += ' duplicated';
  b.constructionGraph!.sizes[0].joins.push(extra);
  failed(b, 'topology', 'All boundaries assigned');
  b = fresh();
  b.pieces[0].cutQty++;
  failed(b, 'topology', 'Physical cut instances');
  b = fresh();
  b.pieces[0].constructionMarks = [];
  failed(b, 'markings', 'Registered notches');
});

test('an attachment must agree within 1.5 mm and occur at its named assembly step', () => {
  for (const [difference, passes] of [
    [1.499, true],
    [1.501, false],
  ] as const) {
    const b = fresh(),
      graph = b.constructionGraph!.sizes.find((g) => g.size === b.baseSize)!,
      piece = b.pieces[0].pieceKey;
    const title = b.techPack.assemblySteps.find((s) => s.pieceKeysUsed?.includes(piece))!.title;
    const a = line(piece, 0, [
        { x: 35, y: 40 },
        { x: 85, y: 40 },
      ]),
      c = line(piece, 0, [
        { x: 35, y: 60 },
        { x: 85 + difference, y: 60 },
      ]);
    graph.joins.push({
      id: 'Trial',
      a,
      b: c,
      easeRatio: 1,
      orientation: 'same',
      step: title,
      overlay: 'both',
    });
    const checks = checkConstruction(b).checks;
    assert.equal(checks.find((c) => c.category === 'seams' && c.name === 'Trial')?.passed, passes);
    assert.equal(checks.find((c) => c.name === 'Construction step for Trial')?.passed, false);
  }
});

test('cloth reservation includes unfolded area, required copies, and selvedge-aligned grain', () => {
  const source = structuredClone(original.pieces[0]);
  source.grainlineStart = { x: 0, y: 0 };
  source.grainlineEnd = { x: 100, y: 0 };
  source.cutOnFold = true;
  source.cutQty = 2;
  source.mirror = true;
  source.foldEdgeStart = { x: 0, y: 0 };
  source.foldEdgeEnd = { x: 100, y: 0 };
  source.seamAllowanceVerticesMm = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 25 },
    { x: 0, y: 25 },
  ];
  const row = planCuttingLayout([source], 75)[0];
  assert.equal(row.lengthMm, 208);
  for (const p of row.placements) {
    assert.equal(p.bounds.right - p.bounds.left, 50);
    assert.ok(p.unfolded);
    const start = transformPoint(source.grainlineStart, p.transform),
      end = transformPoint(source.grainlineEnd, p.transform);
    assert.equal(start.x, end.x);
    assert.ok(end.y > start.y);
  }
  const b = fresh();
  b.techPack.materials[0].quantity = '0.05 m × 1400 mm wide';
  failed(b, 'layout', 'Purchase length');
});
