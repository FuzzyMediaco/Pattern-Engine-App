import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildProgram} from '../src/engineering/workspace';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import {DraftConstraint} from '../src/engineering/diagnostic';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {measureRef} from '../src/local/graphBuilder';
import type {Concept} from '../src/atelier/contract';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
type Proposal=Concept&{tool:ProgramTool};
const dimensions={width:150,height:91,depth:20};
const params={request:'Design a soft two-layer shape.',units:'mm' as const,source:'prompt' as const,proposalLocks:dimensions};
const proposal=(tool:ProgramTool):Proposal=>({...dimensions,title:'Closure study',material:'cotton',color:'#235366',tool});
const close=(x:number,y:number,epsilon=1e-6)=>assert.ok(Math.abs(x-y)<epsilon,x+' vs '+y);

function curved(width=150){
  const center=width/2;
  return proposal({method:'program',panels:[{id:'panel',form:'path',copies:2,points:[
    [0,0],[width,0],[width,55],[center+36,55],[center,55,'pi',center-36,55],[0,55],
  ]}],joins:Array.from({length:6},(_,i)=>({
    a:'panel.1.e'+(i+1),b:'panel.2.e'+(i+1),...(i===3&&{gap:80}),
  }))});
}

function rounded(){
  return proposal({method:'program',panels:[
    {id:'skin',form:'rect',size:['width','height',18]},
    {id:'liner',form:'rect',size:[150,91,18],material:'Lining'},
    {id:'support',form:'rect',size:[150,91,18],material:'Interfacing'},
  ],joins:[{a:'support.all',b:'skin.all',kind:'overlay'},
    ...['top','right','bottom','left'].map(edge=>({a:'skin.'+edge,b:'liner.'+edge,...(edge==='top'&&{zip:114})}))]});
}

function verified(c:Proposal){
  const copy=structuredClone(c);
  const result=buildProgram(c,params);
  assert.deepEqual(c,copy);
  const tool=result.concept.tool;
  assert.ok(tool.method==='program');
  assert.deepEqual(tool.panels,c.tool.panels);
  const p=draftLocalPattern(result.spec);
  assert.deepEqual(exportBlockers(p),[]);
  const q=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(q),[]);
  const design=q.draftSpec!.componentDesign!;
  assert.deepEqual(design,compileProgram(tool,c,8,c.material));
  assert.deepEqual(design.drafting!.dimensions,dimensions);
  assert.deepEqual(design.drafting!.source,tool);
  return {tool,design,q,graph:q.constructionGraph!.sizes[0],notes:result.notes};
}

test('a fixed opening on a rejected bend can use an existing seam on the same ordered copies',()=>{
  const c=curved();
  c.tool.variables=[{id:'span',value:150,min:130,max:180,unit:'mm',locked:true}];
  c.tool.panels[0].points![1][0]='span';
  c.tool.panels[0].points![2][0]='span';
  c.tool.constraints=[{id:'limit',actual:'walk(panel.e1)',target:'width',tolerance:.01,unit:'mm'}];
  assert.throws(()=>compileProgram(c.tool,c,8),/anchors bend too sharply/);
  assert.throws(()=>buildProgram(c,{...params,proposalLocks:undefined}),/anchors bend too sharply/);
  const {tool,q,graph,notes,design}=verified(c);
  assert.deepEqual(design.drafting!.variables,c.tool.variables);
  assert.equal(design.drafting!.checks[0].residual,0);
  const expected=structuredClone(c.tool);
  delete expected.joins![3].gap;
  expected.joins![0].gap=80;
  assert.deepEqual(tool,expected);
  assert.match(notes.join(' '),/80 mm .*panel\.1\.e4 .*panel\.1\.e1/);
  const [opening]=graph.openings;
  assert.equal(graph.openings.length,1);
  const [left,right,closure]=graph.joins.filter(j=>j.id.startsWith('S1'));
  assert.equal(closure.step,opening.step);
  assert.deepEqual(closure.a,opening.refs[0]);
  assert.deepEqual([closure.a.copy,closure.b.copy],[0,1]);
  for(const bank of ['a','b'] as const){
    close(measureRef(left[bank],q.pieces[0]),35);
    close(measureRef(right[bank],q.pieces[0]),35);
    close(measureRef(closure[bank],q.pieces[0]),80);
  }
  const steps=q.techPack.assemblySteps.map(s=>s.title);
  assert.equal(steps.at(-1),closure.step);
  assert.ok(graph.joins.every(j=>j===closure||steps.includes(j.step)&&steps.indexOf(j.step)<steps.indexOf(closure.step)));
});

