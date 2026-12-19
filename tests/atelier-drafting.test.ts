import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {compileProgram,ConstraintConflict,programGrammar,programTool,type ProgramTool} from '../src/engineering/program';
import {curveLength,parameterAt,station,intersection,tangent,trim,walk,type Curve} from '../src/engineering/curves';
import type {Panel,Shape} from '../src/engineering/programSchema';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {pt} from '../src/local/developable/geometry';
import {measureRef} from '../src/local/graphBuilder';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {authoredStudy,unnamedStudy,unnamedDraft,referenceSpan} from './fixtures/unnamedStudy';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const dims={width:240,height:140,depth:45};
const bind=(edge:string)=>({edge,how:'bind' as const});
const near=(actual:number,target:number,tolerance=.001)=>
  assert.ok(Math.abs(actual-target)<=tolerance,actual+' vs '+target+' ± '+tolerance);
function compile(tool:ProgramTool,d=dims) {
  return compileProgram(tool,d,8);
}
function draft(tool:ProgramTool,d=dims) {
  const spec=programSpec({...d,title:'Study',color:'#243140',material:'canvas',tool},'mm','prompt');
  const p=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(p),[]);
  return p;
}
const record=(tool:ProgramTool)=>compile(tool).drafting!;
const single=(panel:Panel):ProgramTool=>({method:'program',panels:[panel],finishes:[bind(panel.id+'.all')]});

test('a nested method authored on a blank project walks a changed contour, both copies, lining and opening',()=>{
  assert.doesNotMatch(programGrammar,/184\.00|Study|"method":"program"|\bexample\b/i);
  for (const [width,height,depth,dip,mirror] of [[240,140,45,0,false],[240,140,45,32,false],
    [210,190,40,18,true],[295,235,65,55,false]] as const) {
    const d={width,height,depth};
    const input=authoredStudy(dip,undefined,mirror);
    const p=draft(input,d);
    const saved=readProjectJson(JSON.stringify(p));
    assert.deepEqual(exportBlockers(saved),[]);
    const config=saved.draftSpec!.componentDesign!,log=config.drafting!;
    const span=referenceSpan(dip,width-70);
    const face=saved.pieces.find(p=>p.pieceKey==='one_face')!;
    const wall=saved.pieces.find(p=>p.pieceKey==='one_r_band')!;
    near(face.widthMm,width);
    near(face.heightMm,height);
    near(wall.widthMm,70+span+2*height+width,.02);
    near(wall.heightMm,depth);
    const top=log.inspection!.find(i=>i.panel==='one_face')!.intervals.find(s=>s.name==='dip')!;
    near(top.mm,span,.01);
    const copies=log.notches.filter(n=>n.panel==='one_face');
    assert.deepEqual(copies.map(n=>n.copy),[0,1]);
    for (const n of copies) near((mirror?wall.widthMm-n.distanceMm:n.distanceMm)-35,span/2,.01);
    const zip=config.features!.find(f=>f.kind==='zip')!;
    near(zip.lengthMm,span,.01);
    near(zip.centerMm!,mirror?35+span/2:wall.widthMm-35-span/2,.01);
    assert.equal(face.cutQty,2);
    assert.equal(saved.pieces.filter(p=>p.fabricZone==='Lining'&&p.pieceKey.startsWith('at-lining')).length,2);
    assert.deepEqual(log.methods[1].dependencies,['wrapRail']);
    assert.deepEqual(log.calls[0].handles,['one_face','one_r_band']);
    assert.ok(log.checks.every(c=>Math.abs(c.residual)<=c.tolerance));
    assert.ok(log.resources.cuts===8 && log.resources.expandedBytes!>log.resources.bytes);
    assert.ok(log.dependencies.some(node=>node.id==='panel.one_r_band'&&node.reads.includes('panel.one_face')));
    assert.deepEqual(compile(log.source,d),config);
    const svg=buildStandaloneSvg(saved,{showSeamAllowance:true,multiSize:false});
    assert.ok(svg.includes(face.seamAllowancePathD)&&svg.includes(wall.seamAllowancePathD));
  }
});

