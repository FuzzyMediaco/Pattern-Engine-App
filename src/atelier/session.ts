import {repairReading} from '../engineering/diagnostic';
import {optionFor,rankCandidates,selectAssembled} from '../engineering/candidates';
import {buildRecord,inspectionText,type ProjectEvent,type ProjectRecord} from '../engineering/project';
import {constructionDifference} from '../engineering/difference';
import {turnKey} from '../engineering/checkpoint';
import {photoEvidence,referenceMemory} from '../engineering/reference';
import {executeDesign} from '../engineering/execute';
import {another,assertRevision,fitChanged,orderState} from './revisionChecks';
export {assertRevision,orderState} from './revisionChecks';
import {inventory} from '../stitch/assurance';
import {checkPosition} from '../stitch/changes';
import {runDraftJob} from '../local/draftClient';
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
import {contextSchema,designState,revisionSchema,turnSchema,visualSchema,type Concept,type DesignState,type Locks,type Provider,type Revision} from './contract';
import {constructionLocks,correctedChange,missingConstruction} from './evidence';
import {bodyFields} from './localGarment';
import {classify,localDesign} from './localDesign';

type Thread=Revision['turns'];
type Progress=(stage:string)=>void;
// A pending clarification can retain measurements and observation text in
// this thread. Image data and permission are specific to one submission.
type Clarification={observations:string[];locks:Locks};
type Response={carry?:Clarification;fresh?:boolean;pattern?:Pattern;working?:Pattern;turns:Thread};
export type Change={program?:StitchPlan;concept?:Concept; spec?:ConfirmedDraftSpec; locks:Locks; measures?:Partial<GarmentMeasurements>};
export type Order={carry?:Clarification;selected?:string;id?:string;blind?:boolean;workspace?:string|null;entry:ComposerEntry; prior?:Pattern; turns:Thread; units:UnitSystem; provider:Provider|null; edit?:Change};
const reply=z.object({turn:turnSchema,context:contextSchema.optional(),methodTicket:z.uuid().optional(),model:z.string().min(1).max(120)});
const visual=z.object({check:visualSchema,learned:z.boolean().optional(),model:z.string().max(120).optional()});
export class ServiceError extends Error {constructor(message:string,public status:number){super(message)}}
async function infer(provider:Provider,state:DesignState,photos:VisionImage[],signal:AbortSignal,preview?:VisionImage) {
  const response=await fetch('/api/design',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(95000)]),headers:{'content-type':'application/json'},
    body:JSON.stringify({stage:'atelier',provider,state:designState.parse(state),photos,photoConsent:photos.length>0,preview})});
  const data:unknown=await response.json().catch(()=>null);
  const issue=z.object({error:z.string()}).safeParse(data);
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

function changes(before:Pattern|undefined,after:Pattern) {
  if(!before)return '';
  const changed=after.pieces.filter((p,i)=>p.pathD!==before.pieces[i]?.pathD||p.seamAllowancePathD!==before.pieces[i]?.seamAllowancePathD).length;
  if(!changed&&sameDraftGeometry(before,after))return 'Fabric update only. The cuts are unchanged.';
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
  const provider=edit||entry.sketch&&!guided||resize?null:order.provider;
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
  const respond=(text:string):Thread=>[...(restart?[]:thread),{by:'maker' as const,text:prompt},
    {by:'studio' as const,text:text.slice(0,1500)}].slice(-30);
  const draft=async(spec:ConfirmedDraftSpec)=>{
    progress('Walking seams and preparing the pieces…');
    note('solve','Checking the actual cuts and seam network.');
    const p=await runDraftJob({type:'draft',spec},signal,progress);
    signal.throwIfAborted();

    const blocked=exportBlockers(p);
    if(blocked.length)throw Error(blocked[0]);
    if(!provider&&!usesCatalogCutView(p)){
      // A manual edit, local resize or trace can invalidate a joined pose
      // exactly as a model proposal can. Recompute before changing the parent.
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
        if(attempt<2){
          state.feedback='The physical assembly could not be reconstructed from this join network: '+reason+'. Preserve every functional component and lock. Choose a more appropriate topology with clear attachment edges.';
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
              if(!check.correction||attempt>=3||reviews>=2)return working();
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
      return commit(result,summary,info);
    } catch(e) {
      signal.throwIfAborted();
      if(e instanceof ServiceError||e instanceof TypeError||e instanceof DOMException){if(rejected)return working();throw e}
      issue=e instanceof z.ZodError?'Check the dimensions and tool parameters.':(e as Error).message;
      const reading=repairReading(e);
      if(reading)state.inspection=reading;
      else if(state.inspection?.startsWith('{"candidate":"rejected"'))delete state.inspection;
      note('repair',issue);
      checks.push(issue.slice(0,150));
      state.feedback='The draft failed this check: '+issue.slice(0,460)+'. '+(attempt?'Switch construction methods or use different panel topology. ':'Correct the failed constraint. ')+'Keep all requested features and locked sizes. Previous checks: '+checks.slice(-3).join(' / ');
    }
  }
  if(rejected)return working();
  if(missing)return {turns:respond(missing),fresh:!!order.prior&&!prior,carry:{observations:state.observations,locks:confirmed}};
  throw Error(/(height|room|width|measurement|length)/i.test(issue)?
    'I could not fit all the pieces at this size. Try a larger size or adjust the proportions. Your previous version is safe.':
    'I couldn’t verify this construction. Try a different silhouette or draw the outline to start with the exact shape.');
}
