import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec,checkBrief} from '../src/ai/compile';
import {sameDraftGeometry} from '../src/ai/draftComparison';
import {savedDesignSchema,type SavedDesign} from '../src/ai/protocol';
import {sewingEvidence} from '../src/ai/sewingEvidence';
import {draftLocalPattern} from '../src/local/construction';
import {appendageProjection,appendageStation,developAppendage,type Appendage} from '../src/local/developable/appendage';
import {exportBlockers} from '../src/utils/exportReadiness';
import {AppendageCutError,fitEstimatedBend,verifyPlanDraft} from '../worker/planDraft';
import {chooseReviewCorrection} from '../worker/reviewCorrection';
import {planRevision} from '../worker/revision';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
// Exact planning payloads from the two live visual review cases. The tests
// compare measured cuts without making live provider calls.
const fixtures=JSON.parse(readFileSync('tests/fixtures/reviewed-plush-silhouettes.json','utf8'));
function load(caseName:'turtle'|'octopus-reference'|'turtle-clearance') {
  return savedDesignSchema.parse({version:1,...fixtures[caseName],grounding:{observations:[],uncertainties:[]}});
}
function drafted(design:SavedDesign) {
  return draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
}

test('a straight lead plus an open curved run keeps seam length and rejects an unsewably tight bend',()=>{
  const form:Appendage={kind:'swept-appendage',reach:200,mouth:62,tipWidth:30,curlDegrees:150,straightLeadFraction:.3};
  const radius=140/(150*Math.PI/180);
  assert.deepEqual(appendageStation(form,.3).center,{x:60,y:0});
  assert.ok(Math.abs(appendageProjection(form).outward-(60+radius))<1e-9);
  assert.ok(Math.abs(appendageProjection(form).inward-radius/2)<1e-9);
  const length=Array.from({length:2001},(_,i)=>appendageStation(form,i/2000).center)
    .reduce((sum,p,i,points)=>i ? sum+Math.hypot(p.x-points[i-1].x,p.y-points[i-1].y) : 0,0);
  assert.ok(Math.abs(length-200)<.001);
  assert.doesNotThrow(()=>developAppendage(form));
  assert.throws(()=>developAppendage({...form,reach:130,shoulderMm:80,straightLeadFraction:.6}),/inner edge/);
});

test('print preflight catches the small curled tail that passed the seam-only check and finds a continuous cut',()=>{
  const old=load('turtle-clearance');
  if(old.proposal.shape.kind!=='surface')throw Error('Expected a stuffed shell');
  assert.throws(()=>verifyPlanDraft(old,'mm'),error=>{
    assert.ok(error instanceof AppendageCutError);
    assert.equal(error.sector,7);
    assert.match(error.message,/tail dorsal left.*cutting edge collapses/);
    assert.equal(fitEstimatedBend(old,'mm',{appendageCount:6},'Keep the tail at 38 degrees.',error),undefined);
    const fixed=fitEstimatedBend(old,'mm',{appendageCount:6},'Baby turtle stuffed animal.',error);
    assert.ok(fixed?.proposal.shape.kind==='surface' && old.proposal.shape.kind==='surface');
    const previousTail=old.proposal.shape.limbs.find(arm=>arm.sector===7)!;
    const correctedTail=fixed.proposal.shape.limbs.find(arm=>arm.sector===7)!;
    assert.ok(correctedTail.curl>0 && correctedTail.curl<previousTail.curl);
    assert.deepEqual(fixed.proposal.dimensions,old.proposal.dimensions);
    assert.deepEqual(fixed.proposal.shape.limbs.map(arm=>arm.sector===7?{...arm,curl:previousTail.curl}:arm),old.proposal.shape.limbs);
    assert.deepEqual(exportBlockers(drafted({...old,proposal:fixed.proposal})),[]);
    return true;
  });
});

