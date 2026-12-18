import { test } from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {sewingEvidence,sewingEvidenceSchema} from '../src/ai/sewingEvidence';
import {buildCloudSpec} from '../src/ai/compile';
import {construct,conceptOf} from '../src/atelier/construct';
import {localDesign} from '../src/atelier/localDesign';
import {readProjectJson} from '../src/local/libraryFormat';
import {blocks} from '../src/ai/garmentPlan';
import type {SavedDesign} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {bomberIds as ids} from '../src/local/developable/bomber';
import {sampleGeometry} from '../src/local/developable/geometry';
import {emptyPlan, type StitchPlan} from '../src/stitch/plan';
import {jacketBlockers, windowIds, windowTitles, windowPractice} from '../src/stitch/jacketWindow';
import {bomberAssembly} from '../src/utils/bomberAssembly';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const window={widthMm:146.05,heightMm:9.525,zipMm:170};
function draft(change:Partial<StitchPlan>={},block:'A'|'B'='B',lined=true) {
  const design:SavedDesign={version:1,locks:{},grounding:{observations:[],uncertainties:[]},proposal:{
    version:1,name:'Contrast jacket',material:'canvas',color:'#ab7634',
    dimensions:{width:400,height:620,depth:250},
    shape:{kind:'garment',style:'bomber',block,lengthMm:620,bustEaseMm:160,waistEaseMm:180,
      hipEaseMm:80,hemSweepMm:blocks[block].hip+90,lining:lined?'full':'unlined'}}};
  const stitch:StitchPlan={...emptyPlan(),collar:'corduroy',lining:'silk',window,...change};
  return draftLocalPattern({...buildCloudSpec(design,'mm','prompt'),stitch});
}

test('a shaped collar walks both necklines without stretch and leaves cuffs and band in rib',()=>{
  for(const block of ['A','B'] as const){
    const b=draft({},block), piece=(id:string)=>b.pieces.find(p=>p.pieceKey===id)!;
    assert.deepEqual(jacketBlockers(b),[]);
    assert.deepEqual(exportBlockers(b),[]);
    assert.equal(piece(ids.collar).materialGroup,'Corduroy');
    assert.equal(piece(ids.cuff).materialGroup,'Rib knit');
    assert.equal(piece(ids.band).materialGroup,'Rib knit');
    assert.equal(piece(ids.undercollar).pathD,piece(ids.collarSupport).pathD);
    assert.match(piece(ids.liningFront).materialSpec!,/Silk/);
    assert.equal(piece(windowIds.bag).materialGroup,'Pocketing');
    assert.equal(piece(windowIds.support).materialGroup,'Organza');
    const joins=b.draftSpec!.componentDesign!.joins.filter(j=>j.a.panel.includes('collar'));
    assert.equal(joins.filter(j=>j.b.edge.includes('neck')).length,10);
    assert.ok(joins.every(j=>j.mode==='match'));
    const arcs=piece(ids.collar).geometry!.edges.filter(e=>e.kind==='arc');
    assert.equal(arcs.length,5);
    const rib=draft({collar:'rib'},block);
    assert.notEqual(piece(ids.collar).pathD,rib.pieces.find(p=>p.pieceKey===ids.collar)?.pathD);
    assert.ok(!rib.pieces.some(p=>p.pieceKey===ids.undercollar));
  }
});

