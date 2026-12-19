import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {compileProgram,type ProgramTool} from '../src/engineering/program';
import {registerCuts} from '../src/engineering/placementClosed';
import {DraftConstraint,repairReading} from '../src/engineering/diagnostic';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {measureRef,traceRef} from '../src/local/graphBuilder';
import {distance} from '../src/local/developable/geometry';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

const dimensions={width:96,height:44,depth:26};
const close=(actual:number,expected:number,tolerance=.0001)=>
  assert.ok(Math.abs(actual-expected)<=tolerance,actual+' vs '+expected);
function draft(tool:ProgramTool,material:Parameters<typeof programSpec>[0]['material']='cotton') {
  const spec=programSpec({...dimensions,title:'Join study',color:'#83653e',material,tool},'mm','prompt');
  const p=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(p),[]);
  const q=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(q),[]);
  const d=q.draftSpec!.componentDesign!;
  assert.deepEqual(compileProgram(d.drafting!.source,dimensions,8,material),d);
  return q;
}
function reject(tool:ProgramTool,material='cotton') {
  let failure:unknown;
  try { compileProgram(tool,dimensions,8,material); }
  catch (error) { failure=error; }
  assert.ok(failure instanceof DraftConstraint,String(failure));
  assert.equal(failure.report.constraint,'turning-gap');
  assert.equal(JSON.parse(repairReading(failure)!).candidate,'rejected');
  assert.equal(failure.report.rails.length,2);
  return failure.report;
}
const gap=(tool:ProgramTool,material='cotton')=>
  compileProgram(tool,dimensions,8,material).joins.find(j=>j.turningGapMm)!.turningGapMm!;
const split:ProgramTool={
  method:'program',fill:true,panels:[{id:'body',copies:2,form:'path',start:[0,0],path:[
    {id:'run',op:'polyline',points:[[24,0],[58,0],[96,0]]},
    {id:'end',op:'line',to:[96,44]},
    {id:'base',op:'polyline',points:[[65,44],[30,44],[0,44]]},
    {id:'start',op:'line',to:[0,0]},
  ]}],joins:[{a:'body.1.all',b:'body.2.all',gap:'auto'}],
};
const simple=(width=144,height=104):ProgramTool=>({
  method:'program',fill:true,panels:[{id:'skin',copies:2,form:'rect',size:[width,height]}],
  joins:[{a:'skin.1.all',b:'skin.2.all',gap:'auto'}],
});

test('a centered opening crosses two smooth boundaries, with one marked closure and sewn anchors on both copies',()=>{
  const p=draft(split),graph=p.constructionGraph!.sizes[0],body=p.pieces[0];
  const d=p.draftSpec!.componentDesign!,turn=d.joins.find(j=>j.turningGapMm)!;
  assert.equal(turn.turningGapMm,50);
  assert.deepEqual([turn.a.edge,turn.a.through,turn.b.edge,turn.b.through],['run_1','run_3','run_1','run_3']);
  assert.equal(graph.openings.length,1);
  const mesh=registerCuts(p)!;
  assert.equal(mesh.panels.length,2);
  assert.ok(mesh.panels.every(q=>q.seams.includes('S1 gap')));
  const [opening]=graph.openings;
  const joins=graph.joins.filter(j=>j.id==='S1a'||j.id==='S1b'||j.id==='S1 gap');
  assert.equal(joins.length,3);
  const [a,b,closure]=joins;
  assert.deepEqual(closure.a,opening.refs[0]);
  assert.equal(closure.step,opening.step);
  for (const bank of ['a','b'] as const) {
    close(measureRef(a[bank],body),23);
    close(measureRef(b[bank],body),23);
    close(measureRef(closure[bank],body),50);
    const points=traceRef(closure[bank],body);
    assert.deepEqual(points.map(q=>Math.round(q.x)),[23,24,58,73]);
    assert.ok(points.every(p=>p.y===0));
    assert.equal(body.constructionMarks!.filter(m=>m.copy===closure[bank].copy&&m.label.startsWith('S1 gap ')).length,2);
  }
  assert.equal(graph.measures.filter(m=>m.label.includes('turning gap')).length,2);
  assert.ok(p.techPack.assemblySteps.findIndex(s=>s.title===opening.step)>
    p.techPack.assemblySteps.findIndex(s=>s.title===a.step));
  assert.ok(buildStandaloneSvg(p,{showSeamAllowance:true,multiSize:false}).includes(body.seamAllowancePathD));
});

