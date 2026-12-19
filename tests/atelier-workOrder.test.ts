import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { numericRevision } from '../src/atelier/localVariation';
import { assertRevision } from '../src/atelier/revisionChecks';
import { sameDraftGeometry } from '../src/ai/draftComparison';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { buildIntakeSpec } from '../src/local/intake';
import { fittedSkirt } from '../src/local/developable/fit';
import { constructionTimeline } from '../src/stitch/timeline';
import { impact, updatePhysical } from '../src/stitch/progress';
import { issueCode } from '../src/stitch/issue';
import { constructionRequest, onlyWorkOrder, retainOrderGeometry, verifiedOrderChange, workOrderSpec } from '../src/stitch/workOrder';
import { workOrderProblem } from '../src/stitch/workOrderProof';
import { exportBlockers } from '../src/utils/exportReadiness';
import { planReprint } from '../src/utils/patternExporter';
import type { UniversalPatternBundle as Pattern } from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const cache=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),
}});
const brief='Make a canvas bomber jacket with a corduroy collar, silk lining, rib knit cuffs and waistband, two slanted patch hand pockets backed with poplin and one zipped pocket inside the left lining. Chest 48 in, chest ease 7 in, waist 40 in, hem sweep 52 in. Use 50% tested rib stretch.';
const trim='Set the collar back ⅜ inch from center front. Use asymmetric sleeve caps, front cap ease 13 mm, back cap ease 2 mm and pitch marks 72 mm from the underarm.';
const preference='Sew the two outside patch pockets before the inside pocket.';
const resize='Make only the inside left pocket opening half an inch shorter.';
const edit=resize+' '+preference+' Keep the rest of this jacket.';
const draft=(request:string,parent?:Pattern)=>draftLocalPattern(localDesign(request,parent?.draftSpec));
const reload=(p:Pattern)=>readProjectJson(JSON.stringify(p));
const titles=(p:Pattern)=>p.techPack.assemblySteps.map(s=>s.title);
const patches=['Sew the pocket backings','Turn and close the patch pockets','Apply the front pockets','Reinforce the pocket openings'];
const inside=['Support the pocket opening','Stitch the window box','Cut the window and Y clips','Turn the pocket through','Set the pocket zipper','Close the pocket bag'];
const before=draft(trim,draft(brief));

test('changing the opening and work order keeps the same measured actions as resizing alone',()=>{
  const ordered=draft(edit,before),control=draft(resize,before);
  assert.equal(onlyWorkOrder(edit),false);
  assert.equal(ordered.draftSpec?.stitch?.window?.widthMm,133.35);
  assert.equal(sameDraftGeometry(control,ordered),true);
  assert.deepEqual(control.techPack.notions,ordered.techPack.notions);
  assert.deepEqual(control.techPack.materials,ordered.techPack.materials);
  assert.deepEqual(titles(control).slice(4,15),[...inside,'Prepare the stretch ribbing',...patches]);
  const expected=[...patches,'Prepare the stretch ribbing',...inside];
  assert.deepEqual(titles(ordered).slice(4,15),expected);
  assert.deepEqual(titles(updateLocalGuide(reload(ordered),2)).slice(4,15),expected);
  assert.deepEqual(exportBlockers(reload(ordered)),[]);
  const timeline=constructionTimeline(ordered),original=constructionTimeline(control);
  assert.deepEqual(timeline.problems,[]);
  assert.deepEqual(timeline.list.map(l=>l.title),titles(ordered));
  assert.deepEqual(ordered.techPack.assemblySteps.map(s=>s.stepNumber),titles(ordered).map((_,i)=>i+1));
  const oldActions=new Map(original.actions.map(a=>[a.id,a]));
  const done=new Set<string>();
  for(const a of timeline.actions){
    assert.ok(a.requires.every(id=>done.has(id)));
    assert.deepEqual(a.requires,oldActions.get(a.id)?.requires);
    assert.deepEqual(a.paths,oldActions.get(a.id)?.paths);
    done.add(a.id);
  }
  assert.equal(done.size,oldActions.size);
  assert.ok(timeline.actions.map(a=>a.lessonIndex).lastIndexOf(7)<timeline.actions.findIndex(a=>a.lessonIndex===9));
});

test('pure preferences are reversible, idempotent and preserve previously printed cuts',()=>{
  const q='Sew the inside left pocket after both outside patch pockets.';
  const prior=reload(before),after=reload(draft(q,prior));
  assert.equal(onlyWorkOrder(q),true);
  assert.equal(verifiedOrderChange(prior,after,q),true);
  assert.doesNotThrow(()=>assertRevision(prior,after,q));
  assert.notEqual(issueCode(prior),issueCode(after));
  assert.equal(planReprint(prior,after,'letter',{multiSize:false,showSeamAllowance:true}).mode,'none');
  assert.equal(verifiedOrderChange(after,draft(q,after),q),false);
  const reverse='Sew the inside pocket before the outside pockets.';
  const reset=draft(reverse,after);
  assert.equal(verifiedOrderChange(after,reset,reverse),true);
  assert.deepEqual(titles(reset),titles(prior));
  assert.equal(issueCode(reset),issueCode(prior));
});

