import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildCloudSpec, checkBrief, geometrySignature } from '../src/ai/compile';
import { readLocks } from '../src/ai/client';
import { sameDraftGeometry } from '../src/ai/draftComparison';
import { designRequestSchema, planResponseSchema, proposalSchema, type Proposal } from '../src/ai/protocol';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { exportBlockers } from '../src/utils/exportReadiness';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { composedAssembly } from '../src/utils/composedAssembly';
import { callModel, models, ShapeError } from '../worker/models';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

const surface = {
  version: 1, name: 'Reef creature', material: 'fleece', color: '#b67b4a',
  dimensions: {height:304.8,width:252,depth:252},
  shape: {
    kind: 'surface', sides: 8, gap: 90, contrast: true,
    stations: [[0,.88,.88,0,0],[.23,1,1,0,0],[.58,.97,.93,0,0],[.83,.62,.60,0,0],[1,.15,.15,0,0]],
    limbs: Array.from({length:8},(_,sector)=>({
      name:'Arm '+(sector+1), sector, center:.5, root:.85,
      reach:212+sector*3, tip:.3, curl:55+sector,
    })),
  },
} satisfies Proposal;
const enclosure = {
  version: 1, name: 'Irregular bay cushion', material: 'canvas', color: '#895d76',
  dimensions: {height:100,width:520,depth:340},
  shape: {kind:'enclosure',silhouette:'polygon',corner:0,contour:[[0,0],[1,0],[.94,.87],[.62,1],[.08,.9]],base:'filled',reinforce:true,gap:120},
} satisfies Proposal;
const make = (proposal: Proposal, height?: number) => buildCloudSpec({
  version: 1, proposal, locks: height === undefined ? {} : {height},
  grounding: {observations:[],uncertainties:[]},
},'in','prompt');

test('explicit units establish exact locks and feedback retains them', () => {
  assert.deepEqual(readLocks('Make a 12-inch-tall creature 26.5 cm wide, depth: 230 mm'), {height:304.8,width:265,depth:230});
  assert.deepEqual(readLocks('Make a 380 mm wide, 270 mm deep, 240 mm high cover, with a patch pocket 160 mm wide and 110 mm deep.'),{width:380,depth:270,height:240});
  assert.deepEqual(readLocks('Give the plush a 40 mm wide tail. Make the whole body 16 inches tall.'),{height:406.4});
  assert.deepEqual(readLocks('Make the arms 80 mm wide and keep it 12 inches tall overall.'),{height:304.8});
  assert.deepEqual(readLocks('Make a sprite 24 cm tall with a detachable cap. Body cream cotton, 12 cm tall. Use sew-on hook-and-loop tape 2 cm wide.'),{height:240});
  assert.deepEqual(readLocks('Make a 220 mm wide case. Add hook-and-loop tape 16 mm wide and 4 mm deep.'),{width:220});
  assert.deepEqual(readLocks('Make adult-size costume wings. Elastic shoulder loops are 1 in wide and 16 in long.'),{});
  assert.deepEqual(readLocks('Make a 240 mm wide abstract wall hanging. The suspension web is 25 mm wide.'),{width:240});
  assert.deepEqual(readLocks('Make a 7 in high shaped cap. Underside shows a fluted insert, 1 in wide pleats, and an open rim.'),{height:177.8});
  assert.deepEqual(readLocks('Make an abstract wall hanging. The hanging should measure 400 mm wide.'),{width:400});
  assert.deepEqual(readLocks('Make a cover about 14 inches wide and 9–12 inches tall.'),{});
  assert.deepEqual(readLocks('Make it 220 mm wide. Actually, use 250 mm wide overall.'),{width:250});
  assert.deepEqual(readLocks('Make the arms longer',make(surface,304.8)),{height:304.8});
  assert.deepEqual(readLocks('Height to 10"',make(surface,304.8)),{height:254});
  assert.throws(()=>make(surface,300),/changed the confirmed height/);
});