test('a circular multi-arc opening follows actual stock instead of its shorter chord',()=>{
  const points:(number|string)[][]=[[0,0]];
  const angle=Math.asin(48/80);
  for(let i=1;i<=4;i++) {
    const end=-Math.PI/2-angle+i*angle/2;
    points.push([48,64,angle/2,48+80*Math.cos(end),64+80*Math.sin(end)]);
  }
  points.push([96,44],[0,44],[0,0]);
  const tool:ProgramTool={method:'program',fill:true,panels:[{id:'cap',form:'path',points,copies:2}],
    joins:[{a:'cap.1.e1:e4',b:'cap.2.e1:e4',gap:64},{a:'cap.1.e5:e7',b:'cap.2.e5:e7'}]};
  const p=draft(tool),piece=p.pieces[0],graph=p.constructionGraph!.sizes[0];
  const seam=graph.joins.find(j=>j.id.endsWith(' gap'))!;
  assert.equal(registerCuts(p)!.panels.length,2);
  assert.equal(piece.geometry!.edges.filter(e=>e.kind==='arc').length,4);
  for (const bank of [seam.a,seam.b]) {
    close(measureRef(bank,piece),64);
    const path=traceRef(bank,piece);
    assert.ok(path.length>=20);
    close(distance(path[0],path.at(-1)!),160*Math.sin(64/160),.025);
    assert.ok(path.some(p=>Math.abs(p.x-48)<.001));
  }
});

const unequal:ProgramTool={method:'program',panels:[
  {id:'outer',form:'path',start:[0,0],path:[
    {id:'run',op:'polyline',points:[[27,0],[60,0],[96,0]]},
    {id:'rest',op:'polyline',points:[[96,60],[0,60],[0,0]]}]},
  {id:'inner',form:'path',start:[96.8,60],path:[
    {id:'run',op:'polyline',points:[[49,60],[0,60]]},
    {id:'rest',op:'polyline',points:[[0,0],[96.8,0],[96.8,60]]}]},
],joins:[{a:'outer.run',b:'inner.run',orientation:'opposite',gap:58}],
finishes:[{edge:'outer.rest',how:'finish'},{edge:'inner.rest',how:'finish'}]};

test('an opposite mate with different subdivisions and 0.8 mm seam tolerance still has an exact matching gap',()=>{
  const p=draft({...unequal,states:[{id:'leave',edge:'outer.run',from:'flat',to:'open'},
    {id:'close',edge:'inner.run',from:'open',to:'closed'}]});
  const graph=p.constructionGraph!.sizes[0],a=p.pieces[0],b=p.pieces[1];
  const [lead,trail,closeGap]=graph.joins;
  assert.equal(closeGap.orientation,'opposite');
  close(measureRef(closeGap.a,a),58);
  close(measureRef(closeGap.b,b),58);
  close(measureRef(lead.a,a),19);
  close(measureRef(lead.b,b),19.4);
  close(traceRef(lead.b,b)[0].x,19.4);
  close(traceRef(trail.b,b).at(-1)!.x,77.4);
  const bad=structuredClone(unequal);
  bad.joins![0].toleranceMm=.1;
  assert.throws(()=>compileProgram(bad,dimensions,8),/measures/);
});

test('a permanent slot can cross collinear breaks and stays separate from a closing gap',()=>{
  const tool={...unequal,joins:[{a:'outer.run',b:'inner.run',opening:52,at:.4}]};
  const p=draft(tool);
  const graph=p.constructionGraph!.sizes[0];
  const mouths=graph.finishes.filter(f=>f.kind==='opening');
  assert.equal(mouths.length,2);
  for (const mouth of mouths) close(measureRef(mouth.ref,p.pieces.find(q=>q.pieceKey===mouth.ref.piece)!),52);
  assert.ok(graph.joins.every(j=>!j.id.endsWith(' gap')));
  assert.ok(!p.techPack.assemblySteps.some(step=>step.title.includes('Turn and close')));
});

