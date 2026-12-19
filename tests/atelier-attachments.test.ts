import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {construct,conceptOf} from '../src/atelier/construct';
import {missingConstruction} from '../src/atelier/evidence';
import {executeDesign} from '../src/engineering/execute';
import {sweepPassage} from '../src/engineering/access';
import {layeredAssembly} from '../src/engineering/layerPlacement';
import {createOpenings} from '../src/engineering/openingHardware';
import type {ProgramFeature} from '../src/engineering/featureSchema';
import type {ProgramTool} from '../src/engineering/program';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {measureRef} from '../src/local/graphBuilder';
import {baysDefault,routeDefault} from '../src/stitch/actions';
import {carryLayout} from '../src/stitch/carryLayout';
import {spatialModel} from '../src/stitch/spatialModel';
import {studies} from '../src/stitch/spatial';
import {exportBlockers,requireExportable} from '../src/utils/exportReadiness';
import {unnamedDraft,unnamedStudy,referenceSpan} from './fixtures/unnamedStudy';
import {blankPanel,closedShell,lining,machineryConcept,machineryDraft,patch,pocketDraft,windowPocket,zipper} from './fixtures/machinery';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const input={source:'prompt' as const,request:'',locks:{},units:'mm' as const,allowance:8};
const reopen=(p:ReturnType<typeof draftLocalPattern>)=>readProjectJson(JSON.stringify(p));
const route:ProgramFeature={kind:'route',...routeDefault()};
const bottle:ProgramFeature={kind:'organizer',...baysDefault()};
const tab={kind:'tab',widthMm:26,travelMm:40,hardwareMm:12,overlapMm:40} as const;
const close=(a:number,b:number,tolerance=.1)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);

test('The same lining edit attaches every copy of a shaped panel or a closed shell and replays without text',async()=>{
  const curved:ProgramTool={...blankPanel,panels:[{id:'outer',form:'ellipse',size:['width','height']}]};
  for(const design of [curved,closedShell]){
    const c=machineryConcept(design,design===curved?[{kind:'interfacing',fabric:'canvas'}]:[zipper]);
    c.operations=[{op:'silk-lining',mm:null}];
    const built=await executeDesign(c,input,new AbortController().signal);
    const p=reopen(draftLocalPattern(built.spec));
    assert.deepEqual(exportBlockers(p),[]);
    assert.deepEqual(conceptOf(p.draftSpec),built.concept);
    assert.equal(built.concept.operations,undefined);
    const g=p.constructionGraph!.sizes[0];
    const lining=p.pieces.find(q=>q.pieceKey==='at-lining-outer')!;
    assert.match(lining.materialSpec!,/silk/);
    assert.equal(lining.pathD,p.pieces[0].pathD);
    assert.equal(g.joins.filter(j=>j.a.piece===lining.pieceKey&&j.b.piece==='outer').length,lining.cutQty);
    g.joins.splice(g.joins.findIndex(j=>j.a.piece===lining.pieceKey),1);
    assert.throws(()=>requireExportable(p),/join/i);
  }
  const stop=new AbortController();
  stop.abort();
  await assert.rejects(executeDesign(unnamedStudy(),input,stop.signal),/abort/i);
});

test('Curved facings inherit a named stitch interval and account for turn of cloth and adjacent layers',()=>{
  const shape:ProgramTool={...blankPanel,panels:[{id:'outer',form:'ellipse',size:['width','height']}]};
  const facing:ProgramFeature={kind:'facing',panel:'outer',edge:'northEast',through:'southEast',depthMm:25,thicknessMm:1};
  const p=machineryDraft([{kind:'interfacing',thicknessMm:.75},facing],shape);
  assert.deepEqual(exportBlockers(reopen(p)),[]);
  const graph=p.constructionGraph!.sizes[0],join=graph.joins.find(j=>j.id.startsWith('Facing '))!;
  const cut=p.pieces.find(q=>q.pieceKey===join.a.piece)!;
  assert.ok(cut.geometry!.edges.some(e=>e.kind==='cubic'));
  close(measureRef(join.a,cut),measureRef(join.b,p.pieces[0]),.001);
  close(graph.measures.find(m=>m.label.startsWith('Roll allowance'))!.targetMm,Math.PI*1.75/2,.001);
  assert.throws(()=>machineryDraft([facing,facing],shape),/crosses|attachment/);
  assert.throws(()=>machineryDraft([{...facing,depthMm:500}],shape),/offset|cross|collaps/i);
});

