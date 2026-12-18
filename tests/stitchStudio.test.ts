import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {localDesign} from '../src/atelier/localDesign';
import {construct,conceptOf} from '../src/atelier/construct';
import {assertRevision,orderState} from '../src/atelier/revisionChecks';
import {missingConstruction} from '../src/atelier/evidence';
import {issueCode} from '../src/stitch/issue';
import {trouserSpec,resolvePlan} from '../src/stitch/actions';
import {checkPosition} from '../src/stitch/changes';
import {waistPlan} from '../src/stitch/trouserWaist';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {sameDraftGeometry} from '../src/ai/draftComparison';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

const pants='Make me a sewing pattern for maternity pants for a 190 lbs woman who is 5\'9" and 15 weeks pregnant. Adjustable size waist band, not just stretchy. Inexperienced, flowy and soft but not pajamas.';
const jacket='A canvas bomber with a corduroy collar, silk lining, two hand pockets and inside zipper pocket';
const bag='A lined backpack with a removable USB-C lead and an insulated bottle pocket';
test('STITCH • no body measurements inferred from weight, standing height, or stage of pregnancy',()=>{
 const spec=localDesign(pants);
 assert.equal(spec.proficiencyLevel,1);
 const t=spec.stitch!.trousers!;
 assert.deepEqual(t.confirmed,[]);
 assert.equal(t.adjuster,'buttons');
 const w=waistPlan(t);
 assert.ok(w.released>t.seat);
 assert.ok(w.settings.length>1);
 const updated=localDesign('Inseam 75 cm. Full seat 108 cm. Front rise 30 cm.',spec);
 assert.equal(updated.stitch!.trousers!.inseam,750);
 const raised=localDesign('Move over the bump and add 5 cm to the inseam',updated);
 const u=raised.stitch!.trousers!;
 assert.equal(u.inseam,800);
 assert.equal(u.frontRise,300);
 assert.equal(u.backRise,t.backRise+50);
 assert.equal(checkPosition(u),true);
 assert.ok(u.confirmed.includes('frontRise'));
 const order=orderState({entry:{text:pants,photos:[]},provider:'openai',turns:[],units:'in'});
 assert.deepEqual(order.latest,{});
});
test('STITCH • apply adjustments once, keep an unchanged hem, and respect confirmed fastener measurements',()=>{
 const prior=localDesign(pants);
 const p=resolvePlan('trouser','Add 40 mm of total adjustment while holding the hem fixed','in',prior.stitch,[{op:'travel',mm:160}]);
 assert.equal(p.trousers!.travel,160);
 assert.equal(p.trousers!.hem,prior.stitch!.trousers!.hem);
 const tabs=resolvePlan('trouser','Use side tabs without elastic','in',p,[{op:'pitch',mm:12.7},{op:'ease',mm:null}]);
 assert.equal(tabs.trousers!.adjuster,'tabs');
 assert.ok(tabs.trousers!.pitch>=20);
 assert.equal(waistPlan(tabs.trousers!).travel,160);
 assert.throws(()=>resolvePlan('trouser','Switch','in',p,[{op:'cable-right',mm:null}]),/bag/);
 const locked=structuredClone(p);
 locked.trousers!.confirmed.push('pitch');
 assert.throws(()=>waistPlan(resolvePlan('trouser','Use side tabs','in',locked).trousers!),/20 mm/);
});
test('STITCH • a recorded swatch or same-size confirmation is different from a claimed redesign',()=>{
 const spec=localDesign(pants);
 const first=draftLocalPattern(spec);
 const checked=structuredClone(spec.stitch!);
 checked.trousers={...checked.trousers!,testedStretchPct:70,recoveryPct:98};
 const next=draftLocalPattern(trouserSpec(checked,'in','',spec));
 assert.ok(sameDraftGeometry(first,next));
 assert.doesNotThrow(()=>assertRevision(first,next,'Apply the fit check'));
 assert.throws(()=>assertRevision(first,next,'Make another design'),/repeats/);
});
test('STITCH • half-inch relative revisions keep the same center, fit, stock zipper and trim',()=>{
 const spec=localDesign(jacket);
 const c=conceptOf(spec)!;
 const width=spec.stitch!.window!.widthMm;
 for(const phrase of ['1/2 inch','½ inch','half an inch','0.5 inch']){
   const built=construct({...c,height:c.height+50,operations:[{op:'zipLength',mm:157.3}]},{provider:'anthropic',source:'prompt',request:'Make only the inside pocket opening '+phrase+' shorter.',prior:spec,locks:{},units:'in'});
   assert.equal(built.spec.stitch!.window!.widthMm,133.35);
   assert.equal(built.spec.stitch!.window!.zipMm,spec.stitch!.window!.zipMm);
   assert.equal(built.spec.scaleMm.height,spec.scaleMm.height);
   assert.equal(built.concept.operations,undefined);
 }
 assert.equal(width,146.05);
});
test('STITCH • a connector changes the actual clamps, a divider moves without resizing the bottle',()=>{
 const host=localDesign(bag);
 const wide=localDesign('Change to a connector 6 mm wider and update the access split.',host);
 assert.equal(wide.stitch!.route!.plugWidthMm,22);
 assert.deepEqual(wide.scaleMm,host.scaleMm);
 const shift=localDesign('Shift the divider 30 mm to the right.',wide);
 assert.equal(shift.stitch!.bays!.dividerOffsetMm,30);
 assert.equal(shift.stitch!.bays!.bottleDiameterMm,76);
 assert.deepEqual(shift.scaleMm,host.scaleMm);
 const [first,second,third]=[host,wide,shift].map(a=>draftLocalPattern(a));
 assert.ok(!sameDraftGeometry(first,second));
 assert.ok(!sameDraftGeometry(second,third));
 assert.deepEqual(exportBlockers(third),[]);
});
test('STITCH • no carrier invented from accessory terms and no fake panel-mount socket',()=>{
 assert.throws(()=>localDesign('A fitted armband with a cable exit'),/carrier/);
 assert.throws(()=>localDesign('A backpack with a sewn USB-C port'),/template/);
 assert.throws(()=>localDesign('A table skirt for a computer'),/construction/);
 const w=localDesign('A lined pouch with a removable insulated bottle pocket');
 assert.equal(w.constructionId,'pouch');
 const t=localDesign(pants);
 assert.ok(missingConstruction(t,'add ankle drawcords')?.missing.length);
 assert.ok(missingConstruction(w,'Include a padded tablet compartment')?.missing.length);
});
test('STITCH • do not print orphaned pieces after a corrupted portable import',()=>{
 for(const text of [pants,jacket,bag]){
  const p=draftLocalPattern(localDesign(text));
  const roundTrip=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(roundTrip),[]);
  assert.equal(issueCode(roundTrip),issueCode(p));
  delete roundTrip.draftSpec;
  assert.ok(exportBlockers(roundTrip).length);
 }
});