test('opposite exterior endpoints establish precise axes without locking component distances', () => {
  const brief = 'Make me a soft tan stuffed octopus, 12 inches from its flat base to the top of its broad, round head.';
  assert.deepEqual(readLocks(brief), {height:304.8});
  assert.deepEqual(readLocks('Specify 12 inches base-to-crown.'), {height:304.8});
  assert.deepEqual(readLocks('From its crown to its base is 12″. Left edge to right edge: 28 cm. Front to back 185 mm.'), {height:304.8,width:280,depth:185});
  assert.deepEqual(readLocks('Make the pocket 6 inches from left to right. Give each arm 4 inches from base to top.'), {});
  assert.deepEqual(readLocks('Measure 8 inches from bottom to top of the pocket.'), {});
  assert.deepEqual(readLocks('The tip is 4 inches from its base to the eye. Leave 30 mm from the base to the seam.'), {});
  assert.deepEqual(readLocks('About 10 inches from its base to the top.'), {});
  assert.deepEqual(readLocks('Between 8 and 12 inches from its base to its crown.'), {});
  assert.deepEqual(readLocks('Its body should measure 10–12 inches from its base to its crown.'), {});
  assert.deepEqual(readLocks('Make each strap 4 inches from left to right.',make(surface,304.8)), {height:304.8});
});

test('cross-section and arm data changes cutting geometry, seam measurements, SVG and assembled meshes', () => {
  const revised = structuredClone(surface);
  revised.shape.stations[1][1]=.97;
  revised.shape.stations[2][1]=1;
  revised.shape.stations[3][1]=.76;
  revised.shape.limbs.forEach((limb,i)=>{
    limb.reach += 28+i*4;
    limb.root+=.1;
    limb.curl*=1.65;
    limb.tip+=.05;
    limb.center=i%2 ? .51 : .49;
  });
  const variants = [surface,revised].map(proposal=>draftLocalPattern(make(proposal,304.8)));
  assert.equal(sameDraftGeometry(variants[0],variants[1]),false);
  const recolored=draftLocalPattern(make({...surface,name:'Reef in mauve',color:'#985871',
    shape:{...surface.shape,undersideColor:'#fff8ed'}},304.8));
  assert.equal(sameDraftGeometry(variants[0],recolored),true);
  for (const draft of variants) {
    assert.deepEqual(exportBlockers(draft),[]);
    assert.equal(draft.draftSpec?.componentDesign?.lofts?.[0].stations.at(-1)?.height,304.8);
    const graph = draft.constructionGraph!.sizes[0];
    assert.equal(graph.joins.filter(join=>join.registerEnds).length,16);
    assert.equal(graph.openings[0].minimumMm,90);
    assert.ok(draft.validation.maxDeltaMm < .1);
    assert.ok(draft.pieces.every(piece=>composedAssembly(draft,piece,1)));
    const reopened = readProjectJson(JSON.stringify(draft));
    assert.deepEqual(reopened.draftSpec?.cloudDesign,draft.draftSpec?.cloudDesign);
    assert.deepEqual(reopened.pieces.map(piece=>piece.pathD),draft.pieces.map(piece=>piece.pathD));
  }
  assert.notDeepEqual(variants[0].pieces.map(piece=>piece.pathD),variants[1].pieces.map(piece=>piece.pathD));
  assert.notDeepEqual(variants[0].validation.seamParityChecks,variants[1].validation.seamParityChecks);
  const options = { showSeamAllowance: true, multiSize: false };
  assert.notEqual(buildStandaloneSvg(variants[0],options),buildStandaloneSvg(variants[1],options));
  assert.notEqual(geometrySignature(make(surface).componentDesign),geometrySignature(make(revised).componentDesign));
  assert.equal(geometrySignature(make(surface).componentDesign),geometrySignature(make({...surface, name:'Renamed',color:'#123456'}).componentDesign));
});

test('irregular enclosure derives the sidewall, reflected bottom and backing from one custom perimeter', () => {
  const filled = draftLocalPattern(make(enclosure));
  assert.deepEqual(exportBlockers(filled),[]);
  assert.deepEqual(filled.pieces.map(piece=>piece.pieceKey),['face','wall','base','reinforcement']);
  assert.equal(filled.constructionGraph?.sizes[0].openings[0]?.minimumMm,120);
  assert.ok(filled.pieces.every(piece=>composedAssembly(filled,piece,1)));
  const open = draftLocalPattern(make({...enclosure,shape:{...enclosure.shape,base:'open',reinforce:false}}));
  assert.deepEqual(exportBlockers(open),[]);
  assert.equal(open.pieces.length,2);
  assert.ok(filled.techPack.assemblySteps.some(step=>step.instruction.includes('Baste')));
  assert.ok(!open.techPack.assemblySteps.some(step=>step.instruction.includes('Baste')));
});

test('duplicate or impossible attachments report the failing interface', () => {
  const failing = structuredClone(surface);
  failing.shape.limbs[1].sector = failing.shape.limbs[0].sector;
  assert.throws(()=>make(failing),/its own attachment sector/);
  failing.shape.limbs[1].sector=1;
  failing.shape.limbs[0].curl=130;
  failing.shape.limbs[1].curl=-130;
  assert.throws(()=>make(failing),/crosses/);
  failing.shape.limbs[0].center=.25;
  failing.shape.stations[0][1]=.50;
  assert.throws(()=>make(failing),/Arm 1 needs more stitching room/);
});

