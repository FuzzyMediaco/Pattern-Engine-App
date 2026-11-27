import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import {
  buildStandaloneSvg,
  exportPatternPdf,
  exportTechPackPdf,
  pieceDrawing,
  packPatternPieces,
  paperTileLayout,
  sheetHeader,
  sheetRowLabel,
  tileCounts,
} from '../src/utils/patternExporter.ts';

const piece = {
  name: 'Curved & folded panel',
  pieceKey: 'p',
  widthMm: 120,
  heightMm: 100,
  verticesMm: [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 100, y: 100 },
  ],
  pathD: 'M 0 0 Q 55 35 120 0 L 100 100 Z',
  seamAllowancePathD: 'M -4 -4 Q 55 31 124 -4 L 100 104 Z',
  seamAllowanceVerticesMm: [
    { x: -4, y: -4 },
    { x: 124, y: -4 },
    { x: 100, y: 104 },
  ],
  cutOnFold: true,
  foldEdgeStart: { x: 0, y: 0 },
  foldEdgeEnd: { x: 0, y: 100 },
  grainlineStart: { x: 10, y: 10 },
  grainlineEnd: { x: 10, y: 90 },
  cutQty: 2,
  darts: [{ leg1: { x: 40, y: 80 }, tip: { x: 45, y: 60 }, leg2: { x: 50, y: 80 } }],
  notches: [{ x: 20, y: 0, angleDeg: 90, type: 'double' }],
  gradedContours: [],
  fabricZone: 'Main',
};
const bundle = {
  title: 'Sample',
  baseSize: 'M',
  availableSizes: ['M'],
  seamAllowanceMm: 4,
  pieces: [piece],
};

test('uncertified legacy projects can be inspected but all three physical exports block them', async () => {
  const options = { multiSize: false, showSeamAllowance: true };
  assert.throws(() => buildStandaloneSvg(bundle, options), /verified construction graph/);
  await assert.rejects(exportPatternPdf(bundle, 'a0', options), /verified construction graph/);
  await assert.rejects(exportTechPackPdf(bundle), /verified construction graph/);
});

test('physical SVG drawings retain curves, fold, grain, notches, darts, cut counts and both calibration squares', () => {
  const options = { multiSize: false, showSeamAllowance: true };
  const svg = pieceDrawing(piece, options);
  assert.ok(svg.includes(piece.pathD));
  assert.ok(svg.includes(piece.seamAllowancePathD));
  assert.ok(svg.includes('FOLD'));
  assert.ok(svg.includes('x1="10" y1="10" x2="10" y2="90"'));
  assert.ok(svg.includes('L 45 60 L 50 80'));
  assert.ok(svg.includes('Curved &amp; folded panel'));
  assert.ok(svg.includes('Cut 2 on fold'));
  const { header } = sheetHeader(bundle, options, 400);
  assert.match(header, /width="101.6" height="101.6"/);
  assert.match(header, /width="100" height="100"/);
  assert.doesNotMatch(pieceDrawing(piece, { ...options, showSeamAllowance: false }), /M -4 -4 Q/);
});

test('sheet packing encloses allowances and all nested sizes without overlap', () => {
  const enlarged = {
    ...piece,
    gradedContours: [
      {
        points: [
          { x: -62, y: -50 },
          { x: 190, y: 175 },
        ],
      },
    ],
  };
  const { slots, totalHeightMm, totalWidthMm } = packPatternPieces([enlarged, enlarged], 340);
  assert.ok(slots[0].x - 62 > 0);
  assert.ok(slots[0].x + 190 < totalWidthMm);
  assert.ok(slots[0].bounds.bottom < slots[1].bounds.top);
  assert.ok(slots[1].y + 175 < totalHeightMm);
});

test('tiled Letter, A4, A0 use fixed media, printable margins, and a 5 mm common strip', () => {
  for (const [format, width, height] of [
    ['letter', 215.9, 279.4],
    ['a4', 210, 297],
    ['a0', 841, 1189],
  ]) {
    const { tileWidth, tileHeight, margin } = paperTileLayout(format);
    assert.equal(tileWidth + margin * 2, width);
    assert.equal(tileHeight + margin * 2, height);
    assert.deepEqual(tileCounts(tileWidth, tileHeight, format), { cols: 1, rows: 1 });
    assert.deepEqual(tileCounts(tileWidth + 0.01, tileHeight + 0.01, format), { cols: 2, rows: 2 });
    assert.equal(tileCounts(tileWidth * 2 - 5 + 0.01, tileHeight, format).cols, 3);
  }
  assert.equal(sheetRowLabel(26), 'AA');
});