test('A curved split opening follows its full measured span, parks the sliders apart and retains the uncut hinge',()=>{
  const model=unnamedDraft(32,28);
  const p=reopen(model);
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(missingConstruction(p.draftSpec!,'Hinged zip opening with a cotton lining'),undefined);
  const views=p.pieces.map(piece=>layeredAssembly(p,piece,1)!);
  for(const view of views)for(const copy of view.copies!){
    const g=copy.geometry;
    g.computeBoundingBox();
    const {min,max}=g.boundingBox!;
    assert.ok(min.x>=-120.01&&max.x<=120.01&&min.y>=-70.01&&max.y<=70.01&&min.z>=-22.51&&max.z<=22.51);
  }
  const band=views[p.pieces.findIndex(q=>q.pieceKey==='band')].geometry;
  const holes=band.userData.holes;
  assert.equal(holes.length,2);
  close(holes[1].x-holes[0].x-holes[0].w,28);
  close(holes[0].w+holes[1].w+28,referenceSpan(32));
  const rig=createOpenings(band,1);
  assert.equal(rig.group.children.length,2);
  const xs=()=>rig.group.children.map(o=>o.getObjectByName('Slider')!.position.x);
  const closed=xs();
  rig.set(1);
  const open=xs();
  assert.ok(Math.abs(open[0]-open[1])>Math.abs(closed[0]-closed[1])+100);
  rig.set(.5);
  for(const o of rig.group.children)close(o.userData.positionMm,(referenceSpan(32)-28-28)/4);
  rig.set(0);assert.deepEqual(xs(),closed);
  rig.dispose();assert.equal(rig.group.children.length,0);
  const steps=p.techPack.assemblySteps;
  const at=(part:string)=>steps.findIndex(s=>s.title.startsWith(part));
  assert.ok(at('Sew seam')<at('Stitch opening')&&at('Stitch opening')<at('Clip opening')&&at('Clip opening')<at('Fit coil'));
  const stale=structuredClone(p);
  const source=stale.draftSpec!.componentDesign!.drafting!.source;
  source.features![0]={kind:'zip',panel:'band',lengthMm:170,hingeMm:28};
  stale.constructionGraph!.sizes[0].brief.componentDesign!.drafting!.source=source;
  assert.throws(()=>requireExportable(stale),/program/i);
  const damaged=structuredClone(p);damaged.techPack.notions=[];
  assert.throws(()=>requireExportable(damaged),/hardware|supply|notion/i);
});

test('An external patch, through opening and inside pocket retain independent copy-specific openings',()=>{
  const p=reopen(pocketDraft());
  assert.deepEqual(exportBlockers(p),[]);
  const holes=(id:string)=>layeredAssembly(p,p.pieces.find(q=>q.pieceKey===id)!,1)!.copies!.map(c=>c.geometry.userData.holes.length);
  assert.deepEqual(holes('outer'),[0,0]);
  assert.deepEqual(holes('at-lining-outer'),[0,1]);
  assert.deepEqual(holes('at-4-bag'),[1]);
  assert.deepEqual(holes('at-4-support'),[1]);
  const actions=p.techPack.assemblySteps.map(s=>s.title);
  assert.ok(actions.indexOf('Close window bag 4')<actions.indexOf('Sew seam S1'));
  assert.ok(actions.indexOf('Mount pocket 3')<actions.indexOf('Check pocket 3'));
  assert.ok(p.constructionGraph!.sizes[0].openings.some(o=>o.label.includes('permanent mouth')&&o.minimumMm===111));
  assert.throws(()=>machineryDraft([lining,zipper,patch,{...patch,centerMm:240,topMm:170}]),/clear fabric/);
  const closed:ProgramTool={...closedShell,joins:closedShell.joins!.map((j,i)=>i===2?{...j,gap:80}:j)};
  assert.throws(()=>machineryDraft([lining,windowPocket],closed),/permanent opening/);
});

