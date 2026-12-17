import {z} from 'zod';
import {readLocks,resizeReference,startsNewDesign} from '../ai/client';
import {sameDraftGeometry} from '../ai/draftComparison';
import type {VisionImage} from '../ai/protocol';
import {sewingEvidence} from '../ai/sewingEvidence';
import type {GarmentMeasurements} from '../ai/garmentPlan';
import {namedLength} from '../local/intakeDimensions';
import {runDraftJob} from '../local/draftClient';
import type {ConfirmedDraftSpec,UniversalPatternBundle as Pattern,UnitSystem} from '../types/pattern';
import {exportBlockers} from '../utils/exportReadiness';
import {usesCatalogCutView} from '../utils/garmentPose';
import type {ComposerEntry} from './Composer';
import {conceptOf,construct} from './construct';
import {designState,revisionSchema,turnSchema,visualSchema,type Concept,type DesignState,type Locks,type Provider,type Revision} from './contract';
import {constructionLocks,correctedChange,missingConstruction} from './evidence';
import {bodyFields} from './localGarment';
import {classify,localDesign} from './localDesign';

type Thread=Revision['turns'];
type Progress=(stage:string)=>void;
type Response={pattern?:Pattern;turns:Thread};
export type Change={concept?:Concept; spec?:ConfirmedDraftSpec; locks:Locks; measures?:Partial<GarmentMeasurements>};
export type Order={entry:ComposerEntry; prior?:Pattern; turns:Thread; units:UnitSystem; provider:Provider|null; edit?:Change};
const reply=z.object({turn:turnSchema,model:z.string().min(1).max(120)});
const visual=z.object({check:visualSchema});
const notEmpty=(values:string[])=>[...new Set(values.filter(Boolean))].slice(-8);
const another=/\b(different|alternative|another|new take|redo|rethink|try again|don't like|don’t like|more creative)\b/i;
const wantsChange=/\b(longer|shorter|wider|larger|rounder|smaller|thicker|curled|add|remove|lengthen|reshape|asymmetrical|more mountains)\b/i;

export class ServiceError extends Error {}
async function infer(provider:Provider,state:DesignState,photos:VisionImage[],signal:AbortSignal,preview?:VisionImage) {
  const response=await fetch('/api/design',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(95000)]),headers:{'content-type':'application/json'},
    body:JSON.stringify({stage:'atelier',provider,state:designState.parse(state),photos,photoConsent:photos.length>0,preview})});
  const data:unknown=await response.json().catch(()=>null);
  const issue=z.object({error:z.string()}).safeParse(data);
  if(!response.ok)throw new ServiceError(issue.success?issue.data.error:'Design service is temporarily unavailable.');
  return data;
}