test('one narrower window updates both matching marks and the exercise while keeping the center fixed',()=>{
  const b=draft(), revised=draft({window:{...window,widthMm:133.35}});
  for(const pattern of [b,revised]){
    assert.deepEqual(exportBlockers(pattern),[]);
    const w=pattern.draftSpec!.componentDesign!.bomber!.window!;
    assert.equal(w.cx,b.draftSpec!.componentDesign!.bomber!.window!.cx);
    const practice=windowPractice(w);
    assert.ok(Math.abs(practice.box[1].x-practice.box[0].x-w.widthMm)<1e-6);
    for(const key of [ids.liningFront,windowIds.bag]){
      const piece=pattern.pieces.find(p=>p.pieceKey===key)!;
      const boxes=piece.constructionMarks!.filter(m=>m.label==='Sew box' && m.points.length===5);
      assert.equal(boxes.length,1);
      assert.equal(boxes[0].copy,0);
      assert.equal(piece.constructionMarks!.filter(m=>m.label==='Clip after sewing').length,5);
      const [a,b,c]=boxes[0].points;
      assert.ok(Math.abs(b.x-a.x-w.widthMm)<.001 && Math.abs(c.y-b.y-w.heightMm)<.001);
      assert.ok(Math.abs((a.x+b.x)/2-(key===ids.liningFront?w.cx:piece.widthMm/2))<.001);
    }
    assert.equal(pattern.techPack.notions.filter(n=>/zipper/i.test(n.item)).length,2);
    const evidence=sewingEvidenceSchema.parse(sewingEvidence(pattern));
    assert.equal(evidence.pockets?.length,3);
    assert.deepEqual(evidence.closures?.find(cl=>cl.kind==='zipper'),{
      kind:'zipper',panelA:windowIds.lining,panelB:windowIds.bag,usableTeethMm:w.zipMm,edgeLengthsMm:[w.zipMm,w.zipMm]});
    assert.deepEqual(evidence.openings.find(o=>o.label==='Inside zipper window')?.edgeLengthsMm,[w.widthMm]);
    const sequence=pattern.techPack.assemblySteps.map(s=>s.title).filter(title=>windowTitles.some(t=>t===title));
    assert.deepEqual(sequence,[...windowTitles]);
  }
  const wrong=revised.pieces.find(p=>p.pieceKey===windowIds.bag)!;
  wrong.constructionMarks!.find(m=>m.label==='Sew box' && m.points.length===5)!.points[0].x+=2;
  assert.match(jacketBlockers(revised).join(' '),/box/);
});

test('reject misplaced hardware, impossible pockets and missing lining before printing',()=>{
  assert.throws(()=>draft({window:{...window,zipMm:148}}),/6–50 mm longer/);
  assert.throws(()=>draft({window:{...window,widthMm:220,zipMm:245}},'A'),/facing/);
  assert.throws(()=>draft({},'B',false),/lined jacket/);
});

test('local and provider paths preserve shell, patch pockets and fit during a half-inch opening revision',()=>{
  const spec=localDesign('A tan canvas bomber jacket with a corduroy collar, silk lining and an inner zipper pocket');
  assert.equal(spec.fabricType,'canvas');
  const active=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(active),[]);
  const reopened=readProjectJson(JSON.stringify(active));
  assert.deepEqual(jacketBlockers(reopened),[]);
  const request='Make the inside pocket opening half an inch shorter. Keep the rest of the jacket.';
  const revised=localDesign(request,reopened.draftSpec);
  const concept=conceptOf(reopened.draftSpec)!;
  const response=construct({...concept,operations:[{op:'windowWidth',mm:133.35}]},{
    units:'in',source:'prompt',request,prior:reopened.draftSpec,locks:{}});
  for(const result of [revised,response.spec]){
    const next=draftLocalPattern(result);
    assert.equal(next.draftSpec!.stitch!.window!.widthMm,133.35);
    assert.equal(next.draftSpec!.fabricType,'canvas');
    assert.deepEqual(exportBlockers(next),[]);
    for(const key of [ids.front,ids.back,ids.sleeve,ids.band,ids.pocket])
      assert.equal(next.pieces.find(p=>p.pieceKey===key)?.pathD,active.pieces.find(p=>p.pieceKey===key)!.pathD);
  }
});