import {inventory} from '../src/stitch/assurance';
import {revisionSchema} from '../src/atelier/contract';
test('STITCH • original projects open and v2 includes the registered features independently of the piece labels',()=>{
 const p=draftLocalPattern(localDesign(jacket));
 const v1={version:1,project:crypto.randomUUID(),source:'device',turns:[],locks:{},observations:[],assumptions:[],repairs:[]};
 assert.equal(revisionSchema.parse(v1).version,1);
 p.atelier=revisionSchema.parse({...v1,version:2,features:inventory(p.draftSpec?.stitch)});
 const read=readProjectJson(JSON.stringify(p));
 assert.deepEqual(exportBlockers(read),[]);
 read.atelier!.features=[];
 assert.ok(exportBlockers(read).some(s=>/required feature/.test(s)));
 assert.equal(revisionSchema.safeParse({...v1,version:2}).success,false);
});
test('STITCH • internal openings, hinged surfaces and an independent support layer each need construction evidence',()=>{
 const jacketSpec=localDesign(jacket);
 assert.ok(missingConstruction(jacketSpec,'A stiffened bodice and boning')?.missing.length);
 const tote=localDesign('A lined tote');
 assert.ok(missingConstruction(tote,'A flap with magnetic snaps')?.missing.length);
 assert.ok(missingConstruction(tote,'Include a protected slot for a tool')?.missing.length);
 assert.ok(missingConstruction(tote,'A hinged panel')?.missing.length);
 assert.equal(missingConstruction(tote,'No magnets please'),undefined);
});
test('STITCH • explicit serviceable alternative retains requested host',()=>{
 const spec=localDesign('Backpack with sewn USB-C port. Use a removable USB-C cable pass-through instead.');
 assert.equal(spec.constructionId,'backpack');
 assert.ok(spec.stitch?.route);
});

import {mayWriteProject} from '../src/stitch/assurance';
test('STITCH • every signed-in maker can create, with a separate emergency read mode',()=>{
 assert.equal(mayWriteProject(undefined,'member'),true);
 assert.equal(mayWriteProject(undefined,'owner'),true);
 assert.equal(mayWriteProject(undefined,undefined),false);
 assert.equal(mayWriteProject('owner','member'),false);
 assert.equal(mayWriteProject('read','owner'),false);
 assert.equal(mayWriteProject('all','member'),true);
 assert.equal(mayWriteProject('all',undefined),false);
 assert.equal(mayWriteProject('typo','owner'),false);
});

