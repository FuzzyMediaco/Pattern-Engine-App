import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {Adjust} from '../src/atelier/Adjust';
import {bomberControls,bomberEdit} from '../src/atelier/bomberEditor';
import {localDesign} from '../src/atelier/localDesign';
import {conceptOf,construct} from '../src/atelier/construct';
import {assertRevision} from '../src/atelier/revisionChecks';
import {draftLocalPattern} from '../src/local/construction';
import {bomberIds as ids} from '../src/local/developable/bomber';
import {sampleGeometry,distance} from '../src/local/developable/geometry';
import {measureRef,rim,traceRef} from '../src/local/graphBuilder';
import {readProjectJson} from '../src/local/libraryFormat';
import {constructionTimeline} from '../src/stitch/timeline';
import {stockRows} from '../src/stitch/shopping';
import {bomberAssembly} from '../src/utils/bomberAssembly';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {ConstructionRef,UniversalPatternBundle as Pattern} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const brief='A woven denim bomber jacket with corduroy collar, silk lining and inside zipper pocket.';
const request='Add fusible interfacing on both front facings and an 8 inch turning gap in the right lining side seam.';
const piece=(p:Pattern,key:string)=>p.pieces.find(pc=>pc.pieceKey===key)!;
const graph=(p:Pattern)=>p.constructionGraph!.sizes[0];
const mm=(p:Pattern,r:ConstructionRef)=>measureRef(r,piece(p,r.piece));
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.01,a+' vs '+b);
const reopen=(p:Pattern)=>readProjectJson(JSON.stringify(p));
const controls=(pattern:Pattern)=>renderToStaticMarkup(createElement(Adjust,{pattern,cancel:()=>{},apply:()=>{}}));
function draft(text:string,prior?:Pattern){
  const p=draftLocalPattern(localDesign(text,prior?.draftSpec));
  assert.deepEqual(exportBlockers(p),[]);
  if(prior)assertRevision(prior,p,text);
  return p;
}
function access(p:Pattern){
  const g=graph(p);
  const openings=g.openings.filter(o=>o.label.startsWith('Turning opening '));
  assert.equal(openings.length,1);
  const opening=openings[0],id=opening.label.split(' ').at(-1)!;
  const [start,shut,end]=['a',' gap','b'].map(part=>g.joins.find(j=>j.id===id+part)!);
  assert.deepEqual(shut.a,opening.refs[0]);
  assert.equal(shut.step,opening.step);
  return {opening,start,shut,end};
}

test('lining side access walks both curved edges and closes after turning but before zipper topstitching',()=>{
  const a=draft(brief),p=reopen(draft(request,a)),{opening,start,shut,end}=access(p);
  const b=bomberControls(p)!;
  assert.deepEqual(b.access,{turningSeam:'side',turningSide:'right',facingInterfacing:'fusible'});
  assert.equal(piece(a,ids.liningSleeve).pathD,piece(p,ids.liningSleeve).pathD);
  assert.equal(piece(a,ids.liningFront).pathD,piece(p,ids.liningFront).pathD);
  assert.equal(shut.a.piece,ids.liningFront);assert.equal(shut.a.copy,1);
  assert.equal(shut.b.piece,ids.liningBack);assert.equal(shut.b.copy,0);
  assert.equal(shut.orientation,'opposite');assert.ok(shut.registerEnds);
  for(const side of ['a','b'] as const){
    const ref=shut[side],pc=piece(p,ref.piece);
    const range=sampleGeometry(pc.geometry!).ranges.get(side==='a'?'side':'sideLeft')!;
    const entire=measureRef(rim(pc.pieceKey,ref.copy,range.start,range.end),pc);
    near(mm(p,ref),203.2);
    assert.ok(mm(p,start[side])>=10&&mm(p,end[side])>=10);
    near(mm(p,start[side]),mm(p,end[side]));
    near(mm(p,start[side])+mm(p,ref)+mm(p,end[side]),entire);
    const path=traceRef(ref,pc);
    if(side==='b')path.reverse();
    for(const [i,suffix] of [' A',' B'].entries()){
      const m=pc.constructionMarks!.find(x=>x.copy===ref.copy&&x.label===shut.id+suffix)!;
      near(distance(m.points[0],i?path.at(-1)!:path[0]),0);
    }
  }
  const perimeter=graph(p).measures.find(m=>m.label.startsWith('Free perimeter'))!;
  near(perimeter.targetMm,406.4);
  near(perimeter.terms.reduce((s,t)=>s+mm(p,t.ref),0),406.4);
  const close=p.techPack.assemblySteps.find(s=>s.title===shut.step)!;
  assert.deepEqual(close.pieceKeysUsed,[ids.liningFront,ids.liningBack]);
  assert.match(close.instruction,/203.2 mm/);assert.doesNotMatch(close.instruction,/sleeve/i);
  const timeline=constructionTimeline(p);
  assert.deepEqual(timeline.problems,[]);
  const turn=timeline.actions.find(u=>u.kind==='turn'&&u.opening?.label===opening.label)!;
  const hand=timeline.actions.find(u=>u.kind==='hand'&&u.join?.id===shut.id)!;
  const finish=timeline.actions.find(u=>u.kind==='sew'&&u.join?.id==='Zipper topstitch 1 front')!;
  assert.ok(turn.index<hand.index&&hand.index<finish.index);
  assert.ok(hand.before.openings.has(opening.label)&&!hand.after.openings.has(opening.label));
  const svg=buildStandaloneSvg(p,{showSeamAllowance:true,multiSize:false});
  assert.ok(svg.includes(opening.label+' start')&&svg.includes(shut.id+' B'));
});

