import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildProgram,programSpec} from '../src/engineering/workspace';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {readProjectJson} from '../src/local/libraryFormat';
import {assemblyStatus,prepareAssembly} from '../src/utils/assemblyPreview';

const box={width:228,height:150,depth:125,title:'Joined faces',material:'canvas' as const,color:'#446688'};
const request={units:'mm' as const,source:'prompt' as const,request:'Join the panels and bind the outside.',proposalLocks:{}};
const bind=(edge:string)=>({edge,how:'bind' as const});
function match(width:number|string='fit()'):ProgramTool{
  return {method:'program',panels:[
    {id:'field',form:'rect',size:['width','height'],shape:{op:'pleat',edge:'top',at:70,amount:64}},
    {id:'mate',form:'rect',size:[width,88]}
  ],joins:[{a:'field.top',b:'mate.top'}],finishes:[bind('field.right:left'),bind('mate.right:left')]};
}
test('fit() walks the finished pleat, even when its dependent precedes it. Reopen keeps intent',()=>{
  const tool=match();
  tool.panels.reverse();
  const before=structuredClone(tool);
  for(const width of [220,310]){
    const p=draftLocalPattern(programSpec({...box,width,tool},'mm','prompt'));
    const d=p.draftSpec!.componentDesign!.drafting!;
    assert.deepEqual(d.source,tool);
    assert.ok(d.dependencies.find(row=>row.id==='panel.mate')!.reads.includes('panel.field'));
    assert.equal(d.shaping![0].rawMm,width+64);
    assert.equal(p.pieces.find(v=>v.pieceKey==='mate')!.widthMm,width);
    assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  }
  assert.deepEqual(tool,before);
});
test('fit() sizes a complete reversed shared rim on diameter changes without replacing a user formula',async()=>{
  const tool:ProgramTool={method:'program',panels:[
    {id:'wall',form:'rect',size:['fit()','height'],copies:5},{id:'circle',form:'disc',size:['width']}
  ],joins:[{a:'wall.*.right',b:'wall.next.left'},{a:'wall.*.bottom',b:'circle.all',chain:'reverse'}],
  finishes:[bind('wall.*.top')]};
  for(const width of [185,270]){
    const p=draftLocalPattern(programSpec({...box,width,tool},'mm','prompt'));
    assert.deepEqual(exportBlockers(p),[]);
    assert.ok(Math.abs(p.pieces.find(v=>v.pieceKey==='wall')!.widthMm*5-width*Math.PI)<.3);
    assert.equal(p.constructionGraph!.sizes[0].joins.filter(j=>j.b.piece==='circle').length,5);
    await prepareAssembly(p);
    assert.equal(assemblyStatus(p).kind,'sewn');
  }
});
test('fit() declines unanchored, gathered and circular definitions',()=>{
  const t=match();
  t.joins![0].kind='gather';
  assert.throws(()=>compileProgram(t,box,8),/fixed/);
  delete t.joins![0].kind;
  delete t.panels[0].shape;
  t.panels[0].size![0]='fit()';
  assert.throws(()=>compileProgram(t,box,8),/fixed/);
  t.panels[0].size![0]='walk(mate.top)';
  assert.throws(()=>compileProgram(t,box,8),/circular/);
  t.panels[1].size![1]='fit()';
  assert.throws(()=>compileProgram(t,box,8),/one dimension/);
});
test('a modest one-sided literal mismatch can be recovered on a new AI draft only',()=>{
  const c={...box,tool:match(220)};
  const proposed=buildProgram(c,request);
  assert.deepEqual(c.tool.panels[1].size,[220,88]);
  assert.deepEqual(proposed.spec.componentDesign!.drafting!.source.panels[1].size,['fit()',88]);
  assert.ok(proposed.notes.join(' ').includes('228 mm'));
  assert.deepEqual(exportBlockers(draftLocalPattern(proposed.spec)),[]);
  for(const opts of [{proposalLocks:undefined},{isRevision:true},{proposalLocks:{width:220}},{request:'Keep that at 22 cm.'}]){
    assert.throws(()=>buildProgram(c,{...request,...opts}),/measures/);
  }
  for(const v of [100,228-78,'width-8']){
    assert.throws(()=>buildProgram({...c,tool:match(v)},request),/measures/);
  }
});
test('allow enough depth to roll around actual padding, never silently override an explicit allowance',()=>{
  const tool:ProgramTool={method:'program',panels:[{id:'mat',form:'rect',size:['width','height']}],
    features:[{kind:'padding',panel:'mat',thicknessMm:4}],finishes:[{edge:'mat.all',how:'hem',allowance:3}]};
  const result=buildProgram({...box,tool},request);
  assert.equal(result.spec.componentDesign!.drafting!.source.finishes![0].allowance,10);
  assert.deepEqual(exportBlockers(draftLocalPattern(result.spec)),[]);
  assert.throws(()=>buildProgram({...box,tool},{...request,request:'Tiny 3 mm hem please.'}),/5 mm/);
  assert.throws(()=>buildProgram({...box,tool},{...request,isRevision:true}),/5 mm/);
});
