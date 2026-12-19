/**
 * Run with node_modules/.bin/tsx scripts/stitch-transfer.ts from the repo root.
 * No account, browser, inference, user data or internet access. Only the brief
 * and then the revision reach localDesign. The proof annotations are withheld.
 */
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {DOMParser,DOMImplementation,XMLSerializer} from '@xmldom/xmldom';
import {missingConstruction} from '../src/atelier/evidence';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {ConfirmedDraftSpec, UniversalPatternBundle, Point2D} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const dir=new URL('../docs/qa/stitch/',import.meta.url);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,16);
const unique=<T>(a:T[])=>[...new Set(a)];
const read=(name:string)=>JSON.parse(readFileSync(new URL(name+'.json',dir),'utf8')) as Case[];
const codes={
 AD:'Adjustment',XP:'Expansion',CL:'Closures',RA:'Routing',IN:'Material layers',ST:'Structure',
 DV:'Compartments',RM:'Removable parts',AR:'Articulation',FR:'Fold and transform',SH:'Contoured surfaces',AN:'Anchors and wear'
};
type Tag=keyof typeof codes;
interface Case {id:string;category:string;title:string;codes:Tag[];brief:string;proof:string;revision:string}
interface RecordSet {
 phase:'unresolved'|'draft-error'|'blocked'|'export-check-clear';
 issues?:number[];
 intakeGap?:string[];
 active?:Record<string,string|number|boolean|undefined>;
 construction?:string;
 panels?:string[];
 cuts?:number;
 joins?:number;
 steps?:number;
 missing?:Tag[];
 ms:number;
}
const issues:string[]=[];
function issue(message:string){
 // Persist public diagnostics only. Do not copy stack traces, paths or keys.
 const clean=message.split('\n')[0].replace(/(?:file:\/\/|\/workspace\/|\/home\/|\/tmp\/)\S+/g,'[path]').slice(0,300);
 if(!issues.includes(clean))issues.push(clean);
 return issues.indexOf(clean);
}
function missing(p:UniversalPatternBundle, required:Tag[]){
 const g=p.constructionGraph?.sizes.find(s=>s.size===p.baseSize);
 const parts=p.pieces.map(x=>[x.name,x.materialGroup,x.materialSpec].join(' ')).join(' ');
 const hardware=p.techPack.notions.map(n=>n.item).join(' ');
 const labels=[...(g?.joins??[]).map(j=>j.id),...(g?.openings??[]).map(o=>o.label),...(g?.measures??[]).map(m=>m.label)].join(' ');
 const evidence=parts+' '+hardware+' '+labels;
 const curved=p.pieces.some(x=>x.geometry?.edges.some(e=>e.kind!=='line')||x.darts?.length>0);
 const layered=p.pieces.some(x=>x.fabricZone==='Lining'||x.fabricZone==='Interfacing');
 // Weak signals only. A layer, zip or hinge elsewhere on the wrong object is
 // no proof of the required function. Compare manually with each proof field.
 const seen:Record<Tag,boolean>={
  AD:/adjust|slider|elastic|setting|travel|ladder|release tab/i.test(evidence),
  XP:/expan|bellows|godet|gusset|pleat|release|travel/i.test(evidence),
  CL:/zip|snap|button|buckle|clasp|hook.and.loop|drawcord|closure/i.test(evidence),
  RA:/channel|casing|routing|pass.through|cord exit/i.test(evidence),
  IN:layered||/batting|interlining|insulat|padding|facing/i.test(evidence),
  ST:/stiffener|boning|reed|removable board|staves|stay tape|interfacing|insert board/i.test(evidence),
  DV:/pocket|compartment|divider|partition|bottle|cradle|holster/i.test(evidence),
  RM:/detach|remov|interchange|release tab|hook.and.loop/i.test(evidence),
  AR:/articul|pivot|hinge|joint|rotation/i.test(evidence),
  FR:!!g?.finishes.some(f=>f.kind==='fold')||/fold|roll.up|invert|lift tape|reversib/i.test(evidence),
  SH:curved||p.pieces.some(x=>x.verticesMm.length>20),
  AN:/anchor|stay tape|reinforce|backing|support|webbing|facing/i.test(evidence)
 };
 return required.filter(c=>!seen[c]);
}
function signature(pattern:UniversalPatternBundle){
 const g=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
 const coords=(pts:Point2D[])=>pts.map(({x,y})=>[+x.toFixed(2),+y.toFixed(2)]);
 const pieces=pattern.pieces.flatMap(p=>Array(p.cutQty).fill(hash([coords(p.verticesMm),coords(p.seamAllowanceVerticesMm??[])]))).sort();
 const marks=hash(pattern.pieces.map(p=>hash([coords(p.notches),p.constructionMarks?.map(m=>[m.kind,m.copy,coords(m.points)])])).sort());
 const seams=hash((g?.joins??[]).map(j=>hash([j.a,j.b,j.orientation,j.easeRatio,j.overlay])).sort());
 return {pieces,marks,seams};
}
function overlap(a:string[],b:string[]){
 const rest=b.slice();
 let n=0;
 for(const x of a){const at=rest.indexOf(x);if(at>=0){n++;rest.splice(at,1);}}
 return Number((n/(a.length+b.length-n)).toFixed(4));
}
function run(request:string,c:Case,prior?:ConfirmedDraftSpec) {
 const start=performance.now();
 const result:RecordSet={phase:'unresolved',ms:0};
 let spec:ConfirmedDraftSpec|undefined;
 let shape:ReturnType<typeof signature>|undefined;
 try{
   spec=localDesign(request,prior,'mm');
   result.phase='draft-error';
   result.intakeGap=missingConstruction(spec,request)?.missing;
   const plan=spec.stitch;
   if(plan){
     const t=plan.trousers, w=plan.window, r=plan.route, b=plan.bays;
     result.active={
       ...(t&&{closure:t.adjuster,travel:t.travel,pitch:t.pitch,position:t.position,inseam:t.inseam,hem:t.hem}),
       ...(w&&{aperture:w.widthMm,zip:w.zipMm}),...(plan.collar&&{collar:plan.collar}),...(plan.lining&&{lining:plan.lining}),
       ...(r&&{plugWidth:r.plugWidthMm,side:r.side}),...(b&&{bore:b.bottleDiameterMm,padding:b.insulationMm,divider:b.divider}),
     };
   }
   const p=draftLocalPattern(spec);
   spec=p.draftSpec??spec;
   result.construction=p.subSilhouette||spec.constructionId;
   result.panels=p.pieces.map(x=>x.pieceKey);
   result.cuts=p.pieces.reduce((sum,x)=>sum+x.cutQty,0);
   result.joins=p.constructionGraph?.sizes.find(s=>s.size===p.baseSize)?.joins.length;
   result.steps=p.techPack.assemblySteps.length;
   result.missing=missing(p,c.codes);
   shape=signature(p);
   const blocked=exportBlockers(p);
   result.phase=blocked.length?'blocked':'export-check-clear';
   if(blocked.length)result.issues=unique(blocked.map(issue));
 }catch(error){result.issues=[issue(error instanceof Error?error.message:'Unknown error')];}
 result.ms=+(performance.now()-start).toFixed(3);
 return {spec,result,shape};
}
function pair(c:Case) {
 const first=run(c.brief,c);
 const second=first.spec?run(c.revision,c,first.spec):run(c.brief+' '+c.revision,c);
 const a=first.shape,b=second.shape;
 const changes=a&&b?{
   outlineOverlap:overlap(a.pieces,b.pieces),marks:a.marks!==b.marks,seams:a.seams!==b.seams,
   switched:first.result.construction!==second.result.construction,
 }:undefined;
 return {id:c.id,initial:first.result,revision:second.result,context:first.spec?'stored':'restated',changes};
}
type Pair=ReturnType<typeof pair>;
function summary(rows:Pair[]){
 function turns(a:RecordSet[]){
   const times=a.map(t=>t.ms).sort((a,b)=>a-b);
   return {attempts:a.length,phases:Object.fromEntries(unique(a.map(t=>t.phase)).map(k=>[k,a.filter(t=>t.phase===k).length])),
     drafted:a.filter(x=>x.panels).length,
     intakeWarnings:a.filter(x=>x.intakeGap).length,
     clearWithMissingSignals:a.filter(x=>x.phase==='export-check-clear'&&x.missing?.length).length,
     medianMs:times[Math.floor((times.length-1)*.5)],p95Ms:times[Math.floor((times.length-1)*.95)]};
 }
 return {initial:turns(rows.map(r=>r.initial)),revision:turns(rows.map(r=>r.revision)),
   pairedGeometry:rows.filter(r=>r.changes).length,
   outlineChanges:rows.filter(r=>r.changes&&r.changes.outlineOverlap<1).length,
   changedMarks:rows.filter(r=>r.changes?.marks).length,
   changedJoins:rows.filter(r=>r.changes?.seams).length,
   changedConstruction:rows.filter(r=>r.changes?.switched).length,
   restated:rows.filter(r=>r.context==='restated').length};
}
const plan=read('briefs'),held=read('heldout');
const cases=[...plan,...held];
if(plan.length!==200||held.length!==60||unique(cases.map(c=>c.id)).length!==260||
   unique(cases.map(c=>c.brief.toLowerCase())).length!==260||
   cases.some(c=>!c.brief || !c.revision || !c.proof || c.codes.some(k=>!(k in codes))))
 throw Error('Invalid challenge fixture.');