test('A removable lead, divider and insulated bottle share one measured cavity with no template-name dependency',()=>{
  const contents:ProgramFeature={...bottle,divider:true,wipes:true,wipeDepthMm:36};
  const p=reopen(machineryDraft([lining,zipper,route,contents]));
  assert.deepEqual(exportBlockers(p),[]);
  const d=p.draftSpec!.componentDesign!;
  close(d.insertFrame!.depth,180-2*1.3);
  const layout=carryLayout(p.draftSpec!);
  assert.equal(layout.route!.slotW,route.plugWidthMm+8);
  assert.equal(layout.bays!.bore,bottle.bottleDiameterMm+2*bottle.gripMm);
  assert.equal(layout.bays!.outer,layout.bays!.bore+2*bottle.insulationMm);
  assert.deepEqual(studies(p).map(s=>s.kind),['bays','route']);
  assert.deepEqual(d.motion!.map(m=>m.kind),['zip','port','bottle','refill','divider']);
  assert.ok(d.motion!.every(m=>m.clearanceMm>=0));
  assert.equal(p.constructionGraph!.sizes[0].joins.find(j=>j.id==='Rail backing 2')!.b.copy,1);
  const changed=machineryDraft([lining,zipper,{...route,plugWidthMm:33},{...bottle,insulationMm:10}]);
  assert.deepEqual(exportBlockers(changed),[]);
  const width=(id:string)=>changed.pieces.find(q=>q.pieceKey===id)!.widthMm-p.pieces.find(q=>q.pieceKey===id)!.widthMm;
  close(width('at-lead-backing'),17);close(width('at-bay-shell'),Math.PI*10);
  assert.throws(()=>machineryDraft([lining,{...zipper,lengthMm:160},bottle]),/Insulated sleeve/);
  assert.throws(()=>machineryDraft([lining,zipper,{...bottle,bottleDiameterMm:150,insulationMm:15}]),/depth/);
  assert.throws(()=>machineryDraft([lining,zipper,{...route,bendMm:110}]),/bend/);
});

test('Rigid payload corners at a bend can block removal even after the entry and exit both pass',()=>{
  const payload={widthMm:15,heightMm:12,lengthMm:36};
  const slot={widthMm:22,heightMm:18};
  const checks=sweepPassage(payload,[{...slot,label:'entry'},{...slot,label:'exit'}]);
  assert.equal(checks[1].clearanceMm,3);
  assert.throws(()=>sweepPassage(payload,[{...slot,label:'entry'},{...slot,label:'first bend',bendRadiusMm:18}]),/first bend lacks/);
  assert.equal(sweepPassage(payload,[{...slot,label:'first bend',bendRadiusMm:80}]).length,1);
});

test('The woven adjuster releases 40 mm after overlap. Hardware constraints block unreachable settings',()=>{
  for(const fastener of ['button','snap','buckle','elastic','cord'] as const){
    const f:ProgramFeature={...tab,fastener,...(fastener==='buckle'?{hardwareMm:30}:fastener==='elastic'?{stretchPct:105}:
      fastener==='button'||fastener==='snap'?{pitchMm:20}:{})};
    const p=machineryDraft([f],blankPanel);
    assert.deepEqual(exportBlockers(reopen(p)),[]);
    const adjust=p.draftSpec!.componentDesign!.motion![0];
    assert.deepEqual(adjust.positionsMm,[40,60,80]);
    assert.equal(adjust.maxMm-adjust.minMm,40);
    assert.ok(p.techPack.notions.length);
    assert.ok(p.constructionGraph!.sizes[0].joins.some(j=>j.id==='Tab 1 anchor 2'));
  }
  assert.throws(()=>machineryDraft([{...tab,fastener:'buckle',hardwareMm:26}],blankPanel),/buckle/);
  assert.throws(()=>machineryDraft([{...tab,fastener:'elastic',stretchPct:90}],blankPanel),/elastic/);
  assert.throws(()=>machineryDraft([{...tab,fastener:'button',pitchMm:10}],blankPanel),/spacing/);
});

test('A button or snap placket has two supported flaps, stops and matched fastening stations',()=>{
  for(const fastener of ['button','snap'] as const){
    const f:ProgramFeature={kind:'placket',fastener,pitchMm:36,lengthMm:170,overlapMm:26,hardwareMm:12};
    const p=machineryDraft([lining,f],blankPanel);
    assert.deepEqual(exportBlockers(reopen(p)),[]);
    assert.equal(p.pieces.find(q=>q.pieceKey==='at-2-placket')!.cutQty,2);
    assert.equal(p.techPack.notions[0].quantity,'5');
    close(p.draftSpec!.componentDesign!.motion![0].maxMm,146);
    assert.throws(()=>machineryDraft([{...f,pitchMm:15}],blankPanel),/between fasteners/);
  }
});

