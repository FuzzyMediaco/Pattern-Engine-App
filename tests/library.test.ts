import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import type { PatternPiece, UniversalPatternBundle } from '../src/types/pattern';
import { readProjectJson } from '../src/local/libraryFormat.ts';
import { comparePatterns } from '../src/local/libraryCompare.ts';
import { safePreviewUrl, sanitizeDiagramSvg } from '../src/local/librarySvg.ts';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});

const makePiece = (key: string, width = 100): PatternPiece => ({
  pieceKey: key,
  name: key,
  verticesMm: [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: 100 },
    { x: 0, y: 100 },
  ],
  pathD: 'M0 0H100V100H0Z',
  seamAllowancePathD: 'M-10 -10H110V110H-10Z',
  cutQty: 1,
  cutOnFold: false,
  mirror: false,
  fabricZone: 'Main',
  widthMm: width,
  heightMm: 100,
  grainlineStart: { x: 10, y: 10 },
  grainlineEnd: { x: 10, y: 60 },
  gradedContours: [],
  notches: [],
  darts: [],
  seamEdges: [{ edgeName: 'side', startVertexIdx: 0, endVertexIdx: 1 }],
  sewingNotes: 'Press seam open.',
});
const makeProject = (...pieces: PatternPiece[]): UniversalPatternBundle => ({
  id: 'original',
  title: 'Sample project',
  category: 'Home',
  subSilhouette: 'Box',
  primaryColor: 'blue',
  sourceType: 'prompt',
  unitSystem: 'in',
  proficiencyLevel: 4,
  baseSize: 'Custom',
  seamAllowanceMm: 10,
  availableSizes: ['Custom'],
  driveReferencesUsed: [],
  searchCitations: [],
  pieces,
  techPack: {
    materials: [],
    notions: [],
    assemblySteps: [],
    cuttingInstructions: [],
    fabricSummary: 'Cotton',
    estimatedYardage: '1 m',
    cuttingLayoutSvg: '',
  },
  validation: {
    passed: true,
    maxDeltaMm: 0,
    symbolCompletenessScore: 100,
    seamParityChecks: [],
    summaryNotes: [],
  },
  createdAt: '2026-11-27T00:00:00Z',
});

test('original raw project JSON remains a portable import', () => {
  const project = makeProject(makePiece('front'));
  const result = readProjectJson(JSON.stringify(project));
  assert.deepEqual(result.pieces, project.pieces);
  assert.equal(result.createdAt, project.createdAt);
  assert.equal(result.id, project.id);
});

test('comparison identifies actual geometric changes, added and removed panels', () => {
  const active = makeProject(makePiece('front', 115), makePiece('lining'));
  const reference = makeProject(makePiece('front'), makePiece('back'));
  const comparison = comparePatterns(active, reference);
  assert.deepEqual(comparison.added, ['lining']);
  assert.deepEqual(comparison.removed, ['back']);
  const front = comparison.matched[0];
  assert.equal(front.widthDeltaMm, 15);
  assert.equal(front.perimeterDeltaMm, 30);
  assert.equal(front.areaDeltaMm2, 1500);
  assert.ok(front.maxOutlineDeviationMm > 14);
  assert.equal(front.seams[0].deltaMm, 15);
});

test('translation, vertex direction and starting point do not change geometry', () => {
  const reference = makePiece('front');
  const transformed = {
    ...reference,
    verticesMm: [
      reference.verticesMm[1],
      reference.verticesMm[0],
      reference.verticesMm[3],
      reference.verticesMm[2],
    ].map((p) => ({ x: p.x + 12, y: p.y - 30 })),
  };
  const comparison = comparePatterns(makeProject(transformed), makeProject(reference));
  assert.equal(comparison.matched[0].maxOutlineDeviationMm, 0);
  assert.equal(comparison.matched[0].areaDeltaMm2, 0);
});

test('imports reject malformed geometry and duplicate keys', () => {
  assert.throws(
    () => readProjectJson(JSON.stringify(makeProject(makePiece('front'), makePiece('front')))),
    /pieces/,
  );
  const invalid = { ...makePiece('back'), grainlineEnd: null };
  assert.throws(
    () => readProjectJson(JSON.stringify({ ...makeProject(makePiece('front')), pieces: [invalid] })),
    /grainlineEnd/,
  );
});

test('print diagrams retain vectors and fragment references and discard external media', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="arm" d="M0 0L15 10"/></defs><use href="#arm"/><path class="sa other" style="stroke:#ff0000" d="M0 0L5 10"/><image href="https://example.org/sample.png"/><metadata>file metadata</metadata></svg>';
  const safe = sanitizeDiagramSvg(svg);
  assert.match(safe, /href="#arm"/);
  assert.match(safe, /class="sa"/);
  assert.match(safe, /stroke="#ff0000"/);
  assert.doesNotMatch(safe, /image|metadata|other|example.org/);
  assert.equal(safePreviewUrl('https://example.org/sample.png'), undefined);
  assert.ok(
    safePreviewUrl('data:image/svg+xml,' + encodeURIComponent(svg))?.startsWith('data:image/svg+xml;'),
  );
});

test('SVG reference comparison reads exported base outlines and original translated piece groups in physical units', async () => {
  const { readSvgReference, compareSvgReference } = await import('../src/local/libraryReference.ts');
  const active = makeProject(makePiece('front'));
  const head = '<svg xmlns="http://www.w3.org/2000/svg" width="10cm" height="10cm" viewBox="0 0 100 100">';
  const tagged =
    head +
    '<g data-pattern-piece="true" data-piece-key="front" data-piece-name="Front panel" data-seam-path="M0 0H100V100H0Z" data-cut-qty="1" data-on-fold="false"><path d="M0 0H100V100H0Z"/></g></svg>';
  const legacy =
    head +
    '<g transform="translate(10,20)"><path d="M-10 -10H110V110H-10Z" stroke-dasharray="4 3"/><path d="M0 0H100V100H0Z"/><text>front</text><text>Cut 1 · Main</text></g></svg>';
  for (const svg of [tagged, legacy]) {
    const ref = readSvgReference(svg, 'pattern.svg');
    const report = compareSvgReference(active, ref);
    assert.equal(report.matched.length, 1);
    assert.equal(report.matched[0].maxOutlineDeviationMm, 0);
    assert.equal(report.matched[0].pathLengthDeltaMm, 0);
  }
  assert.throws(() => readSvgReference(tagged.replace('10cm', '200px'), 'screen.svg'), /physical width/);
});

test('reference comparison measures the declared long seam in its sewing direction', () => {
  const piece = makePiece('front');
  piece.seamEdges = [{edgeName:'Three sides', startVertexIdx:0, endVertexIdx:3}];
  const report = comparePatterns(makeProject(piece), makeProject(piece));
  assert.equal(report.matched[0].seams[0].activeMm, 300);
});