test('adding a hinge changes active seams, clearance, hardware and sequence, keeping the shell and matching strip',()=>{
  const [base,hinged]=[undefined,24].map(h=>unnamedDraft(32,h));
  for (const p of [base,hinged]) assert.deepEqual(exportBlockers(p),[]);
  const [a,b]=[base,hinged].map(p=>p.constructionGraph!.sizes[0]);
  const subject=hinged.draftSpec!.componentDesign!;
  near(referenceSpan(32),184.0076,.0001);
  near(subject.drafting!.notches[0].distanceMm-35,92.0038,.01);
  assert.equal(a.openings.length,1);
  assert.equal(b.openings.length,2);
  assert.ok(b.joins.length>a.joins.length);
  assert.equal(subject.motion!.filter(m=>m.kind==='zip').length,2);
  assert.ok(subject.motion!.find(m=>m.kind==='hinge')!.clearanceMm>0);
  assert.ok(hinged.techPack.notions.some(n=>n.item.includes('zipper')&&n.quantity==='2'));
  assert.ok(hinged.techPack.assemblySteps.some(s=>s.instruction.includes('bridge')));
  for (const id of ['face','band'])
    assert.equal(base.pieces.find(p=>p.pieceKey===id)!.pathD,hinged.pieces.find(p=>p.pieceKey===id)!.pathD);
  assert.throws(()=>unnamedDraft(32,16));
  const face=(unnamedStudy().tool as ProgramTool).panels[0];
  const stale:ProgramTool={method:'program',lets:{dipMm:32,margin:35,chord:'width-2*margin'},
    panels:[{...face,copies:1,mirror:false},{id:'mate',form:'rect',size:[170,45]}],
    joins:[{a:'face.dip',b:'mate.top'}],finishes:[bind('face.lead'),bind('face.trail:left'),bind('mate.right:left')]};
  assert.throws(()=>compile(stale),/184\.00.*170 mm/);
  stale.panels[1].size=['walk(face.dip)',45];
  near(draft(stale).pieces[1].widthMm,184.0076,.01);
});

test('curve subdivision preserves exact tangents, walked stations and arc direction independently of tessellation',()=>{
  const curves:Curve[]=[
    {start:pt(0,0),edge:{kind:'cubic',id:'a',control1:pt(54,-83),control2:pt(116,85),to:pt(200,0)}},
    {start:pt(0,0),edge:{kind:'quadratic',id:'b',control:pt(44,110),to:pt(192,0)}},
    {start:pt(0,0),edge:{kind:'arc',id:'c',center:pt(88,0),radians:-Math.PI,to:pt(176,0)}},
  ];
  for (const c of curves) {
    const mm=curveLength(c),at=mm*.3125,t=parameterAt(c,at);
    near(curveLength(c,t),at,.00001);
    const [l]=trim([c],0,at),[r]=trim([c],at,mm);
    near(walk([l,r]),mm,.00001);
    const angle=(v:ReturnType<typeof tangent>)=>Math.atan2(v.y,v.x);
    near(angle(tangent(l,1)),angle(tangent(r,0)),1e-8);
    near(station([c],at).x,l.edge.to.x,.00001);
  }
  assert.deepEqual(intersection([pt(0,1),pt(5,1)],[pt(3,0),pt(3,8)]),pt(3,1));
  assert.throws(()=>intersection([pt(0,1),pt(5,1)],[pt(1,1),pt(3,1)]),/overlap/);
  assert.throws(()=>intersection([pt(0,1),pt(5,1)],[pt(0,0),pt(2,2),pt(4,0)]),/more than once/);
});

