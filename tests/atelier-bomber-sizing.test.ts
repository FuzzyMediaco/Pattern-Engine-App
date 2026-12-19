import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {localDesign} from '../src/atelier/localDesign';
import {conceptOf,construct} from '../src/atelier/construct';
import {assertRevision} from '../src/atelier/revisionChecks';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {openingWalks,kitBlockers} from '../src/stitch/shopping';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const jacket='A tan canvas bomber jacket with a corduroy collar, silk lining, knit cuffs, patch pockets and an inside zipper pocket';
const stock='A canvas bomber jacket with 50% recovery rib cuffs and waistband, 24 in separating front zipper, inside zipper pocket with organza support, inside zipper length 7 in. Chest 48 in, chest ease 7 in, waist 40 in. Waistband depth 2.5 in, cuff depth 2.75 in, hem sweep 52 in.';
function draft(text:string,prior?:Pattern){
  const pattern=draftLocalPattern(localDesign(text,prior?.draftSpec));
  assert.deepEqual(exportBlockers(pattern),[]);
  return pattern;
}
const piece=(p:Pattern,key:string)=>p.pieces.find(c=>c.pieceKey==='bomber-'+key)!;
const span=(p:Pattern,key:string)=>{
  const y=piece(p,key).verticesMm.map(q=>q.y);
  return Math.max(...y)-Math.min(...y);
};

test('absolute and relative sleeve changes preserve the jacket, shoulder, cuffs, pocket and measured arm',()=>{
  const a=draft(jacket);
  const relative='Lengthen only the sleeves by 25 mm';
  const b=draft(relative,a);
  assert.doesNotThrow(()=>assertRevision(a,b,relative));
  assert.equal(b.draftSpec!.scaleMm.height,600);
  assert.deepEqual(b.pieces.filter(c=>c.pathD!==a.pieces.find(p=>p.pieceKey===c.pieceKey)!.pathD)
    .map(p=>p.pieceKey).sort(),['bomber-lining-sleeve','bomber-sleeve']);
  for(const key of ['sleeve','lining-sleeve']){
    assert.equal(span(a,key),478);
    assert.equal(span(b,key),503);
    assert.deepEqual(piece(a,key).geometry!.edges.slice(0,2),piece(b,key).geometry!.edges.slice(0,2));
  }
  assert.deepEqual(a.draftSpec!.stitch,b.draftSpec!.stitch);
  const c=draft('Sleeve length 610 mm',readProjectJson(JSON.stringify(b)));
  assert.equal(span(c,'sleeve')+span(c,'cuff')/2,610);
  assert.equal(span(c,'lining-sleeve'),548);
  assert.deepEqual(c.draftSpec!.cloudDesign!.garmentMeasuredFields,a.draftSpec!.cloudDesign!.garmentMeasuredFields);
  assert.doesNotThrow(()=>assertRevision(b,c,'Sleeve length 610 mm'));
  const d=draft('Shorten both sleeves by half an inch',c);
  assert.ok(Math.abs(span(d,'sleeve')-535.3)<.01);
  const wrong=draft('Lengthen the jacket by 35 mm',a);
  assert.throws(()=>assertRevision(a,wrong,relative),/finished sleeve/);
  const stale=structuredClone(b);
  piece(stale,'lining-sleeve').verticesMm=piece(a,'lining-sleeve').verticesMm;
  assert.throws(()=>assertRevision(a,stale,relative),/finished sleeve/);
});

test('a planner cannot move body dimensions or pocket zip while revising just the sleeves',()=>{
  const prior=draft(jacket);
  const request='Lengthen only the sleeves by 25 mm';
  const current=conceptOf(prior.draftSpec)!;
  const result=construct({...current,height:635,operations:[{op:'zipLength',mm:610}]},
    {units:'mm',source:'prompt',provider:'anthropic',prior:prior.draftSpec,request,locks:{}});
  const after=draftLocalPattern(result.spec);
  assert.doesNotThrow(()=>assertRevision(prior,after,request));
  assert.equal(result.concept.height,600);
  assert.equal(span(after,'sleeve'),503);
  assert.deepEqual(after.draftSpec!.stitch,prior.draftSpec!.stitch);
  const manual=construct(result.concept,{units:'mm',source:'prompt',prior:after.draftSpec,request:'Fit and fabric',locks:{},measures:{arm:575}});
  assert.equal(span(draftLocalPattern(manual.spec),'sleeve'),513);
});

