import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { exportBlockers } from '../src/utils/exportReadiness';
import { draftLocalPattern } from '../src/local/construction';
import { curveLength, splitCurve, trimCurve, walkCurve } from '../src/local/developable/cadCurves';
import { lowerCadProgram } from '../src/local/developable/cadKernel';
import { cadProgramSchema, type CadProgram } from '../src/local/developable/cadProgramSchema';
import { cadDocumentSchema } from '../src/local/developable/cadSchema';
import { cadRegistry } from '../src/local/developable/cadRegistry';
import { pt } from '../src/local/developable/geometry';

const edge = (piece: string, edge: string, copy = 0) => ({ piece, edge, copy });
const instance = (piece: string, copy = 0) => ({ kind: 'piece' as const, piece, copy });
const cut = (id: string) => ({ id, label: id, material: 'woven', quantity: 1 });
const rectangle = (id: string, width: number | {ref:string}, height: number) => ({
  ...cut(id),
  outline: { start: pt(0, 0), edges: [
    { id: 'top', kind: 'line' as const, to: { x: width, y: 0 } },
    { id: 'right', kind: 'line' as const, to: { x: width, y: height } },
    { id: 'bottom', kind: 'line' as const, to: pt(0, height) },
    { id: 'left', kind: 'line' as const, to: pt(0, 0) },
  ] },
});
const boundary = ['top', 'right', 'bottom', 'left'];
const base = (): CadProgram => ({
  kind: 'cad-kernel', version: 2, units: 'mm', revision: { id: 'r1' },
  parameters: [{ id: 'requestedWidth', unit: 'mm', value: 120, provenance: 'supplied', locked: true },
    { id: 'panelWidth', unit: 'mm', value: { ref: 'requestedWidth', scale: .5, offset: 60 }, provenance: 'inferred' }],
  materials: [{ id: 'woven', label: 'Main', group: 'Main', thicknessMm: .4 }],
  pieces: [rectangle('panel', { ref: 'panelWidth' }, 80)],
  features: [], joints: [],
  finishes: boundary.map(id => ({ id: 'finish-' + id, edge: edge('panel', id), kind: 'finish' })),
  assemblies: [{ id: 'item', label: 'Panel sample', purpose: 'finished', members: [instance('panel')] }],
  measures: [{ id: 'width', label: 'Width along the stitch line', targetMm: { ref: 'requestedWidth' }, toleranceMm: .1,
    scope: 'finished', provenance: 'supplied', terms: [{ edge: edge('panel', 'top') }] }],
});
function draft(program: CadProgram, category = 'Custom construction') {
  return draftLocalPattern({ constructionId: 'components', componentDesign: lowerCadProgram(program).design,
    unitSystem: 'mm', sourceType: 'prompt', objectName: 'Kernel sample', category, subSilhouette: 'Measured example',
    fabricType: 'cotton', primaryColor: '#874469', scaleMm: { width: 120, height: 80 }, baseSize: 'Custom',
    seamAllowanceMm: 8, closures: [], gradingStyle: 'single-size', targetDimensionsSummary: '120 by 80 mm', additionalNotes: '' });
}

test('v2 symbolic outline, walkable exact edges and assigned allowances flow to the verified SVG', () => {
  const program = base();
  program.pieces[0].allowances = [{ edge: 'top', mm: 12 }];
  program.pieces[0].grain = [pt(60, 15), pt(60, 65)];
  program.features.push({ op: 'span', id: 'nameHalf', piece: 'panel', interval: { id: 'half', first: 'top', from: 0, to: .5 } });
  const kernel = lowerCadProgram(program);
  assert.equal(cadRegistry.span.inspect(kernel.state, 'nameHalf')?.lengthMm, 60);
  assert.equal(cadDocumentSchema.parse(program).version, 2);
  assert.equal(cadDocumentSchema.parse({ kind:'cad', version:1, parts:[{ id:'part',label:'Panel', method:'sheet',
    size:[120,80], plane:'front',at:[0,0,0], material:'Main' }], seams:[],finishes:[],onlays:[] }).version, 1);
  const report = draft(program);
  assert.deepEqual(exportBlockers(report), []);
  assert.equal(Math.min(...report.pieces[0].seamAllowanceVerticesMm!.map(point => point.y)), -12);
  assert.match(buildStandaloneSvg(report, { multiSize: false, showSeamAllowance: true }), /viewBox=/);
});