test('a measured trim can be joined, split twice and mirrored while keeping a notch on each matched copy',()=>{
  const tool:ProgramTool={method:'program',panels:[
    {id:'origin',form:'rect',size:[200,80]},
    {id:'copy',form:'path',start:[0,0],path:[
      {id:'span',op:'trace',edge:'origin.top',from:20,to:180},
      {id:'rest',op:'polyline',points:[[160,50],[0,50],[0,0]]},
    ],transforms:[
      {op:'split',edge:'span',at:50,ids:['left','right']},
      {op:'join',edges:['left','right'],id:'whole'},
      {op:'split',edge:'whole',at:100,ids:['first','last']},
      {op:'mirror',a:[80,0],b:[80,50]},
      {op:'rotate',center:[0,0],radians:'pi/2'},
      {op:'translate',by:[90,10]},
    ]},
  ],joins:[{a:'origin.top',b:'copy.span',kind:'gather',ratio:1.25,notches:[{id:'reference',at:70}]}],
  finishes:[bind('origin.right:left'),bind('copy.rest')],
  constraints:[
    {id:'leftLength',unit:'mm',actual:'walk(copy.left)',target:50,tolerance:.01},
    {id:'rightLength',unit:'mm',actual:'walk(copy.right)',target:110,tolerance:.01},
    {id:'copyWidth',unit:'mm',actual:'walk(copy.whole)',target:160,tolerance:.01},
    {id:'angle',unit:'rad',actual:'angleAt(copy.span,80)',target:'pi/2',tolerance:.0001},
    {id:'originStation',unit:'mm',actual:'xAt(copy.span,80)',target:90,tolerance:.01},
    {id:'topCorner',unit:'mm',actual:'crossY(origin.top,origin.right)',target:0,tolerance:.01},
  ]};
  const sut=draft(tool);
  const log=sut.draftSpec!.componentDesign!.drafting!;
  near(log.notches[1].distanceMm,104);
  assert.ok(sut.pieces.every(p=>p.constructionMarks?.some(m=>m.label==='reference')));
  const bad=structuredClone(tool);
  const op=bad.panels[1].transforms![1];
  if (op.op==='join') op.edges.reverse();
  assert.throws(()=>compile(bad),/adjacent/);
});

test('offsets preserve arcs, approximate smooth Béziers and reject collapsed or intersecting profiles',()=>{
  for (const mm of [-8,12]) {
    const circle=single({id:'c',form:'disc',size:[180],transforms:[{op:'offset',mm}]});
    near(record(circle).inspection![0].intervals[0].mm,(90+mm)*2*Math.PI);
    const ellipse=single({id:'e',form:'ellipse',size:[220,155],transforms:[{op:'offset',mm}]});
    const before=single({id:'e',form:'ellipse',size:[220,155]});
    near(record(ellipse).inspection![0].intervals[0].mm-record(before).inspection![0].intervals[0].mm,2*Math.PI*mm,.01);
  }
  for (const p of [
    {id:'bad',form:'rect',size:[80,100],transforms:[{op:'offset',mm:-42}]},
    {id:'bad',form:'disc',size:[100],transforms:[{op:'offset',mm:-50}]},
    {id:'bad',form:'path',points:[[0,0],[100,0],[100,100],[60,100],[60,30],[40,30],[40,100],[0,100]],
      transforms:[{op:'offset',mm:12}]},
  ] satisfies Panel[]) assert.throws(()=>compile(single(p)),/collaps|cross/);
});

const cap:ProgramTool={method:'program',panels:[
  {id:'cap',form:'path',start:[0,0],path:[{op:'quadratic',id:'crown',control:[75,'-rise'],to:[150,0]},
    {op:'line',id:'base',to:[0,0]}]},
  {id:'arm',form:'rect',size:[150,75]}],
  variables:[{id:'rise',unit:'mm',value:0,min:0,max:85}],
  constraints:[{id:'sewLength',unit:'mm',actual:'walk(cap.crown)',target:156,tolerance:.0001}],
  joins:[{a:'cap.crown',b:'arm.top',kind:'ease',ratio:'156/150',toleranceMm:.1,
    notches:[{id:'start',at:30,mate:30},{id:'stop',at:126,mate:120}]}],
  finishes:[bind('cap.base'),bind('arm.right:left')],
};