test('nested sizes export their own cut allowance, sewing outline and transfer marks', async () => {
  const { draftLocalPattern } = await import('../src/local/construction.ts');
  const generated = draftLocalPattern({
    constructionId: 'cushion',
    objectName: 'Graded cushion',
    category: 'Home',
    subSilhouette: 'Cushion',
    primaryColor: 'Plum',
    scaleMm: { width: 200, height: 180 },
    targetDimensionsSummary: '200 x 180 mm',
    unitSystem: 'mm',
    baseSize: 'M',
    seamAllowanceMm: 10,
    fabricType: 'Cotton',
    closures: [],
    gradingStyle: 'multi-size',
    sourceType: 'prompt',
    additionalNotes: '',
  });
  const cuts = buildStandaloneSvg(generated, { multiSize: true, showSeamAllowance: true });
  const seams = buildStandaloneSvg(generated, { multiSize: true, showSeamAllowance: false });
  assert.match(cuts, /Cutting lines by size/);
  assert.match(seams, /Stitching lines by size/);
  const width = (points) =>
    Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
  const contours = generated.pieces[0].gradedContours;
  assert.match(cuts, /width="\d+mm" height="\d+mm"/);
  assert.match(cuts, /data-seam-allowance-mm="10"/);
  assert.ok(cuts.includes('data-piece-key="' + generated.pieces[0].pieceKey + '"'));
  assert.ok(cuts.includes('data-seam-path="' + generated.pieces[0].pathD + '"'));
  assert.equal(width(contours.find((g) => g.sizeLabel === 'M').cutPoints), 220);
  assert.equal(new Set(contours.map((g) => width(g.cutPoints))).size, 6);
  for (const grade of contours) {
    assert.ok(Math.abs(width(grade.cutPoints) - width(grade.points) - 20) < 0.01);
    assert.ok(cuts.includes('d="' + grade.cutPathD + '"'));
    assert.ok(seams.includes('d="' + grade.pathD + '"'));
    assert.ok(grade.marksPathD && cuts.includes('d="' + grade.marksPathD + '"'));
  }
  const legacy = {
    ...generated,
    pieces: generated.pieces.map((p) => ({
      ...p,
      gradedContours: p.gradedContours.map(({ cutPoints, cutPathD, marksPathD, ...old }) => old),
    })),
  };
  for (const showSeamAllowance of [true, false]) {
    assert.throws(
      () => buildStandaloneSvg(legacy, { multiSize: true, showSeamAllowance }),
      /closed stitch or cut line/,
    );
  }
  const open = structuredClone(generated);
  open.pieces[0].pathD = 'M 0 0 L 30 0 L 30 20';
  await assert.rejects(exportTechPackPdf(open), /complete, closed stitch and cut/);
  const stale = structuredClone(generated);
  stale.pieces[0].seamAllowancePathD = 'M 0 0 L 10 0 L 10 10 L 0 10 Z';
  await assert.rejects(exportTechPackPdf(stale), /differs from its measured construction/);
  for (const invalid of [piece.pathD + 'invalid', 'M 0 0 L 1e999 0 L 10 10 Z']) {
    stale.pieces[0].seamAllowancePathD = invalid;
    await assert.rejects(exportTechPackPdf(stale), /complete, closed stitch and cut/);
  }
});

test('crowded shoulder and pocket marks retain their paper position and link to separated in-bounds captions', () => {
  const marks = [
    'Left front armhole',
    'Right front armhole',
    'Left canvas basting end',
    'Right canvas basting end',
    'Lower breast welt',
    'Breast welt return',
    'Breast bag upper edge',
    'Inside welt start',
    'Inside welt finish',
    'Left side panel',
    'Right side panel',
    'Chest shield attachment',
  ].map((label, i) => ({
    kind: 'notch',
    label,
    copy: i % 2,
    points: [
      { x: 30 + (i % 3), y: 23 + (i % 2) },
      { x: 30 + (i % 3), y: 27 + (i % 2) },
    ],
  }));
  const svg = pieceDrawing(
    { ...piece, constructionMarks: marks },
    { multiSize: false, showSeamAllowance: true },
  );
  const doc = new DOMParser().parseFromString('<svg>' + svg + '</svg>', 'image/svg+xml');
  const captions = Array.from(doc.getElementsByTagName('text')).filter((el) =>
    el.textContent?.includes('#'),
  );
  assert.equal(captions.length, marks.length);
  const boxes = captions.map((el) => {
    const x = Number(el.getAttribute('x')),
      y = Number(el.getAttribute('y')),
      font = Number(el.getAttribute('font-size'));
    const width = el.textContent.length * font * 0.68;
    assert.ok(x >= 0 && x + width <= piece.widthMm + 0.05 && y - font >= 0 && y <= piece.heightMm);
    return { x, y, font, width };
  });
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(0, i)) {
      assert.ok(
        a.x + a.width <= b.x || b.x + b.width <= a.x || a.y <= b.y - b.font || b.y <= a.y - a.font,
      );
    }
  const paths = Array.from(doc.getElementsByTagName('path'));
  const leaders = paths.filter((el) => el.getAttribute('stroke-width') === '0.16');
  assert.ok(leaders.length >= marks.length - 3);
  for (const leader of leaders) {
    const [x, y, x2, y2] = leader
      .getAttribute('d')
      .match(/-?[\d.]+/g)
      .map(Number);
    assert.ok(marks.some((m) => m.points[0].x === x && m.points[0].y === y));
    assert.ok(
      boxes.some(
        (b) =>
          Math.abs(b.y - b.font * 0.45 - y2) < 0.001 &&
          x2 >= b.x - 0.001 &&
          x2 <= b.x + b.width + 0.001,
      ),
    );
    assert.ok(Math.hypot(x - x2, y - y2) > 1);
  }
  for (const m of marks)
    assert.ok(
      paths.some((el) =>
        el
          .getAttribute('d')
          ?.startsWith(`M ${m.points[0].x} ${m.points[0].y} L ${m.points[1].x} ${m.points[1].y}`),
      ),
    );
});
