import {executeDesign} from '../engineering/execute';
import {another,assertRevision,fitChanged,orderState} from './revisionChecks';
export {assertRevision,orderState} from './revisionChecks';
import {inventory} from '../stitch/assurance';
import {checkPosition} from '../stitch/changes';
import {runDraftJob} from '../local/draftClient';
import type {StitchPlan} from '../stitch/plan';
import {isTailored,bayWanted,routeWanted,carrySummary} from '../stitch/actions';
import {z} from 'zod';
import {resizeReference} from '../ai/client';
import {sameDraftGeometry} from '../ai/draftComparison';
import type {VisionImage} from '../ai/protocol';
import {sewingEvidence} from '../ai/sewingEvidence';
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
type Response={pattern?:Pattern;turns:Thread};
export type Change={program?:StitchPlan;concept?:Concept; spec?:ConfirmedDraftSpec; locks:Locks; measures?:Partial<GarmentMeasurements>};
export type Order={workspace?:string|null;entry:ComposerEntry; prior?:Pattern; turns:Thread; units:UnitSystem; provider:Provider|null; edit?:Change};
const reply=z.object({turn:turnSchema,context:contextSchema.optional(),methodTicket:z.uuid().optional(),model:z.string().min(1).max(120)});
const visual=z.object({check:visualSchema,learned:z.boolean().optional(),model:z.string().max(120).optional()});
const notEmpty=(values:string[])=>[...new Set(values.filter(Boolean))].slice(-8);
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
  state.engineering=1;
  // A precise resize can replay the maker's own construction. Do not send
  // another image or message to a provider for a straight recalculation.
  const resize=state.current?.tool.method==='program'&&!entry.photos.length&&!edit&&
    Object.keys(latest).length>0&&/^(?:please )?(?:change|set|update|adjust) only (?:the )?(?:depth of (?:the )?(?:gusset|side[ -]?wall)|(?:gusset|side[ -]?wall) depth|width|height|depth) to \d+(?:\.\d+)?\s*(?:mm|cm|inches|in|inch|["″])\.?(?:\s+Keep (?:my |the )?(?:face dimensions and colors|rest unchanged|other dimensions|everything else the same)\.?)?$/i.test(entry.text.trim());
  const provider=edit||entry.sketch||resize?null:order.provider;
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
      ...(p.draftSpec?.stitch||old?.atelier?.version===2?{version:2,features:inventory(p.draftSpec?.stitch)}:{version:1}),project:old?.atelier?.project??crypto.randomUUID(),parent:old?.id,turns,
      locks:p.draftSpec?.cloudDesign?.locks??locks,observations:old?.atelier?.observations??[],assumptions:[],
      source:edit?'editor':entry.sketch?'drawing':provider??'device',current:conceptOf(p.draftSpec),
      ...extra,repairs:[...(extra.repairs??[]),...(delta?[delta]:[])].slice(-12),
    });
    return {pattern:p,turns};
  };
  if(edit||entry.sketch){
    const current=edit?.concept??(entry.sketch?traceConcept(entry,locks):undefined);
    if(current && entry.sketch)locks=constructionLocks(current,prompt,units,locks);
    const built=current?await executeDesign(current,{units,source:entry.sketch?'image':'prompt',locks,
      prior:prior?.draftSpec,request:prompt,measures:edit?.measures,program:edit?.program},signal):undefined;
    const spec=built?.spec??edit?.spec;
    if(!spec)throw Error('Choose a shape before editing.');
    const pattern=await draft(spec);
    if(prior)assertRevision(prior,pattern,prompt);
    if(prior&&fitChanged(prior,pattern)&&sameDraftGeometry(prior,pattern))
      return commit(pattern,'Saved the fit check. The cut lines are unchanged. Review the band measurements before cutting.',{current:built?.concept??conceptOf(spec)});
    return commit(pattern,entry.sketch?'I used your outline for the sewing line. The size and construction are editable.':!prior?'Your panels and seam lengths are ready. Open Fit & fabric to resize them.':'Updated your draft. You can compare it with the last version.',{current:built?.concept??conceptOf(spec),repairs:built?.notes});
  }
  if(!provider){
    if(entry.photos.length)throw Error('Choose a connected designer or trace the image locally.');
    let spec:ConfirmedDraftSpec;
    if(state.current?.tool.method==='program'&&prior&&(resize||!classify(prompt))){
      if(!Object.keys(latest).length)throw Error('Edit the panel sizes in Fit & fabric or connect a designer to change the seams.');
      const revised=await executeDesign(state.current,{request:prompt,units,locks,source:'prompt',prior:prior.draftSpec},signal);
      const p=await draft(revised.spec);
      assertRevision(prior,p,prompt);
      const changed=Object.entries(latest).map(([name,n])=>name+' '+n+' mm').join(', ');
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
  let reviews=0;
  const tried=new Set<string>(), checks:string[]=[];
  let references:z.infer<typeof contextSchema>={methods:[],sources:[]};
  let checked:Response|undefined;
  let issue='',missing='';
  for(let attempt=0;attempt<3;attempt++){
    progress(attempt?'Refining the construction…':entry.photos.length?'Reading the silhouette…':'Designing your pattern…');
    try {
      const {turn,model,context,methodTicket}=reply.parse(await infer(provider,state,entry.photos,signal));
      signal.throwIfAborted();
      if(context)references={
        methods:context.methods.length?context.methods:references.methods,
        sources:[...new Map([...references.sources,...context.sources].map(s=>[s.url,s])).values()].slice(-3)
      };
      if(!turn.concept||['question','limit','answer'].includes(turn.action)){
        if(checked)return checked;
        if(turn.action==='limit'&&attempt===0){
          checks.push('Considered alternative construction methods.');
          state.feedback='Try a different physical construction. Check the adjustable block, inside window, independent carry inserts or a calculated panel program. Preserve essential features. Keep the limit if there is no sound route.';
          continue;
        }
        return {turns:respond(turn.message)};
      }
      if(!state.feedback && prior && turn.action==='create' && !revisionRequested){
        restart=true;
        state.locks=locks=latest;
        state.history=[];state.observations=[];delete state.fit;delete state.program;
      }
      const observations=notEmpty([...(restart?[]:state.observations),...turn.observed]);
      const c=turn.concept;
      locks=state.locks=constructionLocks(c,prompt,units,locks);
      state.current=c;
      state.observations=observations;
      const measures=c.tool.method==='fitted'||c.tool.method==='block'?wearer(prompt,units):undefined;
      const signature=JSON.stringify([c.tool,c.operations,c.width,c.height,c.depth,c.material]);
      if(tried.has(signature))throw Error('That repeats the previous cuts. Change the topology or construction method while keeping the requested features.');
      tried.add(signature);
      const built=await executeDesign(c,{units,source:entry.photos.length?'image':'prompt',locks,prior:restart?undefined:prior?.draftSpec,
        request:prompt,provider,model,observations,uncertainties:turn.inferred,measures},signal);
      const expected=restart?undefined:prior?.draftSpec?.stitch;
      const program=built.spec.stitch;
      if((isTailored(prompt)||expected?.trousers)&&!program?.trousers)throw Error('Use the tailored block with an integrated adjustable waist.');
      if((bayWanted.test(prompt)||expected?.bays)&&!program?.bays&&!/remove|omit|without/i.test(prompt))throw Error('Keep the requested bag inserts.');
      if((routeWanted.test(prompt)||expected?.route)&&!program?.route&&!/remove|omit|without/i.test(prompt))throw Error('The cable needs a serviceable route through a lined bag.');
      if(expected?.window&&!program?.window&&!/remove|omit|without/i.test(prompt))throw Error('Keep the inside zip window and its bag.');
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
      state.program=result.draftSpec?.stitch;
      const info:Partial<Revision>={model,current:built.concept,observations,assumptions:turn.inferred,repairs:built.notes};
      if(checked?.pattern)assertRevision(checked.pattern,result,'reshape');
      const joins=result.constructionGraph?.sizes[0]?.joins.length??0;
      const receipt=info.engineering={...references,learned:false,attempts:attempt+1,reviews,checks:[...checks,draftSummary(result),'Draft checked for cutting and seam errors.']} as NonNullable<Revision['engineering']>;
      if(reviews<2&&!usesCatalogCutView(result)){
        progress('Comparing the assembly with your brief…');
        try {
          const preview=await renderEvidence(result);
          if(preview){
            const shape={inventory:result.pieces.map(p=>[p.name,p.cutQty]),joins};
            const details={...shape,designerMessage:turn.message,notions:result.techPack.notions.slice(0,8).map(n=>n.item)};
            const evidence=[{...details,mechanisms:state.program,review:sewingEvidence(result)},
              {...details,mechanisms:state.program},details,shape,{joins,summary:draftSummary(result)}]
              .map(item=>JSON.stringify(item)).find(text=>text.length<=3000)!;
            receipt.reviews=++reviews;
            const {check,learned,model:reviewer}=visual.parse(await infer(provider,{...state,current:built.concept,evidence,
              ...(methodTicket?{methodTicket,methodOrigin:turn.concept}:{}),
              fit:JSON.stringify({summary:result.draftSpec?.targetDimensionsSummary,selected:result.title,
                existing:result.draftSpec?.cloudDesign?.garmentMeasurements}).slice(0,600)},entry.photos,signal,preview));
            info.check=check;
            receipt.learned=learned===true;
            receipt.reviewer=reviewer?.slice(0,96);
            if(check.verdict==='revise' && check.correction && attempt<2 && reviews<2){
              checks.push(('Assembly review • '+check.note).slice(0,150));
              checked=commit(result,turn.message,info);
              state.fit=result.draftSpec?.targetDimensionsSummary?.slice(0,600);
              state.feedback='Review of the actual assembled view: '+check.note+' Correct only this issue: '+check.correction;
              continue;
            }
          }else info.check={verdict:'uncertain',note:'The assembly image was unavailable. Check the pieces and joins.',correction:''};
        }catch{signal.throwIfAborted();info.check={verdict:'uncertain',note:'The visual review was unavailable. Check the assembly before cutting.',correction:''};}
      } else if(checked?.pattern) {
        info.check={verdict:'uncertain',note:'Adjusted after visual review. Inspect the revised assembly before cutting.',correction:''};
      }
      // Describe the net result after an internal repair. The last model
      // message can say something stayed fixed that the first pass changed.
      if(info.check?.verdict==='uncertain')receipt.checks.push('Inspect the assembly before cutting.');
      if(checked?.pattern&&!restart&&prior){
        const net=correctedChange(prior.draftSpec,result.draftSpec,units);
        return commit(result,(net??'I adjusted the pattern after reviewing its shape.')+' Compare the two versions before cutting.',info);
      }
      return commit(result,turn.message,info);
    } catch(e) {
      signal.throwIfAborted();
      if(e instanceof ServiceError||e instanceof TypeError||e instanceof DOMException){if(checked)return checked;throw e}
      issue=e instanceof z.ZodError?'Check the dimensions and tool parameters.':(e as Error).message;
      checks.push(issue.slice(0,150));
      state.feedback='The draft failed this check: '+issue.slice(0,460)+'. '+(attempt?'Switch construction methods or use different panel topology. ':'Correct the failed constraint. ')+'Keep all requested features and locked sizes. Previous checks: '+checks.slice(-3).join(' / ');
    }
  }
  if(checked)return checked;
  if(missing)return {turns:respond(missing)};
  throw Error(/(height|room|width|measurement|length)/i.test(issue)?
    'I could not fit all the pieces at this size. Try a larger size or adjust the proportions. Your previous version is safe.':
    'I couldn’t verify this construction. Try a different silhouette or draw the outline to start with the exact shape.');
}