test('STITCH • relative edits belong only to the named mechanism or garment',()=>{
 const a=localDesign(jacket);
 const b=localDesign('Shorten the jacket by 20 mm and keep the pocket opening unchanged.',a);
 assert.equal(b.scaleMm.height,a.scaleMm.height-20);
 assert.deepEqual(b.stitch!.window,a.stitch!.window);
 const left=localDesign('Move the cable to the left.',localDesign(bag));
 const right=localDesign('Shift the divider 30 mm to the right.',left);
 assert.equal(right.stitch!.route!.side,'left');
 assert.equal(right.stitch!.bays!.dividerOffsetMm,30);
});
test('STITCH • separate host pockets require a registered patch or an independently sewn zipper',()=>{
 const text='A lined backpack with USB-C cable exit and a separate front pocket';
 const open=localDesign(text);
 const pattern=draftLocalPattern(open);
 assert.ok(pattern.pieces.some(p=>p.pieceKey==='patch-pocket'));
 assert.deepEqual(exportBlockers(pattern),[]);
 assert.equal(missingConstruction(open,text),undefined);
 const zip='A lined backpack with USB-C cable exit and zippered front pocket';
 assert.ok(missingConstruction(localDesign(zip),zip)?.missing.length);
});
test('STITCH • duplicated clip, false allowance and overwritten instructions stop cutting after import',()=>{
 for(const text of [jacket,pants,bag]){
  const first=draftLocalPattern(localDesign(text));
  const damaged=structuredClone(first);
  damaged.seamAllowanceMm=35;
  assert.ok(exportBlockers(readProjectJson(JSON.stringify(damaged))).length);
  const script=structuredClone(first);
  script.techPack.assemblySteps[1].instruction='Cut through both faces before stitching.';
  assert.ok(exportBlockers(readProjectJson(JSON.stringify(script))).length);
 }
 const damaged=draftLocalPattern(localDesign(bag));
 const panel=damaged.pieces.find(p=>p.pieceKey==='lead-facing')!;
 const clip=structuredClone(panel.constructionMarks!.find(m=>m.label.includes('Cut only after'))!);
 clip.points.forEach(p=>p.y+=15);
 panel.constructionMarks!.push(clip);
 assert.ok(exportBlockers(readProjectJson(JSON.stringify(damaged))).some(x=>/notch|mark|opening/i.test(x)));
});

test('a planner value in percent cannot collapse sample seat ease on adjustable pants',()=>{
 const turn={title:'Sample trouser',height:1090,width:580,depth:590,color:'#884455',material:'twill' as const,
  tool:{method:'block' as const,style:'tailored' as const,block:'A' as const,easePercent:10,lengthBonusPercent:0},
  operations:[{op:'button-elastic' as const,mm:null},{op:'ease' as const,mm:10},{op:'travel' as const,mm:150},{op:'pitch' as const,mm:25}]};
 const input={request:pants,source:'prompt' as const,units:'mm' as const,locks:{}};
 const built=construct(turn,input);
 assert.equal(built.spec.stitch?.trousers?.ease,100);
 assert.equal(built.spec.stitch?.trousers?.travel,150);
 assert.ok(built.notes.some(text=>text.includes('seat allowance')));
 assert.deepEqual(exportBlockers(draftLocalPattern(built.spec)),[]);
 assert.throws(()=>construct(turn,{...input,request:pants+' Use seat ease 10 mm.'}));
});

test('a precise depth request changes the locked sidewall only, even from an inch workspace',()=>{
 const current={title:'Measured oval',width:407,height:271,depth:80,material:'cotton' as const,color:'#EEBB22',
    tool:{method:'program' as const,panels:[{id:'shell',form:'band' as const,size:['depth']}]}};
 const prior={title:current.title,atelier:{current,locks:{width:407,height:271,depth:80}}} as unknown as import('../src/types/pattern').UniversalPatternBundle;
 const locks=(text:string)=>orderState({entry:{text,photos:[]},prior,turns:[],units:'in',provider:'openai'}).state.locks;
 assert.deepEqual(locks('Change only the depth of the gusset to 105 mm. Keep my face dimensions and colors.'),{width:407,height:271,depth:105});
 assert.equal(locks('Make the gusset thicker by 25 mm.').depth,105);
 assert.equal(locks('Make the sidewall thinner by 2 cm.').depth,60);
 assert.equal(locks('Make my zipper 105 mm long.').depth,80);
});
