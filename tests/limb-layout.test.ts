import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {buildCloudSpec, reconcileAppendageDirections} from '../src/ai/compile';
import {proposalSchema, type Proposal} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

const load=()=>proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-octopus-crossing.json','utf8')));
const spec=(proposal:Proposal)=>buildCloudSpec({version:1,proposal,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}},'mm','prompt');

test('a real rejected eight-arm proposal packs with one mirrored cutting pair and keeps its full curl and body',()=>{
  const plan=load(),before=structuredClone(plan);
  assert.throws(()=>spec(plan),/crosses .* in the proposed layout/);
  const summary=reconcileAppendageDirections(plan,{appendageCount:8,eyeCount:2,contrastUnderside:true},'mm','A 12-inch plush octopus with curled tips.');
  assert.match(summary!,/Mirrored.*Arm left front/);
  if (plan.shape.kind!=='surface'||before.shape.kind!=='surface')throw Error('Expected plush');
  const initial=before.shape.limbs;
  const edited=plan.shape.limbs.filter((arm,i)=>arm.curl!==initial[i].curl);
  assert.equal(edited.length,1);
  // All portions of the original model proposal are exact except for that one sign.
  const reflected=structuredClone(plan);
  if(reflected.shape.kind!=='surface')throw Error();
  const arm=reflected.shape.limbs.find(l=>l.sector===edited[0].sector)!;
  arm.curl=-arm.curl;
  assert.deepEqual(reflected,before);
  const draft=draftLocalPattern(spec(plan));
  assert.deepEqual(exportBlockers(draft),[]);
  assert.equal(draft.pieces.length,26);
  assert.equal(reconcileAppendageDirections(plan,{},'mm','A 12-inch plush octopus.'),undefined);
});

test('a conflicting explicit winding choice is referred back without changing any cuts',()=>{
  const plan=load(),before=structuredClone(plan);
  for(const request of ['Make alternating curls.','Make the arms bend to the right.','Curl at -80 degrees.','Curl clockwise.']) {
    assert.equal(reconcileAppendageDirections(plan,{},'mm',request),undefined);
    assert.deepEqual(plan,before);
  }
});