test('only negligible sampled coordinate differences on a cross-runtime import can reuse saved points',()=>{
  const p=reload(before),next=draft(preference,p);
  const collar=p.pieces.find(q=>q.pieceKey==='bomber-collar')!;
  collar.constructionMarks![0].points[0].x+=7e-13;
  collar.verticesMm[0].x+=5e-13;
  assert.equal(verifiedOrderChange(p,next,preference),false);
  retainOrderGeometry(p,next);
  assert.equal(verifiedOrderChange(p,next,preference),true);
  assert.deepEqual(exportBlockers(next),[]);
  collar.constructionMarks![0].points[0].x+=.001;
  retainOrderGeometry(p,next);
  assert.equal(verifiedOrderChange(p,next,preference),false);
});

test('the next relative window edit preserves order, sleeve dimensions and work on an unrelated cuff',()=>{
  const p=reload(draft(edit,before));
  assert.ok(updatePhysical(p,'bomber-cuff',1,'sewn','maker'));
  assert.ok(updatePhysical(p,'bomber-window-bag',0,'sewn','maker'));
  const request='Shorten the inside pocket opening by another 5 mm.';
  const next=draft(request,p);
  assert.equal(next.draftSpec?.stitch?.window?.widthMm,128.35);
  assert.deepEqual(titles(next),titles(p));
  assert.deepEqual(next.pieces.find(q=>q.pieceKey==='bomber-cuff'),p.pieces.find(q=>q.pieceKey==='bomber-cuff'));
  assert.deepEqual(next.draftSpec?.cloudDesign?.proposal.shape,p.draftSpec?.cloudDesign?.proposal.shape);
  const records=impact({...next,id:p.id},'maker');
  assert.deepEqual(records.map(r=>r.disposition),['keep','recheck']);
  assert.deepEqual(exportBlockers(next),[]);
});

test('sequencing and relative dimensions do not create another design or an absent feature',()=>{
  assert.equal(numericRevision('Shorten by another 5 mm.'),'Shorten by 5 mm.');
  assert.equal(numericRevision('Shorten by another half an inch.'),'Shorten by half an inch.');
  assert.equal(numericRevision('Add another ⅜ inch to the sleeve.'),'Add ⅜ inch to the sleeve.');
  assert.equal(numericRevision('Make it another five millimetres shorter.'),'Make it five millimetres shorter.');
  for(const text of ['Another bomber','Make another 12 inch bag','Set the width to 18 cm','Set the opening to 120 mm'])
    assert.equal(numericRevision(text),text);
  assert.equal(constructionRequest('Shorten by 12.7 mm. '+preference),'Shorten by 12.7 mm');
  const plain=draft('A lined bomber jacket with an inside zipper pocket and no patch pockets');
  assert.throws(()=>draft(edit,plain),/identify one complete operation/);
});

test('refuse uncertain names, wrong counts, dependent motions and modified issued steps',()=>{
  for(const text of ['Sew the pockets before the inside pocket.','Sew three patch pockets before the inside pocket.',
    'Sew the inside right pocket after the patch pockets.','Move Cut the window and Y clips before Stitch the window box.',
    'Move Attach the cuffs to the shell before Sew the cuff loops.'])
    assert.throws(()=>draft(text,before),/identify one complete operation|same part|overlap/);
  const damaged=draft(preference,before);
  assert.deepEqual(exportBlockers(damaged),[]);
  const steps=damaged.techPack.assemblySteps;
  [steps[10],steps[11]]=[steps[11],steps[10]];
  steps.forEach((s,i)=>s.stepNumber=i+1);
  assert.match(workOrderProblem(damaged)!,/ordered instructions/);
  assert.ok(exportBlockers(damaged).some(e=>e.includes('ordered instructions')));
  assert.equal(verifiedOrderChange(before,damaged,preference),false);
});

test('different operations on a skirt may swap while flat but stay coupled after the panels are joined',()=>{
  const fit={bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};
  const p=draftLocalPattern({...buildIntakeSpec('components','component design','mm'),componentDesign:fittedSkirt(fit)});
  const request='Move “Sew darts on Back quarter” before “Sew darts on Front quarter”.';
  const first=draftLocalPattern(workOrderSpec(p.draftSpec!,request));
  assert.equal(titles(first)[1],'Sew darts on Back quarter');
  assert.equal(verifiedOrderChange(p,first,request),true);
  assert.deepEqual(exportBlockers(first),[]);
  const blocked=draftLocalPattern(workOrderSpec(p.draftSpec!,'Move Finish edge 9 before Finish edge 6.'));
  assert.ok(exportBlockers(blocked).some(s=>s.includes('sewn layer')));
});