test('a bracketed length solver concentrates designed ease above the notches and reports locked conflicts',()=>{
  const p=draft(cap),graph=p.constructionGraph!.sizes[0],log=p.draftSpec!.componentDesign!.drafting!;
  assert.ok(log.resources.evaluations>1&&log.resources.evaluations<=180);
  near(log.checks[0].actual,156,.0001);
  const lengths=graph.joins.map(j=>[measureRef(j.a,p.pieces[0]),measureRef(j.b,p.pieces[1])]);
  for (const [i,mm] of [30,96,30].entries()) near(lengths[i][0],mm,.02);
  for (const [i,mm] of [30,90,30].entries()) near(lengths[i][1],mm,.02);
  assert.deepEqual(graph.joins.map(j=>j.mechanics),['match','ease','match']);
  const impossible=structuredClone(cap);
  Object.assign(impossible.variables![0],{value:10,locked:true});
  impossible.variables!.push({id:'unrelated',unit:'mm',value:30,min:25,max:60});
  assert.throws(()=>compile(impossible),e=>e instanceof ConstraintConflict&&
    e.conflicts[0].id==='sewLength'&&e.locked[0]==='rise'&&e.movable.length===0);
  const wrong=structuredClone(cap);
  wrong.joins![0].notches![0].mate=20;
  assert.throws(()=>compile(wrong),/local ease/);
});

test('coupled walks solve only free controls and leave locked values unchanged',()=>{
  const contour=(id:string,control:string):Panel=>({id,form:'path',points:[[0,0],['w/2',control,'w',0],[0,0]]});
  const tool:ProgramTool={method:'program',panels:[contour('a','-rise'),contour('b','-rise-extra')],
    variables:[{id:'w',value:120,min:80,max:150,locked:true,unit:'mm'},
      {id:'rise',value:65,min:1,max:150,unit:'mm'},{id:'extra',value:20,min:0,max:110,unit:'mm'}],
    constraints:[{id:'front',actual:'walk(a.e1)',target:150,tolerance:.0001,unit:'mm'},
      {id:'back',actual:'walk(b.e1)',target:180,tolerance:.0001,unit:'mm'}],
    joins:[{a:'a.e2',b:'b.e2'}],finishes:[bind('a.e1'),bind('b.e1')]};
  const log=record(tool);
  const [w,u,v]=log.variables.map(q=>q.value);
  assert.equal(w,120);
  // Independent closed form of the symmetric quadratic arc length.
  const integral=(h:number)=>Math.hypot(w,2*h)/2+w*w*Math.asinh(2*h/w)/(4*h);
  near(integral(u),150,.0001);
  near(integral(u+v),180,.0001);
  assert.ok(log.resources.evaluations<180);
  tool.variables![2].max=21;
  assert.throws(()=>compile(tool),ConstraintConflict);
});

test('shaping operations change the raw cut, true the folded interval and attach a measured mate',()=>{
  const shapes:Shape[]=[
    {op:'dart',edge:'top',at:85,amount:30,depth:90},
    {op:'pleat',edge:'top',at:70,amount:64},
    {op:'tuck',edge:'top',at:77,amount:16},
    {op:'gather',edge:'top',amount:90},
    {op:'spread',edge:'top',at:130,amount:35},
  ];
  for (const shape of shapes) {
    const tool:ProgramTool={method:'program',panels:[
      {id:'field',form:'rect',size:['width','height'],shape},
      {id:'mate',form:'rect',size:['folded(field.top)','depth']}],
      joins:[{a:'field.top',b:'mate.top'}],finishes:[bind('field.right:left'),bind('mate.right:left')]};
    const p=draft(tool),s=p.draftSpec!.componentDesign!.drafting!.shaping![0];
    const amount=Number(shape.amount);
    near(s.rawMm,dims.width+amount);
    near(s.takeUpMm,shape.op==='spread'?0:amount);
    near(p.pieces[1].widthMm,s.finishedMm);
    assert.ok(p.pieces[0].constructionMarks!.length>=2);
    assert.ok(p.techPack.assemblySteps.some(step=>step.title.startsWith('Shape field')));
    if (shape.op==='dart') assert.equal(p.pieces[0].darts.length,1);
    if (shape.op==='spread') near(s.finishedMm,dims.width+amount);
    else near(s.finishedMm,dims.width);
  }
  for (const op of ['casing','hem'] as const) {
    const tool:ProgramTool={method:'program',panels:[{id:'field',form:'rect',size:[240,150],shape:{op,edge:'top',amount:28}}],
      finishes:[bind('field.right:left')],states:[{id:'turn',edge:'field.top',from:'flat',to:'folded'}]};
    const p=draft(tool);
    near(Math.min(...p.pieces[0].seamAllowanceVerticesMm!.map(q=>q.y)),-28);
    assert.ok(p.pieces[0].constructionMarks!.some(m=>m.label.toLowerCase().includes(op)));
  }
});

