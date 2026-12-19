import test from 'node:test';
import assert from 'node:assert/strict';
import {construct} from '../src/atelier/construct';
import {readLocks} from '../src/ai/client';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {purchaseCheck} from '../src/stitch/stockPlan';
import type {ConfirmedDraftSpec} from '../src/types/pattern';
function draft(request:string,prior?:ConfirmedDraftSpec,w=1400){
  const state=construct({title:'Study',material:'cotton',color:'#42673a',width:w,height:900,depth:50,tool:{
    method:'program',panels:[{id:'wide',form:'rect',size:['width','height'],copies:2}],
    joins:[{a:'wide.1.left',b:'wide.2.right'}],
    finishes:[{edge:'wide.*.top',how:'hem',allowance:12},{edge:'wide.*.bottom',how:'hem',allowance:16},
      {edge:'wide.2.left',how:'hem',allowance:15},{edge:'wide.1.right',how:'hem',allowance:15}]
  }},{request,units:'mm',provider:'openai',locks:readLocks(request),source:'prompt',prior});
  return draftLocalPattern(state.spec);
}
test('supplied cloth width stays separate from object width and persists across construction changes',()=>{
  assert.deepEqual(readLocks('Fabric width is 155 cm. The project is 480 mm wide.'),{width:480});
  assert.deepEqual(readLocks('Use 60 inch wide fabric.'),{});
  assert.deepEqual(readLocks('I have a roll of cloth 270 cm wide.'),{});
  const p=draft('Make it 140 cm wide. My usable fabric width is 155 cm.');
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(p.draftSpec!.options?.fabricWidthMm,1550);
  assert.equal(p.draftSpec!.scaleMm.width,1400);
  const q=draft('Make it a deeper shade.',p.draftSpec);
  assert.equal(q.draftSpec!.options?.fabricWidthMm,1550);
  const r=draft('Change the fabric width to 1200 mm.',q.draftSpec);
  assert.ok(exportBlockers(r).length>0);
  assert.equal(r.draftSpec!.options?.fabricWidthMm,1200);
  assert.equal(r.draftSpec!.scaleMm.width,1400);
});
test('an unconfirmed shopping estimate covers the entire cut width including hems, with separate manual overrides',()=>{
  const p=draft('Plan the cut list.');
  const q=readProjectJson(JSON.stringify(p));
  for(const v of [p,q]){
    const w=Number(v.draftSpec!.options?.fabricWidthMm);
    assert.ok(w>=1423 && w<=1500);
    assert.equal(v.draftSpec!.options?.fabricWidthBasis,'estimate');
    assert.equal(v.constructionGraph!.sizes[0].brief.fabricWidthMm,w);
    assert.deepEqual(exportBlockers(v),[]);
    assert.equal(purchaseCheck(v,{},3)[0].width,w);
    assert.equal(purchaseCheck(v,{Main:1400},3)[0].ok,false);
    assert.equal(purchaseCheck(v,{Main:w},3)[0].ok,true);
    assert.ok(v.techPack.materials[0].quantity.includes(w+' mm wide'));
  }
});
test('cloth estimates do not silently resize narrow declared stock or change ordinary projects',()=>{
  assert.ok(exportBlockers(draft('Use 135 cm wide fabric.')).length);
  assert.equal(draft('Use a 60-inch-wide roll of fabric.').draftSpec!.options?.fabricWidthMm,1524);
  assert.equal(draft('My usable cloth width is 1.6 metres.').draftSpec!.options?.fabricWidthMm,1600);
  assert.equal(draft('A small project.',undefined,180).draftSpec!.options?.fabricWidthMm,undefined);
});
