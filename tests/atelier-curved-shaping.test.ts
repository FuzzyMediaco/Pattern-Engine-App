import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import type {Panel,Shape} from '../src/engineering/programSchema';
import {programSpec} from '../src/engineering/workspace';
import {curveLength,curves,splitCurve,walk,type Curve} from '../src/engineering/curves';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {distance,geometryPath,pt} from '../src/local/developable/geometry';
import {offsetBoundaries} from '../src/local/offsetBoundaries';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const dims={width:220,height:180,depth:40};
const finish=(edge:string)=>({edge,how:'finish' as const});
const near=(actual:number,target:number,tolerance=.001)=>
  assert.ok(Math.abs(actual-target)<=tolerance,actual+' vs '+target+' ± '+tolerance);
const compile=(tool:ProgramTool)=>compileProgram(tool,dims,8);
function draft(tool:ProgramTool) {
  const spec=programSpec({...dims,title:'Curve study',color:'#243140',material:'canvas',tool},'mm','prompt');
  const p=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(p),[]);
  const saved=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(saved),[]);
  return saved;
}
const ref:Curve={start:pt(198,176),edge:{kind:'cubic',id:'hem',control1:pt(130,215),control2:pt(75,155),to:pt(14,170)}};
const profile=(shape:Shape):Panel=>({
  id:'leaf',form:'path',start:[0,0],shape,path:[
    {op:'line',id:'top',to:[220,0]},
    {op:'cubic',id:'east',control1:[245,65],control2:[224,123],to:[212,160]},
    {op:'line',id:'bevel',to:[198,176]},
    {op:'cubic',id:'hem',control1:[130,215],control2:[75,155],to:[14,170]},
    {op:'line',id:'point',to:[0,155]},
    {op:'quadratic',id:'west',control:[-24,65],to:[0,0]},
  ],
});
const alone=(panel:Panel):ProgramTool=>({method:'program',panels:[panel],finishes:[finish('leaf.all')]});
const paired=(panel:Panel,reverse=false):ProgramTool=>({method:'program',panels:[
  panel,{id:'head',form:'rect',size:['folded(leaf.top)',35]},
  {id:'tail',form:'rect',size:['folded(leaf.hem)',35]}],
  joins:[{a:'leaf.top',b:'head.top'},reverse?{a:'tail.top',b:'leaf.hem'}:{a:'leaf.hem',b:'tail.top'}],
  finishes:['leaf.east:bevel','leaf.point:west','head.right:left','tail.right:left'].map(finish)});
const tuck:Shape={op:'tuck',edge:'top',at:85,amount:24};

test('tuck on a six-edge outline walks the trued opposite curve and both dedicated mates in either order',()=>{
  for (const reverse of [false,true]) {
    const panel=profile(tuck);
    if (reverse) panel.transforms=[{op:'rotate',center:[0,0],radians:'pi/2'},{op:'translate',by:[300,-55]}];
    const saved=draft(paired(panel,reverse));
    const leaf=saved.pieces[0],shape=saved.draftSpec!.componentDesign!.drafting!.shaping![0];
    const rail=shape.crossing!.intervals;
    const exit=curves(leaf.geometry!).filter(c=>c.edge.id.startsWith('hem_'));
    assert.deepEqual(exit.map(c=>c.edge.kind),Array(4).fill('cubic'));
    near(rail.reduce((sum,p)=>sum+p.foldedMm,0),curveLength(ref));
    near(rail.reduce((sum,p)=>sum+p.mm,0),walk(exit));
    near(curveLength(exit[1]),curveLength(exit[2]));
    assert.ok(curveLength(exit[1])>12.01);
    near(saved.pieces[1].widthMm,220);
    near(saved.pieces[2].widthMm,curveLength(ref));
    near(shape.rawMm,244);
    const [a,f,b]=shape.marks;
    near(distance(a.to,exit[2].edge.to),0);
    near(distance(f.to,exit[2].start),0);
    near(distance(b.to,exit[0].edge.to),0);
    near(distance(a.from,a.to),distance(b.from,b.to));
    assert.ok(Math.abs(distance(f.from,f.to)-distance(a.from,a.to))>1);
    for (const t of [0,.1,.31,.5,.86,1]) {
      const p=splitCurve(exit[1],1-t)[0].edge.to,q=splitCurve(exit[2],t)[0].edge.to;
      const mid=pt((p.x+q.x)/2,(p.y+q.y)/2);
      near(reverse?mid.y:mid.x,reverse?f.to.y:f.to.x);
      near(reverse?p.x:p.y,reverse?q.x:q.y);
    }
    const graph=saved.constructionGraph!.sizes[0];
    near(graph.measures.find(m=>m.label==='Shape leaf top crossing')!.targetMm,curveLength(ref));
    near(graph.measures.find(m=>m.label==='Shape leaf top crossing flat')!.targetMm,walk(exit));
    const svg=buildStandaloneSvg(saved,{showSeamAllowance:true,multiSize:false});
    assert.ok(svg.includes(geometryPath(leaf.geometry!))&&svg.includes(leaf.seamAllowancePathD));
    assert.ok(leaf.constructionMarks!.some(m=>m.label==='Fold'));
  }
});

