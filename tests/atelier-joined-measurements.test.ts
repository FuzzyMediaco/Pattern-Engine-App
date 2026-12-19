import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildProgram,programInput} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/program';
import {readProjectJson} from '../src/local/libraryFormat';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
const proposal={title:'Two bound pieces',material:'canvas' as const,color:'#106860',width:240,height:256,depth:20};
const bind=(edge:string)=>({edge,how:'bind' as const});
function panels(h:number|string):ProgramTool{
  return {method:'program',panels:[
    {id:'band',form:'rect',size:[240,h]},
    {id:'face',form:'path',start:[0,0],path:[
      {op:'line',id:'top',to:[240,0]},{op:'line',id:'right',to:[240,100]},
      {op:'quadratic',id:'bottom',control:[120,252],to:[0,100]},
      {op:'line',id:'left',to:[0,0]}]}
  ],joins:[{a:'band.bottom',b:'face.top'}],finishes:[
    bind('band.top'),bind('band.right'),bind('band.left'),bind('face.right'),bind('face.bottom'),bind('face.left')]};
}
const inputs={request:'Make the band taller',provider:'anthropic' as const,model:'test',locks:{width:240},source:'prompt' as const,units:'mm' as const};
const prior=buildProgram({...proposal,tool:panels(80)},programInput(inputs)).spec;
test('joined size follows real cuts on a curved sheet edit even if the designer only patches one rectangle',()=>{
  const patch={...proposal,tool:panels(115)};
  const result=buildProgram(patch,programInput({...inputs,prior}));
  assert.equal(result.concept.height,291);
  assert.equal(patch.height,256);
  assert.equal(prior.scaleMm.height,256);
  assert.equal(result.spec.componentDesign?.drafting?.dimensions.height,291);
  assert.equal(result.spec.scaleMm.height,291);
  assert.equal(result.spec.scaleMm.width,240);
  assert.match(result.spec.targetDimensionsSummary!,/291/);
  assert.ok(result.notes.some(n=>n.includes('291')));
  const saved=readProjectJson(JSON.stringify(draftLocalPattern(result.spec)));
  assert.equal(saved.draftSpec?.scaleMm.height,291);
  assert.deepEqual(exportBlockers(saved),[]);
});
test('a locked overall span cannot silently grow when one member is revised',()=>{
  assert.throws(()=>buildProgram({...proposal,tool:panels(115)},programInput({...inputs,prior,
    locks:{height:256}})),/height.*291.*256/i);
});
test('a changed dimension cannot silently drive a second change to the cut',()=>{
  assert.throws(()=>buildProgram({...proposal,tool:panels('height-141')},programInput({...inputs,prior})),/depend/i);
  assert.equal(buildProgram({...proposal,tool:panels(115)},{units:'mm',source:'prompt',request:'manual'}).concept.height,256);
});

test('horizontal chains resolve in either join order without adding seam allowances',()=>{
  function plan(length:number):ProgramTool{
    return {method:'program',panels:[
      {id:'mid',form:'rect',size:[190,120]},{id:'end',form:'rect',size:[length,120]},{id:'base',form:'rect',size:[85,120]}
    ],joins:[{a:'base.right',b:'mid.left'},{a:'end.left',b:'mid.right'}],
    finishes:['mid.top','mid.bottom','base.left','base.top','base.bottom','end.right','end.top','end.bottom'].map(bind)};
  }
  const m={...proposal,width:335,height:120};
  const prior=buildProgram({...m,tool:plan(60)},programInput({...inputs,locks:{}})).spec;
  const result=buildProgram({...m,tool:plan(92)},programInput({...inputs,prior,locks:{height:120}}));
  assert.equal(result.spec.scaleMm.width,367);
  assert.equal(result.spec.scaleMm.height,120);
  assert.deepEqual(result.spec.componentDesign?.panels.map(x=>x.quantity),[1,1,1]);
});
test('an unrelated design target is not inferred from an incidental rectangle size',()=>{
  const concept={...proposal,height:400};
  const different=buildProgram({...concept,tool:panels(80)},programInput(inputs)).spec;
  const result=buildProgram({...concept,tool:panels(115)},programInput({...inputs,prior:different}));
  assert.equal(result.concept.height,400);
});
