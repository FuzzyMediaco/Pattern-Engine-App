import test from 'node:test';
import {reviewPacket} from '../src/engineering/review';
import {missingConstruction} from '../src/atelier/evidence';
import assert from 'node:assert/strict';
import {compileProgram, programTool, type ProgramTool} from '../src/engineering/program';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {assemblyStatus} from '../src/utils/assemblyPreview';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';

const dimensions={width:296,height:161,depth:25};
function twoPly(): ProgramTool {
  return {method:'program',panels:[
    {id:'shell',form:'path',points:[[0,0],['width',0],['width','height'],['width*0.72','height-31',0,'height']]},
    {id:'inside',form:'path',profile:'shell',material:'Lining'}],
    joins:['e1','e2','e3','e4'].map(edge=>({a:'shell.'+edge,b:'inside.'+edge,orientation:'same',...(edge==='e1'?{gap:91}:{})}))};
}
const compile=(t:ProgramTool)=>compileProgram(t,dimensions,8);
test('a linked path follows an arbitrary curved edge through edits, save and assembly',()=>{
  const tool=twoPly();
  const outline=(width:number)=>{
    const spec=programSpec({...dimensions,width,title:'Study',color:'#884324',material:'linen',tool},'mm','prompt');
    const p=draftLocalPattern(spec);
    assert.deepEqual(exportBlockers(p),[]);
    assert.equal(assemblyStatus(p).kind,'sewn');
    assert.deepEqual(p.pieces.map(a=>a.fabricZone),['Main','Lining']);
    assert.equal(p.pieces[0].pathD,p.pieces[1].pathD);
    assert.equal(p.pieces[0].seamAllowancePathD,p.pieces[1].seamAllowancePathD);
    assert.ok(p.draftSpec!.componentDesign!.drafting!.dependencies.some(d=>d.id==='panel.inside'&&d.reads.includes('panel.shell')));
    const review=JSON.parse(reviewPacket(p,'Inspect the layers'));
    assert.equal(review.turnedSheet.fill,false);
    assert.deepEqual(review.turnedSheet.turningGapsMm,[91]);
    assert.deepEqual(review.turnedSheet.plies,[['shell','Main',1],['inside','Lining',1]]);
    assert.equal(review.turnedSheet.outlineAtEighthsMm.upper.length,7);
    assert.ok(readProjectJson(JSON.stringify(p)));
    return p.pieces[1].pathD;
  };
  assert.notEqual(outline(296),outline(385));
  assert.equal(tool.panels[1].points,undefined);
});
test('linked paths never infer missing joins, erase conflicting coordinates, or resolve a loop',()=>{
  const t=twoPly();
  t.joins!.pop();
  assert.throws(()=>compile(t),/Join or finish/);
  const ambiguous=twoPly();
  ambiguous.panels[1].points=[[0,0],[40,0],[40,40]];
  assert.throws(()=>compile(ambiguous),/profile/i);
  const loop=twoPly();
  loop.panels[1].profile='inside';
  assert.throws(()=>compile(loop),/circular/);
});
test('zero and small tolerances stay strict while the numerical search stays finite',()=>{
  const t=twoPly();
  t.constraints=[{id:'drop',actual:'walk(inside.e2)',target:161,unit:'mm',tolerance:0}];
  const report=compile(t).drafting!;
  assert.equal(report.checks[0].residual,0);
  assert.equal(report.checks[0].tolerance,0);
  t.constraints[0].target=161.000000001;
  assert.throws(()=>compile(t),/drop/);
  t.constraints[0].tolerance=0.000001;
  assert.ok(compile(t));
  t.constraints[0].target=161.000002;
  assert.throws(()=>compile(t),/drop/);
  t.constraints[0].tolerance=-1;
  assert.ok(!programTool.safeParse(t).success);
});
test('exact target with a movable variable can be solved without dividing by zero',()=>{
  const program:ProgramTool={method:'program',panels:[{id:'cut',form:'rect',size:['span',110]}],
    variables:[{id:'span',unit:'mm',min:100,max:300,value:124}],
    constraints:[{id:'spanCheck',actual:'walk(cut.top)',target:225,tolerance:0,unit:'mm'}],
    finishes:[{edge:'cut.all',how:'bind'}]};
  const solved=compile(program).drafting!;
  assert.equal(solved.variables[0].value,225);
  assert.equal(solved.checks[0].residual,0);
  assert.ok(solved.resources.evaluations<=180);
});

test('turned lining is evidenced by seams, while a bound copy cannot satisfy a turned request',()=>{
  const concept={...dimensions,title:'Study',color:'#884324',material:'linen'} as const;
  const spec=programSpec({...concept,tool:twoPly()},'mm','prompt');
  const desc='Linen with cotton lining, turned through a gap. Leave out binding, pockets and padding.';
  assert.equal(missingConstruction(spec,desc),undefined);
  assert.ok(missingConstruction(spec,'Turn through a gap at least 95 mm long.'));
  assert.equal(missingConstruction(spec,'Turn through a gap at least 3 inches long.'),undefined);
  assert.ok(missingConstruction(spec,'Leave out trim, binding and lining.'));
  assert.ok(missingConstruction(spec,'Leave out binding and pockets. Include padding.'));
  const flat:ProgramTool={method:'program',panels:[twoPly().panels[0]],finishes:[{edge:'shell.all',how:'bind'}],
    features:[{kind:'lining',panel:'shell',fabric:'cotton'}]};
  const backed=programSpec({...concept,tool:flat},'mm','prompt');
  assert.ok(missingConstruction(backed,'Cotton lining, turn through a gap.'));
  assert.ok(missingConstruction(backed,'Omit binding.'));
  assert.equal(missingConstruction(backed,'Add cotton lining and bind all edges.'),undefined);
  spec.componentDesign!.joins.pop();
  assert.ok(missingConstruction(spec,desc));
});

import {sizeProposal} from '../src/engineering/proposalSizing';
import {constructionLocks} from '../src/atelier/evidence';
import {sampleGeometry} from '../src/local/developable/geometry';

test('a width revision measures overshooting curved boundaries and preserves both opening and height',()=>{
  const tool=twoPly();
  tool.lets={seamStock:7};
  tool.panels[0]={id:'shell',form:'path',start:[0,0],path:[
    {op:'line',id:'e1',to:[320,0]},
    {op:'cubic',id:'e2',control1:[374,30],control2:[247,126],to:[280,161]},
    {op:'line',id:'e3',to:[0,161]},
    {op:'line',id:'e4',to:[0,0]}
  ]};
  const concept={...dimensions,width:320,title:'Ridge',material:'linen' as const,color:'#983344',tool};
  const revise='Make it wider at 320 mm and keep the height.';
  const locks=constructionLocks(concept,revise,'in',{height:161});
  assert.deepEqual(locks,{width:320,height:161});
  assert.equal(constructionLocks(concept,'Wider by 30 mm','in',{}).width,undefined);
  const notes:string[]=[];
  const draft=sizeProposal(concept,locks,revise,8,notes,true);
  assert.equal(draft.joins.find(j=>j.turningGapMm)?.turningGapMm,91);
  assert.deepEqual(draft.panels[0].form,draft.panels[1].form);
  const s=draft.panels[0].form;
  assert.ok(s.kind==='outline');
  const pts=sampleGeometry(s.geometry).points;
  assert.ok(Math.abs(Math.max(...pts.map(p=>p.x))-320)<.04);
  assert.equal(Math.max(...pts.map(p=>p.y)),161);
  assert.match(notes.join(' '),/curve/);
  assert.deepEqual(concept.tool.lets,{seamStock:7});
});
