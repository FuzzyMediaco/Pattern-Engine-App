import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec,checkBrief,reconcilePlushSilhouette} from '../src/ai/compile';
import {explicitBriefChecks} from '../src/ai/briefConstraints';
import {proposalSchema} from '../src/ai/protocol';
import {appendageStation} from '../src/local/developable/appendage';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const read=()=>proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-upright-plush.json','utf8')));
const brief='A broad, round shell with thick squishy arms that curl upward toward the body.';
const checks=explicitBriefChecks(brief,{});
test('paid cutting proposal that passed sewing checks fails each of the independently measurable silhouette requirements',()=>{
  const plan=read();
  assert.throws(()=>checkBrief(plan,{broadRoundBody:true}),/narrows too early/);
  assert.throws(()=>checkBrief(plan,{thickLimbs:true}),/too narrow|circumference|tapers/);
  assert.throws(()=>checkBrief(plan,{inwardLimbTips:true}),/inward return/);
});

test('generic shell development retains independent limb reach and root location while changing forty-two actual sewn panels',()=>{
  const plan=read(),original=structuredClone(plan);
  plan.dimensions.height=304.8;
  assert.equal(reconcilePlushSilhouette(plan,checks,{height:304.8},brief).length,3);
  checkBrief(plan,checks);
  const make=(proposal:typeof plan)=>buildCloudSpec({version:1,proposal,locks:{height:proposal.dimensions.height},grounding:{observations:[],uncertainties:[]}},'mm','prompt');
  const newSpec=make(plan),oldSpec=make(original);
  const draft=draftLocalPattern(newSpec),old=draftLocalPattern(oldSpec);
  assert.deepEqual(exportBlockers(draft),[]);
  assert.equal(draft.pieces.length,42);
  assert.equal(old.pieces.filter(p=>draft.pieces.find(q=>q.pieceKey===p.pieceKey)?.pathD!==p.pathD).length,42);
  const shape=plan.shape,prior=original.shape;
  if(shape.kind!=='surface'||prior.kind!=='surface')throw Error();
  assert.deepEqual(shape.limbs.map(l=>[l.sector,l.center,l.reach]),prior.limbs.map(l=>[l.sector,l.center,l.reach]));
  const shell=newSpec.componentDesign!.lofts![0];
  const mid=shell.stations.find(s=>s.height===.5*304.8)!;
  assert.equal(mid.width,Math.max(...shell.stations.map(s=>s.width)));
  assert.ok(mid.width>350);
  for(const p of newSpec.componentDesign!.panels) {
    if(p.form.kind!=='swept-appendage')continue;
    const f=p.form;
    assert.ok(2*f.shoulderMm!/Math.PI>=75);
    assert.ok(2*f.tipWidth/Math.PI>=29);
    const xEnd=appendageStation(f,1).center.x;
    const xPeak=Math.max(...Array.from({length:1001},(_,i)=>appendageStation(f,i/1000).center.x));
    assert.ok((xPeak-xEnd)/f.reach>=.085);
  }
});
test('an oval or selected limb retains its own construction, and contradictory numeric sizes return a useful choice',()=>{
  const plan=read(),original=structuredClone(plan);
  const oval='An oval mantle with two thick rear legs and two slender front legs.';
  assert.deepEqual(reconcilePlushSilhouette(plan,explicitBriefChecks(oval,{}),{},oval),[]);
  assert.deepEqual(plan,original);
  plan.dimensions.width=200;
  assert.throws(()=>reconcilePlushSilhouette(plan,{broadRoundBody:true},{width:200},brief),/confirmed width.*oval/);
  assert.equal(plan.dimensions.width,200);
  const named='Use a 60 degree upward curl toward the body.';
  assert.throws(()=>reconcilePlushSilhouette(read(),{inwardLimbTips:true},{},named),/specified angle/);
});
test('a narrow estimated root ring can be sized from all its physical slots while protecting an explicitly fixed ring',()=>{
  const narrow=read();
  if(narrow.shape.kind!=='surface')throw Error();
  narrow.shape.stations[0][1]=.48;narrow.shape.stations[0][2]=.48;
  const fixed=structuredClone(narrow),unchanged=structuredClone(narrow);
  const changes=reconcilePlushSilhouette(narrow,checks,{height:305},brief);
  assert.ok(changes.some(text=>text.includes('attachment ring')));
  assert.ok(narrow.shape.stations[0][1]>.60 && narrow.shape.stations[0][1]<.8);
  assert.equal(narrow.dimensions.height,305);
  assert.throws(()=>reconcilePlushSilhouette(fixed,checks,{height:305},brief+' Keep the base unchanged.'),/too narrow/);
  assert.deepEqual(fixed,unchanged);
});
test('an explicit negative overrides a contrary morphology suggestion',()=>{
  assert.equal(explicitBriefChecks('No thick arms, please.',{thickLimbs:true}).thickLimbs,undefined);
  assert.equal(explicitBriefChecks('Do not curl them toward the body.',{inwardLimbTips:true}).inwardLimbTips,undefined);
  assert.equal(explicitBriefChecks('Avoid broad round shells.',{broadRoundBody:true}).broadRoundBody,undefined);
});

test('a padded short arm starts bending earlier when a tight tip-only curl would cross its inner stitch edge',()=>{
  const proposal=read();
  if(proposal.shape.kind!=='surface') throw Error('Expected a stuffed shell');
  Object.assign(proposal.shape.limbs[0],{reach:145,shoulderMm:120,curl:70,curlAtTip:true,curlPlane:'upright'});
  reconcilePlushSilhouette(proposal,checks,{height:305},brief);
  checkBrief(proposal,checks);
  if(proposal.shape.kind!=='surface') throw Error('Expected a stuffed shell');
  const arm=proposal.shape.limbs[0];
  assert.equal(arm.reach,145);
  assert.ok(arm.shoulderMm!>=120);
  assert.equal(arm.curlAtTip,false);
  const spec=buildCloudSpec({version:1,proposal,locks:{height:305},grounding:{observations:[],uncertainties:[]}},'mm','prompt');
  assert.deepEqual(exportBlockers(draftLocalPattern(spec)),[]);
});