test('stand seams and pocket box land on their corresponding 3D surfaces',()=>{
  const pattern=draft();
  const panels=pattern.draftSpec!.componentDesign!.panels;
  const samples=new Map(pattern.pieces.map(piece=>{
    const m=bomberAssembly(pattern,piece,1,'construction')!;
    const panel=panels.find(p=>p.id===piece.pieceKey)!;
    if(panel.form.kind!=='outline')throw Error('Missing outline');
    const ranges=sampleGeometry(panel.form.geometry).ranges;
    const boundary=m.seamLineGeometry.getAttribute('position');
    assert.ok(Array.from(m.geometry.getAttribute('position').array).every(Number.isFinite));
    return [piece.pieceKey,{m,ranges,boundary}] as const;
  }));
  function ends(p:{panel:string;edge:string;copy:number}){
    const {m,ranges,boundary}=samples.get(p.panel)!;
    const range=ranges.get(p.edge)!;
    const sign=m.instances[p.copy].mirrorX?-1:1;
    return [range.start,range.end].map(i=>[boundary.getX(i)*sign,boundary.getY(i),boundary.getZ(i)]);
  }
  for(const j of pattern.draftSpec!.componentDesign!.joins.filter(j=>j.a.panel.includes('collar'))){
    const a=ends(j.a),b=ends(j.b);
    if(j.orientation==='opposite')b.reverse();
    a.forEach((p,i)=>assert.ok(Math.hypot(...p.map((x,k)=>x-b[i][k]))<5,j.a.edge+' and '+j.b.edge+' miss'));
  }
  const folded=ends({panel:windowIds.bag,edge:'top',copy:0})[0];
  const lower=ends({panel:windowIds.bag,edge:'bottom',copy:0})[1];
  assert.ok(Math.hypot(...folded.map((x,i)=>x-lower[i]))<2);
  for(const {m} of samples.values()){m.geometry.dispose();m.seamLineGeometry.dispose();}
});

test('exported SVG contains two equal, actual-size box paths and protected Y cuts',()=>{
  const pattern=draft();
  const svg=buildStandaloneSvg(pattern,{showSeamAllowance:true,multiSize:false});
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  const [,,width,height]=doc.documentElement!.getAttribute('viewBox')!.split(' ').map(Number);
  assert.equal(width,parseFloat(doc.documentElement!.getAttribute('width')!));
  assert.equal(height,parseFloat(doc.documentElement!.getAttribute('height')!));
  for(const key of [windowIds.lining,windowIds.bag]){
    const panel=Array.from(doc.getElementsByTagName('g')).find(g=>g.getAttribute('data-piece-key')===key)!;
    const paths=Array.from(panel.getElementsByTagName('title')).map(t=>({
      title:t.textContent,path:(t.nextSibling as unknown as Element).getAttribute('d')!,
    }));
    const box=paths.find(({title,path})=>title==='Sew box' && path.split('L').length===5)!;
    const [x,y,x2,, ,y2]=box.path.replace(/[ML]/g,'').trim().split(/\s+/).map(Number);
    assert.ok(Math.abs(x2-x-window.widthMm)<.01 && Math.abs(y2-y-window.heightMm)<.01);
    assert.equal(paths.filter(p=>p.title==='Clip after sewing').length,5);
  }
});

test('a stored pocket cannot introduce a second slit, stale hardware or an unsafe sequence',()=>{
  const pattern=draft();
  const lining=pattern.pieces.find(p=>p.pieceKey===windowIds.lining)!;
  const cut=lining.constructionMarks!.find(m=>m.label==='Clip after sewing')!;
  lining.constructionMarks!.push({...cut,copy:1});
  assert.match(exportBlockers(pattern).join(' '),/protected clip/);
  lining.constructionMarks!.pop();
  const zipper=pattern.techPack.notions.find(n=>n.item==='Pocket coil zipper')!;
  zipper.quantity='0';
  assert.match(exportBlockers(pattern).join(' '),/clearance/);
  zipper.quantity='1';
  const steps=pattern.techPack.assemblySteps;
  const i=steps.findIndex(s=>s.title===windowTitles[1]);
  [steps[i],steps[i+1]]=[steps[i+1],steps[i]];
  assert.match(exportBlockers(pattern).join(' '),/before slashing/);
});
