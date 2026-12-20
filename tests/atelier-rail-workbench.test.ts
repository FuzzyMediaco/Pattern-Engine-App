import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import {buildProgram} from '../src/engineering/workspace';
import {DraftConstraint,repairReading} from '../src/engineering/diagnostic';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {measureRef} from '../src/local/graphBuilder';

const dims={width:355,height:192,depth:25};
const params={request:'Make a soft cloth project.',units:'mm' as const,source:'prompt' as const,proposalLocks:dims};
const make=(tool:ProgramTool)=>({...dims,title:'Rail study',material:'cotton' as const,color:'#256366',tool});
function collect(tool:ProgramTool){
  try{compileProgram(tool,dims,8)}catch(e){
    assert.ok(e instanceof DraftConstraint);return JSON.parse(repairReading(e)!);
  }
  assert.fail('Expected a constraint report');
}
function issue(tool:ProgramTool,request=params.request){
  const original=structuredClone(tool);
  const result=buildProgram(make(tool),{...params,request});
  assert.deepEqual(tool,original);
  const p=draftLocalPattern(result.spec);
  assert.deepEqual(exportBlockers(p),[]);
  const reopened=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(reopened),[]);
  const design=reopened.draftSpec!.componentDesign!;
  const source=design.drafting!.source;
  assert.deepEqual(compileProgram(source,dims,8,'cotton'),design);
  return {p:reopened,design,source,graph:reopened.constructionGraph!.sizes[0],notes:result.notes};
}
function pouch():ProgramTool{
  return {method:'program',panels:[{id:'outer',form:'rect',size:['width','height'],copies:2}],
    joins:[{a:'outer.1.top',b:'outer.2.top',zip:257},
    {a:'outer.1.right:left',b:'outer.2.right:left'}]};
}
test('register an inset zipper between two measured seam extensions and redraw from the saved program',()=>{
  const t=pouch();
  assert.equal(collect(t).constraint,'zip-length');
  const {source,design,graph,p,notes}=issue(t);
  assert.match(notes.join(' '),/257 mm/);
  assert.equal(design.joins.filter(j=>j.zipperMm===257).length,1);
  const lengths=graph.joins.filter(j=>j.a.piece==='outer').map(j=>measureRef(j.a,p.pieces.find(k=>k.pieceKey==='outer')!));
  assert.equal(lengths.filter(d=>Math.abs(d-49)<.001).length,2);
  assert.equal(lengths.filter(d=>Math.abs(d-257)<.001).length,1);
  const resized=compileProgram(source,{...dims,width:410},8,'cotton');
  const rails=resized.drafting!.inspection![0].intervals;
  assert.equal(rails.filter(r=>Math.abs(r.mm-76.5)<.001).length,2);
  assert.equal(rails.filter(r=>Math.abs(r.mm-257)<.001).length,1);
  assert.throws(()=>compileProgram(source,{...dims,width:269},8,'cotton'),/Room/);
  assert.throws(()=>compileProgram(source,{...dims,width:240},8,'cotton'));
});
test('respect manual, revised, specifically positioned and impossible zippers',()=>{
  for(const input of [{proposalLocks:undefined},{isRevision:true},{request:'Set the zipper against the left end.'}]){
    assert.throws(()=>buildProgram(make(pouch()),{...params,...input}),/zipper fitted/);
  }
  for(const zip of [343,400]){
    const t=pouch();t.joins![0].zip=zip;
    assert.throws(()=>buildProgram(make(t),params),/zipper fitted/);
  }
});
function attachments():ProgramTool{
  return {method:'program',panels:[
    {id:'host',form:'rect',size:['width','height']},
    {id:'tabs',form:'rect',size:[43,80],copies:2}],
    joins:[{a:'tabs.1.top',b:'host.top',kind:'overlay'},{a:'tabs.2.top',b:'host.bottom',kind:'overlay'}],
    finishes:[{edge:'host.all',how:'bind'},{edge:'tabs.*.right:left',how:'hem'}]};
}
test('the authored attachment keeps its width on a longer straight receiving rail, without consuming that rail',()=>{
  const {design,source,graph,p}=issue(attachments());
  assert.equal(graph.joins.filter(j=>j.overlay==='b'&&j.registerEnds).length,2);
  assert.equal(p.pieces.find(k=>k.pieceKey==='host')!.constructionMarks!.filter(m=>/^S[12] [AB]$/.test(m.label)).length,4);
  assert.equal(design.joins.filter(j=>j.overlay).length,2);
  assert.equal(graph.joins.filter(j=>j.overlay==='b').length,2);
  const resized=compileProgram(source,{...dims,width:403},8,'cotton');
  const lengths=resized.drafting!.inspection!.find(i=>i.panel==='host')!.intervals.map(r=>r.mm);
  assert.equal(lengths.filter(d=>Math.abs(d-180)<.001).length,4);
  assert.equal(lengths.filter(d=>Math.abs(d-43)<.001).length,2);
});
test('do not guess an unrequested attachment. Name both disconnected sections and report physical sizes',()=>{
  const t=attachments();t.joins=[];t.finishes!.push({edge:'tabs.*.top',how:'bind'});
  const d=collect(t);
  assert.equal(d.constraint,'detached');
  assert.equal(d.actual,3);
  assert.equal(d.expected,1);
  assert.ok(d.rails.some((r:{handle:string;rawMm:number})=>r.handle==='tabs.1.top'&&r.rawMm===43));
  assert.ok(d.rails.some((r:{handle:string;rawMm:number})=>r.handle==='host.1.top'&&r.rawMm===355));
  assert.throws(()=>buildProgram(make(t),params),/detached/);
});
test('the duplicate rail diagnostic names both conflicting program rows',()=>{
  const t=pouch();delete t.joins![0].zip;
  t.finishes=[{edge:'outer.1.top',how:'hem'}];
  const d=collect(t);
  assert.equal(d.constraint,'duplicate');
  assert.match(d.choices[0],/joins\[0\].*finishes\[0\]/);
});