test('arcs and Bézier splits preserve geometry and arc-length stations', () => {
  const quarter = { start: pt(40, 0), edge: { kind: 'arc' as const, id: 'curve', center: pt(0, 0), radians: Math.PI / 2, to: pt(0, 40) } };
  const mid = walkCurve([quarter], 10 * Math.PI);
  assert.ok(Math.abs(mid.x - 20 * Math.SQRT2) < 1e-8);
  assert.ok(Math.abs(mid.y - 20 * Math.SQRT2) < 1e-8);
  assert.ok(Math.abs(curveLength(trimCurve(quarter, .25, .75)) - 10 * Math.PI) < 1e-8);
  const cubic = { start: pt(0, 0), edge: { id: 'curve', kind: 'cubic' as const, control1: pt(0, 60), control2: pt(60, 60), to: pt(60, 0) } };
  const split = splitCurve(cubic, .31);
  assert.ok(Math.abs(curveLength(cubic) - 120) < .01);
  assert.ok(Math.abs(split.reduce((total, curve) => total + curveLength(curve), 0) - 120) < .02);
  assert.deepEqual(split[0].edge.to, split[1].start);
});

test('dependency errors and disconnected parts fail without substituting printable geometry', () => {
  const cyclic = base();
  cyclic.parameters[0] = { ...cyclic.parameters[0], locked: false, value: { ref: 'panelWidth' } };
  assert.throws(() => lowerCadProgram(cyclic), /dependency cycle/);
  const invalid = base();
  invalid.pieces[0].outline.edges.at(-1)!.to = pt(10, 1);
  assert.throws(() => draft(invalid), /outline is open/i);
  const detached = base();
  detached.features.push({ id: 'lining', op: 'layer', source: 'panel', output: cut('liningCut'), role: 'lining' });
  detached.assemblies[0].members.push(instance('liningCut'));
  const report = draft(detached);
  assert.ok(exportBlockers(report).some(reason => /finished configuration/.test(reason)));
});

test('named layer seams and a size-aware gap keep constructed pieces and print evidence aligned', () => {
  const program = base();
  program.materials.push({ id: 'lining', label: 'Lining', group: 'Lining' });
  program.features.push({ op: 'layer', id: 'makeReverse', source: 'panel', output: { ...cut('reverse'), material: 'lining' }, role: 'lining' });
  program.assemblies[0].construction = 'padded';
  program.assemblies[0].members.push({ ...instance('reverse'), layer: -1 });
  program.finishes = [];
  program.joints = boundary.map(id => ({ id: 'join-' + id, kind: 'seam', orientation: 'same',
    a: edge('panel', id), b: edge('reverse', id), ...(id === 'top' && { openingMm: 28 }),
  }));
  program.evidence = [{ id: 'layers', label: 'Lining in assembly', handles: ['reverse', 'join-left'] }];
  const report = draft(program, 'Plush');
  assert.deepEqual(exportBlockers(report), []);
  assert.equal(report.constructionGraph?.sizes[0].openings[0].minimumMm, 28);
  assert.ok(report.techPack.assemblySteps.some(step => /Insert filling/.test(step.instruction)));
  const revised = structuredClone(program);
  revised.revision = { id: 'r2', parent: 'r1' };
  revised.parameters[1].value = { ref: 'requestedWidth', scale: .5, offset: 60 };
  for (const e of revised.pieces[0].outline.edges) if (e.to.y === 80) e.to.y = 100;
  assert.notEqual(draft(revised).pieces[0].pathD, report.pieces[0].pathD);
  assert.equal(revised.parameters[0].value, 120);
  program.joints[0].openingMm = 16;
  assert.ok(exportBlockers(draft(program, 'Plush')).some(reason => /turning or filling access/.test(reason)));
});

test('a dart takes up the measured width and a hem changes the cut allowance', () => {
  const program = base();
  program.features.push(
    { op: 'dart', id: 'shape', edge: edge('panel', 'top'), depthMm: 30, intakeMm: 16, position: .5 },
    { op: 'fold', id: 'turnedEdge', kind: 'hem', edge: edge('panel', 'bottom'), depthMm: 9 },
  );
  program.finishes = program.finishes.filter(finish => finish.edge.edge !== 'bottom');
  program.measures[0].targetMm = 104;
  program.measures[0].takeUp = ['shape'];
  const report = draft(program);
  assert.deepEqual(exportBlockers(report), []);
  assert.ok(report.pieces[0].constructionMarks?.some(mark => mark.label === 'shapeDart' && mark.points.length === 3));
  assert.equal(Math.max(...report.pieces[0].seamAllowanceVerticesMm!.map(point => point.y)), 98);
  assert.deepEqual(report.constructionGraph!.sizes[0].measures[0].takeUpMm, 16);
});