test('method repetition is scoped, versioned and bounded with explicit edge and feature effects',()=>{
  const tool:ProgramTool={
    method:'program',panels:[],
    methods:[{op:'define_method',id:'tile',version:3,inputs:{w:'mm'},effects:['cut','finish','feature','state'],
      preconditions:[{id:'minSpan',actual:'w',target:100,unit:'mm',tolerance:.01,relation:'atLeast'}],
      body:{panels:[{id:'piece',form:'rect',size:['w+10*i',160]}],
        finishes:[{edge:'piece.top',how:'hem',allowance:15},bind('piece.bottom')],
        features:[{kind:'interfacing',panel:'piece',thicknessMm:'w/300'}],
        states:[{id:'fold',edge:'piece.top',from:'flat',to:'folded'}]},
      checks:[{id:'total',actual:'walk(piece.top)',target:'w+10*i',unit:'mm',tolerance:.01}]}],
    calls:[{op:'apply_method',id:'tile',as:'r',targets:{},values:{w:{unit:'mm',value:115}},repeat:3}],
    joins:[{a:'r_1_piece.right',b:'r_2_piece.left'},{a:'r_2_piece.right',b:'r_3_piece.left'}],
    finishes:[bind('r_1_piece.left'),bind('r_3_piece.right')],
  };
  const {drafting,features}=compile(tool);
  assert.equal(features?.length,3);
  assert.equal(drafting?.methods[0].version,3);
  assert.deepEqual(drafting?.calls.map(c=>c.as),['r_1','r_2','r_3']);
  assert.deepEqual(drafting?.checks.filter(c=>c.id.endsWith('_total')).map(c=>c.actual),[125,135,145]);
  const rejects=(change:(input:ProgramTool)=>void,message?:RegExp)=>{
    const other=structuredClone(tool);
    change(other);
    assert.throws(()=>compile(other),message??/./);
  };
  rejects(p=>p.methods![0].effects.splice(2,1),/Undeclared effect feature/);
  rejects(p=>p.methods![0].body.calls=[p.calls![0]],/recursion/);
  rejects(p=>p.calls![0].values.w.unit='rad',/requires mm/);
  rejects(p=>p.calls![0].values.w.value=90,/minSpan/);
  rejects(p=>p.calls![0].values.w.value='atan2(3,4)',/units/);
  rejects(p=>p.methods![0].body.panels[0].size=['privateSpan',100],/Undeclared measurement/);
  rejects(p=>p.methods![0].body.features![0].panel='external',/Undeclared panel/);
  rejects(p=>delete p.methods![0].body.features![0].panel,/target panel/);
  rejects(p=>p.methods![0].body.states![0].to='closed',/matching sewing/);
  rejects(p=>p.calls![0].repeat=17);
  rejects(p=>p.methods![0].version=0);
  rejects(p=>p.calls![0].values.w.value='walk(r_1_piece.top)',/circular/);
});

test('cross-group claims survive 70 cuts, with strictly separate optional items and global limits',()=>{
  function series(groups:number,copies:number):ProgramTool {
    const group=(i:number)=>{
      const id='p'+i;
      return {id:'g'+i,panels:[{id,form:'rect' as const,size:[120,95],copies}],
        joins:[{a:id+'.*.right',b:id+'.next.left'},...(i?[{a:'p'+(i-1)+'.*.bottom',b:id+'.*.top'}]:[])],
        finishes:[...(i===0?[bind(id+'.*.top')]:[]),...(i===groups-1?[bind(id+'.*.bottom')]:[])]};
    };
    return {method:'program',panels:[],groups:Array.from({length:groups},(_,i)=>group(i))};
  }
  const source=series(5,14);
  const design=compile(source);
  assert.equal(design.drafting!.resources.cuts,70);
  assert.equal(design.drafting!.groups.length,5);
  assert.equal(design.joins.filter(j=>j.a.panel!==j.b.panel).length,56);
  assert.deepEqual(compile(design.drafting!.source),design);
  const duplicate=structuredClone(source);
  duplicate.joins=[{a:'p0.1.bottom',b:'p4.1.top'}];
  assert.throws(()=>compile(duplicate),/used twice/);
  assert.throws(()=>compile(series(7,16)),/physical cuts/);
  source.groups!.push({id:'free',detachable:true,panels:[{id:'part',form:'rect',size:[85,65]}],finishes:[bind('part.all')]});
  assert.deepEqual(compile(source).drafting!.separate,['part']);
  source.groups!.at(-1)!.detachable=false;
  assert.throws(()=>compile(source),/detached/);
});

