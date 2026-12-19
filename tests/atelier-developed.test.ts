import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';

const dims={width:240,height:190,depth:65};
const compile=(t:ProgramTool)=>compileProgram(t,dims,8);
const bind=(edge:string)=>({edge,how:'bind' as const});
function save(t:ProgramTool){
  const spec=programSpec({...dims,title:'Open development',material:'cotton',color:'#884422',tool:t},'mm','prompt');
  const p=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(p),[]);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
}
test('the two rims of a frustum can be walked, split and addressed after development',()=>{
 const tool:ProgramTool={method:'program',panels:[
  {id:'skin',form:'tube',size:[160,108,210],transforms:[
    {op:'split',edge:'large',at:'walk(skin.large)/3',ids:['mouth','rest']},
    {op:'rotate',center:[0,0],radians:0.12}]}
 ],joins:[{a:'skin.seamStart',b:'skin.seamEnd'}],
   finishes:[bind('skin.mouth'),bind('skin.rest'),bind('skin.small')],
   constraints:[{id:'arc',actual:'walk(skin.mouth)*3',target:'160*pi',unit:'mm',tolerance:.0001},
      {id:'both',actual:'walk(skin.rest)+walk(skin.mouth)',target:'walk(skin.large)',unit:'mm',tolerance:.0001}]};
 const log=compile(tool).drafting!;
 assert.equal(log.checks.length,2);
 assert.ok(log.checks.every(c=>Math.abs(c.residual)<.00001));
 save(tool);
});
test('a transformed band retains its profile stations and measured aliases',()=>{
 const tool:ProgramTool={method:'program',panels:[
   {id:'leaf',form:'ellipse',size:[142,184]},
   {id:'welt',form:'band',size:[49],profile:'leaf',
     transforms:[{op:'split',edge:'far',at:'walk(welt.far)*0.22',ids:['lip','rest']}]}
 ],joins:[{a:'welt.seamStart',b:'welt.seamEnd'},{a:'leaf.all',b:'welt.near'}],
 finishes:[bind('welt.lip'),bind('welt.rest')],
 constraints:[{id:'edge',actual:'walk(welt.far)',target:'walk(leaf.all)',unit:'mm',tolerance:.0001}]};
 assert.ok(Math.abs(compile(tool).drafting!.checks[0].residual)<.0001);
 save(tool);
});
test('cyclic next shorthand unambiguously refers to the source group, without masking a panel named next',()=>{
 const tool:ProgramTool={method:'program',panels:[{id:'face',form:'rect',size:[84,215],copies:7}],
    joins:[{a:'face.*.right',b:'next.left'}],finishes:[bind('face.*.top'),bind('face.*.bottom')]};
 const d=compile(tool);
 assert.equal(d.joins.length,7);
 assert.deepEqual(d.joins.map(j=>j.b.copy),[1,2,3,4,5,6,0]);
 const withName=structuredClone(tool);
 withName.panels.push({id:'next',form:'rect',size:[50,215]});
 assert.throws(()=>compile(withName),/partner/);
 const noWildcard=structuredClone(tool);
 noWildcard.joins![0].a='face.1.right';
 assert.throws(()=>compile(noWildcard),/Define panel next/);
});
