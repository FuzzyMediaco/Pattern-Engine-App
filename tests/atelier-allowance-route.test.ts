import {test} from 'node:test';
import assert from 'node:assert/strict';
import {construct} from '../src/atelier/construct';
import type {Concept} from '../src/atelier/contract';
import {runBench} from '../src/engineering/bench';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';

function proposal(allowanceMm?:number):Concept{
  return {title:'Test panel',width:246,height:93,depth:76,color:'#d0ae66',material:'cotton',tool:{
    method:'program',allowanceMm,panels:[{id:'sheet',form:'rect',size:[246,93]}],
    joins:[{a:'sheet.right',b:'sheet.left'}],
    finishes:['top','bottom'].map(k=>({edge:'sheet.'+k,how:'hem',allowance:12,folds:2}))
  }};
}
const base={source:'prompt' as const,units:'mm' as const,locks:{}};
test('the requested seam extension changes the paper independently of the two hem turns',()=>{
  const {spec,concept}=construct(proposal(),{...base,request:'Include 1 cm at each side for the joining seam and 12 mm for the hems.'});
  assert.equal(spec.seamAllowanceMm,10);
  assert.equal(concept.tool.method==='program'&&concept.tool.allowanceMm,10);
  const p=draftLocalPattern(spec),q=p.pieces[0];
  const xs=q.seamAllowanceVerticesMm!.map(v=>v.x),ys=q.seamAllowanceVerticesMm!.map(v=>v.y);
  assert.equal(Math.max(...xs)-Math.min(...xs),266);
  assert.equal(Math.max(...ys)-Math.min(...ys),117);
  const steps=p.techPack.assemblySteps;
  assert.equal(steps.filter(s=>s.instruction.match(/6 mm.*6 mm/)).length,2);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  const edited=construct(proposal(8),{...base,prior:spec,request:'Make it bright yellow instead.'});
  assert.equal(edited.spec.seamAllowanceMm,10);
  assert.equal(construct(proposal(8),{...base,prior:spec,request:'Use 1/2 inch seam allowances.'}).spec.seamAllowanceMm,12.7);
});
test('tool, staged measurement, final issue and revalidation agree on seam allowance',()=>{
  assert.equal(programSpec(proposal(),'mm','prompt').seamAllowanceMm,8);
  const p=proposal(11);
  assert.equal(programSpec(p,'in','prompt').seamAllowanceMm,11);
  const {inspection}=runBench(p,[{id:'sheet',group:'panels',op:'measure',value:'right'}],{});
  assert.match(inspection!,/"allowanceMm":11/);
  const spec=programSpec(p,'mm','prompt');
  spec.seamAllowanceMm=13;
  assert.ok(exportBlockers(draftLocalPattern(spec)).length);
  assert.throws(()=>programSpec(proposal(52),'mm','prompt'));
});

test('invalid turn lengths or non-hem double turns fail before printing',()=>{
  for(const which of ['bind','hem'] as const){
    const p=proposal(9);
    if(p.tool.method!=='program')throw Error('missing program');
    p.tool.finishes![0]={edge:'sheet.top',how:which,folds:2,allowance:which==='hem'?4:10};
    assert.throws(()=>programSpec(p,'mm','prompt'),/turn|hem/);
  }
});
