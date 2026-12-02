import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { catalogPlanSchema, catalogCloudSpec } from '../src/ai/catalogPlan';
import { savedDesignSchema } from '../src/ai/protocol';
import { draftLocalPattern } from '../src/local/construction';
import { exportBlockers } from '../src/utils/exportReadiness';

Object.assign(globalThis, {DOMParser, XMLSerializer, document: {implementation:new DOMImplementation()}});
function spec(selection: unknown) {
  const shape = catalogPlanSchema.parse({kind:'catalog',selection});
  const saved = savedDesignSchema.parse({
    version:1, locks:{}, grounding:{observations:[],uncertainties:[]},
    proposal:{version:1,name:'Foundation test',material:'cotton',color:'#58627a',dimensions:{width:400,height:550,depth:120},shape},
  });
  return catalogCloudSpec(saved,'mm','prompt');
}

test('catalog options reach the physical shark pieces and retain the turning gap', () => {
  const small = draftLocalPattern(spec({foundation:'hi',scalePercent:70}));
  const large = draftLocalPattern(spec({foundation:'hi',scalePercent:90}));
  assert.deepEqual(exportBlockers(small), []);
  assert.deepEqual(exportBlockers(large), []);
  const bodyWidth = (draft:typeof large) => {
    const xs = draft.pieces.find(p=>p.name==='Body')!.verticesMm.map(p=>p.x);
    return Math.max(...xs)-Math.min(...xs);
  };
  assert.ok(Math.abs(bodyWidth(large)/bodyWidth(small)-90/70)<.005);
  assert.ok(large.constructionGraph!.sizes[0].openings.length > 0);
});

test('the blazer uses its named reference body, and changing ease changes cutting contours', () => {
  const request = {foundation:'jaeger',referenceBlock:'A',buttons:'2',chestEasePercent:8,
    waistEasePercent:14,hipsEasePercent:12,lengthBonusPercent:19};
  const first = spec(request);
  assert.equal(first.measurements?.chest,900);
  assert.equal(first.baseSize,'Reference A');
  const before = draftLocalPattern(first);
  const after = draftLocalPattern(spec({...request,chestEasePercent:10}));
  assert.deepEqual(exportBlockers(before), []);
  assert.deepEqual(exportBlockers(after), []);
  assert.notEqual(before.pieces.find(p=>p.name==='Front')!.pathD,after.pieces.find(p=>p.name==='Front')!.pathD);
  assert.throws(()=>catalogCloudSpec({...first.cloudDesign!,locks:{height:550}},'mm','prompt'),/exact finished dimensions/);
});