test('release and spread move all intervening native curves rigidly, with a walked exit and a single pivot',()=>{
  const right:Curve={start:pt(220,0),edge:{kind:'cubic',id:'east',control1:pt(245,65),control2:pt(224,123),to:pt(212,160)}};
  for (const op of ['pleat','spread'] as const) {
    const saved=draft(paired(profile({op,edge:'top',at:85,amount:24})));
    const path=curves(saved.pieces[0].geometry!);
    const marks=saved.draftSpec!.componentDesign!.drafting!.shaping![0].marks;
    near(curveLength(path.find(c=>c.edge.id==='east')!),curveLength(right));
    near(saved.pieces[1].widthMm,op==='pleat'?220:244);
    near(saved.pieces[2].widthMm,curveLength(ref)+(op==='pleat'?24:0));
    near(distance(marks[0].to,marks.at(-1)!.to),op==='pleat'?24:0);
  }
});

test('dart and gather refit adjacent Bézier sides about their far ends and remeasure the actual walked seam',()=>{
  for (const shape of [{op:'dart',edge:'top',at:76,depth:90,amount:30},
    {op:'gather',edge:'top',amount:76}] satisfies Shape[]) {
    const tool=paired(profile(shape));
    tool.panels.push({id:'side',form:'rect',size:['walk(leaf.east)',38]});
    tool.joins!.push({a:'leaf.east',b:'side.top'});
    tool.finishes![0]=finish('leaf.bevel');
    tool.finishes!.push(finish('side.right:left'));
    const saved=draft(tool),leaf=saved.pieces[0];
    const path=curves(leaf.geometry!);
    const east=path.find(c=>c.edge.id==='east')!;
    assert.equal(east.edge.kind,'cubic');
    assert.equal(path.find(c=>c.edge.id==='west')!.edge.kind,'quadratic');
    near(curveLength(east),saved.pieces[3].widthMm);
    near(saved.pieces[1].widthMm,220);
    near(saved.pieces[2].widthMm,curveLength(ref));
    near(distance(east.start,east.edge.control1)/distance(east.start,east.edge.to),
      Math.hypot(25,65)/Math.hypot(-8,160));
    assert.equal(leaf.darts.length,shape.op==='dart'?1:0);
  }
});

test('a mirrored circular exit retains signed sweep at the wrapped start and the true fold height',()=>{
  const panel:Panel={id:'leaf',form:'path',start:[220,115],shape:tuck,path:[
    {op:'arc',id:'hem',center:[110,115],radians:'pi',to:[0,115]},
    {op:'line',id:'west',to:[0,0]},
    {op:'line',id:'top',to:[220,0]},
    {op:'line',id:'east',to:[220,115]},
  ]};
  for (const mirrored of [false,true]) {
    if (mirrored) panel.transforms=[{op:'mirror',a:[110,0],b:[110,200]}];
    const tool=paired(panel);
    tool.finishes![0]=finish('leaf.east');
    tool.finishes![1]=finish('leaf.west');
    const saved=draft(tool);
    const arc=curves(saved.pieces[0].geometry!).filter(c=>c.edge.kind==='arc');
    assert.equal(arc.length,4);
    for (const c of arc) {
      assert.equal(c.edge.kind,'arc');
      near(distance(c.start,c.edge.center),110);
      assert.ok(c.edge.radians>0);
    }
    const [a,f]=saved.draftSpec!.componentDesign!.drafting!.shaping![0].marks;
    near(distance(a.from,a.to),115+Math.sqrt(110**2-25**2));
    near(distance(f.from,f.to),115+Math.sqrt(110**2-13**2));
    near(saved.pieces[2].widthMm,110*Math.PI);
    near(walk(arc),110*Math.PI+220*(Math.asin(25/110)-Math.asin(13/110)));
  }
});