test('reject invalid units, concealed operations, aliases, unbounded data, cycles and undersampled parametric paths',()=>{
  const base=single({id:'field',form:'rect',size:['width','height']});
  for (const [expr,why] of [
    ['atan2(3,4)','angle as length'],['width*height','area as length'],['width/height','ratio as length'],
    ['sin(width)','length as angle'],['walk(field.top)','self measurement'],['readFile(secret)','file access'],
    ['fetch(1)','network'],['eval(1)','execution'],['constructor(1)','prototype access'],
  ]) {
    const tool=structuredClone(base);
    tool.panels[0].size![0]=expr;
    assert.throws(()=>compile(tool),why);
  }
  assert.throws(()=>compile({...base,lets:JSON.parse('{"__proto__":2}')}),/Unsafe/);
  const cyclic:Record<string,unknown>={...base};
  cyclic.inject=cyclic;
  assert.throws(()=>compile(cyclic as ProgramTool),/circular/);
  assert.throws(()=>compile({...base,panels:Array(10000).fill(base.panels[0])}),/oversized/);
  assert.throws(()=>programTool.parse({...base,states:[{id:'x',edge:'field.top',from:'open',to:'folded',code:'ignored'}]}));
  const study=unnamedStudy().tool as ProgramTool;
  const dip=study.panels[0].path![1];
  if (dip.op==='parametric') dip.steps=1;
  assert.throws(()=>compile(study),/increase steps/);
  const excessive=authoredStudy();
  excessive.calls![0].repeat=16;
  assert.throws(()=>compile(excessive),/count|work|limit/i);
  const impossible=authoredStudy();
  assert.throws(()=>compile(impossible,{...dims,depth:30}),/one_r_depthClear/);
});

test('editing stored decisions or removing a method-generated join invalidates output after reopen',()=>{
  const p=draft(authoredStudy(32,24));
  for (const tamper of [
    (q:typeof p)=>q.draftSpec!.componentDesign!.drafting!.checks[0].actual++,
    (q:typeof p)=>q.draftSpec!.componentDesign!.drafting!.calls[0].handles.shift(),
    (q:typeof p)=>q.draftSpec!.componentDesign!.joins.pop(),
    (q:typeof p)=>q.constructionGraph!.sizes[0].joins.pop(),
  ]) {
    const copy=structuredClone(p);
    tamper(copy);
    let blockers:string[];
    try {blockers=exportBlockers(readProjectJson(JSON.stringify(copy)));}
    catch {continue;}
    assert.ok(blockers.length);
  }
});

test('nested methods may consume earlier outputs, with no undeclared captures or hidden cycles',()=>{
  const tool:ProgramTool={method:'program',panels:[],methods:[
    {op:'define_method',id:'makeProfile',version:1,inputs:{span:'mm'},effects:['cut'],preconditions:[],checks:[],
      body:{panels:[{id:'ab',form:'rect',size:['span','height']}]}},
    {op:'define_method',id:'carry',version:1,inputs:{span:'mm'},effects:['cut','join','finish'],preconditions:[],
      body:{calls:[{op:'apply_method',id:'makeProfile',as:'m',targets:{},values:{span:{unit:'mm',value:'span'}}}],
        lets:{size:'walk(m_ab.top)'},panels:[{id:'other',form:'rect',size:['size',25]}],
        joins:[{a:'m_ab.top',b:'other.top'}],
        finishes:[bind('m_ab.right:left'),bind('other.right:left')]},
      checks:[{id:'mate',actual:'walk(other.top)',target:'size',unit:'mm',tolerance:.01}]},
  ],calls:[{op:'apply_method',id:'carry',as:'main',targets:{},values:{span:{unit:'mm',value:'width-20'}}}]};
  const log=record(tool);
  assert.equal(log.calls[1].values!.span.value,220);
  assert.deepEqual(log.inspection!.map(p=>p.panel),['main_m_ab','main_other']);
  tool.methods![1].body.calls![0].values.span.value='walk(other.top)';
  assert.throws(()=>compile(tool),/circular/);
});

