import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec} from '../src/ai/compile';
import {draftLocalPattern} from '../src/local/construction';
import {checkStepAnswer,stepContext} from '../src/ai/sewingStep';
import {designRequestSchema} from '../src/ai/protocol';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
test('sewing assistance sees the selected operation, its own physical plies and their registered stitch IDs',()=>{
  const row=JSON.parse(readFileSync('docs/qa/studio-repair/cloud-revision-plan.json','utf8')).records[0].response;
  const draft=draftLocalPattern(buildCloudSpec({version:1,locks:{height:304.8},proposal:row.proposal,grounding:row.grounding},'mm','prompt'));
  const joins=draft.constructionGraph!.sizes[0].joins;
  const seam=joins.find(j=>j.a.piece!==j.b.piece)!;
  const index=draft.techPack.assemblySteps.findIndex(step=>step.title===seam.step);
  const context=stepContext(draft,index);
  assert.ok(context.seams.some(j=>j.id===seam.id&&j.a.copy===seam.a.copy+1));
  assert.ok(context.pieces.some(p=>p.id===seam.a.piece));
  assert.equal(checkStepAnswer({answer:'Match the registered ends first.',seamIds:[seam.id],pieceIds:[seam.a.piece]},context).seamIds[0],seam.id);
  assert.throws(()=>checkStepAnswer({answer:'Use another edge.',seamIds:['invented'],pieceIds:[]},context),/outside/);
  assert.throws(()=>checkStepAnswer({answer:'Use a seam.',seamIds:[],pieceIds:[]},context),/identify/);
  assert.ok(designRequestSchema.safeParse({stage:'guide',provider:'anthropic',question:'What should I align?',step:context,photos:[],photoConsent:false}).success);
  assert.ok(!('images' in context) && !('measurements' in context));
});