test('refit preserves signed sweeps of both adjacent circular sides',()=>{
  for (const shape of [{op:'dart',edge:'top',at:112,depth:65,amount:15},
    {op:'gather',edge:'top',amount:55}] satisfies Shape[]) {
    const panel:Panel={id:'leaf',form:'path',shape,points:[
      [0,0],[220,0],[130,0,'pi/2',130,90],[90,90],[90,0,'pi/2',0,0],
    ]};
    panel.shape={...shape,edge:'e1'};
    const saved=draft(alone(panel));
    const path=curves(saved.pieces[0].geometry!);
    for (const id of ['e2','e4']) {
      const arc=path.find(c=>c.edge.id===id)!;
      assert.equal(arc.edge.kind,'arc');
      near(arc.edge.radians,Math.PI/2);
      near(distance(arc.start,arc.edge.center),distance(arc.edge.to,arc.edge.center));
    }
    near(curveLength(path.find(c=>c.edge.id==='e3')!),40);
  }
});

test('ambiguous slashes, corners, a crossing outline, excessive depth and a stale mate all fail closed',()=>{
  const cut=(points:number[][],at=85)=>compile(alone({id:'leaf',form:'path',points,
    shape:{...tuck,op:'tuck',edge:'e1',at,amount:24}}));
  assert.throws(()=>cut([[0,0],[200,0],[200,75],[65,75],[65,110],[200,110],[200,160],[0,160]]),/one exit/);
  assert.throws(()=>cut([[0,0],[200,0],[200,160],[85,180],[0,160]]),/one exit/);
  assert.throws(()=>cut([[0,0],[200,0],[200,160],[90,180],[0,160]]),/same exit/);
  assert.throws(()=>cut([[0,0],[200,0],[0,140],[185,180]]),/uncrossed/);
  assert.throws(()=>compile(alone(profile({op:'dart',edge:'top',at:85,amount:12,depth:230}))),/outside/);
  assert.throws(()=>compile(alone(profile({...tuck,edge:'west'}))),/straight/);
  const mismatched=paired(profile(tuck));
  mismatched.panels[2].size=[220,35];
  assert.throws(()=>compile(mismatched),/match|mm/i);
  const uncut=paired(profile(tuck));
  uncut.finishes=uncut.finishes!.map(f=>({...f,how:'bind'}));
  const spec=programSpec({...dims,title:'Curve study',color:'#243140',material:'canvas',tool:uncut},'mm','prompt');
  assert.ok(exportBlockers(draftLocalPattern(spec)).some(message=>/cutting edge collapses/.test(message)));
});

test('hem and casing intersect the actual arcs and reflect every offset sample up to cut depth',()=>{
  for (const op of ['hem','casing'] as const) {
    const tool:ProgramTool={method:'program',panels:[{id:'leaf',form:'path',
      shape:{op,edge:'e1',amount:30},points:[
        [0,0],[220,0],[130,0,'pi/2',130,90],[90,90],[90,0,'pi/2',0,0],
      ]}],finishes:[finish('leaf.e2:e4')]};
    const saved=draft(tool),leaf=saved.pieces[0];
    const {from,to}=saved.draftSpec!.componentDesign!.drafting!.shaping![0].marks[0];
    const y=op==='hem'?18:25;
    near(from.y,y);
    near(to.y,y);
    near(from.x,90-Math.sqrt(90**2-y**2));
    near(to.x,130+Math.sqrt(90**2-y**2));
    const cut=leaf.seamAllowanceVerticesMm!;
    const tips=cut.filter(p=>Math.abs(p.y+30)<.0001).sort((a,b)=>a.x-b.x);
    assert.equal(tips.length,2);
    near(tips[0].x,90-Math.sqrt(98**2-30**2),.025);
    near(tips[1].x,130+Math.sqrt(98**2-30**2),.025);
    const folds=cut.filter(q=>q.y<-.0001&&q.y>-29.9999);
    assert.ok(folds.length>=12);
    for (const q of folds) assert.ok(cut.some(p=>p.x===q.x&&p.y===-q.y));
    assert.ok(leaf.constructionMarks!.some(m=>m.label.toLowerCase().includes(op)));
  }
});

