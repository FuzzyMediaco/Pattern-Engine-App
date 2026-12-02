import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {embroideryOnLoft} from '../src/local/developable/embroidery';
import {exampleLoft} from '../src/local/developable/loft';
import {draftLocalPattern} from '../src/local/construction';
import {buildCloudSpec} from '../src/ai/compile';
import {sewingEvidence} from '../src/ai/sewingEvidence';
import {readFileSync} from 'node:fs';
import {planRevision} from '../worker/revision';
import type {SavedDesign} from '../src/ai/protocol';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
test('a measured face mark crosses an internal triangle without crossing a real sewing edge',()=>{
  const loft=exampleLoft();
  const mark=embroideryOnLoft(loft,1,0,.5,'circle',[.45,.51],18);
  assert.ok(Math.abs(Math.max(...mark.points.map(p=>p.x))-Math.min(...mark.points.map(p=>p.x))-18)<1e-8);
  const triangles=new Set(mark.points.map(p=>{
    const located=mark.locate(p);
    assert.ok(located.weights.every(w=>w>=-1e-7 && w<1.000001));
    return located.ids.join();
  }));
  assert.ok(triangles.size>1);
  assert.throws(()=>embroideryOnLoft(loft,1,0,.5,'circle',[.45,.51],200),/2 mm inside/);
});
test('a follow-up can resize two eyes in millimeters using the last visual findings, and review sees the printed measurements',async()=>{
  const row=JSON.parse(readFileSync('docs/qa/studio-repair/cloud-revision-plan.json','utf8')).records[0].response;
  const prior:SavedDesign={version:1,proposal:row.proposal,grounding:row.grounding,locks:{height:304.8},review:{
    status:'needs-work',model:'visual reviewer',findings:['Both eyes appear too small.']}};
  const result=await planRevision({request:'Make both eyes 10 mm wide.',units:'mm',locks:prior.locks,prior,history:[]},async prompt=>{
    assert.match(prompt.text,/Both eyes appear too small/);
    return {decision:'edit',operations:[{field:'embroideryWidthMm',index:-1,operation:'set',value:10}],message:''};
  });
  assert.equal(result?.result.kind,'plan',JSON.stringify(result));
  if(result?.result.kind!=='plan')throw Error('Expected a plan');
  const build=(design:SavedDesign)=>draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
  const original=build(prior),next=build({...prior,proposal:result.result.proposal});
  assert.deepEqual(next.pieces.map(p=>p.seamAllowancePathD),original.pieces.map(p=>p.seamAllowancePathD));
  const evidence=sewingEvidence(next)!;
  const eyes=evidence.transferMarks.filter(m=>/eye/i.test(m.mark));
  assert.equal(eyes.length,2);
  for(const eye of eyes) assert.deepEqual([eye.widthMm,eye.heightMm],[10,10]);
  assert.equal(evidence.fabricCuts,26);
  assert.ok(evidence.openings.some(opening=>opening.edgeLengthsMm.some(n=>n>=65)));
});
