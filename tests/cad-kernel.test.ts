import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { exportBlockers } from '../src/utils/exportReadiness';
import { cadKernelAssembly, kernelAssemblyEvidence } from '../src/utils/cadKernelAssembly';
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
  program.features=[{op:'miter-hem',id:'miter',piece:'panel',depthMm:9,printTurns:true}];
  program.materials[0].widthMm=720;
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].finishes.length,8);
  assert.equal(result.pieces[0].constructionMarks!.filter(mark=>mark.label.startsWith('miterCorner')).length,8);
  assert.equal(Math.max(...result.pieces[0].seamAllowanceVerticesMm!.map(p=>p.y)),98);
  assert.match(result.techPack.materials[0].quantity,/720 mm wide/);
  const svg=buildStandaloneSvg(result,{multiSize:false,showSeamAllowance:true});
  assert.equal((svg.match(/<title>First turn · 9 mm<\/title>/g)??[]).length,4);
  assert.equal(result.pieces[0].constructionMarks!.filter(mark=>mark.label==='First turn · 9 mm').length,8);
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
  program.features=[{op:'miter-hem',id:'turn',piece:'panel',depthMm:25.4,printTurns:true,stitch:'blind'}];
  program.measures.push({id:'cutWidth', label:'Cut width', targetMm:558.8, toleranceMm:.1, scope:'cut',
    provenance:'supplied', terms:[], cut:{piece:'panel',axis:'width'}});
  program.evidence=[{id:'cutMeasure',label:'Cut size on exported line',handles:['cutWidth']}];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].measures[1].targetMm,558.8);
  const turns=result.pieces[0].constructionMarks!.filter(mark=>mark.kind==='hem-fold');
  assert.equal(turns.length,8);
  assert.ok(turns[0].points.every(point=>Math.abs(point.y+25.4)<1e-7));
  assert.ok(turns[1].points.every(point=>Math.abs(point.y)<1e-7));
  assert.ok(result.techPack.assemblySteps.some(step=>step.instruction.includes('machine blind hem')));
  assert.match(cadRegistry['miter-hem'].inspect(lowerCadProgram(program).state,'turn')!.details!,/machine blind hem/);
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

test('a swept curved profile closes exact shell rails with a measured partial zipper and assigns every connected copy', () => {
  const program=base();
  program.pieces=[];
  program.finishes=[];
  program.measures=[{...program.measures[0],terms:[],outline:{piece:'panel',axis:'width'}}];
  program.assemblies[0]={...program.assemblies[0],construction:'shell',includeAttached:true};
  program.features=[
    {op:'profile',id:'makeProfile',output:cut('panel'),shape:'rectangle',widthMm:{ref:'requestedWidth'},heightMm:80,cornerMm:16},
    {op:'layer',id:'cloneProfile',source:'panel',role:'lining',output:cut('back')},
    {op:'perimeter-band',id:'sewWall',source:'panel',output:cut('wall'),widthMm:50,
      sew:{sourceCopy:0,bandCopy:0,far:{piece:'back',copy:0},
        rimZipper:{side:'near',edge:'top',style:'closed-end',teethMm:60,center:.5}}},
  ];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const graph=result.constructionGraph!.sizes[0];
  assert.deepEqual(graph.finishedItems,[[{piece:'panel',copy:0},{piece:'wall',copy:0},{piece:'back',copy:0}]]);
  assert.equal(graph.joins.length,19);
  const zipper=graph.openings.find(o=>o.label==='sewWall-near1 zipper')!;
  assert.equal(zipper.minimumMm,60);
  assert.equal(graph.joins.filter(joint=>joint.step==='Join sewWall-near1').length,3);
  assert.match(buildStandaloneSvg(result,{multiSize:false,showSeamAllowance:true}),/sewWall-near1/);
  const status=kernelAssemblyEvidence(result);
  assert.equal(status.status,'seam-constrained');
  const wall=cadKernelAssembly(result,result.pieces.find(piece=>piece.pieceKey==='wall')!,1)!;
  wall.geometry.computeBoundingBox();
  const bounds=wall.geometry.boundingBox!;
  assert.ok(Math.abs(bounds.max.z-bounds.min.z-50)<.2);
  assert.ok(Math.abs(bounds.max.x-bounds.min.x-120)<.2);
  program.pieces.push(rectangle('loose',30,30));
  assert.throws(()=>lowerCadProgram(program),/Unassigned: loose@0/);
});