test('curved hem reflection respects either winding and rejects a doubled-back allowance',()=>{
  const p=[pt(0,0),pt(120,0),pt(124,10),pt(126,20),pt(130,90),pt(-10,90),pt(-6,20),pt(-4,10)];
  const cut=offsetBoundaries(p,[30,0,0,0,0,0,0,0],new Set([0]));
  const reversed=offsetBoundaries([...p].reverse(),[0,0,0,0,0,0,30,0],new Set([6]));
  for (const points of [cut,reversed]) {
    assert.ok(points.some(q=>q.x===-6&&q.y===-20));
    assert.ok(points.some(q=>q.x===124&&q.y===-10));
    near(points.find(q=>q.x>120&&q.y===-30)!.x,126+4/7);
  }
  p[3].y=7;
  assert.throws(()=>offsetBoundaries(p,[30,0,0,0,0,0,0,0],new Set([0])),/turns back/);
});

test('a tangent contact and a side that returns through the stitching depth are both ambiguous',()=>{
  assert.throws(()=>compile(alone({id:'leaf',form:'path',shape:{op:'pleat',edge:'e1',at:100,amount:16},
    points:[[0,0],[200,0],[0,60,200,120],[200,180],[0,180]]})),/tangencies/);
  assert.throws(()=>compile(alone({id:'leaf',form:'path',shape:{op:'casing',edge:'e1',amount:30},
    points:[[0,0],[220,0],[240,70,250,10],[250,150],[0,150]]})),/turn-up/);
});

test('a flared turn trims overshoot at the true pivot on both sides, even across the start vertex',()=>{
  for (const op of ['hem','casing'] as const) {
    const panel=profile({op,edge:'top',amount:24});
    const saved=draft({method:'program',panels:[panel],finishes:[finish('leaf.east:west')]});
    const leaf=saved.pieces[0],cut=leaf.seamAllowanceVerticesMm!;
    const top=leaf.geometry!.start.y;
    const pivots=cut.filter(q=>Math.abs(q.y-top)<.0001);
    assert.equal(pivots.length,2);
    const reflected=cut.filter(q=>q.y<top-.0001&&q.y>top-23.9999);
    assert.ok(reflected.length>6);
    for(const q of reflected) assert.ok(cut.some(p=>p.x===q.x&&Math.abs(p.y+q.y-2*top)<.00015));
    assert.ok(distance(cut[0],cut.at(-1)!)>.0001);
  }
});

test('a prior split retains the parent walk and the shaped subcurve gets its own measured mate',()=>{
  const panel=profile(tuck);
  panel.transforms=[{op:'split',edge:'hem',at:32,ids:['corner','center']}];
  const tool=paired(panel);
  tool.joins![1].a='leaf.center';
  tool.panels[2].size=['folded(leaf.center)',35];
  tool.finishes!.push(finish('leaf.corner'));
  tool.constraints=[
    {id:'full',actual:'folded(leaf.hem)',unit:'mm',target:curveLength(ref),tolerance:.001},
    {id:'parts',actual:'walk(leaf.hem)-walk(leaf.center)',unit:'mm',target:32,tolerance:.001},
  ];
  const saved=draft(tool);
  near(saved.pieces[2].widthMm,curveLength(ref)-32);
  const record=saved.draftSpec!.componentDesign!.drafting!.shaping![0];
  assert.equal(record.crossing!.edge,'center');
  near(record.crossing!.intervals.reduce((sum,t)=>sum+t.foldedMm,0),saved.pieces[2].widthMm);
});

test('changed guide, folded exit and cut measurements cannot be silently accepted for export',()=>{
  const saved=draft(paired(profile(tuck)));
  for (const tamper of [
    (p:typeof saved)=>p.draftSpec!.componentDesign!.drafting!.shaping![0].marks[1].to.y+=2,
    (p:typeof saved)=>p.draftSpec!.componentDesign!.drafting!.shaping![0].crossing!.intervals[1].foldedMm+=3,
    (p:typeof saved)=>p.constructionGraph!.sizes[0].measures.find(m=>m.label==='Shape leaf top crossing')!.targetMm+=2,
    (p:typeof saved)=>p.pieces[0].seamAllowanceVerticesMm![3].x+=3,
  ]) {
    const project=structuredClone(saved);
    tamper(project);
    let blockers:string[];
    try { blockers=exportBlockers(readProjectJson(JSON.stringify(project))); }
    catch { continue; }
    assert.ok(blockers.length>0);
  }
});