const rows:Pair[]=[];
function save(){
 const header={
  version:1,mode:'Local text, mm, no network, no model, no paid inference',costUsd:0,
  fixtureHash:hash(cases),complete:rows.length===260,
  sources:'S = 200 retained briefs. H = 60 new agent-authored holdouts across the same ten categories, six each. They are not external human validation.',
  method:'Only brief text goes to localDesign. Stored spec + revision when available, original brief + revision after a failed parse. Calls draftLocalPattern and exportBlockers for each resolved spec even after a missingConstruction warning (intakeGap). Commands with intake warnings may be stopped by the app. Issues are zero-based indices.',
  signals:'Missing means no weak structural cue for the tagged feature in panels, materials, curves, notions, registered measures, openings or joins. Signals alone cannot prove the intended object or mechanism. No success rate is inferred.',
  comparison:'outlineOverlap is the multiset Jaccard of physical stitch and cut vertices rounded to 0.01 mm, ignoring names and placement in the paper layout. Marks and seam endpoints checked separately. Reordering and changed sampling can affect scores. A different object is also a change.',
  limits:'Export check clear only means there was no current software blocker. No PDF, SVG, resemblance, physical, usability or full requirement approval is implied. No cases counted as verified designs.',
  codes,retained:summary(rows.slice(0,200)),heldout:summary(rows.slice(200)),issues,
 };
 const path=process.env.TRANSFER_OUT?pathToFileURL(resolve(process.env.TRANSFER_OUT)):new URL('device.json',dir),tmp=new URL(path.href+'.partial');
 writeFileSync(tmp,JSON.stringify(header,null,2).slice(0,-2)+',\n  "cases":[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n  ]\n}\n');
 renameSync(tmp,path);
}
for(const c of cases){
 rows.push(pair(c));
 if(rows.length%50===0||rows.length===cases.length){save();console.log(rows.length);}
}
console.log(JSON.stringify({retained:summary(rows.slice(0,200)),heldout:summary(rows.slice(200))}));