test('The shell gets its turn-up while the lining stops at the fold and reserves turn of cloth',()=>{
  const hem:ProgramTool={method:'program',panels:[{id:'outer',form:'rect',size:['width','height']}],
    finishes:[{edge:'outer.top:right',how:'finish'},{edge:'outer.bottom',how:'hem',allowance:24},{edge:'outer.left',how:'finish'}]};
  const p=machineryDraft([lining,{kind:'padding',thicknessMm:4}],hem);
  assert.deepEqual(exportBlockers(reopen(p)),[]);
  const bottom=(i:number)=>Math.max(...p.pieces[i].seamAllowanceVerticesMm!.map(p=>p.y));
  close(bottom(0),435+24);
  close(bottom(1),435);
  close(bottom(2),435);
  close(p.constructionGraph!.sizes[0].measures.find(m=>m.label.includes('Hem roll · at-lining'))!.targetMm,4.3*Math.PI/2);
  const short={...hem,finishes:hem.finishes!.map(f=>f.how==='hem'?{...f,allowance:5}:f)};
  assert.throws(()=>machineryDraft([lining,{kind:'padding',thicknessMm:5}],short),/deepen the hem/);
});

test('An opening on a separate article cannot supply access to an enclosed lining',()=>{
  const tool:ProgramTool={...closedShell,
    joins:closedShell.joins!.map((j,i)=>i===2?{...j,gap:95}:j),
    groups:[{id:'loose',detachable:true,panels:[{id:'separate',form:'rect',size:[210,170]}],
      finishes:[{edge:'separate.all',how:'open'}]}]};
  assert.throws(()=>machineryDraft([lining,windowPocket],tool),/permanent opening/);
  const p=machineryDraft([lining,zipper,windowPocket],tool);
  assert.deepEqual(exportBlockers(reopen(p)),[]);
  assert.deepEqual(p.constructionGraph!.sizes[0].separateItems,[{piece:'separate',copy:0}]);
});

test('A travel edit updates the released anchor and tab cut without changing the host height or spare end',()=>{
  const c=machineryConcept(blankPanel,[{...tab,fastener:'button',pitchMm:20}]);
  const original=construct(c,input),a=draftLocalPattern(original.spec);
  const b=construct({...c,operations:[{op:'travel',mm:80}]},{...input,prior:original.spec,request:'Extend the tab travel by 40 mm'});
  const revised=draftLocalPattern(b.spec);
  assert.deepEqual(exportBlockers(reopen(revised)),[]);
  assert.equal(revised.pieces[0].pathD,a.pieces[0].pathD);
  close(revised.pieces[1].widthMm-a.pieces[1].widthMm,40);
  const old=original.spec.componentDesign!.motion![0],next=b.spec.componentDesign!.motion![0];
  close(next.maxMm-old.maxMm,40);
  assert.equal(next.overlapMm,old.overlapMm);
  assert.equal(next.anchorMm,old.anchorMm);
  assert.equal(missingConstruction(b.spec,'A reinforced non-elastic button tab'),undefined);
  assert.ok(missingConstruction(b.spec,'Add a snap placket and a hinge')?.missing.length);
});