test('a sharp corner on either mate, an excessive sweep and an undersized user gap cannot be rescued by adding adjacent lengths',()=>{
  const r=reject(simple(55,55));
  assert.equal(r.actual,39);
  assert.equal(r.expected,50);
  const kink:ProgramTool={method:'program',panels:[
    {id:'first',form:'path',points:[[0,0],[40,0],[80,0],[80,40],[0,40]]},
    {id:'other',form:'rect',size:[40,40]}],
    joins:[{a:'first.e1:e2',b:'other.top:right',gap:54}],
    finishes:[{edge:'first.e3:e5',how:'finish'},{edge:'other.bottom:left',how:'finish'}]};
  reject(kink);
  kink.joins=[{a:'first.e1:e2',b:'other.top:right',opening:36}];
  assert.throws(()=>compileProgram(kink,dimensions,8),/straight continuous/);
  const circle:ProgramTool={...simple(),panels:[{id:'skin',form:'disc',size:[42],copies:2}]};
  reject(circle);
  assert.equal(reject({...split,joins:[{...split.joins![0],gap:49}]}).expected,50);
  assert.equal(reject({...split,joins:[{...split.joins![0],gap:90}]}).expected,90);
  assert.equal(reject({...split,joins:[{...split.joins![0],gap:81}]}).actual,80);
});

test('stock and backing thickness change the proposed opening and an explicit shorter opening is refused',()=>{
  const bare=simple();
  const padded:ProgramTool={...bare,features:[{kind:'padding',panel:'skin',thicknessMm:4}]};
  const light=gap(bare,'satin');
  assert.ok(gap(bare,'canvas')>light);
  const required=Math.ceil(Math.PI*(18+2*(4*(4+.65)))/2+8);
  const planned=gap(padded);
  assert.ok(planned>=required&&planned>light);
  const p=draft(padded);
  const d=p.draftSpec!.componentDesign!;
  assert.equal(d.joins.find(j=>j.turningGapMm)!.turningGapMm,planned);
  assert.ok(p.pieces.some(piece=>piece.materialSpec?.includes('4 mm batting')));
  assert.ok(p.techPack.assemblySteps.some(s=>s.instruction.includes('18.6 mm')));
  const fixed:ProgramTool={...padded,joins:[{...bare.joins![0],gap:80}]};
  const report=reject(fixed);
  assert.equal(report.expected,required);
  assert.equal(report.actual,80);
  assert.equal(gap({...padded,joins:[{...bare.joins![0],gap:111.5}]}),111.5);
  const measured={...padded,turning:{stackMm:22,toolDiameterMm:18,largestRigidMm:26}};
  assert.ok(gap(measured)>=Math.ceil(Math.PI*(26+44)/2+8));
  assert.ok(reject({...padded,turning:{stackMm:40,toolDiameterMm:18}}).expected!>128);
});

test('the largest attached rigid fitting is local to its component and a detachable article retains independent access',()=>{
  const tab:NonNullable<ProgramTool['features']>[number]={
    kind:'tab',panel:'skin',copy:1,widthMm:48,fastener:'buckle',hardwareMm:54,overlapMm:66,travelMm:34,
  };
  const large=simple(225,120);
  const combined:ProgramTool={...large,features:[tab],groups:[{
    id:'side',detachable:true,panels:[{id:'leaf',form:'rect',size:[110,80],copies:2}],
    joins:[{a:'leaf.1.all',b:'leaf.2.all',gap:'auto'}],
  }]};
  const p=draft(combined);
  const d=p.draftSpec!.componentDesign!;
  assert.ok(d.motion!.some(m=>m.kind==='buckle'&&m.hardwareMm?.[0]===54));
  const selected=(id:string)=>d.joins.find(j=>j.a.panel===id&&j.turningGapMm)!.turningGapMm!;
  assert.equal(selected('leaf'),gap(simple(110,80)));
  assert.ok(selected('skin')>=Math.ceil(Math.PI*(54+2*4)/2+8));
  assert.ok(selected('skin')>gap(large));
  assert.equal(p.constructionGraph!.sizes[0].openings.filter(o=>o.label.startsWith('Turning opening')).length,2);
  const bad={...combined,joins:[{...large.joins![0],gap:80}]};
  const why=reject(bad);
  assert.equal(why.piece,'skin');
  assert.equal(why.expected,Math.ceil(Math.PI*62/2+8));
});