function twins():ProgramTool{
  return {
    method:'program',panels:[{id:'side',form:'rect',size:['width','height'],copies:4,mirror:true}],
    joins:[{a:'side.1.right:left',b:'side.2.right:left'},
      {a:'side.3.right:left',b:'side.4.right:left'}],
    finishes:[1,2,3,4].map(i=>({edge:'side.'+i+'.top',how:'hem',allowance:13}))
  };
}
test('two explicitly independent items can split a repeated cut master and retain all four physical copies',()=>{
  const t=twins();
  assert.throws(()=>compileProgram(t,dims,8),/detached/);
  const {source,graph,design}=issue(t,'Make two separate matching covers.');
  assert.equal(source.groups?.length,1);
  assert.equal(source.groups![0].detachable,true);
  assert.equal(design.panels.reduce((n,s)=>n+s.quantity,0),4);
  assert.ok(design.panels.every(p=>p.mirror&&p.quantity===2));
  assert.equal(design.finishes.length,4);
  assert.equal(graph.separateItems!.length,1);
  for(const p of design.panels){
    const joins=design.joins.filter(j=>j.a.panel===p.id);
    assert.deepEqual(joins.map(j=>j.a.edge),['right','bottom','left']);
    assert.ok(joins.every(j=>j.a.copy===0&&j.b.copy===1&&j.b.panel===p.id&&j.a.edge===j.b.edge));
  }
});
test('ambiguous, attached or structurally different sets must stay held',()=>{
  for(const request of ['I want a pair.','a pair of trousers','Make two separate pieces, then connect them.',
      'Do not make two separate matching covers.', 'Two independent covers.', 'Two independent matching panels.']){
    assert.throws(()=>buildProgram(make(twins()),{...params,request}),/detached/);
  }
  const request='Two independent matching covers.';
  const t=twins();t.finishes![2].allowance=18;
  assert.throws(()=>buildProgram(make(t),{...params,request}),/detached/);
  const different=twins();different.joins![1].orientation='opposite';
  assert.throws(()=>buildProgram(make(different),{...params,request}),/detached/);
  assert.throws(()=>buildProgram(make(twins()),{...params,request,isRevision:true}),/detached/);
  const missing=twins();missing.joins!.pop();
  assert.throws(()=>buildProgram(make(missing),{...params,request}),/Join or finish/);
});
test('several independent fit dimensions can be solved without making partial changes to a rejected draft',()=>{
  const t:ProgramTool={method:'program',panels:[
    {id:'left',form:'rect',size:[88,185]},
    {id:'center',form:'rect',size:['width','height']},
    {id:'right',form:'rect',size:[92,197]}],
    joins:[{a:'left.right',b:'center.left'},{a:'right.left',b:'center.right'}],
    finishes:['left.top','left.bottom:left','center.top','center.bottom','right.top:bottom'].map(edge=>({edge,how:'bind'}))};
  const {source}=issue(t);
  assert.deepEqual(source.panels.map(p=>p.size![1]),['fit()','height','fit()']);
  const before=structuredClone(t);
  assert.throws(()=>buildProgram(make(t),{...params,request:'Keep the right side at 197 mm.'}),/measures/);
  assert.deepEqual(t,before);
});
test('a permanent opening reports measured usable slot length with anchors',()=>{
  const t=pouch();delete t.joins![0].zip;
  t.joins![0].opening=339;
  const d=collect(t);
  assert.equal(d.constraint,'slot-length');
  assert.equal(d.expected,331);
  assert.equal(d.actual,339);
});
test('canonicalize a redundant starting station only when no individual subedge was named',()=>{
  const tool:ProgramTool={method:'program',panels:[{id:'field',form:'path',start:[0,0],path:[
    {op:'line',id:'head',to:['width',0]},
    {op:'polyline',id:'side',points:[['width',0],['width',67],['width','height']]},
    {op:'line',id:'tail',to:[0,'height']},
    {op:'line',id:'return',to:[0,0]}
  ]}],finishes:[{edge:'field.all',how:'bind'}]};
  assert.throws(()=>compileProgram(tool,dims,8),/coincident/);
  const {source}=issue(tool);
  const op=source.panels[0].path![1];
  assert.ok(op.op==='polyline');
  assert.deepEqual(op.points,[['width',67],['width','height']]);
  tool.finishes![0].edge='field.side_2';
  assert.throws(()=>buildProgram(make(tool),params),/coincident/);
});
test('a short overlay must never close a slot on the host seam',()=>{
  const t=attachments();t.panels.push({id:'under',form:'rect',size:['width','height']});
  t.finishes![0].edge='host.right:left';
  t.finishes!.push({edge:'under.right:left',how:'bind'});
  t.joins!.push({a:'host.top',b:'under.top',opening:170});
  assert.throws(()=>buildProgram(make(t),params),/measures/);
});

test('do not center competing attachments on shorthand and physical references to the same receiving edge',()=>{
  const t=attachments();
  t.joins![1].b='host.1.top';
  assert.throws(()=>buildProgram(make(t),params),/measures/);
});