// An edit must change the cut or the way physical pieces connect. A small
// style edit (e.g. a dye change) is allowed and explicitly identified.
export function assertRevision(prior:Pattern|undefined,next:Pattern,request:string,force=false){
  if(!prior)return;
  const before=prior.draftSpec?.cloudDesign?.proposal.shape;
  const after=next.draftSpec?.cloudDesign?.proposal.shape;
  if(before?.kind==='surface' && before.limbs.length && !/\b(?:remove|add|drop|fewer|instead|without|flat|silhouette|number of)\b/i.test(request)){
    if(after?.kind!=='surface'||before.limbs.length!==after.limbs.length)
      throw Error('Keep all '+before.limbs.length+' independently sewn appendages.');
    const limbs=/\b(?:arms?|legs?|limbs?|tentacles?|flippers?)\b/i;
    const mean=(shape:typeof before)=>shape.limbs.reduce((total,l)=>total+l.reach,0)/shape.limbs.length;
    if(limbs.test(request) && ((/\b(?:longer|extend|lengthen)\b/i.test(request)&&mean(after)<=mean(before)) ||
       (/\b(?:shorter|shorten)\b/i.test(request)&&mean(after)>=mean(before))))
      throw Error('Change the actual appendage lengths in the requested direction.');
  }
  if(before?.kind==='garment'&&before.overskirt&&after?.kind==='garment'&&!after.overskirt&&
     !/\b(remove|drop|without|no|single layer)\b/i.test(request))
    throw Error('Keep the separately cut overskirt attached at the waist.');
  const same=sameDraftGeometry(prior,next);
  const sameMaterials=prior.primaryColor===next.primaryColor && prior.draftSpec?.fabricType===next.draftSpec?.fabricType;
  if(same && (force||another.test(request)||wantsChange.test(request)||sameMaterials))
    throw Error('The proposed design repeats the same cuts. Change the silhouette and its seam relationships while keeping the locked measurements.');
  if(!force&&!another.test(request))return;
  const dims=(p:Pattern)=>p.pieces.map(piece=>[piece.widthMm,piece.heightMm,piece.cutQty]);
  const a=dims(prior),b=dims(next);
  const different=a.length!==b.length||a.some((d,i)=>d.some((v,j)=>Math.abs(b[i][j]-v)>Math.max(.1,v*.025)));
  if(!different&&prior.constructionGraph?.sizes[0].joins.length===next.constructionGraph?.sizes[0].joins.length)
    throw Error('This variation differs too little. Change panel proportions, dimensions or cut inventory substantially.');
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

export function orderState(order:Order) {
  const {entry,units,turns}=order;
  const {text}=entry;
  const prior=entry.sketch||startsNewDesign(text,order.prior?.title??'')?undefined:order.prior;
  const memory=prior?.atelier;
  const latest=readLocks(text);
  const locks:Locks={...(memory?.locks??prior?.draftSpec?.cloudDesign?.locks),...latest};
  const current=memory?.current??conceptOf(prior?.draftSpec);
  const history=(prior===order.prior?turns:[]).slice(-8).map(t=>(t.by+' '+t.text).slice(0,600));
  const fit=prior?.draftSpec?.cloudDesign?.garmentMeasurements;
  const state:DesignState={version:1,brief:text||'Design an original sewable version of the foreground subject.',units,history,current,
    observations:memory?.observations??[],locks,
    fit:JSON.stringify({existing:fit,confirmed:prior?.draftSpec?.cloudDesign?.garmentMeasuredFields,
      summary:prior?.draftSpec?.targetDimensionsSummary,selected:prior?.title}).slice(0,600)};
  return {prior,state,latest};
}

export function draftSummary(pattern:Pattern) {
  const cuts=pattern.pieces.reduce((n,p)=>n+p.cutQty,0);
  const joins=pattern.constructionGraph?.sizes[0].joins.length;
  return cuts+' fabric '+(cuts===1?'piece':'pieces')+(joins?' · '+joins+' joins':'');
}

export function traceConcept(entry:ComposerEntry,lock:Locks):Concept {
  const ratio=Math.max(.05,Math.min(20,entry.aspect??1));
  const height=lock.height??Math.round(lock.width?lock.width/ratio:320/Math.max(1,ratio));
  const width=lock.width??Math.round(height*ratio);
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
  return [changed?changed+' changed '+(changed===1?'outline':'outlines'):'',delta?(delta>0?'+':'')+delta+' templates':''].filter(Boolean).join(' · ');
}

async function renderEvidence(pattern:Pattern) {
  const {renderAssemblyPreview}=await import('../utils/assemblyPreview');
  const view=renderAssemblyPreview(pattern,0);
  if(!view)return;
  const image=await resizeReference(view);
  return image.base64.length<=180000?image:undefined;
}

export async function design(order:Order,signal:AbortSignal,progress:Progress):Promise<Response>{
  const {entry,units,edit}=order;
  const {prior,state,latest}=orderState(order);
  const provider=edit||entry.sketch?null:order.provider;
  const prompt=entry.text.trim()||(entry.sketch?'Sew this outline':'Use my photo as a design reference');
  let thread=prior===order.prior?order.turns:[];
  let locks=edit?.locks??state.locks;
  let restart=false;
  const respond=(text:string):Thread=>[...(restart?[]:thread),{by:'maker' as const,text:prompt},
    {by:'studio' as const,text:text.slice(0,1500)}].slice(-30);
  const draft=async(spec:ConfirmedDraftSpec)=>{
    progress('Walking seams and preparing the pieces…');
    const p=await runDraftJob({type:'draft',spec},signal,progress);
    signal.throwIfAborted();
    const blocked=exportBlockers(p);
    if(blocked.length)throw Error(blocked[0]);
    return p;
  };
  const commit=(p:Pattern,summary:string,extra:Partial<Revision>={})=>{
    signal.throwIfAborted();
    const old=restart?undefined:prior;
    const turns=respond(extra.check?.verdict==='revise'?
      'This is a working draft. '+extra.check.note+' Check the assembly before cutting.':summary);
    const delta=changes(old,p);
    p.atelier=revisionSchema.parse({
      version:1,project:old?.atelier?.project??crypto.randomUUID(),parent:old?.id,turns,
      locks:p.draftSpec?.cloudDesign?.locks??locks,observations:old?.atelier?.observations??[],assumptions:[],
      source:edit?'editor':entry.sketch?'drawing':provider??'device',current:conceptOf(p.draftSpec),
      ...extra,repairs:[...(extra.repairs??[]),...(delta?[delta]:[])].slice(-12),
    });
    return {pattern:p,turns};
  };
  if(edit||entry.sketch){
    const current=edit?.concept??(entry.sketch?traceConcept(entry,locks):undefined);
    if(current && entry.sketch)locks=constructionLocks(current,prompt,units,locks);
    const built=current?construct(current,{units,source:entry.sketch?'image':'prompt',locks,
      prior:prior?.draftSpec,request:prompt,measures:edit?.measures}):undefined;
    const spec=built?.spec??edit?.spec;
    if(!spec)throw Error('Choose a shape before editing.');
    const pattern=await draft(spec);
    if(prior)assertRevision(prior,pattern,prompt);
    return commit(pattern,entry.sketch?'I used your outline for the sewing line. The size and construction are editable.':'Updated your draft. You can compare it with the last version.',{current:built?.concept??conceptOf(spec),repairs:built?.notes});
  }
  if(!provider){
    if(entry.photos.length)throw Error('Choose a connected designer or trace the image locally.');
    let spec:ConfirmedDraftSpec;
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
    return commit(p,prior&&!restart?'Here’s the revised '+p.title+'. Compare the pieces or keep refining it.':
      'Here’s your '+p.title+'. '+(p.category==='Clothing'?'Check the sample measurements before cutting.':'Select any piece to see how it fits.'));
  }
  const revisionRequested=another.test(prompt);
  let attempted=false;
  let checked:Response|undefined;
  let issue='',missing='';
  for(let attempt=0;attempt<3;attempt++){
    progress(attempt?'Refining the construction…':entry.photos.length?'Reading the silhouette…':'Designing your pattern…');
    try {
      const {turn,model}=reply.parse(await infer(provider,state,entry.photos,signal));
      signal.throwIfAborted();
      if(!turn.concept||['question','limit','answer'].includes(turn.action)){
        if(checked)return checked;
        return {turns:respond(turn.message)};
      }
      if(!state.feedback && prior && turn.action==='create' && !revisionRequested){
        restart=true;
        state.locks=locks=latest;
        state.history=[];state.observations=[];delete state.fit;
      }
      const observations=notEmpty([...(restart?[]:state.observations),...turn.observed]);
      const c=turn.concept;
      locks=state.locks=constructionLocks(c,prompt,units,locks);
      state.current=c;
      state.observations=observations;
      const measures=c.tool.method==='fitted'||c.tool.method==='block'?wearer(prompt,units):undefined;
      const built=construct(c,{units,source:entry.photos.length?'image':'prompt',locks,prior:restart?undefined:prior?.draftSpec,
        request:prompt,provider,model,observations,uncertainties:turn.inferred,measures});
      const requestGap=missingConstruction(built.spec,prompt);
      const gap=requestGap??missingConstruction(built.spec,c.title+' '+turn.message);
      if(gap){
        missing='I can draft '+gap.available+'. The proposal still needs '+gap.missing.join(' and ')+'. Would you like to use that simpler construction?';
        throw Error('The proposal lacks '+gap.missing.join(' and ')+'. Available construction is '+gap.available+'. Use a supported tool with these features, ask before simplifying, or state the limitation. Only describe what is actually included.');
      }
      missing='';
      state.current=built.concept;
      const result=await draft(built.spec);
      if(!restart)assertRevision(prior,result,prompt,turn.action==='alternative');
      const info:Partial<Revision>={model,current:built.concept,observations,assumptions:turn.inferred,repairs:built.notes};
      if(!attempted&&!usesCatalogCutView(result)){
        attempted=true;
        progress('Comparing the assembly with your brief…');
        try {
          const preview=await renderEvidence(result);
          if(preview){
            const evidence=JSON.stringify({designerMessage:turn.message,notions:result.techPack.notions.slice(0,8).map(n=>n.item),inventory:result.pieces.map(p=>[p.name,p.cutQty]),
              joins:result.constructionGraph?.sizes[0]?.joins.length,review:sewingEvidence(result)}).slice(0,3000);
            const {check}=visual.parse(await infer(provider,{...state,current:built.concept,evidence,
              fit:JSON.stringify({summary:result.draftSpec?.targetDimensionsSummary,selected:result.title,
                existing:result.draftSpec?.cloudDesign?.garmentMeasurements}).slice(0,600)},entry.photos,signal,preview));
            info.check=check;
            if(check.verdict==='revise' && check.correction && attempt<2){
              checked=commit(result,turn.message,info);
              state.fit=result.draftSpec?.targetDimensionsSummary?.slice(0,600);
              state.feedback='Review of the actual assembled view: '+check.note+' Correct only this issue: '+check.correction;
              continue;
            }
          }
        }catch{signal.throwIfAborted();info.check={verdict:'uncertain',note:'The visual review was unavailable. Check the assembly before cutting.',correction:''};}
      } else if(checked?.pattern) {
        assertRevision(checked.pattern,result,'reshape');
        info.check={verdict:'uncertain',note:'Adjusted after visual review. Inspect the revised assembly before cutting.',correction:''};
      }
      // Describe the net result after an internal repair. The last model
      // message can say something stayed fixed that the first pass changed.
      if(checked?.pattern&&!restart&&prior){
        const net=correctedChange(prior.draftSpec,result.draftSpec,units);
        return commit(result,(net??'I adjusted the pattern after reviewing its shape.')+' Compare the two versions before cutting.',info);
      }
      return commit(result,turn.message,info);
    } catch(e) {
      signal.throwIfAborted();
      if(e instanceof ServiceError||e instanceof TypeError||e instanceof DOMException){if(checked)return checked;throw e}
      issue=e instanceof z.ZodError?'Check the dimensions and tool parameters.':(e as Error).message;
      if(state.feedback?.includes(issue.slice(0,400)))break;
      state.feedback='The draft failed this check: '+issue.slice(0,460)+'. Solve the cause using revised construction. Keep all requested features and locked sizes.';
    }
  }
  if(checked)return checked;
  if(missing)return {turns:respond(missing)};
  throw Error(/(height|room|width|measurement|length)/i.test(issue)?
    'I could not fit all the pieces at this size. Try a larger size or adjust the proportions. Your previous version is safe.':
    'I couldn’t verify this construction. Try a different silhouette or draw the outline to start with the exact shape.');
}