test('named stops, reverse walks, notches and a different partner order retain the original access rejection',()=>{
  const c=curved();
  for(const request of ['Use the fourth seam.', 'Leave this one unsewn.', 'At e4 only.', 'Backstitch at my stops.']){
    assert.throws(()=>buildProgram(c,{...params,request}),/anchors bend too sharply/);
  }
  const wrong=curved(),target=wrong.tool.joins![0];
  [target.a,target.b]=[target.b,target.a];
  assert.throws(()=>buildProgram(wrong,params),/anchors bend too sharply/);
  const opposed=curved();
  opposed.tool.joins![0].orientation='opposite';
  assert.throws(()=>buildProgram(opposed,params),/anchors bend too sharply/);
  c.tool.joins![0].notches=[{id:'register',at:75}];
  assert.throws(()=>buildProgram(c,params),/anchors bend too sharply/);
});

test('a new opening must pass full anchor margins and the material stack minimum without shrinking',()=>{
  // 94 mm would pass the historic single-edge check at 6 mm per end,
  // but leaves 7 mm instead of the required 8 mm on each end.
  const narrow=curved(94);
  assert.throws(()=>buildProgram(narrow,params),/anchors bend too sharply/);
  const bulky=curved();
  bulky.tool.turning={stackMm:20,toolDiameterMm:30};
  assert.throws(()=>buildProgram(bulky,params),(e:unknown)=>e instanceof DraftConstraint&&
    e.report.constraint==='turning-gap'&&e.report.expected!>80&&e.report.actual===80);
  assert.equal(bulky.tool.joins![3].gap,80);
});

test('four omitted quarter circles register only on congruent faces, retaining overlay, zip and order',()=>{
  const c=rounded();
  assert.throws(()=>compileProgram(c.tool,c,8),/Join or finish skin/);
  const {tool,graph,q,design,notes}=verified(c);
  assert.match(notes.join(' '),/four missing rounded corners/);
  assert.deepEqual(tool.joins!.slice(0,5),c.tool.joins!.map((j,i)=>i?{...j,orientation:'same'}:j));
  assert.ok(design.joins.slice(0,8).every(j=>j.overlay));
  assert.equal(design.joins[8].zipperMm,114);
  assert.ok(design.joins.every(j=>j.orientation==='same'));
  assert.equal(design.joins.length,16);
  const names=['topRight','bottomRight','bottomLeft','topLeft'];
  assert.deepEqual(design.joins.slice(-4).map(j=>[j.a.edge,j.b.edge]),names.map(e=>[e,e]));
  for(const {a,b} of graph.joins.slice(-4)){
    const ma=measureRef(a,q.pieces.find(p=>p.pieceKey===a.piece)!);
    const mb=measureRef(b,q.pieces.find(p=>p.pieceKey===b.piece)!);
    close(ma,18*Math.PI/2,.01);
    close(ma,mb);
  }
});

test('a deliberate corner opening, one unmatched side or an explicitly reversed pairing blocks completion',()=>{
  const c=rounded();
  assert.throws(()=>buildProgram(c,{...params,request:'Leave the rounded corners open.'}),/Join or finish skin/);
  c.tool.joins![2].orientation='opposite';
  assert.throws(()=>buildProgram(c,params),/Join or finish skin/);
  const missing=rounded();
  missing.tool.joins!.pop();
  assert.throws(()=>buildProgram(missing,params),/Join or finish skin/);
});

test('a revision cannot reinterpret an earlier access location or fill in earlier corner decisions',()=>{
  assert.throws(()=>buildProgram(curved(),{...params,isRevision:true}),/anchors bend too sharply/);
  assert.throws(()=>buildProgram(rounded(),{...params,isRevision:true}),/Join or finish skin/);
  assert.throws(()=>buildProgram(curved(),{...params,request:'E1 must stay continuous.'}),/anchors bend too sharply/);
});

test('equal seam lengths do not establish coincidence if an arc curves the other way',()=>{
  const c=curved(),[front]=c.tool.panels;
  const back=structuredClone(front);
  front.copies=back.copies=1;
  back.id='reverse';
  back.points![4][2]='-pi';
  c.tool.panels.push(back);
  for(const j of c.tool.joins!){
    j.b=j.b.replace('panel.2','reverse.1');
    j.orientation='same';
  }
  assert.throws(()=>buildProgram(c,params),/anchors bend too sharply/);
});

test('a target already carrying an overlay cannot receive the inferred opening',()=>{
  const c=curved();
  c.tool.panels.push({id:'support',form:'rect',size:[150,20],material:'Interfacing'});
  c.tool.joins!.unshift({a:'support.top',b:'panel.2.e1',kind:'overlay'});
  c.tool.finishes=[{edge:'support.right:left',how:'finish'}];
  assert.throws(()=>buildProgram(c,params),/anchors bend too sharply/);
});