test('each repeat collects its own attached patch without consuming the host perimeter', () => {
  const program=base();
  program.pieces[0].quantity=2;
  const tag=rectangle('tag',25.4,25.4);
  tag.quantity=2;
  program.pieces.push(tag);
  program.assemblies=[{id:'set',label:'Repeated piece',purpose:'finished',includeAttached:true,separateCopies:true,
    members:[{kind:'piece',piece:'panel',copy:'all'}]}];
  program.finishes=[];
  program.features=[
    {op:'miter-hem',id:'turnRims',piece:'panel',depthMm:6},
    {op:'apply-layer',id:'mountTags',source:'tag',host:'panel',copies:'all',location:pt(8,10)},
  ];
  program.evidence=[{id:'quantity',label:'Two finished items with one tag each',handles:['set','mountTags']}];
  const pattern=draft(program);
  assert.deepEqual(exportBlockers(pattern),[]);
  const graph=pattern.constructionGraph!.sizes[0];
  assert.deepEqual(graph.finishedItems,[[instance('panel',0),instance('tag',0)],[instance('panel',1),instance('tag',1)]].map(item=>
    item.map(({piece,copy})=>({piece,copy}))));
  assert.equal(graph.guideMarks!.filter(mark=>mark.ref.piece==='panel').length,16);
  assert.equal(graph.finishes.length,8);
  assert.equal(kernelAssemblyEvidence(pattern).status,'seam-constrained');
  program.joints.push({id:'crossRepeat',kind:'seam',a:edge('panel','right',0),b:edge('panel','left',1),orientation:'opposite'});
  assert.throws(()=>lowerCadProgram(program),/attachment crosses two finished items/);
});

test('a faced zipper pocket supplies a measured slit, two pocket walls and an accessible sewing order', () => {
  const program=base();
  program.pieces=[rectangle('panel',200,160)];
  program.parameters[0].value=200;
  program.assemblies[0].includeAttached=true;
  program.features=[{
    op:'zip-window',id:'mouth',host:{piece:'panel',copy:0},facing:cut('face'),
    center:pt(100,42),teethMm:100,windowHeightMm:10,marginMm:12,
    pocket:{back:cut('bag'),depthMm:60},
  }];
  program.evidence=[{id:'closedPocket',label:'100 mm zipper access into a 60 mm deep pocket',handles:['mouth','face','bag','mouth-bag-bottom']}];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const graph=result.constructionGraph!.sizes[0];
  assert.equal(graph.openings[0].minimumMm,100);
  assert.equal(graph.joins.length,8);
  assert.equal(kernelAssemblyEvidence(result).status,'seam-constrained');
  assert.equal(result.pieces.find(piece=>piece.pieceKey==='bag')?.heightMm,82);
  assert.equal(graph.guideMarks?.filter(mark=>mark.kind==='slit').length,6);
  assert.ok(result.techPack.notions?.some(notion=>notion.item==='Closed-end zipper' && notion.spec?.startsWith('100 mm')));
  const steps=result.techPack.assemblySteps;
  assert.ok(steps.findIndex(step=>step.instruction.includes('slash the marked opening'))<steps.findIndex(step=>step.title==='Join mouth-bag-top'));
  assert.match(buildStandaloneSvg(result,{multiSize:false,showSeamAllowance:true}),/Cut after stitching/);
  const saved=structuredClone(result);
  saved.constructionGraph!.sizes[0].guideMarks=saved.constructionGraph!.sizes[0].guideMarks?.filter(mark=>mark.kind!=='slit');
  assert.ok(exportBlockers(saved).length);
  const window=program.features[0];
  assert.equal(window.op,'zip-window');
  window.center=pt(100,140);
  assert.throws(()=>lowerCadProgram(program),/full facing fits inside the host stitch outline/);
});

test('one overlay cut can repeat at independently measured positions and rotations', () => {
  const program=base();
  program.pieces.push({...rectangle('accent',30,16),quantity:3});
  program.assemblies[0].includeAttached=true;
  program.features=[{op:'place-layers',id:'details',source:'accent',host:'panel',placements:[
    {sourceCopy:0,hostCopy:0,location:pt(10,12)},
    {sourceCopy:1,hostCopy:0,location:pt(90,18),rotation:90},
    {sourceCopy:2,hostCopy:0,location:pt(53,62),rotation:180},
  ]}];
  const {state}=lowerCadProgram(program);
  const rotated=state.edge(edge('panel','details-pose2Seat1'));
  assert.equal(rotated.length,30);
  assert.deepEqual(rotated.at(0),pt(90,18));
  assert.deepEqual(rotated.at(1),pt(90,48));
  const pattern=draft(program);
  assert.deepEqual(exportBlockers(pattern),[]);
  assert.equal(pattern.constructionGraph!.sizes[0].joins.length,12);
  assert.equal(kernelAssemblyEvidence(pattern).status,'seam-constrained');
  const placements=program.features[0];
  assert.equal(placements.op,'place-layers');
  placements.placements[2].sourceCopy=1;
  assert.throws(()=>lowerCadProgram(program),/attach each physical overlay copy/i);
});