test('a scoped octopus revision develops eight longer, fuller open curls at the locked height',async()=>{
  const original=load('octopus-reference');
  const context={request:'Make the arms longer and fuller and let them reach farther from the base before curling inward.',
    prior:original,units:'mm' as const,locks:original.locks,history:[]};
  const result=await planRevision(context,async()=>({decision:'edit',message:'I’ll open the curves and fill out the arms.',operations:[
    {field:'reach',operation:'multiply',index:-1,value:1.36},
    {field:'shoulderMm',operation:'set',index:-1,value:82},
    {field:'straightLeadFraction',operation:'set',index:-1,value:.3},
    {field:'curl',operation:'set',index:-1,value:150},
  ]}));
  assert.equal(result?.result.kind,'plan',JSON.stringify(result));
  if(result?.result.kind!=='plan')throw Error('Missing revised proposal');
  const next={...original,proposal:result.result.proposal};
  const before=drafted(original),after=drafted(next);
  assert.deepEqual(exportBlockers(after),[]);
  assert.equal(sameDraftGeometry(before,after),false);
  const beforeEvidence=sewingEvidence(before)!, afterEvidence=sewingEvidence(after)!;
  const a=beforeEvidence.stuffedShape!, b=afterEvidence.stuffedShape!;
  assert.deepEqual(b.rings,a.rings);
  assert.equal(b.rings.at(-1)!.aboveBaseMm,304.8);
  assert.equal(b.limbs.length,8);
  assert.deepEqual(b.limbs.map(arm=>arm.sector),[0,1,2,3,4,5,6,7]);
  for(const [i,arm] of b.limbs.entries()) {
    assert.ok(arm.outwardProjectionMm!>=1.65*a.limbs[i].outwardProjectionMm!);
    assert.ok(arm.shoulderRoundDiameterMm>=1.35*a.limbs[i].shoulderRoundDiameterMm);
    assert.ok(arm.inwardReturnMm!>=.085*arm.centerlineMm);
    assert.equal(arm.plane,'upright');
  }
  assert.deepEqual(afterEvidence.materialGroups,beforeEvidence.materialGroups);
  assert.deepEqual(afterEvidence.openings,beforeEvidence.openings);
});

test('an independently sewable dome and head correction survive a conflicting flipper edit',()=>{
  const old=load('turtle'), proposed=structuredClone(old.proposal);
  if(proposed.shape.kind!=='surface')throw Error('Expected a stuffed shell');
  // Retain the belly width where the head and four flippers actually attach.
  proposed.shape.stations=[[0,1,1,0,0],[.3,.97,.97,0,0],[.66,.78,.77,0,0],[1,.215,.224,0,0]];
  Object.assign(proposed.shape.limbs[0],{reach:29,shoulderMm:43,root:1,curl:13});
  proposed.shape.limbs[1].straightLeadFraction=.6;
  proposed.shape.limbs[1].curl=155;
  const revised=chooseReviewCorrection(old.proposal,proposed,[
    {findingIndex:0,field:'stations'},{findingIndex:0,field:'reach',sector:1},
    {findingIndex:0,field:'shoulderMm',sector:1},{findingIndex:0,field:'root',sector:1},
    {findingIndex:0,field:'curl',sector:1},{findingIndex:1,field:'curl',sector:0},
    {findingIndex:1,field:'straightLeadFraction',sector:0},
  ],['Round the shell and shorten and fill out the head.','Tighten the front flipper curl.'],old.locks,plan=>{
    checkBrief(plan,{appendageCount:6},old.locks);
    verifyPlanDraft({...old,proposal:plan},'mm');
  });
  assert.ok(revised?.shape.kind==='surface' && old.proposal.shape.kind==='surface');
  assert.deepEqual(revised.dimensions,old.proposal.dimensions);
  assert.deepEqual(revised.shape.limbs.slice(1),old.proposal.shape.limbs.slice(1));
  const before=drafted(old),after=drafted({...old,proposal:revised});
  assert.deepEqual(exportBlockers(after),[]);
  assert.equal(sameDraftGeometry(before,after),false);
  const a=sewingEvidence(before)!.stuffedShape!, b=sewingEvidence(after)!.stuffedShape!;
  const head=b.limbs.find(arm=>arm.sector===1)!;
  assert.equal(head.centerlineMm,29);
  assert.ok(head.shoulderRoundDiameterMm>25);
  assert.equal(b.rings[0].widthMm,a.rings[0].widthMm);
  assert.ok(b.rings.at(-1)!.widthMm<.75*a.rings.at(-1)!.widthMm);
});