test('inference receipt still requires a valid local schema and reconciles metered token usage', async () => {
  let reserved = 0, actual = 0;
  const reserve = async (amount:number) => {reserved=amount;return async (used:number)=>{actual=used;};};
  const result = {kind:'plan',proposal:surface,changes:['Expanded reach'],grounding:{observations:[],uncertainties:[]}};
  assert.equal(proposalSchema.safeParse(surface).success,true);
  const fake = {run:async (id:string,input:unknown)=>{
    assert.equal(id,models.routine.id);
    assert.equal((input as {response_format:{type:string}}).response_format.type,'json_schema');
    assert.match(JSON.stringify(input),/prefixItems/);
    return {response:JSON.stringify(result),usage:{prompt_tokens:100,completion_tokens:200}};
  }};
  assert.deepEqual(await callModel(fake,models.routine,planResponseSchema,{system:'test',text:'test'},[],2100,reserve,()=>{}),result);
  assert.ok(reserved>actual && actual>0);
  await assert.rejects(callModel({run:async()=>({response:{...result,proposal:{...surface,shape:{kind:'SVG'}}}})},
    models.routine,planResponseSchema,{system:'test',text:'test'},[],2100,reserve,()=>{}),ShapeError);
  assert.equal(designRequestSchema.safeParse({stage:'plan',context:{request:'a',history:[],locks:{},units:'in'},
    photoConsent:true,photos:[{mimeType:'image/jpeg',base64:'https://outbound.invalid/image'}]}).success,false);
});

test('a printable design must still meet independently measured brief constraints', () => {
  assert.throws(()=>checkBrief(surface,{maxReachToHeight:.6}),/too long for the brief/);
  assert.throws(()=>checkBrief(surface,{appendageCount:7}),/needs 7 appendages/);
  assert.throws(()=>checkBrief(enclosure,{enclosureBase:'open'}),/open base/);
  assert.doesNotThrow(()=>checkBrief(surface,{appendageCount:8,maxReachToHeight:.8,minWidthToHeight:.8}));
});

test('roundness guard catches a tapered plan without blocking an explicit less-round revision', async () => {
  const { explicitBriefChecks } = await import('../src/ai/briefConstraints');
  const checks = explicitBriefChecks('Make a round octopus',{});
  assert.equal(checks.minWidthToHeight,.95);
  const tapered = structuredClone(surface);
  tapered.shape.stations[0][1]=1;
  tapered.shape.stations[1][1]=.8;
  tapered.shape.stations[2][1]=.7;
  assert.throws(()=>checkBrief(tapered,checks),/narrower|widest/);
  assert.deepEqual(explicitBriefChecks('Make the head less round',{}),{});
});

test('surface section normalization preserves relative spacing and refuses unordered heights', async () => {
  const { normalizeSectionHeights } = await import('../src/ai/compile');
  const p = structuredClone(surface);
  p.shape.stations = [[.1,.88,.88,0,0],[.3,1,1,0,0],[.5,.97,.93,0,0],[.7,.62,.6,0,0],[.9,.15,.15,0,0]];
  assert.equal(normalizeSectionHeights(p),true);
  assert.ok(Math.abs(p.shape.stations[1][0]-.25) < 1e-9);
  assert.equal(p.shape.stations.at(-1)?.[0],1);
  assert.doesNotThrow(()=>draftLocalPattern(make(p,304.8)));
  p.shape.stations[2][0]=p.shape.stations[1][0];
  p.shape.stations[4][0]=.9;
  assert.throws(()=>normalizeSectionHeights(p),/rise in order/);
});

test('ordered close stations are separated without losing the body envelope or cross-sections',async()=>{
  const {normalizeSectionHeights}=await import('../src/ai/compile');
  const p=structuredClone(surface);
  p.shape.stations[1][0]=.02;
  const old=p.shape.stations.map(section=>section.slice(1));
  assert.equal(normalizeSectionHeights(p),true);
  assert.equal(p.shape.stations[0][0],0);
  assert.equal(p.shape.stations.at(-1)?.[0],1);
  assert.deepEqual(p.shape.stations.map(section=>section.slice(1)),old);
  assert.ok(p.shape.stations[1][0]*p.dimensions.height>=15);
});

