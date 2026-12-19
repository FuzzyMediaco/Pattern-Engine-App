import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram} from '../src/engineering/programCompile';
import {DraftConstraint,readDiagnostic,repairReading} from '../src/engineering/diagnostic';
import {applyProgramPatch} from '../src/engineering/patches';
import type {ProgramTool} from '../src/engineering/programSchema';

const size={width:205,height:232,depth:52};
function failed(tool:ProgramTool){
  let problem:unknown;
  try{compileProgram(tool,size,8)}catch(e){problem=e}
  assert.ok(problem instanceof DraftConstraint,String(problem));
  const copy=readDiagnostic(problem.message,JSON.parse(JSON.stringify(problem.report)));
  const wire=repairReading(copy)!;
  assert.ok(wire.length<=3400);
  return JSON.parse(wire);
}
const tool:ProgramTool={method:'program',panels:[
  {id:'alpha',form:'rect',size:['width','height']},
  {id:'beta',form:'rect',size:['width',211]},
],joins:[{a:'alpha.right',b:'beta.left'}],finishes:[
  {edge:'alpha.top',how:'bind'},{edge:'alpha.bottom:left',how:'bind'}, {edge:'beta.top:bottom',how:'bind'},
]};
test('a measured rejection crosses the Worker boundary and drives a single typed edit',()=>{
  const e=failed(tool);
  assert.equal(e.candidate,'rejected');
  assert.equal(e.constraint,'length');
  assert.equal(e.index,0);
  assert.equal(e.actual,232); assert.equal(e.expected,211);
  assert.deepEqual(e.rails.map((r:{handle:string})=>r.handle),['alpha.1.right','beta.1.left']);
  const fixed=applyProgramPatch({source:{title:'Check',material:'wool',color:'#333333',...size,tool},
    locks:size,calls:[{op:'set',group:'panels',id:'beta',
      value:JSON.stringify({...tool.panels[1],size:['width','walk('+e.rails[0].handle+')']})}]});
  assert.equal(fixed.tool.method,'program');
  const result=compileProgram(fixed.tool,size,8);
  assert.equal(result.joins.length,1);
  assert.equal(result.panels.length,2);
  assert.equal(tool.panels[1].size?.[1],211);
});
test('edge spelling, unclaimed edges and duplicate claims expose measured alternatives',()=>{
  const spelling=failed({...tool,joins:[{a:'alpha.wrong',b:'beta.left'}]});
  assert.equal(spelling.constraint,'handle');
  assert.ok(spelling.rails.some((r:{handle:string})=>r.handle==='alpha.right'));
  const open=failed({...tool,joins:[]});
  assert.equal(open.constraint,'free-edge');
  assert.equal(open.rails[0].finishedMm,232);
  const dup=failed({...tool,joins:[],finishes:[{edge:'alpha.top',how:'hem'},{edge:'alpha.top',how:'open'}]});
  assert.equal(dup.constraint,'duplicate');
  assert.equal(dup.actual,2);
  assert.equal(dup.rails[0].rawMm,205);
});
test('untrusted diagnostic objects cannot modify scope or masquerade as successful output',()=>{
  const d=failed(tool);
  assert.equal(repairReading(readDiagnostic('bad',{...d,candidate:'accepted'})),undefined);
  assert.equal(repairReading(readDiagnostic('bad',{...d,rails:Array(500).fill(d.rails[0])})),undefined);
  assert.equal(repairReading(new Error('plain error')),undefined);
});
test('an automatic opening reserves both anchors and expands around the measured stack',()=>{
  const t:ProgramTool={method:'program',fill:true,panels:[
    {id:'pair',form:'rect',size:[165,120],copies:2}],
    joins:[{a:'pair.1.all',b:'pair.2.all',gap:'auto'}]};
  const first=compileProgram(t,size,8).joins.filter(j=>j.turningGapMm);
  assert.equal(first.length,1);
  const second=compileProgram({...t,turning:{stackMm:8,toolDiameterMm:14,largestRigidMm:52}},size,8);
  const gap=second.joins.find(j=>j.turningGapMm)!.turningGapMm!;
  assert.ok(gap>first[0].turningGapMm!&&gap>=Math.PI*68/2+8&&gap<=149);
  assert.equal(failed({...t,turning:{stackMm:16,toolDiameterMm:14,largestRigidMm:155}}).constraint,'turning-gap');
  assert.throws(()=>compileProgram({...t,joins:[{a:'pair.1.all',b:'pair.2.all',gap:165}]},size,8),/turning gap/);
});
