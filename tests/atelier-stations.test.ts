import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {conceptOf,construct} from '../src/atelier/construct';
import type {Concept} from '../src/atelier/contract';
import {readLocks} from '../src/ai/client';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import {assertRevision} from '../src/atelier/revisionChecks';
import {centerSpan,stripPeaks} from '../src/engineering/sectionMeasure';
import {placeWindow} from '../src/stitch/jacketWindow';
import {resolveInterface} from '../src/stitch/actions';
import type {ConfirmedDraftSpec} from '../src/types/pattern';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
function draft(c:Concept,request:string,prior?:ConfirmedDraftSpec){
  const result=construct(c,{request,prior,source:'prompt',provider:'openai',units:'mm',locks:readLocks(request,prior)});
  return draftLocalPattern(result.spec);
}
const strip:Concept={
  title:'Joined strip',material:'cotton',color:'#54647d',width:320,height:120,depth:44,
  tool:{method:'program',panels:[{id:'panel',form:'path',start:[0,0],
    path:[[320,0],[320,62],[252,120],[194,72],[126,72],[68,120],[0,62],[0,0]].map(([x,y],i)=>
      ({op:'line',id:'e'+(i+1),to:[x,y]}))}],
    joins:[{a:'panel.e2',b:'panel.e8'}],
    finishes:['e1','e3','e4','e5','e6','e7'].map(e=>({edge:'panel.'+e,how:'open'}))},
};
test('A local height inside a continuous strip is not an overall height or the end seam',()=>{
  const request='Make it 63 mm deep at the center.';
  assert.deepEqual(readLocks(request),{});
  const before=structuredClone(strip);
  const p=draft(strip,request);
  assert.equal(centerSpan(p.pieces[0].verticesMm)?.height,63);
  const revised=draft(strip,'Lower both points by 22 mm.',p.draftSpec);
  assert.deepEqual(stripPeaks(revised.draftSpec!.componentDesign),{left:142,right:142,section:63,width:320});
  assert.deepEqual(stripPeaks(p.draftSpec!.componentDesign),{left:120,right:120,section:63,width:320});
  assert.deepEqual(strip,before);
  assert.deepEqual(exportBlockers(revised),[]);
  revised.draftSpec!.options!.sectionHeightMm=71;
  assert.ok(exportBlockers(revised).some(x=>/height halfway/i.test(x)));
});
test('A local reach edit walks the fitted curve and cannot scale the opposite side',()=>{
  const curved:Concept={title:'Asymmetric profile',material:'cotton',color:'#54647d',width:240,height:210,depth:60,
    tool:{method:'outline',build:'gusset',details:[],smooth:true,contour:[[0,0],[.91,0],[.54,.19],[.43,.49],[.55,.82],[1,1],[0,1]]}};
  const p=draft(curved,'Use this profile.');
  const request='Extend only the upper point 21 mm to the right. Keep the lower one fixed.';
  const wrong=draft({...curved,width:261},'Rescale it.');
  assert.throws(()=>assertRevision(p,wrong,request),/opposite end/);
  const repaired=draft({...curved,width:261},request,p.draftSpec);
  const span=(pattern:typeof p,upper:boolean)=>{
    const pts=pattern.pieces.find(x=>x.pieceKey==='face')!.verticesMm;
    return Math.max(...pts.filter(v=>upper?v.y<90:v.y>120).map(v=>v.x))-Math.min(...pts.map(v=>v.x));
  };
  assert.ok(Math.abs(span(repaired,true)-span(p,true)-21)<.02);
  assert.ok(Math.abs(span(repaired,false)-span(p,false))<.02);
  assertRevision(p,repaired,request);
  assert.deepEqual(exportBlockers(repaired),[]);
});
test('A specified zipper has stop clearance unless the user specified conflicting dimensions',()=>{
  function opening(request:string){
    return resolveInterface('panel',request,'mm',undefined,[
      {op:'zip-window',mm:null},{op:'windowWidth',mm:180},{op:'zipLength',mm:200}
    ]).window!;
  }
  const w=opening('inside zipper length 180 mm');
  const spec=draft(strip,'Use my strip.').draftSpec!;
  spec.stitch=resolveInterface('panel','inside zipper length 180 mm','mm',undefined,[{op:'zip-window',mm:null},{op:'windowWidth',mm:180}]);
  assert.match(windowReport(spec)!,/180 mm zipper.*opening is 164 mm/);
  spec.unitSystem='in';
  spec.stitch.window={widthMm:146.05,heightMm:9.525,zipMm:177.8};
  assert.match(windowReport(spec)!,/7 in zipper.*opening is 5.75 in/);
  assert.equal(w.zipMm,180);
  assert.equal(w.widthMm,164);
  const panel={width:300,top:0,bottom:260};
  assert.equal(placeWindow(w,panel).zipMm,180);
  const conflict=opening('pocket opening 180 mm, inside zipper length 180 mm');
  assert.equal(conflict.widthMm,180);
  assert.throws(()=>placeWindow(conflict,panel),/stops clear/);
});