test('an explicit new object leaves the old design context while revision requests retain it',async()=>{
  const {startsNewDesign}=await import('../src/ai/client');
  assert.equal(startsNewDesign('Now make me a brown bomber jacket','Octopus plush'),true);
  assert.equal(startsNewDesign('Start a new project: an octopus with short arms','Octopus plush'),true);
  assert.equal(startsNewDesign('Make the arms curl more like this.','Octopus plush'),false);
  assert.equal(startsNewDesign('Make a smaller octopus','Octopus plush'),false);
});

test('attachment reconciliation reports the shape change and preserves locked envelope', async () => {
  const { reconcileAttachmentBanks } = await import('../src/ai/compile');
  const p = structuredClone(surface);
  p.shape.stations[0][1]=.26;
  p.shape.stations[0][2]=.26;
  const old = structuredClone(p.dimensions);
  assert.throws(()=>make(p),/needs more stitching room/);
  const explanation = reconcileAttachmentBanks(p,{},'in');
  assert.match(explanation ?? '',/Widened the bottom section/);
  assert.deepEqual(p.dimensions,old);
  assert.deepEqual(exportBlockers(draftLocalPattern(make(p,304.8))),[]);
});

test('a paired face must use visible, matching-height eyes on opposite sides of the body', () => {
  const design: Proposal = structuredClone(surface);
  if (design.shape.kind !== 'surface') throw Error('Expected a surface fixture.');
  design.shape.embroidery = [
    {name:'left eye',sector:1,triangle:4,size:.5},
    {name:'right eye',sector:2,triangle:4,size:.5},
  ];
  // Identical triangle indices on neighboring panels have asymmetric barycenters.
  assert.throws(()=>checkBrief(design,{pairedEyes:true}),/equal lateral offsets/);
  design.shape.embroidery[0].frontPosition={lateral:.36,height:.56};
  design.shape.embroidery[1].frontPosition={lateral:-.36,height:.56};
  assert.doesNotThrow(()=>checkBrief(design,{pairedEyes:true}));
  design.shape.embroidery.forEach(eye=>{delete eye.frontPosition;eye.triangle=0;});
  assert.throws(()=>checkBrief(design,{pairedEyes:true}),/one visible eye on each side/);
  design.shape.embroidery.forEach(eye=>eye.triangle=4);
  design.shape.embroidery[1].sector=1;
  assert.throws(()=>checkBrief(design,{pairedEyes:true}),/one visible eye on each side/);
});

test('eye repair places the requested pair on the face and reports the adjustment', async () => {
  const { reconcileEyePair } = await import('../src/ai/compile');
  const design: Proposal = structuredClone(surface);
  if (design.shape.kind !== 'surface') throw Error('Expected a surface fixture.');
  design.shape.embroidery = [
    {name:'eye 1',sector:3,triangle:4,size:.2},
    {name:'eye 2',sector:3,triangle:5,size:.2},
  ];
  assert.match(reconcileEyePair(design,{pairedEyes:true}) ?? '',/Moved the eye marks/);
  assert.doesNotThrow(()=>checkBrief(design,{pairedEyes:true}));
  assert.deepEqual(exportBlockers(draftLocalPattern(make(design,304.8))),[]);
});

test('a round stuffed body cannot have a full-width crown', () => {
  const design = structuredClone(surface);
  design.shape.stations.at(-1)![1] = 1;
  assert.throws(()=>checkBrief(design,{roundEnds:true}),/narrower base and crown/);
});

test('an explicit locked measurement is restored and described before drafting', async () => {
  const { restoreConfirmedDimensions } = await import('../src/ai/compile');
  const design = structuredClone(surface);
  design.dimensions.height = 300;
  const changes = restoreConfirmedDimensions(design,{height:304.8},'in');
  assert.equal(design.dimensions.height,304.8);
  assert.match(changes[0],/Restored your confirmed height/);
  assert.deepEqual(exportBlockers(draftLocalPattern(make(design,304.8))),[]);
});

test('arm revisions preserve the existing body and reject unexplained extreme growth', async () => {
  const {restoreUnrequestedBodyDimensions,checkRevisionPlausibility} = await import('../src/ai/compile');
  const before: Proposal = structuredClone(surface);
  const after: Proposal = structuredClone(before);
  if (before.shape.kind !== 'surface' || after.shape.kind !== 'surface') throw Error('Expected a surface.');
  after.dimensions.width *= 2.5;
  after.dimensions.depth *= 2.5;
  after.shape.limbs[0].reach *= 3;
  const changes=restoreUnrequestedBodyDimensions(after,before,'Make the arms longer and keep the round body.','in');
  assert.equal(after.dimensions.width,before.dimensions.width);
  assert.equal(after.dimensions.depth,before.dimensions.depth);
  assert.equal(changes.length,2);
  assert.throws(()=>checkRevisionPlausibility(after,before,'Make the arms longer.'),/more than twice/);
  assert.doesNotThrow(()=>checkRevisionPlausibility(after,before,'Make the arms 20 inches long.'));
  after.dimensions.width *= 1.2;
  assert.equal(restoreUnrequestedBodyDimensions(after,before,'Make the body rounder.','in').length,0);
});