test('registry drafts measured torso, walked sleeve cap, transformed arcs, a material strip and declared hardware', () => {
  const program = base();
  program.features = [
    { op: 'sleeve', id: 'armBlock', front: edge('front', 'armhole'), back: edge('back', 'armholeRight'), output: cut('arm'),
      bicepMm: 395, wristMm: 210, lengthMm: 600 },
    { op: 'bodice', id: 'fitBlock', front: cut('front'), back: cut('back'), chestMm: 1000, easeMm: 100, shoulderMm: 450,
      lengthMm: 620, armholeDepthMm: 255, neckWidthMm: 78, frontNeckDropMm: 65, backNeckDropMm: 18 },
    { op: 'transform', id: 'turn', source: 'panel', output: cut('turned'), angleDegrees: 90, reflect: true },
    { op: 'strip', id: 'bind', edge: edge('panel', 'top'), style: 'binding', output: cut('bindingCut'), widthMm: 25 },
    { op: 'placement', id: 'register', piece: 'panel', mark: 'patchFoot', purpose: 'overlay', points: [pt(12, 40), pt(65, 40)] },
    { op: 'fastener', id: 'buttons', kind: 'button', a: edge('panel', 'top'), b: edge('turned', 'top'), count: 3, insetMm: 15, sizeMm: 16 },
  ];
  program.assemblies[0].members.push(...['front','back','arm','turned','bindingCut'].map(piece => instance(piece)));
  const { state } = lowerCadProgram(program);
  assert.ok(Math.abs(state.edge(edge('arm', 'capFront')).length - state.edge(edge('front', 'armhole')).length) < .02);
  assert.ok(Math.abs(state.edge(edge('arm', 'capBack')).length - state.edge(edge('back', 'armholeRight')).length) < .02);
  assert.equal(state.edge(edge('front', 'chestLine')).length, 275);
  assert.equal(state.edge(edge('bindingCut', 'attach')).length, 120);
  assert.equal(state.edge(edge('panel', 'patchFoot')).length, 53);
  assert.equal(state.reports.get('buttons')?.hardware?.quantity, 3);
  assert.equal(state.reports.get('buttons')?.marks?.length, 6);
});

test('separately drafted loft cross-sections flatten with paired station rails', () => {
  const program = base();
  const outputs = Array.from({length: 8}, (_, i) => cut('gore' + i));
  program.assemblies[0].members.push(...outputs.map(out => instance(out.id)));
  program.features.push({ op: 'loft', id: 'volume', outputs, stations: [
    { height: 0, width: 84, depth: 45 }, { height: 58, width: 135, depth: 93, offsetX: 10 },
    { height: 140, width: 70, depth: 43, offsetX: 30 },
  ] });
  const { state } = lowerCadProgram(cadProgramSchema.parse(program));
  assert.ok(Math.abs(state.edge(edge('gore0', 'right')).length - state.edge(edge('gore1', 'left')).length) < .001);
  assert.notEqual(state.edge(edge('gore0', 'top')).length, state.edge(edge('gore0', 'bottom')).length);
});

test('a patch pocket adds physical placement seams and access while preserving the full host boundary', () => {
  const program = base();
  program.pieces.push(rectangle('patch', 48, 36));
  program.assemblies.push({ id:'pocketGroup', label:'Patch pocket', purpose:'subassembly', members:[instance('patch')] });
  program.assemblies[0].members.push({ kind:'assembly', assembly:'pocketGroup' });
  program.features.push({ op:'patch-pocket', id:'attachPocket', source:'patch', host:'panel',
    openingEdge:'top', location:pt(22,18), hostCopy:0, pocketCopy:0, lipMm:12 });
  program.evidence = [{ id:'functionalPocket', label:'Open pocket', handles:['attachPocket','attachPocket-rail2'] }];
  const report = draft(program);
  assert.deepEqual(exportBlockers(report), []);
  const graph = report.constructionGraph!.sizes[0];
  assert.equal(graph.joins.length,3);
  assert.ok(graph.joins.every(join=>join.b.kind==='line' && join.b.piece==='panel' && join.connection==='overlay'));
  assert.equal(graph.openings[0].minimumMm,48);
  assert.equal(report.pieces[0].constructionMarks!.filter(mark=>mark.label.startsWith('attachPocketSeat')).length,3);
  assert.equal(Math.min(...report.pieces[1].seamAllowanceVerticesMm!.map(p=>p.y)), -12);
});

test('a conic section and a perimeter band expose walked rails and physical sidewall geometry', () => {
  const program = base();
  program.features.push(
    { op:'tube', id:'makeTube', output:cut('tubeCut'), largeDiameterMm:145, smallDiameterMm:100, axialLengthMm:110 },
    { op:'perimeter-band', id:'makeWall', source:'panel', output:cut('wall'), widthMm:38 },
  );
  program.assemblies[0].members.push(instance('tubeCut'),instance('wall'));
  const { state } = lowerCadProgram(program);
  assert.ok(Math.abs(state.edge(edge('tubeCut','largeRim')).length - 145*Math.PI) < .001);
  assert.ok(Math.abs(state.edge(edge('tubeCut','smallRim')).length - 100*Math.PI) < .001);
  assert.equal(state.edge(edge('wall','seamStart')).length,38);
  assert.equal(state.edge(edge('wall','near1')).length,120);
  assert.equal(state.edge(edge('wall','far2')).length,80);
});