test('Missing features stay blocked and checked operations survive the brief check',()=>{
  const supported=machineryDraft([{kind:'interfacing'},{...tab,fastener:'snap',pitchMm:20}],blankPanel);
  assert.equal(missingConstruction(supported.draftSpec!,'A stiffened panel with a reinforced snap tab'),undefined);
  const channel=machineryDraft([{...tab,fastener:'cord'}],blankPanel);
  assert.equal(missingConstruction(channel.draftSpec!,'A sewn casing for a drawcord'),undefined);
  assert.ok(missingConstruction(channel.draftSpec!,'A magnetic snap')?.missing.length);
  assert.ok(missingConstruction(channel.draftSpec!,'Zip pocket in a lined panel')?.missing.length);
  assert.ok(missingConstruction(unnamedDraft().draftSpec!,'Hinged opening')?.missing.length);
});
const extension={
  kind:'cableRun',panel:'outer',copy:1,portSpacingMm:220,
  plugWidthMm:16,plugHeightMm:10,plugLengthMm:28,
  returnWidthMm:22,returnHeightMm:12,returnLengthMm:38,
  cableDiameterMm:5,bendMm:22,leadMm:360,
} satisfies ProgramFeature;
test('A removable extension has independent ports, sweeps and a full-length release in the loaded organizer',()=>{
  const p=reopen(machineryDraft([lining,zipper,bottle,extension]));
  assert.deepEqual(exportBlockers(p),[]);
  const model=p.draftSpec!.componentDesign!;
  const ports=model.motion!.filter(m=>m.kind==='leadPort');
  assert.equal(ports.length,2);
  close(ports[1].axis[1]-ports[0].axis[1],220);
  assert.deepEqual(ports.map(m=>m.apertureMm),[[24,18],[30,20]]);
  assert.ok(ports.every(m=>m.checks!.length===5&&m.checks!.every(c=>c.clearanceMm>0)));
  const view=(id:string)=>layeredAssembly(p,p.pieces.find(q=>q.pieceKey===id)!,1)!;
  for(const id of ['outer','at-lining-outer']){
    const copies=view(id).copies!;
    assert.deepEqual(copies.map(c=>c.geometry.userData.holes.length),[2,0]);
    assert.equal(copies[0].geometry.userData.openings,undefined);
  }
  const study=studies(p).find(s=>s.kind==='extension')!;
  const scene=spatialModel(p.draftSpec!,study);
  scene.pose(0);
  const [a,b,,wire]=scene.groups;
  const z=b.position.z;
  assert.ok(a.position.z<0&&wire.visible);
  scene.pose(.75);
  assert.ok(a.position.z>0&&!wire.visible);
  close(a.rotation.x,Math.PI/2);
  close(b.position.z,z);
  scene.pose(1);
  close(b.rotation.x,-Math.PI/2);
  assert.ok(b.position.z>0);
  scene.dispose();
  const sleeve=view('at-4-lead-sleeve').geometry;
  sleeve.computeBoundingBox();
  assert.ok(sleeve.boundingBox!.max.z-sleeve.boundingBox!.min.z>8);
  const enlarged=machineryDraft([lining,zipper,bottle,{...extension,returnWidthMm:32}]);
  const supports=(pattern:typeof p)=>pattern.pieces.filter(q=>q.pieceKey.includes('lead-')&&q.pieceKey.endsWith('-support')).map(q=>q.widthMm);
  assert.deepEqual(supports(p),[52,58]);
  assert.deepEqual(supports(enlarged),[52,68]);
  const edit=machineryConcept(closedShell,[lining,zipper,bottle,extension]);
  edit.operations=[{op:'plugWidth',mm:10}];
  const revised=construct(edit,{...input,request:'Widen plug B by 10 mm'});
  assert.deepEqual(supports(reopen(draftLocalPattern(revised.spec))),[52,68]);
  assert.ok(enlarged.techPack.notions.some(n=>n.spec.includes('B 32 × 12 × 38')));
  const request='Route a removable USB-C cable between two bag ports';
  assert.equal(missingConstruction(p.draftSpec!,request),undefined);
  assert.ok(missingConstruction(p.draftSpec!,'Use two fixed USB-C sockets with a removable lead'));
  assert.ok(missingConstruction(machineryDraft([lining,zipper,route]).draftSpec!,request));
  p.draftSpec!.componentDesign!.motion!.splice(model.motion!.indexOf(ports[1]),1);
  assert.throws(()=>requireExportable(p));
});
test('A removable lead must clear its service turn and the loaded bay with sufficient flexible slack',()=>{
  const draft=(edit:Partial<typeof extension>)=>machineryDraft([lining,zipper,bottle,{...extension,...edit}]);
  assert.throws(()=>draft({leadMm:240}),/service slack/);
  assert.throws(()=>draft({portSpacingMm:100}),/farther apart/);
  assert.throws(()=>machineryDraft([lining,zipper,{...extension,depthMm:38}]),/withdrawal/);
  assert.throws(()=>machineryDraft([lining,zipper,bottle,{...extension,centerMm:62}]),/clear fabric/);
  assert.throws(()=>machineryDraft([lining,extension]),/permanent service opening/);
  assert.throws(()=>machineryDraft([extension],blankPanel),/free depth/);
  assert.deepEqual(exportBlockers(machineryDraft([{...extension,depthMm:65}],blankPanel)),[]);
});