test('opposite references share zipper state and a closed turning gap cannot reopen',()=>{
  const tool:ProgramTool={method:'program',panels:[{id:'s',form:'rect',copies:2,size:[210,170]}],
    joins:[{a:'s.1.top',b:'s.2.top',zip:210},{a:'s.1.right:left',b:'s.2.right:left',orientation:'same'}],
    states:[{id:'set',from:'flat',to:'closed',edge:'s.1.top'},{id:'pull',from:'closed',to:'open',edge:'s.2.top'}]};
  assert.deepEqual(record(tool).states,tool.states);
  tool.states![1].from='flat';
  assert.throws(()=>compile(tool),/Invalid starting state/);
  tool.states![1].from='closed';
  tool.joins![0]={a:'s.1.top',b:'s.2.top',gap:80};
  assert.throws(()=>compile(tool),/No matching sewing action/);
});

test('a tuck removes the same width from both sewn ends and trued hems follow angled side seams',()=>{
  const tool:ProgramTool={method:'program',panels:[
    {id:'panel',form:'rect',size:['width','height'],shape:{op:'tuck',edge:'top',at:85,amount:24}},
    {id:'mate',form:'rect',size:['folded(panel.bottom)',30]}],
    joins:[{a:'mate.top',b:'panel.bottom'}],
    finishes:[bind('mate.right:left'),bind('panel.top:right'),bind('panel.left')]};
  const p=draft(tool);
  near(p.pieces[1].widthMm,240);
  const flared:ProgramTool={method:'program',panels:[{id:'panel',form:'path',points:[[40,0],[180,0],[220,120],[0,120]],
    shape:{op:'hem',edge:'e3',amount:25}}],finishes:[bind('panel.e1:e2'),bind('panel.e4')]};
  const hem=draft(flared);
  const mark=hem.pieces[0].constructionMarks!.find(m=>m.label==='Hem stitching')!;
  near(mark.points[0].x,215);
  near(mark.points[1].x,5);
});

test('declared input dimensions stay at their typed values when a program has no equation',()=>{
  const tool:ProgramTool={
    method:'program',panels:[{id:'leaf',form:'rect',size:['span','fall']}],
    finishes:[bind('leaf.all')],
    variables:[{id:'span',value:148,unit:'mm',min:120,max:180},
      {id:'fall',value:210,unit:'mm',min:140,max:220}],
  };
  const snapshot=structuredClone(tool);
  const log=record(tool);
  assert.deepEqual(log.variables.map(p=>[p.value,p.locked]),[[148,true],[210,true]]);
  assert.deepEqual(log.checks,[]);
  assert.equal(log.resources.evaluations,1);
  assert.deepEqual(tool,snapshot);
  assert.equal(draft(tool).pieces[0].widthMm,148);
  tool.variables![0].value=112;
  assert.throws(()=>compile(tool),/inside its declared bounds/);
});

test('duplicate literal seeds normalize without replacing computed relationships or losing units',()=>{
  const tool:ProgramTool={...structuredClone(cap),lets:{rise:'0.00'}};
  const log=record(tool);
  near(log.checks[0].actual,156,.0001);
  assert.ok(log.variables[0].value>0);
  assert.equal(log.source.lets?.rise,'0.00');
  for(const value of ['0*height','1','walk(arm.top)',5]){
    tool.lets!.rise=value;
    assert.throws(()=>compile(tool),/Duplicate measurement/);
  }
  tool.lets!.rise=0;
  tool.variables!.push({...tool.variables![0]});
  assert.throws(()=>compile(tool),/Duplicate measurement/);
});