test('a shaped skirt quarter provides independent hip and true dart take-up landmarks', () => {
  const program = base();
  program.features.push({ op:'skirt-panel', id:'makeQuarter', output:cut('quarter'),
    finishedWaistMm:192, finishedHipMm:250, hemMm:289, lengthMm:560,
    hipDropMm:170, dartIntakeMm:24, dartDepthMm:90, openingMm:180 });
  program.assemblies[0].members.push(instance('quarter'));
  const { state } = lowerCadProgram(program);
  assert.equal(state.edge(edge('quarter','waist')).length,216);
  assert.equal(state.edge(edge('quarter','hipLine')).length,250);
  assert.equal(state.reports.get('makeQuarter')?.takeUpMm,24);
});

test('mitered hems assign corner marks, two turns and verified material width to each physical cut', () => {
  const program=base();
  program.pieces[0].quantity=2;
  program.assemblies.push({id:'another', label:'Second sample', purpose:'finished', members:[instance('panel',1)]});
  program.finishes=[];
  program.features=[{op:'miter-hem',id:'miter',piece:'panel',depthMm:9}];
  program.materials[0].widthMm=720;
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].finishes.length,8);
  assert.equal(result.pieces[0].constructionMarks!.filter(mark=>mark.label.startsWith('miterCorner')).length,8);
  assert.equal(Math.max(...result.pieces[0].seamAllowanceVerticesMm!.map(p=>p.y)),98);
  assert.match(result.techPack.materials[0].quantity,/720 mm wide/);
});

test('a saved CAD graph cannot replace the authored cut, seam or material data', () => {
  const program=base();
  program.pieces.push(rectangle('facing',120,80));
  program.assemblies[0].members.push(instance('facing'));
  program.joints.push({id:'pair',kind:'seam',a:edge('panel','right'),b:edge('facing','left'),orientation:'opposite'});
  program.finishes=program.finishes.filter(f=>f.edge.edge!=='right');
  program.features.push({op:'finish-edges',id:'facingFinishes',piece:'facing',edges:['top','right','bottom'],treatment:'finish'});
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const saved=structuredClone(result);
  saved.constructionGraph!.sizes[0].joins[0].orientation='same';
  assert.ok(exportBlockers(saved).some(reason=>reason.includes('Registered joins match the saved CAD program')));
  saved.pieces[0].stockWidthMm=300;
  assert.ok(exportBlockers(saved).some(reason=>reason.includes('Material and fold register')));
});

test('batch join operations resolve named physical copies and keep the compiled shape connected', () => {
  const program=base();
  program.pieces.push(rectangle('back',120,80));
  program.assemblies[0].members.push(instance('back'));
  program.finishes=[];
  program.features=[{op:'join-edges',id:'closeLayer',a:'panel',b:'back',aCopy:0,bCopy:0,kind:'seam',orientation:'same',
    pairs:boundary.map(id=>({a:id,b:id})),opening:{edge:'top',mm:32}}];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].openings[0].minimumMm,32);
  assert.equal(result.constructionGraph!.sizes[0].joins.length,6);
});

test('cut dimensions are measured on the offset contour separately from finished landmarks', () => {
  const program=base();
  program.pieces=[rectangle('panel',457.2,457.2)];
  program.parameters[0].value=457.2;
  program.finishes=[];
  program.features=[{op:'miter-hem',id:'turn',piece:'panel',depthMm:25.4}];
  program.measures.push({id:'cutWidth', label:'Cut width', targetMm:558.8, toleranceMm:.1, scope:'cut',
    provenance:'supplied', terms:[], cut:{piece:'panel',axis:'width'}});
  program.evidence=[{id:'cutMeasure',label:'Cut size on exported line',handles:['cutWidth']}];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].measures[1].targetMm,558.8);
  program.measures[1].targetMm=457.2;
  assert.ok(exportBlockers(draft(program)).some(reason=>/Cut width|missing physical evidence/.test(reason)));
});

test('a missing or duplicated finish identifies the physical rail and extent in the validation response', () => {
  const missing=base();
  missing.finishes=missing.finishes.filter(value=>value.edge.edge!=='right');
  assert.ok(exportBlockers(draft(missing)).some(reason=>/copy 1 has an unassigned rail on right for 80 mm/.test(reason)));
  const duplicate=base();
  duplicate.finishes.push({id:'anotherFinish',edge:edge('panel','right'),kind:'finish'});
  assert.ok(exportBlockers(draft(duplicate)).some(reason=>/copy 1 assigns the same rail twice on right for 80 mm/.test(reason)));
});