test('front zipper changes ignore a planner operation intended for the pocket',()=>{
  const prior=draft(jacket);
  const request='Use a 24 inch separating front zipper and a 65 mm cuff depth';
  const current=conceptOf(prior.draftSpec)!;
  const result=construct({...current,operations:[{op:'zipLength',mm:609.6}]},
    {units:'in',source:'prompt',provider:'openai',prior:prior.draftSpec,request,locks:{}});
  const p=draftLocalPattern(result.spec);
  assert.deepEqual(exportBlockers(p),[]);
  const bomber=p.draftSpec!.componentDesign!.bomber!;
  assert.equal(result.concept.height,bomber.shoulderToHemMm);
  assert.equal(bomber.zipperMm,609.6);
  assert.equal(bomber.window!.zipMm,prior.draftSpec!.componentDesign!.bomber!.window!.zipMm);
  assert.equal(span(p,'cuff'),130);
  assert.equal(span(p,'sleeve')+span(p,'cuff')/2,540);
});

test('the 24 inch separating zipper and the 7 inch pocket zipper use different installed runs',()=>{
  const p=draft(stock);
  const data=p.draftSpec!.componentDesign!.bomber!;
  assert.equal(data.zipperMm,609.6);
  assert.equal(data.window!.zipMm,177.8);
  assert.ok(Math.abs(data.zipperStopInsetMm-5)<.001);
  assert.equal(data.shoulderToHemMm,692.86);
  const runs=openingWalks(p).filter(o=>o.label.includes('zipper path'));
  assert.equal(runs.length,2);
  assert.ok(runs.every(o=>Math.abs(o.length-609.6)<.01));
  assert.equal(data.ribStretchPercent,50);
  assert.equal(data.ribRecoveryPercent,undefined);
  assert.deepEqual(piece(p,'cuff').constructionMarks!.filter(m=>m.label==='Fold ribbing here').map(m=>m.copy),[0,1]);
  assert.ok(p.techPack.materials.some(m=>/50% crosswise stretch/.test(m.spec)));
  const reopened=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(reopened),[]);
  assert.equal(reopened.draftSpec!.componentDesign!.bomber!.zipperMm,609.6);
  assert.throws(()=>localDesign('A bomber jacket, jacket length 600 mm, 24 in separating zipper'),/zipper needs/);
  assert.throws(()=>localDesign('Keep the jacket length fixed. Use a 26 inch centre front zipper.',p.draftSpec),/zipper needs/);
  const stale=structuredClone(p);
  stale.draftSpec!.componentDesign!.bomber!.zipperMm=560;
  assert.ok(kitBlockers(stale).some(s=>/zipper/.test(s)));
});

test('cuff bulk and recovery constrain hand clearance and actual stretch ratios',()=>{
  const a=draft(jacket);
  assert.throws(()=>draft('Use cuffs with 15% recovery and a thickness of 3 mm',a),/swatch/);
  assert.throws(()=>draft('Use cuffs with 50% stretch, 15% recovery and 3 mm cuff thickness',a),/142.5 mm/);
  assert.throws(()=>draft('A canvas bomber jacket with 15% recovered out of 50% stretched rib cuffs'),/142.5 mm/);
  const request='Use cuffs with 15% tested reliable stretch, 100% recovery and a thickness of 3 mm';
  const b=draft(request,a);
  const spec=b.draftSpec!.componentDesign!.bomber!;
  assert.equal(spec.ribRecoveryPercent,100);
  assert.equal(spec.ribStretchPercent,15);
  assert.equal(spec.cuffThicknessMm,3);
  assert.ok(piece(b,'cuff').widthMm>piece(a,'cuff').widthMm);
  assert.ok(1.15*piece(b,'cuff').widthMm-2*Math.PI*3>=spec.handMm!+10-.01);
  const stretch=b.constructionGraph!.sizes[0].joins.filter(j=>j.mechanics==='stretch');
  assert.ok(stretch.length>=4);
  assert.ok(stretch.every(j=>Math.max(j.easeRatio,1/j.easeRatio)<=1.15001));
  assert.ok(b.techPack.materials.some(m=>/15% crosswise stretch.*3 mm per layer/.test(m.spec)));
  const stale=structuredClone(b);
  stale.draftSpec!.componentDesign!.bomber!.ribRecoveryPercent=15;
  assert.ok(exportBlockers(stale).some(message=>message.includes('swatch')));
  assert.throws(()=>buildStandaloneSvg(stale,{showSeamAllowance:true,multiSize:false}),/swatch/);
  const c=draft('Use 35% rib stretch with 98% recovery',b);
  const edited=c.draftSpec!.componentDesign!.bomber!;
  assert.equal(edited.ribStretchPercent,35);
  assert.equal(edited.declaredStretchPercent,35);
  assert.equal(edited.ribRecoveryPercent,98);
  assert.equal(edited.cuffThicknessMm,3);
  assert.throws(()=>localDesign('Use 9% stretch rib cuffs',a.draftSpec),/recoverable stretch/);
});