test('explicit contrast and roundness repair preserve measurements the user confirmed', async () => {
  const { reconcileExplicitChoices } = await import('../src/ai/compile');
  const p: Proposal = structuredClone(surface);
  if (p.shape.kind !== 'surface') throw Error('Expected surface');
  p.shape.contrast = false;
  const changes = reconcileExplicitChoices(p,{contrastUnderside:true,minWidthToHeight:.95},{},'in');
  assert.equal(p.shape.contrast,true);
  assert.equal(p.dimensions.width,304.8*.95);
  assert.equal(changes.length,2);
  const locked = structuredClone(surface);
  reconcileExplicitChoices(locked,{minWidthToHeight:.95},{width:252},'in');
  assert.equal(locked.dimensions.width,252);
  assert.throws(()=>checkBrief(locked,{minWidthToHeight:.95}),/narrower/);
});

test('polygon simplification keeps the confirmed cover dimensions and reports the change', async () => {
  const { reconcilePolygonCorners } = await import('../src/ai/compile');
  const p = structuredClone(enclosure);
  p.shape.contour = [[0,0],[.2,0],[.5,.2],[.8,0],[1,0],[1,1],[.8,1],[.5,.8],[.2,1],[0,1]];
  const dims = structuredClone(p.dimensions);
  assert.match(reconcilePolygonCorners(p,{corners:5}) ?? '',/5 corners/);
  assert.equal(p.shape.contour.length,5);
  assert.deepEqual(p.dimensions,dims);
  assert.deepEqual(exportBlockers(draftLocalPattern(make(p))),[]);
});

test('unrequested arm proportions from a model are not imposed as requirements', async () => {
  const { explicitBriefChecks } = await import('../src/ai/briefConstraints');
  assert.deepEqual(explicitBriefChecks('A creature with four tapered roots',
    {appendageCount:4,maxReachToHeight:.6}),{appendageCount:4});
  assert.equal(explicitBriefChecks('Give it shorter arms',{maxReachToHeight:.6}).maxReachToHeight,undefined);
  assert.equal(explicitBriefChecks('Give it short arms',{maxReachToHeight:.6}).maxReachToHeight,.6);
  assert.deepEqual(explicitBriefChecks('Make its head less round',
    {minWidthToHeight:.9,widestSection:{min:.2,max:.8},roundEnds:true}),{});
});

test('revisions retain the previous limbs and face unless the user changes them', async () => {
  const { preservePreviousChecks } = await import('../src/ai/briefConstraints');
  const design: Proposal = structuredClone(surface);
  if (design.shape.kind !== 'surface') throw Error('Expected a surface fixture');
  design.shape.embroidery = [{name:'left eye',sector:1,triangle:4,size:.5},{name:'right eye',sector:2,triangle:4,size:.5}];
  const prior = {version:1 as const,proposal:design,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}};
  assert.deepEqual(preservePreviousChecks('Make the arms longer',prior,{}),
    {appendageCount:8,eyeCount:2,pairedEyes:true,contrastUnderside:true});
  assert.equal(preservePreviousChecks('Make six arms',prior,{}).appendageCount,undefined);
  assert.equal(preservePreviousChecks('Remove the eyes',prior,{}).eyeCount,undefined);
});

test('a short tapered appendage cuts real skins and retains a certified attachment',()=>{
  const tiny=structuredClone(surface);
  tiny.shape.limbs=[{name:'short tail',sector:0,center:.5,root:.12,reach:27,tip:.22,curl:5}];
  const pattern=draftLocalPattern(make(tiny));
  assert.deepEqual(exportBlockers(pattern),[]);
  assert.equal(pattern.pieces.filter(piece=>/short tail/i.test(piece.name)).length,2);
  const attached=pattern.draftSpec!.componentDesign!.joins.filter(join=>join.a.window?.part==='opening');
  assert.equal(attached.length,2);
  assert.ok(pattern.constructionGraph!.sizes[0].openings.length>0);
});