test('Stretch and nap are independent. A single strip closed at the short ends keeps both rims free',()=>{
  const fleece={...strip,material:'fleece'} as const;
  const p=draft(fleece,'My fleece has 18 percent stretch. Make it 63 mm deep at the center.');
  const revised=draft(fleece,'Lower both points by 22 mm.',p.draftSpec);
  for(const pattern of [p,revised]){
    assert.equal(conceptOf(pattern.draftSpec)?.material,'fleece');
    const marks=pattern.pieces[0].constructionMarks!;
    const a=marks.find(m=>m.kind==='nap')!.points;
    const b=marks.find(m=>m.kind==='stretch')!.points;
    assert.ok(Math.abs((a[0].x-a[1].x)*(b[0].x-b[1].x)+(a[0].y-a[1].y)*(b[0].y-b[1].y))<.001);
    const steps=pattern.techPack.assemblySteps;
    assert.equal(steps.length,3);
    assert.match(steps[0].instruction,/118 mm/);
    assert.match(steps[1].instruction,/320 mm/);
    assert.match(steps[2].instruction,/other rim/);
    assert.deepEqual(exportBlockers(pattern),[]);
  }
  const plain=draft(strip,'Switch to plain cotton.',revised.draftSpec);
  assert.equal(plain.draftSpec?.options?.stretchPercent,undefined);
  assert.equal(plain.pieces[0].constructionMarks?.some(m=>m.kind==='stretch'),false);
  assert.equal(draft(fleece,'Use fleece.').draftSpec?.options?.stretchPercent,undefined);
});

import {windowReport} from '../src/atelier/evidence';
import {reviewPacket} from '../src/engineering/review';
import {pieceColor} from '../src/utils/assemblyPreview';
import {readProjectJson} from '../src/local/libraryFormat';
test('A dense lining keeps its own dye and exposes collar and body joins even when the review text is full',()=>{
  const c:Concept={title:'Outer layer',material:'canvas',color:'#ad8757',width:620,height:660,depth:260,
    tool:{method:'fitted',style:'bomber',block:'B',ease:130,waistEase:140,hipEase:105,sweep:1150,
      neckline:20,lining:true,pockets:true,cuff:65,collar:41,layer:null}};
  const p=draft(c,'Make a deep blue silk lining and burgundy corduroy collar.');
  const restored=readProjectJson(JSON.stringify(p));
  const lining=restored.pieces.find(q=>q.fabricZone==='Lining'&&!q.materialGroup)!;
  const collar=restored.pieces.find(q=>q.materialGroup==='Corduroy')!;
  const exterior=restored.pieces.find(q=>q.fabricZone==='Main')!;
  assert.equal(pieceColor(lining,restored),'#183E7A');
  assert.equal(pieceColor(collar,restored),'#6E2638');
  assert.notEqual(pieceColor(exterior,restored),'#183E7A');
  assert.match(restored.techPack.materials.find(m=>m.item==='Lining fabric')!.spec,/deep blue/);
  const packet=JSON.parse(reviewPacket(restored,'x'.repeat(490)));
  assert.ok(packet.links.some(([a,b]:number[])=>[a,b].includes(restored.pieces.indexOf(collar)+1)&&[a,b].includes(restored.pieces.indexOf(exterior)+1)));
  assert.equal(packet.links.reduce((sum:number,row:number[])=>sum+row[2],0),packet.joins);
  assert.deepEqual(exportBlockers(restored),[]);
});

import {missingConstruction} from '../src/atelier/evidence';
import {featureClauses} from '../src/atelier/featureClauses';
test('A coordinated list of exclusions stops at a new instruction and keeps actual requirements',()=>{
  const p=draft(strip,'Make the strip.').draftSpec!;
  for(const phrase of ['No pockets, lining or handles.', 'Without any lining, snaps, zippers, or buttons.',
    'I left out lining, pockets and handles as you asked.','Omit the padding and the lining.']){
    assert.equal(featureClauses(phrase).excludeLining,true);
    assert.equal(missingConstruction(p,phrase),undefined);
  }
  for(const phrase of ['No patch pockets, but add a lining.', 'No handles. Use a cotton lining.',
    'No handles, lining required.', 'I left out pockets and added a lining.']){
    assert.match(missingConstruction(p,phrase)!.missing.join(' '),/lining/);
  }
  assert.match(missingConstruction(p,'No lining, but attach a zipper.')!.missing.join(' '),/zip/);
  const backed=draft({...strip,operations:[{op:'cotton-lining',mm:null}]},'Add cotton lining.');
  assert.match(missingConstruction(backed.draftSpec!,'No handles, pockets or lining.')!.missing[0],/unlined/);
});
