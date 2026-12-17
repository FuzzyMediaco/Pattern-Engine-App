import test from 'node:test';
import assert from 'node:assert/strict';
import { localSurface } from '../src/atelier/localSurface';
import { draftLocalPattern } from '../src/local/construction';
import {
  buildStandaloneSvg,
  packPatternPieces,
  patternPageMap,
  pieceDrawing,
} from '../src/utils/patternExporter';
import { paperPair, reusablePaperTemplates } from '../src/utils/printTemplates';
import { exportBlockers } from '../src/utils/exportReadiness';

const pattern = draftLocalPattern(localSurface('radial', 'An orange octopus', '#dd7241', 'in', undefined, 0));
const options = { multiSize: false, showSeamAllowance: true, reuseTemplates: true };

test('shared paper shapes retain each cut and its own seam marks without editing the physical pattern or SVG', () => {
  const original = JSON.stringify(pattern);
  const pieces = reusablePaperTemplates(pattern.pieces);
  assert.ok(pieces.length < pattern.pieces.length);
  const count = (xs: typeof pieces) => xs.reduce((n, p) => n + p.cutQty, 0);
  assert.equal(count(pieces), count(pattern.pieces));
  const ids = pieces.flatMap((p) => (paperPair(p) ?? [p]).map((q) => q.pieceKey)).sort();
  assert.deepEqual(ids, pattern.pieces.map((p) => p.pieceKey).sort());
  for (const piece of pieces) {
    const pair = paperPair(piece);
    if (!pair) continue;
    const drawing = pieceDrawing(piece, options);
    for (const p of pair) {
      assert.equal(p.pathD, piece.pathD);
      assert.equal(p.seamAllowancePathD, piece.seamAllowancePathD);
      assert.ok(drawing.includes(p.name));
      assert.ok(drawing.includes(p.pieceKey));
      assert.ok(drawing.includes('Cut 2'));
    }
    for (const [i, mark] of (pair[0].constructionMarks ?? []).entries()) {
      const second: string = pair[1].constructionMarks![i].label;
      const combined: string = mark.label === second ? mark.label : mark.label + '/' + second;
      assert.equal(piece.constructionMarks![i].label, combined);
      assert.ok(drawing.includes(combined));
    }
  }
  const sheets = (items: typeof pieces) =>
    patternPageMap(packPatternPieces(items), 'letter', 310).occupied.size;
  assert.ok(sheets(pieces) < sheets(pattern.pieces));
  assert.equal(
    buildStandaloneSvg(pattern, options).split('data-pattern-piece="true"').length - 1,
    pattern.pieces.length
  );
  assert.equal(JSON.stringify(pattern), original);
  assert.deepEqual(exportBlockers(pattern), []);
});

test('different allowances, marks, cuts, grain, layers or mirror instructions never share a paper shape', () => {
  const first = pattern.pieces.find(
    (p) => p.constructionMarks?.some((m) => m.kind === 'notch') && p.widthMm > 120
  )!;
  const pair = (second: typeof first) => reusablePaperTemplates([first, { ...second, pieceKey: 'other' }]);
  assert.equal(pair(first).length, 1);
  for (const changes of [
    { seamAllowancePathD: first.seamAllowancePathD + ' ' },
    { pathD: first.pathD + ' ' },
    { cutQty: 2 },
    { fabricZone: 'Lining' as const },
    { materialSpec: 'Other' },
    { mirror: true },
    { cutOnFold: true },
    { grainlineEnd: first.grainlineStart },
    { constructionMarks: first.constructionMarks!.slice(1) },
    { constructionMarks: first.constructionMarks!.map((m) => ({ ...m, label: 'Attachment' })) },
    {
      constructionMarks: first.constructionMarks!.map((m) => ({
        ...m,
        points: m.points.map((p) => ({ ...p, x: p.x + 0.001 })),
      })),
    },
    { gradedContours: [...first.gradedContours, ...first.gradedContours] },
  ])
    assert.equal(pair({ ...first, ...changes }).length, 2);
});
