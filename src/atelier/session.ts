import {cordEdit} from '../engineering/drawcord';
import {poseEvidence} from '../engineering/poseEvidence';
import {openingRevision,verifyOpening} from '../engineering/reposition';
import {numericRevision} from './localVariation';
import {onlyWorkOrder,workOrderSpec,verifiedOrderChange,retainOrderGeometry} from '../stitch/workOrder';
import {fitAnswer,fitNote} from './fitDialogue';
import {runDraftJob} from '../local/draftClient';
import {ConstructionHold,constructionCause,replanDirection,canResumePlan,type RepairMemo} from '../engineering/recovery';
import {repairReading} from '../engineering/diagnostic';
import {optionFor,rankCandidates,selectAssembled} from '../engineering/candidates';
import {buildRecord,inspectionText,type ProjectEvent,type ProjectRecord} from '../engineering/project';
import {constructionDifference} from '../engineering/difference';
import {turnKey,saveMeasuredStage,type StageCheckpoint} from '../engineering/checkpoint';
import {photoEvidence,referenceMemory} from '../engineering/reference';
import {executeDesign} from '../engineering/execute';
import {another,assertRevision,fitChanged,orderState} from './revisionChecks';
export {assertRevision,orderState} from './revisionChecks';
import {inventory} from '../stitch/assurance';
import {checkPosition} from '../stitch/changes';
import type {StitchPlan} from '../stitch/plan';
import {hasCableRun} from '../stitch/requirements';
import {isTailored,bayWanted,routeWanted,carrySummary} from '../stitch/actions';
import {z} from 'zod';
import {resizeReference} from '../ai/client';
import {sameDraftGeometry} from '../ai/draftComparison';
import type {VisionImage} from '../ai/protocol';
import {comparisonReport,reviewPacket} from '../engineering/review';
import type {GarmentMeasurements} from '../ai/garmentPlan';
import {namedLength} from '../local/intakeDimensions';
import type {ConfirmedDraftSpec,UniversalPatternBundle as Pattern,UnitSystem} from '../types/pattern';
import {exportBlockers} from '../utils/exportReadiness';
import {usesCatalogCutView} from '../utils/garmentPose';
import type {ComposerEntry} from './Composer';
import {conceptOf,construct} from './construct';
import {conceptSchema,contextSchema,designState,revisionSchema,turnSchema,visualSchema,type Concept,type DesignState,type Locks,type Provider,type Revision} from './contract';
import {constructionLocks,correctedChange,missingConstruction,windowReport} from './evidence';
import {bodyFields} from './localGarment';
import {classify,localDesign} from './localDesign';

type Thread=Revision['turns'];
type Progress=(stage:string)=>void;
// A pending clarification can retain measurements and observation text in
// this thread. Image data and permission are specific to one submission.
type Clarification={observations:string[];locks:Locks};
type Response={carry?:Clarification;fresh?:boolean;pattern?:Pattern;working?:Pattern;turns:Thread};
export type Change={program?:StitchPlan;concept?:Concept; spec?:ConfirmedDraftSpec; locks:Locks; measures?:Partial<GarmentMeasurements>};
export type Order={rejectedPlan?:RepairMemo;checkpoint?:StageCheckpoint;replan?:ConstructionHold['causeId'];carry?:Clarification;selected?:string;id?:string;blind?:boolean;workspace?:string|null;entry:ComposerEntry; prior?:Pattern; turns:Thread; units:UnitSystem; provider:Provider|null; edit?:Change};
const reply=z.object({turn:turnSchema,context:contextSchema.optional(),methodTicket:z.uuid().optional(),model:z.string().min(1).max(120)});
const visual=z.object({check:visualSchema,learned:z.boolean().optional(),model:z.string().max(120).optional()});
export class ServiceError extends Error {constructor(message:string,public status:number){super(message)}}
async function infer(provider:Provider,state:DesignState,photos:VisionImage[],signal:AbortSignal,preview?:VisionImage) {
  const response=await fetch('/api/design',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(95000)]),headers:{'content-type':'application/json'},
    body:JSON.stringify({stage:'atelier',provider,state:designState.parse(state),photos,photoConsent:photos.length>0,preview})});
  const data:unknown=await response.json().catch(()=>null);
  const issue=z.object({error:z.string()}).safeParse(data);
  if(response.status===502&&z.object({code:z.literal('incomplete-construction')}).safeParse(data).success)
    throw new ConstructionHold('schema',!!state.current);
  if(!response.ok)throw new ServiceError(issue.success?issue.data.error:'Design service is temporarily unavailable.',response.status);
  return data;
}

function wearer(request:string,units:UnitSystem) {
  const measures:Partial<GarmentMeasurements>={};
  const labels=bodyFields;
  for(const [key,name] of Object.entries(labels)){
    const x=namedLength(request.toLowerCase().replaceAll('-',' '),name,units);
    if(x!==undefined)measures[key as keyof GarmentMeasurements]=x;
  }
  return Object.keys(measures).length?measures:undefined;
}

export function draftSummary(pattern:Pattern) {
  const cuts=pattern.pieces.reduce((n,p)=>n+p.cutQty,0);
  const joins=pattern.constructionGraph?.sizes[0].joins.length;
  return cuts+' fabric '+(cuts===1?'piece':'pieces')+(joins?' · '+joins+' joins':'');
}

export function traceConcept(entry:ComposerEntry,lock:Locks):Concept {
  const ratio=Math.max(.05,Math.min(20,entry.aspect??1));
  const mm=(n:number)=>Math.round(n*1000)/1000;
  const height=lock.height??mm(lock.width?lock.width/ratio:320/Math.max(1,ratio));
  const width=lock.width??mm(height*ratio);
  const flat=/\b(?:flat|patch|appliqu[eé]|placemat|single layer)\b/i.test(entry.text);
  const band=Boolean(lock.depth)||/\b(?:side wall|gusset|boxed|sidewall)\b/i.test(entry.text);
  if(!entry.sketch) throw Error('Draw the perimeter first.');
  return {title:flat?'Bound outline':band?'Sculpted cushion':'Soft sculpture',width,height,depth:lock.depth??Math.round(Math.min(width,height)*.25),
    material:flat?'cotton':'fleece',color:'#B86249',tool:{method:'outline',contour:entry.sketch,smooth:entry.smooth??false,build:flat?'flat':band?'gusset':'padded',details:[]}};
}