test('an authored backing counts once per copy even when basted around all four edges',()=>{
  const bare=simple(180,125);
  const layered:ProgramTool={...bare,panels:[...bare.panels,
    {id:'lining',form:'rect',size:[180,125],copies:2,material:'Lining'},
    {id:'stay',form:'rect',size:[180,125],copies:2,material:'Interfacing'}],
    joins:[...bare.joins!,{a:'lining.*.all',b:'skin.*.all',kind:'overlay'},
      {a:'stay.*.all',b:'lining.*.all',kind:'overlay'}]};
  const p=draft(layered);
  const d=p.draftSpec!.componentDesign!,registered=d.joins.find(j=>j.turningGapMm)!;
  assert.ok(registered.turningGapMm!>gap(bare));
  assert.ok(registered.instruction!.includes('6.2 mm'));
  assert.equal(d.joins.filter(j=>j.overlay).length,16);
});

test('an unmodified explicit single-segment request keeps the legacy seam structure',()=>{
  const t=simple();
  t.joins![0].gap=70;
  const p=draft(t);
  const d=p.draftSpec!.componentDesign!;
  assert.equal(d.joins.length,4);
  assert.deepEqual(d.joins[0],{a:{panel:'skin',copy:0,edge:'top'},b:{panel:'skin',copy:1,edge:'top'},
    mode:'match',orientation:'same',turningGapMm:70});
});

test('replay blocks a stale opening, shifted stop, altered swatch or missing closure',()=>{
  const p=draft({...split,turning:{stackMm:6,toolDiameterMm:15,largestRigidMm:20}});
  for (const damage of [
    (q:typeof p)=>q.draftSpec!.componentDesign!.drafting!.source.turning!.stackMm+=2,
    (q:typeof p)=>q.draftSpec!.componentDesign!.joins.find(j=>j.turningGapMm)!.turningGapMm!+=2,
    (q:typeof p)=>q.constructionGraph!.sizes[0].joins.splice(2,1),
    (q:typeof p)=>{
      const edge=q.constructionGraph!.sizes[0].joins.find(j=>j.id.endsWith(' gap'))!.a;
      if (edge.kind==='rim') edge.start+=.1;
    },
  ]) {
    const q=structuredClone(p);
    damage(q);
    let errors:string[];
    try { errors=exportBlockers(readProjectJson(JSON.stringify(q))); }
    catch { continue; }
    assert.ok(errors.length);
  }
});

test('a developed opposite band uses the native reversed edge order and seals the same registered shell',()=>{
  const t:ProgramTool={...split,panels:[...split.panels,{id:'belt',form:'band',profile:'body',size:[26]}],
    joins:[{a:'belt.seamStart',b:'belt.seamEnd'},
      {a:'body.1.all',b:'belt.near',gap:'auto'},{a:'body.2.all',b:'belt.far'}]};
  const p=draft(t),mesh=registerCuts(p)!;
  assert.equal(mesh.panels.length,3);
  const turn=p.draftSpec!.componentDesign!.joins.find(j=>j.turningGapMm)!;
  assert.equal(turn.orientation,'opposite');
  assert.deepEqual([turn.b.edge,turn.b.through],['near-run_3','near-run_1']);
  const gap=p.constructionGraph!.sizes[0].joins.find(j=>j.id.endsWith(' gap'))!;
  close(measureRef(gap.a,p.pieces[0]),50);
  close(measureRef(gap.b,p.pieces[1]),50);
  assert.equal(traceRef(gap.b,p.pieces[1]).length,4);
});

test('a smooth but tight rounded corner still cannot admit the bundle',()=>{
  const t=simple(72,52);
  t.panels[0].size=[72,52,8];
  const problem=reject(t);
  assert.equal(problem.actual,0);
  assert.equal(problem.expected,50);
});