test('mirrored support follows every facing segment, including collar stops and tab intervals',()=>{
  const a=draft(brief+' Collar setback 3/8 inch and 30 mm canvas end tabs.');
  const p=reopen(draft(request,a));
  const next=reopen(draft('Use sew-in interfacing for the front facings.',p));
  for(const [project,mode] of [[p,'fusible'],[next,'sew-in']] as const){
    assert.deepEqual(exportBlockers(project),[]);
    const support=piece(project,ids.facingSupport),facing=piece(project,ids.facing);
    assert.equal(support.cutQty,2);assert.ok(support.mirror);
    assert.equal(support.pathD,facing.pathD);assert.equal(support.seamAllowancePathD,facing.seamAllowancePathD);
    assert.equal(support.fabricZone,'Interfacing');
    assert.ok(support.materialSpec!.includes(mode));
    const stock=stockRows(project).find(r=>r.zone===support.materialGroup)!;
    assert.equal(stock.placements.length,2);assert.ok(stock.ok);
    assert.ok(project.techPack.materials.some(r=>r.item===stock.item&&r.spec.includes(mode)&&parseFloat(r.quantity)>0));
    const overlays=graph(project).joins.filter(j=>j.a.piece===ids.facingSupport);
    assert.equal(overlays.length,2*facing.geometry!.edges.length);
    for(const j of overlays){
      assert.equal(j.b.piece,ids.facing);assert.equal(j.b.copy,j.a.copy);
      assert.equal(j.overlay,'b');assert.equal(j.orientation,'same');
      assert.match(j.insertion!,mode==='fusible'?/^Fuse/:/^Baste/);
      near(mm(project,j.a),mm(project,j.b));
    }
    const course=constructionTimeline(project);
    assert.deepEqual(course.problems,[]);
    const attached=course.actions.filter(u=>u.join?.a.piece===ids.facingSupport&&
      u.kind===(mode==='fusible'?'fuse':'hand'));
    assert.equal(attached.length,mode==='fusible'?2:overlays.length);
    assert.ok(attached.at(-1)!.index<course.actions.find(u=>u.kind==='sew'&&u.join?.a.piece===ids.facing)!.index);
    for(const pose of ['construction','relaxed'] as const){
      const s=bomberAssembly(project,support,1,pose)!,f=bomberAssembly(project,facing,1,pose)!;
      assert.deepEqual(s.instances.map(i=>i.mirrorX),[false,true]);
      const x=s.seamLineGeometry.getAttribute('position'),y=f.seamLineGeometry.getAttribute('position');
      assert.equal(x.count,y.count);
      for(let i=0;i<x.count;i++)near(Math.hypot(x.getX(i)-y.getX(i),x.getY(i)-y.getY(i),x.getZ(i)-y.getZ(i)),1);
      s.geometry.dispose();f.geometry.dispose();s.seamLineGeometry.dispose();f.seamLineGeometry.dispose();
    }
  }
  const removed=draft('Remove the front facing interfacing.',next);
  assert.ok(!piece(removed,ids.facingSupport));
  assert.ok(piece(removed,ids.collarSupport));
  assert.deepEqual(removed.draftSpec!.stitch,next.draftSpec!.stitch);
  near(mm(removed,access(removed).shut.b),203.2);
});

test('opening changes preserve sleeve reach, inside zipper window and the selected stock',()=>{
  const a=draft(brief);
  const b=draft('Lengthen the turning opening by 1 inch.',a);
  near(mm(b,access(b).shut.a),180.4);
  const c=draft('Move the turning gap from the sleeve to the right side seam.',b);
  near(mm(c,access(c).shut.a),180.4);
  assert.equal(access(c).shut.a.piece,ids.liningFront);
  const d=reopen(draft('Use a 7 1/2 inch turning opening in the left sleeve lining.',c));
  near(mm(d,access(d).shut.a),190.5);near(mm(d,access(d).shut.b),190.5);
  assert.equal(access(d).shut.a.piece,ids.liningSleeve);assert.equal(access(d).shut.a.copy,0);
  for(const x of [b,c,d]){
    assert.deepEqual(x.draftSpec!.stitch,a.draftSpec!.stitch);
    assert.deepEqual(x.pieces.map(pc=>pc.pathD),a.pieces.map(pc=>pc.pathD));
    assert.deepEqual(x.draftSpec!.cloudDesign!.garmentMeasuredFields,a.draftSpec!.cloudDesign!.garmentMeasuredFields);
  }
  const original=conceptOf(d.draftSpec)!;
  const result=construct({...original,height:680,operations:[{op:'windowWidth',mm:185}]},
    {prior:d.draftSpec,units:'mm',request,locks:{},provider:'openai',source:'prompt'});
  const fitted=draftLocalPattern(result.spec);
  assert.deepEqual(fitted.draftSpec!.stitch,a.draftSpec!.stitch);
  near(mm(fitted,access(fitted).shut.a),203.2);
  near(fitted.draftSpec!.scaleMm.height,a.draftSpec!.scaleMm.height);
});