function reordered(before:Pattern|undefined,after:Pattern){
  if(!before||!after.draftSpec?.options?.workOrder)return false;
  const old=before.techPack.assemblySteps.map(s=>s.title);
  const now=after.techPack.assemblySteps.map(s=>s.title);
  return old.length===now.length&&old.some((s,i)=>s!==now[i])&&
    JSON.stringify(old.sort())===JSON.stringify(now.sort());
}
function changes(before:Pattern|undefined,after:Pattern) {
  if(!before)return '';
  const changed=after.pieces.filter((p,i)=>p.pathD!==before.pieces[i]?.pathD||p.seamAllowancePathD!==before.pieces[i]?.seamAllowancePathD).length;
  if(!changed&&sameDraftGeometry(before,after)){
    if(reordered(before,after))return 'Changed the sewing order. The cut lines stayed the same.';
    if(fitChanged(before,after))return 'Fit information changed. The cut lines stayed the same.';
    return 'The cut lines stayed the same.';
  }
  const delta=after.pieces.length-before.pieces.length;
  const difference=constructionDifference(before,after);
  if(!changed&&difference.topology)return 'Reworked the seam partners and opening positions.';
  if(!difference.changed&&sameDraftGeometry(before,after))return 'Same physical pieces.';
  return [changed?changed+' changed '+(changed===1?'outline':'outlines'):'',delta?(delta>0?'+':'')+delta+' templates':''].filter(Boolean).join(' · ');
}

async function renderEvidence(pattern:Pattern) {
  const {renderAssemblyReview}=await import('../utils/assemblyPreview');
  const view=renderAssemblyReview(pattern);
  if(!view)return;
  const image=await resizeReference(view);
  return image.base64.length<=180000?image:undefined;
}

