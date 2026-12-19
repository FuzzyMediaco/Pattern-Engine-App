import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import {assemblyStatus,prepareAssembly} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';

async function study(w:number,h:number,d:number){
  const tool={method:'program' as const,panels:[
    {id:'cloth',form:'rect' as const,size:[w===d?'pi*width':'walk(stop.all)','height']},
    {id:'stop',form:w===d?'disc' as const:'ellipse' as const,size:w===d?['width']:['width','depth']}
  ],joins:[{a:'cloth.left',b:'cloth.right'},{a:'cloth.bottom',b:'stop.all'}],
  finishes:[{edge:'cloth.top',how:'hem' as const,allowance:14}]};
  const p=draftLocalPattern(programSpec({width:w,height:h,depth:d,title:'Open study',material:'canvas',color:'#906855',tool},'mm','prompt'));
  assert.deepEqual(exportBlockers(p),[]);
  await prepareAssembly(p);
  return assemblyStatus(p);
}
for(const [width,depth,h] of [[76,76,244],[105,105,380],[110,75,300]])test('a swept free rim honors the measured '+width+' x '+depth+' cap under '+h+' mm of cloth',async()=>{
 const view=await study(width,h,depth);
 assert.equal(view.kind,'sewn',view.reason);
 assert.equal(view.cloth?.intersections,0);
 assert.equal(view.cloth?.rims,1);
 assert.ok(view.cloth!.rmsStrain<.045);
 assert.equal(view.cloth!.seamGapMm,0);
});