test('the editor exposes turning choices only on a lined shell and can set both method and dimensions',()=>{
  const p=draft(brief),html=controls(p),b=bomberControls(p)!;
  for(const name of ['Facing support','Turning opening length','Wearer’s side','Lining side seam'])assert.ok(html.includes(name));
  const choice={facingInterfacing:'sew-in',turningSeam:'side',turningSide:'right'} as const;
  const edit=bomberEdit(b,{turningGapMm:185},b.method,b.waistTabFabric,choice);
  const built=construct(conceptOf(p.draftSpec)!,{bomberEdit:edit,prior:p.draftSpec,request:'Fit and fabric',source:'prompt',units:'mm',locks:{}});
  const next=reopen(draftLocalPattern(built.spec));
  assert.deepEqual(bomberControls(next)!.access,choice);
  near(mm(next,access(next).shut.a),185);
  const plain=draft('Unlined bomber jacket with fused front facings');
  assert.ok(piece(plain,ids.facingSupport));
  assert.doesNotMatch(controls(plain),/Turning opening length/);
  assert.throws(()=>draft('Leave a 160 mm lining turning gap.',plain),/Add a lining/);
  assert.throws(()=>draft('Use a 420 mm side seam turning opening.',p),/lining seam measures/);
  assert.throws(()=>draft('Use a 450 mm sleeve turning gap.',p),/lining seam measures/);
  assert.throws(()=>draft('Use a 20 mm turning gap.',p),/50 and 500/);
  assert.throws(()=>draft('Remove the turning gap.',p),/Keep one turning/);
});

test('a stale access route, supply, mark or closing order blocks the export',()=>{
  const saved=reopen(draft(brief+' '+request));
  for(const defect of ['opening','pair','plan','materials','method','order','mark']){
    const p=structuredClone(saved),g=access(p);
    const shape=p.draftSpec!.cloudDesign!.proposal.shape;
    if(shape.kind!=='garment')throw Error('Missing fitted shape.');
    if(defect==='opening')g.opening.minimumMm-=15;
    if(defect==='pair'&&g.shut.b.kind==='rim')g.shut.b.end-=.02;
    if(defect==='plan')shape.turningGapMm=140;
    if(defect==='method')shape.facingInterfacing='sew-in';
    if(defect==='materials')piece(p,ids.facingSupport).materialSpec='Loose batting';
    if(defect==='order'){
      const steps=p.techPack.assemblySteps;
      const i=steps.findIndex(s=>s.title===g.shut.step);
      [steps[i],steps[i+1]]=[steps[i+1],steps[i]];
    }
    if(defect==='mark')piece(p,ids.liningFront).constructionMarks!.find(m=>m.label===g.opening.label+' start')!.points[0].x+=12;
    assert.ok(exportBlockers(p).length,defect);
    assert.throws(()=>buildStandaloneSvg(p,{showSeamAllowance:true,multiSize:false}));
  }
  assert.deepEqual(exportBlockers(saved),[]);
});

test('operative access clauses keep their own dimensions across seam moves and support substitutions',()=>{
  const a=draft(brief);
  const b=draft('Add 8 inch turning gap in the right sleeve lining. Fuse nonwoven interfacing to both front facings.',a);
  assert.equal(bomberControls(b)!.access.facingInterfacing,'nonwoven-fusible');
  assert.match(piece(b,ids.facingSupport).materialSpec!,/nonwoven fusible/);
  near(mm(b,access(b).shut.a),203.2);
  const c=draft('Move the turning opening to the left side seam and make it 200 mm long.',b);
  near(mm(c,access(c).shut.a),200);
  assert.equal(access(c).shut.a.piece,ids.liningFront);
  assert.equal(access(c).shut.a.copy,0);
  assert.equal(c.draftSpec!.scaleMm.height,a.draftSpec!.scaleMm.height);
  const d=draft('Change the turning gap from 200 mm to 180 mm. Replace fusible facing interfacing with woven sew-in.',c);
  near(mm(d,access(d).shut.a),180);
  assert.equal(bomberControls(d)!.access.facingInterfacing,'sew-in');
  const e=draft('Leave 9 inches of the side seam unsewn for turning.',d);
  near(mm(e,access(e).shut.b),228.6);
  assert.deepEqual(e.draftSpec!.stitch,a.draftSpec!.stitch);
});
