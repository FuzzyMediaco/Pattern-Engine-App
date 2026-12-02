import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildCloudSpec, checkBrief, geometrySignature } from '../src/ai/compile';
import { readLocks } from '../src/ai/client';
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
  assert.deepEqual(readLocks('Make the arms longer',make(surface,304.8)),{height:304.8});
  assert.deepEqual(readLocks('Height to 10"',make(surface,304.8)),{height:254});
  assert.throws(()=>make(surface,300),/changed the confirmed height/);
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