export async function design(order:Order,signal:AbortSignal,progress:Progress):Promise<Response>{
  const answer=fitAnswer(order);
  const original=order.entry.text.trim();
  const resolved=answer??numericRevision(order.entry.text);
  if(resolved!==order.entry.text)order={...order,entry:{...order.entry,text:resolved}};
  const {entry,units,edit}=order;
  const requestId=order.id??crypto.randomUUID();
  const events:ProjectEvent[]=[];
  let call=0;
  const note=(phase:ProjectEvent['phase'],result:string)=>events.push({phase,call,result:result.slice(0,200)});
  let pose:ProjectRecord['pose']='pending';
  let rejectedPose:ProjectRecord['pose']='pending';
  const {prior,state,latest,thread}=orderState(order);
  const confirmed={...state.locks};
  const baseline=state.current;
  const reference=prior?.draftSpec;
  const designEdit=!!baseline&&state.intent!=='new'&&state.intent!=='alternative';
  // A fitted body has engineering constraints a generic shape cannot inherit.
  // Ask for another construction only when its dependencies can be re-proved.
  const keepFit=designEdit&&!!reference?.measurements&&
    (baseline.tool.method==='block'||baseline.tool.method==='fitted')&&
    !/\b(?:start over|new (?:design|pattern|project)|different construction|from scratch|replace (?:the )?block)\b/i.test(entry.text);
  state.engineering=1;
  if(order.replan)state.feedback=replanDirection(order.replan);
  if(order.blind)state.blind=true;
  note('plan',state.intent??'new');
  let cues:string[]=[];
  if(entry.photos.length){
    cues=await Promise.all(entry.photos.map((p,i)=>photoEvidence(p,entry.views?.[i]??'unspecified',i)));
    signal.throwIfAborted();
    state.observations=referenceMemory(state.observations,cues);
  }
  // A precise resize can replay the maker's own construction. Do not send
  // another image or message to a provider for a straight recalculation.
  const resize=state.current?.tool.method==='program'&&!entry.photos.length&&!entry.sketch&&!edit&&
    Object.keys(latest).length>0&&/^(?:please )?(?:change|set|update|adjust) only (?:the )?(?:depth of (?:the )?(?:gusset|side[ -]?wall)|(?:gusset|side[ -]?wall) depth|width|height|depth) to \d+(?:\.\d+)?\s*(?:mm|cm|inches|in|inch|["″])\.?(?:\s+Keep (?:my |the )?(?:face dimensions and colors|rest unchanged|other dimensions|everything else the same)\.?)?$/i.test(entry.text.trim());
  const guided=!!entry.sketch&&entry.shareTrace&&!!order.provider;
  if(guided)state.sketch={aspect:entry.aspect??1,smooth:!!entry.smooth,contour:entry.sketch!};
  const scheduleOnly=prior?.draftSpec&&!edit&&!entry.photos.length&&!entry.sketch&&onlyWorkOrder(entry.text);
  const provider=edit||entry.sketch&&!guided||resize||scheduleOnly?null:order.provider;
  const prompt=entry.text.trim()||(entry.sketch?'Sew this outline':'Use my photo as a design reference');
  const privateContour=prior?.atelier?.privateContour??(prior?.atelier?.source==='drawing');
  if(provider&&privateContour&&entry.sharePriorWith!==provider)
    throw Error('Your outline is private. Allow sharing for this message or choose On device to keep it here.');
  const ask=async(payload:DesignState,view?:VisionImage)=>{
    if(!provider)throw Error('Choose a connected designer.');
    const billingKey=await turnKey(requestId,++call);
    signal.throwIfAborted();
    return infer(provider,{...payload,billingKey},entry.photos,signal,view);
  };
  let locks=edit?.locks??state.locks;
  let restart=false;
  const respond=(text:string):Thread=>[...(restart?[]:thread),{by:'maker' as const,text:original||prompt},
    {by:'studio' as const,text:text.slice(0,1500)}].slice(-30);
  const draft=async(spec:ConfirmedDraftSpec)=>{
    spec=workOrderSpec(spec,prompt,restart?undefined:prior?.draftSpec);
    progress('Walking seams and preparing the pieces…');
    note('solve','Checking the actual cuts and seam network.');
    const p=await runDraftJob({type:'draft',spec},signal,progress);
    signal.throwIfAborted();

    if(scheduleOnly&&prior)retainOrderGeometry(prior,p);
    const blocked=exportBlockers(p);
    if(blocked.length){
      // A failed offset also makes every downstream print path unavailable.
      // Send the first causal defect to the designer instead of that symptom.
      const cause=p.constructionGraph?.sizes.find(g=>g.blockers.length)?.blockers[0];
      throw Error(cause||blocked[0]);
    }
    if(!provider&&!usesCatalogCutView(p)){
      // A manual edit, local resize or trace can invalidate a joined pose
      // exactly as a model proposal can. Recompute before changing the parent.
      const {prepareAssembly,assemblyStatus}=await import('../utils/assemblyPreview');
      await prepareAssembly(p,signal);
      signal.throwIfAborted();
      pose=assemblyStatus(p).kind;
      note('verify',pose+' · '+assemblyStatus(p).reason);
    }
    return p;
  };
  const commit=(p:Pattern,summary:string,extra:Partial<Revision>={})=>{
    signal.throwIfAborted();
    const old=restart?undefined:prior;
    if(p.draftSpec?.constructionId==='measured-skirt'&&p.draftSpec.options?.lengthConfirmed)locks={...locks,height:p.draftSpec.scaleMm.height};
    if(!provider&&(pose==='technical'||pose==='unavailable')){
      extra={...extra,check:{verdict:'revise',note:'The cuts are visible, but the seam layout could not be assembled in 3D.',
        correction:'Change how the unresolved pieces attach, then rebuild the assembly.'}};
    }
    const rejected=extra.check?.verdict==='revise';
    if(!scheduleOnly&&!rejected&&reordered(old,p))summary+=' I also updated the sewing order.';
    const turns=respond(rejected?'I kept the attempt as a working draft. '+extra.check!.note+' Cutting files are paused.':fitNote(summary,p.draftSpec,prompt,!!answer));
    const delta=changes(old,p);
    p.atelier=revisionSchema.parse({
      ...(p.draftSpec?.stitch||old?.atelier?.version===2?{version:2,features:inventory(p.draftSpec?.stitch)}:{version:1}),project:old?.atelier?.project??crypto.randomUUID(),parent:old?.id,turns,
      locks:p.draftSpec?.cloudDesign?.locks??locks,observations:old?.atelier?.observations??[],assumptions:[],
      ...(entry.sketch||privateContour?{privateContour:!!privateContour||!guided}:{}),
      source:edit?'editor':entry.sketch?'drawing':provider??'device',current:conceptOf(p.draftSpec),
      ...extra,repairs:[...(extra.repairs??[]),...(delta?[delta]:[])].slice(-12),
    });
    note(rejected?'repair':'issue',rejected?'Held for review':draftSummary(p));
    p.atelier.record=buildRecord(p,p.atelier,requestId,prompt,rejected?'working':'issued',pose,events,old);
    if(rejected)return {working:p,turns};
    return {pattern:p,turns};
  };
  if(scheduleOnly&&prior?.draftSpec){
    const copy=structuredClone(prior.draftSpec);
    const p=await draft(copy);
    if(!verifiedOrderChange(prior,p,prompt))
      return {turns:respond('I kept the current sequence. Those steps are already in order or depend on earlier work.')};
    assertRevision(prior,p,prompt);
    return commit(p,'I reordered the sewing steps and kept the same cutting lines.',{
      source:'editor',current:baseline,assumptions:prior.atelier?.assumptions??[],
      check:prior.atelier?.check
    });
  }
  if(edit||entry.sketch&&!guided){
    const current=edit?.concept??(entry.sketch?traceConcept(entry,locks):undefined);
    if(current && entry.sketch)locks=constructionLocks(current,prompt,units,locks);
    const built=current?await executeDesign(current,{units,source:entry.sketch?'image':'prompt',locks,
      prior:prior?.draftSpec,request:prompt,measures:edit?.measures,program:edit?.program},signal):undefined;
    const spec=built?.spec??edit?.spec;
    if(!spec)throw Error('Choose a shape before editing.');
    const pattern=await draft(spec);
    if(prior)assertRevision(prior,pattern,prompt);
    if(prior&&fitChanged(prior,pattern)&&sameDraftGeometry(prior,pattern))
      return commit(pattern,'Saved your fit measurements. The cut lines are unchanged.',{current:built?.concept??conceptOf(spec)});
    return commit(pattern,entry.sketch?'I used your outline for the sewing line. The size and construction are editable.':!prior?'Your panels and seam lengths are ready. Open Fit & fabric to resize them.':'Updated your draft. You can compare it with the last version.',{current:built?.concept??conceptOf(spec),repairs:built?.notes});
  }
  const openings=!entry.photos.length&&!entry.sketch&&prior?openingRevision(prompt,baseline):undefined;
  if(openings&&prior){
    progress('Checking where the opening will fit…');
    for(const {concept,length,relocated} of openings){
      try{
        const built=await executeDesign(concept,{units,source:'prompt',request:prompt,prior:prior.draftSpec,locks},signal);
        const physical=built.spec.componentDesign?.joins.find(j=>j.turningGapMm!=null);
        if(!physical||Math.abs(physical.turningGapMm!-length)>.01)continue;
        const pattern=await draft(built.spec);
        verifyOpening(prior,pattern,length);
        assertRevision(prior,pattern,prompt);
        const {prepareAssembly,assemblyStatus}=await import('../utils/assemblyPreview');
        await prepareAssembly(pattern,signal);
        pose=assemblyStatus(pattern).kind;
        if(pose!=='sewn'||assemblyStatus(pattern).defects?.length)continue;
        if(prior.atelier?.check?.verdict==='revise')break;
        const evidence='Verified a '+length+' mm turning gap on '+physical.a.panel+'.'+physical.a.edge+' without moving the cuts.';
        note('inspect',evidence);
        const amount=units==='in'?Number((length/25.4).toFixed(3))+' in ('+Number(length.toFixed(2))+' mm)':Number(length.toFixed(2))+' mm';
        const summary='I '+(relocated?'moved the opening to a longer seam and ':'')+'set the turning gap to '+amount+'. The cutting lines stayed the same. Use the new stop marks.';
        const info:Partial<Revision>={current:built.concept,source:'editor',repairs:built.notes,
          observations:state.observations,assumptions:prior.atelier?.assumptions??[],
          check:{verdict:'uncertain',note:'The new stop marks and seam length were checked digitally. Test the opening on scrap.',correction:''}};
        // The silhouette is invariant under this operation. Keep visual
        // appraisal and numerical evidence separate, as for a full draft.
        if(provider){
          const receipt:NonNullable<Revision['engineering']>={attempts:1,reviews:0,learned:false,
            methods:[],sources:[],checks:[evidence.slice(0,150)]};
          info.engineering=receipt;
          try{
            const preview=await renderEvidence(pattern);
            if(preview){
              progress('Reviewing the updated seam…');
              receipt.reviews=1;
              const comparison=JSON.stringify(comparisonReport(pattern,prior));
              const review=visual.parse(await ask({...state,current:built.concept,
                ...(comparison&&comparison.length<=2400?{comparison}:{}),
                inspection:inspectionText(pattern,order.selected),evidence:reviewPacket(pattern,evidence)},preview));
              info.check=review.check;
              receipt.reviewer=review.model?.slice(0,96);
            }
          }catch{signal.throwIfAborted();note('verify','Visual review unavailable. The stop marks were verified separately.')}
        }
        return commit(pattern,summary,info);
      }catch{signal.throwIfAborted()}
    }
    if(!provider)throw Error('The opening needs a longer smooth seam. Try another length or change the edge shape.');
    state.feedback='No individual existing seam carries this exact gap safely. Try a continuous walk across tangent edges of both pieces. Keep the approved silhouette. Ask before changing the outline.';
  }
  const cord=prior&&!restart&&!entry.photos.length&&!entry.sketch&&state.intent!=='question'
    ?cordEdit(prompt,baseline,prior.draftSpec?.componentDesign):undefined;
  const cordNote='I added a drawcord to the bound rim. The new marks show the casing and both exits. The cutting lines stayed the same. Test the gathered fit on a sample.';
  if(!provider){
    if(cord&&prior){
      const revised=await executeDesign(cord,{request:prompt,units,locks,source:'prompt',prior:prior.draftSpec},signal);
      const p=await draft(revised.spec);
      if(!p.draftSpec?.componentDesign?.drafting?.drawcord)throw Error('Check the casing path around the opening.');
      assertRevision(prior,p,prompt);
      return commit(p,cordNote,{current:revised.concept,source:'editor'});
    }
    if(entry.photos.length)throw Error('Choose a connected designer or trace the image locally.');
    let spec:ConfirmedDraftSpec;
    if(state.current?.tool.method==='program'&&prior&&(resize||!classify(prompt))){
      const seamOnly=/^(?:please\s+)?(?:(?:use|set|change|adjust|give me|make)\s+)?(?:the\s+)?(?:seam allowances?|sa)\s*(?:(?:to|of|at)\s+)?[\d\s./¼½¾]+(?:cm|mm|in(?:ch(?:es)?)?|["″])?\s*[.!]?$/i.test(prompt.trim())||
        /^(?:please\s+)?(?:(?:use|set|change to|give me|make)\s+)?(?:a\s+)?[\d\s./¼½¾]+(?:cm|mm|in(?:ch(?:es)?)?|["″])?\s+(?:seam allowances?|sa)\s*[.!]?$/i.test(prompt.trim());
      const allowance=seamOnly?namedLength(prompt,'seam allowances?|sa',units):undefined;
      if(allowance===undefined&&!Object.keys(latest).length)throw Error('Edit the panel sizes in Fit & fabric or connect a designer to change the seams.');
      const revised=await executeDesign(state.current,{request:prompt,units,locks,source:'prompt',prior:prior.draftSpec},signal);
      const p=await draft(revised.spec);
      assertRevision(prior,p,prompt);
      const changed=allowance!==undefined?'seam allowance to '+p.seamAllowanceMm+' mm':Object.entries(latest).map(([name,n])=>name+' '+n+' mm').join(', ');
      return commit(p,'Updated '+changed+'. I reused your panel layout and recalculated the seams on this device.',{
        current:revised.concept,engineering:{attempts:1,reviews:0,learned:false,sources:[],methods:[],
          checks:['Reused your own panel plan without an AI call.',draftSummary(p),'Recalculated cuts and seam lengths. Check the revised assembly.']}});

    }
    if(state.current?.tool.method==='outline' && prior && !classify(prompt)){
      const c=structuredClone(state.current);
      if(c.tool.method!=='outline')throw Error('Choose a silhouette.');
      if(another.test(prompt)){
        c.tool.build=c.tool.build==='padded'?'gusset':'padded';
        c.tool.smooth=!c.tool.smooth;
      }else if(/\b(add|with|use)\b.*\b(gusset|depth|band)\b/i.test(prompt))c.tool.build='gusset';
      else if(/\bround|smooth/i.test(prompt))c.tool.smooth=true;
      else if(!Object.keys(latest).length)throw Error('For this drawing, try “add a gusset”, “smooth the corners”, or a new size.');
      const result=construct(c,{request:prompt,units,locks,source:'image'});
      const p=await draft(result.spec);
      assertRevision(prior,p,prompt);
      return commit(p,'I redrew the pattern from your saved outline.',{current:result.concept,repairs:result.notes});
    }
    spec=localDesign(prompt,prior?.draftSpec,units);
    const gap=missingConstruction(spec,prompt);
    if(gap)throw Error('I can draft '+gap.available+'. This construction still needs '+gap.missing.join(' and ')+'. Edit the request or choose a different construction.');
    restart=!!prior && spec.options?.atelierKind!==prior.draftSpec?.options?.atelierKind;
    if(restart)locks=latest;
    const p=await draft(spec);
    if(!restart)assertRevision(prior,p,prompt);
    if(prior&&!restart&&['tailoring','measured-skirt'].includes(spec.constructionId??'')){
      const changed=correctedChange(prior.draftSpec,spec,units);
      if(changed)return commit(p,changed+' Compare this version with your previous pattern.');
    }
    if(spec.stitch?.trousers){
      const t=spec.stitch.trousers;
      if(prior&&!restart&&fitChanged(prior,p)&&sameDraftGeometry(prior,p))
        return commit(p,'I recorded your measurements. They match the existing pattern, so the cut lines stayed the same.');
      const method=t.adjuster==='tabs'?'buttoned fabric tabs and release pleats':'two hidden buttonhole-elastic tapes';
      const prev=prior?.draftSpec?.stitch?.trousers;
      const delta=prev?[...(['inseam','hem','travel','pitch','frontRise','backRise','seat','band'] as const)].filter(k=>prev[k]!==t[k]).map(k=>k.replace(/Rise/,' rise')+' '+t[k]+' mm').join(', '):'';
      return commit(p,'I drafted a smooth front with '+method+' and a plain flowing hem. '+(delta?'Updated '+delta+'. ':'')+(checkPosition(t)?'Your band moved. I kept your measurements. Recheck the circumference and both rises before cutting.':t.confirmed.length?'Check the fit and adjust both sides together.':'This is a sample size. Measure the band position, seat and inseam first in Fit & fabric.'));
    }
    if(spec.stitch?.route||spec.stitch?.bays)return commit(p,'I added '+carrySummary(spec.stitch)+'. Check the sample dimensions against your items.');
    if(spec.stitch?.window)return commit(p,'The opening is '+spec.stitch.window.widthMm+' mm wide on both the lining and pocket bag. Practice the window on scraps before cutting the lining.');
    return commit(p,prior&&!restart?'Here’s the revised '+p.title+'. Compare the pieces or keep refining it.':
      'Here’s your '+p.title+'. '+(p.category==='Clothing'?'Check the sample measurements before cutting.':'Select any piece to see how it fits.'));
  }
  const revisionRequested=another.test(prompt);
  // A proposed edit is never the maker's new measurement baseline. For a
  // relative request, repeats must patch the parent rather than the result
  // of the previous failed edit. Keep the attempted measurements as evidence.
  const anchored=!!(baseline&&prior&&state.intent!=='new'&&/\b(?:by\s+\d+|more|less|lower|raise|higher|deepen|increase|decrease|add|remove|narrower|shorter|wider|reduce|longer|further|thicker|rounder|taller|smaller|bigger|larger|double|halve)\b/i.test(prompt));
  const parentProgram=state.program,parentFit=state.fit;
  let measured=false,steps=0;
  const failedPoses:string[]=[];
  const checkpoints=new Set<string>();

  // The fitter can apply an explicit dimensional edit to an existing measured
  // draft without accepting an invented replacement. The connected designer
  // still examines the actual sewn result. Leave open-ended edits to planning.
  const fitOnly=!!(keepFit&&!order.blind&&baseline&&!entry.photos.length&&!entry.sketch&&
    /\b(hem|lapel|sweep|band|sleeve|cuff|rise|inseam|fit|waist|flare|hip|bust|length|ease)\b/i.test(prompt)&&
    /\b(\d+(?:\.\d+)?\s*(?:inches|in|mm|cm)|longer|shorter|more|less|widen|narrow|increase|reduce|larger|smaller)\b/i.test(prompt)&&
    !/\b(?:add|new|remove|omit|instead|zip|pocket|lining|collar|material|fabric|buttons?|fasten|convert|turn into|hood|embroider)\b/i.test(prompt)&&
    !revisionRequested);
  let reuseFit=fitOnly;
  let reviews=0;
  const tried=new Set<string>(), checks:string[]=[];
  let references:z.infer<typeof contextSchema>={methods:[],sources:[]};
  // A rejected preview is evidence for another attempt, never an accepted result.
  let rejected:Pattern|undefined;
  let lastDraft:Pattern|undefined;
  let rejectedInfo:Partial<Revision>|undefined;
  const working=()=>{pose=rejectedPose;return commit(rejected!,'',rejectedInfo)};
  const inspect=(p:Pattern)=>inspectionText(p,order.selected);
  if(prior&&state.intent!=='new')state.inspection=inspect(prior);
  // The last failing graph can be patched in place on a new project. On
  // edits keep the accepted parent authoritative, even after several retries.
  if(order.replan&&canResumePlan(order,order.rejectedPlan)){
    const {problem,proposal,inspection}=order.rejectedPlan;
    if(!prior&&proposal){
      state.current=proposal;
      tried.add(JSON.stringify([proposal.tool,proposal.operations,proposal.width,proposal.height,proposal.depth,proposal.material]));
    }
    if(inspection)state.inspection=inspection;
    state.feedback=(replanDirection(order.replan)+' '+(!prior&&proposal?
      'Current is the rejected attempt. Patch the failed operation or replace the approach. ':
      'Use the accepted project as the baseline. Any rejected measurements describe the failed attempt only. ')+
      'Last failed checks: '+problem).slice(0,1450);
    note('inspect','Loaded the previous failed checks for this request.');
  }
  let issue='',missing='';
  let start=0;
  const resume=order.checkpoint;
  if(resume&&!order.replan&&!order.blind&&!order.entry.photos.length&&!order.entry.sketch&&
     !order.edit&&!privateContour&&!order.carry&&order.workspace!=null&&order.id&&
     (['width','height','depth'] as const).every(k=>confirmed[k]==null||resume.draft[k]===confirmed[k])){
    start=resume.pass;
    steps=resume.steps;
    call=resume.call;
    measured=true;
    reuseFit=false;
    state.current=resume.draft;
    state.observations=resume.observations;
    state.inspection=resume.measurements;
    state.feedback=resume.feedback;
    checkpoints.add(JSON.stringify([resume.draft,resume.measurements]));
    note('inspect','Resumed measured stage '+steps);
  }
  for(let attempt=start;attempt<4+steps;attempt++){
    state.bench={version:2,round:attempt+1,stepsLeft:8-attempt};
    pose='pending';
    if(attempt&&anchored&&!restart&&!measured){
      state.current=baseline;
      state.program=parentProgram;
      state.fit=parentFit;
      state.locks=locks={...confirmed};
      delete state.comparison;
      state.feedback=('The current design is the accepted parent. Apply the requested change exactly once from this parent. '+
        'Any inspection of a rejected attempt is diagnostic only. '+(state.feedback??'')).slice(0,1450);
    }
    progress(measured?'Connecting the measured pieces…':attempt?'Refining the construction…':entry.photos.length?'Reading the silhouette…':'Designing your pattern…');
    try {
      const rimEdit=attempt===0?cord:undefined;
      const reuse=reuseFit||!!rimEdit;
      reuseFit=false;
      if(rimEdit)note('plan','Walk the selected rim and preserve all cutting curves.');
      else if(reuse)note('plan','Applied the requested dimensions to the approved body profile.');
      const data=reuse?{turn:{action:'edit',message:rimEdit?cordNote:'I recalculated the pattern from the previous fit.',observed:[],inferred:[],concept:rimEdit??baseline},model:rimEdit?'Measured rim edit':'Local measurement edit'}:await ask(state);
      const probe=z.object({probe:conceptSchema,inspection:z.string().min(1).max(3400),observed:turnSchema.shape.observed.optional(),inferred:turnSchema.shape.inferred.optional(),context:contextSchema.optional()}).safeParse(data);
      if(probe.success){
        const c=probe.data.probe;
        const key=JSON.stringify([c,probe.data.inspection]);
        if(steps>=5||checkpoints.has(key)||c.tool.method!=='program'||state.intent==='question'||
           order.blind&&c.operations?.length)throw Error('Complete the construction using the available measurements.');
        if((['width','height','depth'] as const).some(k=>confirmed[k]!=null&&c[k]!==confirmed[k]))throw Error('Preserve the measured design dimensions.');
        checkpoints.add(key);
        steps++;
        measured=true;
        if(probe.data.context)references=probe.data.context;
        if(probe.data.observed)state.observations=referenceMemory(state.observations,[],probe.data.observed);
        if(probe.data.inferred?.length)checks.push(('Provisional: '+probe.data.inferred.join(' ')).slice(0,150));
        state.current=c;
        state.inspection=probe.data.inspection;
        delete state.comparison;
        state.feedback='The provisional panel measurements are in inspection. No joins or finishes have been validated. Keep these panels and add the next measured subassembly or complete the proposal with all required seams and functions. Do not apply the same relative change twice.';
        if(!reviews&&!rejected&&!restart&&!edit&&!lastDraft&&state.locks===locks)
          saveMeasuredStage(order,{pass:attempt+1,steps,call,draft:c,measurements:probe.data.inspection,
            observations:state.observations,feedback:state.feedback});
        note('inspect','Measured stage '+steps+': '+c.tool.panels.map(p=>p.id).join(', '));
        continue;
      }
      measured=false;
      const toolReply=z.object({inspect:z.literal(true).optional(),repair:z.string().max(600).optional()}).safeParse(data);
      if(toolReply.success&&toolReply.data.inspect){
        const target=lastDraft??prior;
        if(!target)throw Error('Build the first cut program before inspecting.');
        state.inspection=inspect(target);
        state.feedback='The measurement report is in inspection. Apply a patch or change the design now.';
        note('inspect',draftSummary(target));
        continue;
      }
      if(toolReply.success&&toolReply.data.repair)throw Error(toolReply.data.repair);
      const {turn,model,context,methodTicket}=reply.parse(data);
      note('plan',turn.calls?.length?'Applied '+turn.calls.length+' typed changes':turn.action);
      signal.throwIfAborted();
      if(context)references={
        methods:context.methods.length?context.methods:references.methods,
        sources:[...new Map([...references.sources,...context.sources].map(s=>[s.url,s])).values()].slice(-3)
      };
      if(!turn.concept||['question','limit','answer'].includes(turn.action)){
        if(!turn.concept&&['create','edit','alternative'].includes(turn.action))throw Error('A complete concept or valid edit transaction is required.');
        if(rejected)return working();
        if(turn.action==='limit'&&attempt===0){
          checks.push('Considered alternative construction methods.');
          state.feedback=state.blind?'Derive a second panel construction with different openings or seam placements. Keep the essential requirements.':'Try a different physical construction. Check the adjustable block, inside window, independent carry inserts or a calculated panel program. Preserve essential features. Keep the limit if there is no sound route.';
          continue;
        }
        return {turns:respond(turn.message),fresh:!!order.prior&&!prior,
          carry:{observations:referenceMemory(state.observations,[],turn.observed),
            locks:turn.action==='question'&&state.intent!=='question'?confirmed:{}}};
      }
      if(state.intent==='question'&&turn.action!=='answer')throw Error('This is a question about the project. Answer it without making changes.');
      if(!state.feedback&&prior&&turn.action==='create'&&!revisionRequested&&state.intent==='new'){
        restart=true;
        state.locks=locks=latest;
        state.history=[];state.observations=[];delete state.fit;delete state.program;delete state.inspection;
      }
      const observations=referenceMemory(restart?cues:state.observations,[],turn.observed);
      const c=turn.concept;
      if(order.blind&&c.tool.method!=='program')throw Error('Derive an original panel network with all required features.');
      if(keepFit&&baseline&&(baseline.tool.method==='block'||baseline.tool.method==='fitted')&&
        (c.tool.method!==baseline.tool.method||c.tool.style!==baseline.tool.style)){
        state.current=baseline;
        throw Error('This proposal would discard the fitted body, previous closures or measurement landmarks. Use '+baseline.tool.method+' style '+baseline.tool.style+' to apply the change, preserving confirmed measurements and unaffected fit.');
      }
      locks=state.locks=constructionLocks(c,prompt,units,locks);
      state.current=c;
      state.observations=observations;
      const measures=c.tool.method==='fitted'||c.tool.method==='block'?wearer(prompt,units):undefined;
      const make=async(c:Concept,index:number)=>{
        const signature=JSON.stringify([c.tool,c.operations,c.width,c.height,c.depth,c.material]);
        if(tried.has(signature))throw Error('That repeats the previous cuts. Change the topology or construction method while keeping the requested features.');
        tried.add(signature);
        const built=await executeDesign(c,{units,source:entry.photos.length?'image':'prompt',locks,prior:restart?undefined:prior?.draftSpec,
          request:prompt,provider,model,observations,uncertainties:turn.inferred,measures},signal);
        const expected=restart?undefined:prior?.draftSpec?.stitch;
        const program=built.spec.stitch;
        if(built.spec.constructionId!=='tailoring'&&(isTailored(prompt)||expected?.trousers)&&!program?.trousers)throw Error('Use the tailored block with an integrated adjustable waist.');
        if((bayWanted.test(prompt)||expected?.bays)&&!program?.bays&&!/remove|omit|without/i.test(prompt))throw Error('Keep the requested bag inserts.');
        if((routeWanted.test(prompt)||expected?.route||(!restart&&prior?.draftSpec&&hasCableRun(prior.draftSpec)))&&!program?.route&&!hasCableRun(built.spec)&&!/remove|omit|without/i.test(prompt))throw Error('The cable needs a serviceable route through a lined bag.');
        if(expected?.window&&!program?.window&&!/remove|omit|without/i.test(prompt))throw Error('Keep the inside zip window and its bag.');
        const requestGap=missingConstruction(built.spec,prompt);
        const gap=requestGap??missingConstruction(built.spec,c.title+' '+turn.message);
        if(gap){
          missing='I kept your design requirements. I still need to resolve '+gap.missing.join(' and ')+'. Your previous version is unchanged.';
          throw Error('The proposal lacks '+gap.missing.join(' and ')+'. Available construction is '+gap.available+'. Use a supported tool with these features, ask before simplifying, or state the limitation. Only describe what is actually included.');
        }
        missing='';
        const result=await draft(built.spec);
        if(openings?.length&&prior&&!restart)verifyOpening(prior,result,openings[0].length);
        if(!restart)assertRevision(prior,result,prompt,turn.action==='alternative');
        if(rejected&&rejectedPose==='sewn')assertRevision(rejected,result,'reshape');
        return {index,built,result};
      };
      const options=turn.calls?.length||c.tool.method!=='program'?[]:turn.options??[];
      const proposals:Awaited<ReturnType<typeof make>>[]=[];
      let error:unknown;
      for(let i=0;i<=options.length;i++){
        try {
          proposals.push(await make(i?optionFor(c,options[i-1]):c,i));
        }catch(e){
          signal.throwIfAborted();
          if(!i)error=e;
          if(!options.length)throw e;
          note('repair','Option '+(i+1)+' excluded. '+(e instanceof z.ZodError?'Invalid panel program.':(e as Error).message));
        }
      }
      if(!proposals.length)throw error;
      const ordered=rankCandidates(proposals,prompt,observations);
      const {row:{index,built,result},assembly}=await selectAssembled(ordered,signal,r=>note('inspect',r));
      if(options.length){
        const reason=ordered.map(({row,metrics:m})=>'#'+(row.index+1)+' '+m.joins+' joins, '+m.unique+' patterns, '+m.offcutPct+'% box offcuts, score '+m.score).join(' / ');
        note('inspect','Selected option '+(index+1)+'. '+reason);
        checks.push(('Compared cuts. '+reason).slice(0,150));
      }
      const builtChange=prior&&!restart?correctedChange(prior.draftSpec,result.draftSpec,units):undefined;
      const spec=result.draftSpec;
      const window=spec?.stitch?.window;
      const describeWindow=window&&(restart||!prior||!prior.draftSpec?.stitch?.window||
        prior.draftSpec.stitch.window.widthMm!==window.widthMm||prior.draftSpec.stitch.window.zipMm!==window.zipMm||
        /(?:window|zip(?:per)?[ -]pocket|pocket[ -]zip)/i.test(turn.message));
      const pocket=describeWindow?windowReport(spec,builtChange):undefined;
      const summary=pocket??(spec?.constructionId==='measured-skirt'?
        (builtChange??('I drafted a '+spec.scaleMm.height+' mm waist-to-hem skirt with a '+spec.options?.openingMm+' mm zipper. '+
          (spec.options?.lengthConfirmed?'I kept your length.':'Try the sample length, then set your waist, hip and hem in Fit & fabric.'))):
        index?'I chose the alternate seam layout after checking the cuts. '+draftSummary(result)+'.':turn.message);
      state.current=built.concept;
      state.program=result.draftSpec?.stitch;
      const info:Partial<Revision>={model,...(reuse?{source:'editor' as const}:{}),current:built.concept,observations,assumptions:turn.inferred,repairs:built.notes};
      lastDraft=result;
      state.inspection=inspect(result);delete state.comparison;
      note('inspect',draftSummary(result));
      const receipt=info.engineering={...references,learned:false,attempts:attempt+1,reviews,checks:[...checks.slice(-7),draftSummary(result),'Draft checked for cutting and seam errors.']} as NonNullable<Revision['engineering']>;
      pose=assembly.kind;
      note('verify',pose+' · '+assembly.reason);
      receipt.checks.push(assembly.reason.slice(0,150));
      if(assembly.defects?.length){
        const d=assembly.defects[0];
        throw Error('Assembly '+d.name+' measured '+d.actual+' '+d.unit+', expected '+d.expected+'. Adjust the related cut or join and re-solve.');
      }
      if(pose!=='sewn'){
        const reason=assembly.reason.slice(0,245)||'The assembly needs a different seam arrangement.';
        info.check={verdict:'revise',note:reason,correction:'Reposition pieces from their seams or alter only the unresolved join network.'};
        rejected=result;rejectedInfo=info;rejectedPose=pose;
        note('repair','Unresolved placement. '+reason);
        if(attempt-steps<2){
          state.feedback=poseEvidence(result,assembly,failedPoses);
          failedPoses.push(reason.replace(/[.\s]+$/,'').slice(0,235));
          continue;
        }
        return working();
      }
      if(reviews<2&&pose==='sewn'&&!usesCatalogCutView(result)){
        progress('Comparing the assembly with your brief…');
        try {
          const preview=await renderEvidence(result);
          if(preview){
            const evidence=reviewPacket(result,summary);
            const comparison=JSON.stringify(comparisonReport(result,restart?undefined:prior));
            if(comparison&&comparison.length<=2400)state.comparison=comparison;
            receipt.reviews=++reviews;
            const {check,learned,model:reviewer}=visual.parse(await ask({...state,current:built.concept,evidence,
              ...(!index&&methodTicket?{methodTicket,methodOrigin:turn.concept}:{}),
              fit:JSON.stringify({summary:result.draftSpec?.targetDimensionsSummary,selected:result.title,
                existing:result.draftSpec?.cloudDesign?.garmentMeasurements}).slice(0,600)},preview));
            info.check=check;
            receipt.learned=learned===true;
            receipt.reviewer=reviewer?.slice(0,96);
            if(check.verdict==='revise'){
              rejected=result;
              rejectedInfo=info;rejectedPose=pose;
              note('repair',check.note);
              if(!check.correction||attempt-steps>=3||reviews>=2)return working();
              checks.push(('Assembly review • '+check.note).slice(0,150));

              state.fit=result.draftSpec?.targetDimensionsSummary?.slice(0,600);
              state.feedback='Review of the actual assembled view: '+check.note+' Correct only this issue: '+check.correction;
              continue;
            }
          }else info.check={verdict:'uncertain',note:'The assembly image was unavailable. Check the pieces and joins.',correction:''};
        }catch{signal.throwIfAborted();info.check={verdict:'uncertain',note:'The visual review was unavailable. Check the assembly before cutting.',correction:''};}
      } else {
        info.check={verdict:'uncertain',note:assembly.reason.slice(0,320)||'This view cannot confirm assembly.',correction:''};
      }
      if(rejected&&info.check?.verdict!=='consistent'){
        info.check={verdict:'revise',note:'I changed the design but could not confirm the correction.',correction:rejectedInfo?.check?.correction??''};
        return commit(result,'',info);
      }
      // Describe the net result after an internal repair. The last model
      // message can say something stayed fixed that the first pass changed.
      if(info.check?.verdict==='uncertain'){
        receipt.checks.push('Inspect the assembly before cutting.');
        return commit(result,(builtChange??'I drafted '+draftSummary(result)+'.')+' '+info.check.note+' Check the sample before cutting.',info);
      }
      if(rejected&&!restart&&prior){
        const net=correctedChange(prior.draftSpec,result.draftSpec,units);
        return commit(result,(net??'I adjusted the pattern after reviewing its shape.')+' Compare the two versions before cutting.',info);
      }
      const width=spec?.options?.fabricWidthMm;
      const estimate=spec?.options?.fabricWidthBasis==='estimate'&&typeof width==='number'&&width>1400?
        ' I planned for '+width+' mm of usable fabric width. Check your roll in Supplies before buying.':'';
      return commit(result,summary+estimate,info);
    } catch(e) {
      signal.throwIfAborted();
      if(e instanceof ConstructionHold){if(rejected)return working();throw new ConstructionHold(e.causeId,!!order.prior)}
      if(e instanceof ServiceError||e instanceof TypeError||e instanceof DOMException){if(rejected)return working();throw e}
      issue=e instanceof z.ZodError?'Check the dimensions and tool parameters.':(e as Error).message;
      const reading=repairReading(e);
      if(reading)state.inspection=reading;
      else if(state.inspection?.startsWith('{"candidate":"rejected"'))delete state.inspection;
      note('repair',issue);
      checks.push(issue.slice(0,150));
      state.feedback=('The draft failed this check: '+issue.slice(0,460)+'. '+(attempt?'Switch construction methods or use different panel topology. ':'Correct the failed constraint. ')+'Keep all requested features and locked sizes. Previous checks: '+checks.slice(-3).join(' / ')).slice(0,1450);
    }
  }
  if(rejected)return working();
  if(missing)return {turns:respond(missing),fresh:!!order.prior&&!prior,carry:{observations:state.observations,locks:confirmed}};
  const memo:RepairMemo={provider,prior:order.prior?.id,units,workspace:order.workspace,blind:!!order.blind,
    problem:[...new Set([issue,...checks.slice(-4).reverse()])].join(' / ').slice(0,840),
    ...(state.inspection?.startsWith('{"candidate":"rejected"')?{inspection:state.inspection}:{}),
    ...(!prior&&state.current?.tool.method==='program'?{proposal:state.current}:{})};
  throw new ConstructionHold(constructionCause(issue),!!order.prior,canResumePlan(order,memo)?memo:undefined);
}