test('a perimeter band can delegate its open rim to a measured drawcord casing', () => {
  const program=base();
  program.finishes=[];
  program.assemblies[0].includeAttached=true;
  program.features=[
    {op:'perimeter-band',id:'wall',source:'panel',output:cut('strip'),widthMm:42,sew:{sourceCopy:0,bandCopy:0,farFinish:'by-operation'}},
    {op:'channel',id:'cord',edge:edge('strip','farRim'),depthMm:16,insert:'drawcord',insertWidthMm:4,insertLengthMm:460},
  ];
  const {state}=lowerCadProgram(program);
  assert.equal(state.edge(edge('strip','farRim')).length,400);
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const guide=result.constructionGraph!.sizes[0].guideMarks!;
  assert.equal(guide.filter(mark=>mark.kind==='slit').length,2);
  assert.ok(result.techPack.notions?.some(notion=>notion.item==='drawcord' && notion.spec==='4 mm × 460 mm'));
  const steps=result.techPack.assemblySteps.map(step=>step.title);
  assert.ok(steps.indexOf('Join wall-close')<steps.indexOf('Prepare cord'));
  const channel=program.features[1];
  assert.equal(channel.op,'channel');
  channel.insertLengthMm=410;
  assert.throws(()=>lowerCadProgram(program),/must fit the walked channel/);
  channel.insert='elastic';
  channel.insertLengthMm=310;
  channel.elasticStretch=.2;
  assert.throws(()=>lowerCadProgram(program),/elastic’s measured stretch/);
  channel.elasticStretch=.45;
  const elastic=draft(program);
  assert.deepEqual(exportBlockers(elastic),[]);
  assert.ok(elastic.techPack.assemblySteps.some(step=>step.instruction.includes('Overlap the elastic ends by 12 mm')));
  program.features.pop();
  assert.ok(exportBlockers(draft(program)).some(reason=>/unassigned rail/.test(reason)));
});

test('knife pleat uptake walks a real receiving rail and baste instructions come first', () => {
  const program=base();
  program.pieces.push(rectangle('gathered',160,90));
  program.assemblies[0].includeAttached=true;
  program.finishes=program.finishes.filter(finish=>finish.edge.edge!=='top');
  program.features=[
    {op:'finish-edges',id:'finishExtras',piece:'gathered',edges:['top','right','left'],treatment:'finish'},
    {op:'pleated-join',id:'pleats',source:edge('gathered','bottom'),target:edge('panel','top'),
      count:2,depthMm:10,bastingDepthMm:25,orientation:'opposite'},
  ];
  program.measures.push({id:'folded',label:'Pleated rail',scope:'component',provenance:'supplied',targetMm:120,toleranceMm:.1,
    terms:[{edge:edge('gathered','bottom')}],takeUp:['pleats']});
  const {state}=lowerCadProgram(program);
  assert.equal(cadRegistry['pleated-join'].inspect(state,'pleats')?.takeUpMm,40);
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const graph=result.constructionGraph!.sizes[0];
  assert.equal(graph.joins.length,5);
  assert.equal(graph.measures.at(-1)?.takeUpMm,40);
  assert.ok(result.techPack.assemblySteps.findIndex(step=>step.title==='Join pleats-intake1')<
    result.techPack.assemblySteps.findIndex(step=>step.title==='Join pleats-stitch0'));
  const pleats=program.features[1];
  assert.equal(pleats.op,'pleated-join');
  pleats.depthMm=8;
  assert.throws(()=>lowerCadProgram(program),/must walk the receiving rail/);
});

test('a capped, asymmetric loft compiles and closes the actual developed gore meshes', () => {
  const program=base();
  program.pieces=[];
  program.finishes=[];
  program.measures=[{id:'lowerSpan',label:'Lower cap stitch width',targetMm:130,toleranceMm:.1,scope:'finished',
    provenance:'supplied',terms:[],outline:{piece:'baseCap',axis:'width'}}];
  program.assemblies[0]={...program.assemblies[0],label:'Tapered volume',construction:'padded',
    members:[instance('gore0')],includeAttached:true};
  program.features=[{
    op:'loft',id:'volume',outputs:Array.from({length:8},(_,i)=>cut('gore'+i)),
    stations:[{height:0,width:130,depth:84},{height:80,width:145,depth:88,offsetZ:12},{height:155,width:72,depth:54,offsetX:11,offsetZ:21}],
    sew:{lower:cut('baseCap'),upper:cut('endCap'),opening:{sector:0,lengthMm:40}},
  }];
  const result=draft(program);
  assert.deepEqual(exportBlockers(result),[]);
  const graph=result.constructionGraph!.sizes[0];
  assert.equal(graph.finishedItems?.[0].length,10);
  assert.equal(graph.joins.length,26);
  assert.equal(graph.openings[0].minimumMm,40);
  assert.equal(kernelAssemblyEvidence(result).status,'seam-constrained');
  const tip=cadKernelAssembly(result,result.pieces.find(piece=>piece.pieceKey==='endCap')!,1)!;
  tip.geometry.computeBoundingBox();
  assert.ok(Math.abs(tip.geometry.boundingBox!.max.y-155)<.2);
  const loft=program.features[0];
  assert.equal(loft.op,'loft');
  delete loft.sew!.opening;
  assert.ok(exportBlockers(draft(program)).some(reason=>/turning or filling access/.test(reason)));
});
