import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStandaloneSvg, packPatternPieces, paperTileLayout, sheetRowLabel, tileCounts } from '../src/utils/patternExporter.ts';

const piece = {
  name: 'Curved & folded panel', pieceKey: 'p', widthMm: 120, heightMm: 100,
  verticesMm: [{x:0,y:0},{x:120,y:0},{x:100,y:100}],
  pathD: 'M 0 0 Q 55 35 120 0 L 100 100 Z',
  seamAllowancePathD: 'M -4 -4 Q 55 31 124 -4 L 100 104 Z',
  seamAllowanceVerticesMm: [{x:-4,y:-4},{x:124,y:-4},{x:100,y:104}],
  cutOnFold: true, foldEdgeStart: {x:0,y:0}, foldEdgeEnd: {x:0,y:100},
  grainlineStart: {x:10,y:10}, grainlineEnd: {x:10,y:90}, cutQty: 2,
  darts: [{leg1:{x:40,y:80},tip:{x:45,y:60},leg2:{x:50,y:80}}],
  notches: [{x:20,y:0,angleDeg:90,type:'double'}], gradedContours: [], fabricZone: 'Main',
};
const bundle = {title:'Sample',baseSize:'M',availableSizes:['M'],seamAllowanceMm:4,pieces:[piece]};

test('single-size SVG retains physical units, curves, fold, grain, notches, darts, and cut quantities', () => {
  const svg = buildStandaloneSvg(bundle, {multiSize:true,showSeamAllowance:true});
  assert.match(svg, /width="\d+mm" height="\d+mm"/);
  assert.ok(svg.includes(piece.pathD));
  assert.ok(svg.includes('data-seam-allowance-mm="4"'));
  assert.ok(svg.includes('data-piece-key="p"'));
  assert.ok(svg.includes('data-piece-name="Curved &amp; folded panel"'));
  assert.ok(svg.includes('data-seam-path="' + piece.pathD + '"'));
  assert.ok(svg.includes(piece.seamAllowancePathD));
  assert.ok(svg.includes('FOLD'));
  assert.ok(svg.includes('x1="10" y1="10" x2="10" y2="90"'));
  assert.ok(svg.includes('L 45 60 L 50 80'));
  assert.ok(svg.includes('Curved &amp; folded panel'));
  assert.ok(svg.includes('Cut 2 on fold'));
  assert.match(svg, /width="25.4" height="25.4"/);
  assert.match(svg, /width="50" height="50"/);
  assert.doesNotMatch(buildStandaloneSvg(bundle,{multiSize:false,showSeamAllowance:false}), /M -4 -4 Q/);
});

test('sheet packing encloses allowances and all nested sizes without overlap', () => {
  const enlarged = {...piece, gradedContours:[{points:[{x:-62,y:-50},{x:190,y:175}]}]};
  const {slots,totalHeightMm,totalWidthMm} = packPatternPieces([enlarged,enlarged], 340);
  assert.ok(slots[0].x - 62 > 0);
  assert.ok(slots[0].x + 190 < totalWidthMm);
  assert.ok(slots[0].bounds.bottom < slots[1].bounds.top);
  assert.ok(slots[1].y+175 < totalHeightMm);
});

test('tiled Letter, A4, A0 use fixed media, printable margins, and a 5 mm common strip', () => {
  for (const [format,width,height] of [['letter',215.9,279.4],['a4',210,297],['a0',841,1189]]) {
    const {tileWidth,tileHeight,margin} = paperTileLayout(format);
    assert.equal(tileWidth+margin*2,width);
    assert.equal(tileHeight+margin*2,height);
    assert.deepEqual(tileCounts(tileWidth,tileHeight,format), {cols:1,rows:1});
    assert.deepEqual(tileCounts(tileWidth+0.01,tileHeight+0.01,format), {cols:2,rows:2});
    assert.equal(tileCounts(tileWidth*2-5+0.01,tileHeight,format).cols,3);
  }
  assert.equal(sheetRowLabel(26),'AA');
});

test('nested sizes export their own cut allowance, sewing outline and transfer marks', async () => {
  const { draftLocalPattern } = await import('../src/local/construction.ts');
  const generated = draftLocalPattern({
    constructionId: 'cushion', objectName: 'Graded cushion', category: 'Home', subSilhouette: 'Cushion',
    primaryColor: 'Plum', scaleMm: {width:200,height:180}, targetDimensionsSummary: '200 x 180 mm',
    unitSystem: 'mm', baseSize: 'M', seamAllowanceMm: 10, fabricType: 'Cotton', closures: [],
    gradingStyle: 'multi-size', sourceType: 'prompt', additionalNotes: '',
  });
  const cuts = buildStandaloneSvg(generated,{multiSize:true,showSeamAllowance:true});
  const seams = buildStandaloneSvg(generated,{multiSize:true,showSeamAllowance:false});
  assert.match(cuts,/Cutting lines by size/);
  assert.match(seams,/Stitching lines by size/);
  const width = points => Math.max(...points.map(p=>p.x)) - Math.min(...points.map(p=>p.x));
  const contours = generated.pieces[0].gradedContours;
  assert.deepEqual(contours.map(g=>width(g.cutPoints)),[190,205,220,235,250,265]);
  for (const grade of contours) {
    assert.ok(Math.abs(width(grade.cutPoints) - width(grade.points) - 20) < 0.01);
    assert.ok(cuts.includes('d="' + grade.cutPathD + '"'));
    assert.ok(seams.includes('d="' + grade.pathD + '"'));
    assert.ok(grade.marksPathD && cuts.includes('d="' + grade.marksPathD + '"'));
  }
  const legacy = {...generated, pieces: generated.pieces.map(p => ({
    ...p, gradedContours: p.gradedContours.map(({cutPoints,cutPathD,marksPathD,...old}) => old),
  }))};
  assert.match(buildStandaloneSvg(legacy,{multiSize:true,showSeamAllowance:true}), /Cut allowance for M/);
  assert.match(buildStandaloneSvg(legacy,{multiSize:true,showSeamAllowance:false}), /Allowance hidden/);
});
