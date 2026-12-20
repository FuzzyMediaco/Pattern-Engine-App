import {shadeOptions} from '../engineering/materialShade';
import {fitReach} from '../engineering/landmarks';
import {accessOnly} from './bomberAccess';
import {applyBomberEdit,type BomberEdit} from './bomberEditor';
import {trimOnly} from './bomberTrim';
import {jacketFinish} from './jacketFinish';
import {applyPatchRequest} from './patchRequest';
import {separatingZip,sizeBomber,sleeveOnly} from './bomberFit';
import {measuredWearable,officeTrousers,resolveTrousers} from './wearables';
import {buildProgram,programInput} from '../engineering/workspace';
import {isActivity,resolvePlan,trouserSpec,isTailored,novice} from '../stitch/actions';
import type {StitchPlan} from '../stitch/plan';
import {buildCloudSpec, normalizeSectionHeights,reconcileAttachmentBanks,reconcileAppendageDirections} from '../ai/compile';
import {blocks,garmentMeasurementsSchema,type GarmentMeasurements} from '../ai/garmentPlan';
import {proposalSchema,type Proposal,type SavedDesign} from '../ai/protocol';
import {getCatalogDesign} from '../local/catalogInfo';
import {freeformSpec} from '../local/developable/freeform';
import type {ConfirmedDraftSpec,SourceType,UnitSystem} from '../types/pattern';
import {conceptSchema,type Concept,type Locks,type Provider} from './contract';

export interface Inputs {
  bomberEdit?:BomberEdit;
  program?:StitchPlan; units:UnitSystem; source:SourceType; locks:Locks; prior?:ConfirmedDraftSpec; request:string;
  provider?:Provider; model?:string; observations?:string[]; uncertainties?:string[];
  measures?:Partial<GarmentMeasurements>; allowance?:number;
}
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(v,min));
type Surface=Extract<Proposal['shape'],{kind:'surface'}>;
type Branch=Extract<Concept['tool'],{method:'volume'}>['groups'][number];

// A narrow attachment is only the start of a curved tube. Give the
// shoulder its own measured profile. Leave straight material near the root
// for turning, and keep the inner bend outside the seam allowance.
function shoulder(c:Concept,arm:Branch,sides:number,minimum=0) {
  if(!arm.lift||arm.fullness<.38||arm.length<75||c.tool.method!=='volume')return {};
  const straightLeadFraction=.32;
  const radius=arm.length*(1-straightLeadFraction)/Math.max(.01,Math.abs(arm.bend)*Math.PI/180);
  const base=c.tool.sections[0];
  const run=Math.min(c.width*base[1],c.depth*base[2]);
  const separation=(run+.4*arm.length)*Math.sin(Math.PI/sides);
  const span=Math.min(195,.94*separation,arm.length*.57,(radius-10)*2,
    Math.max(minimum,Math.min(c.width,c.depth)*(.08+.27*arm.fullness)));
  return span<16?{}:{straightLeadFraction,shoulderMm:Math.round(span*100)/100};
}

// Fullness is relative to the current shell. In a revision that narrows the
// body, a larger ratio can otherwise produce a smaller physical cross-section.
// Only infer a group-wide direction for one unambiguous bank of like limbs.
function widerBank(request:string,groups:Branch[],prior?:Surface){
  if(groups.length!==1 || !prior || groups[0].count!==prior.limbs.length)return;
  const width=prior.limbs[0]?.shoulderMm;
  if(!width||prior.limbs.some(l=>l.shoulderMm!==width))return;
  const text=request.toLowerCase().replace(/[’]/g,"'");
  if(/\b(?:not|no|avoid|don't|without)\b[^.,;]{0,24}\b(?:thicker|fatter|chunkier|plumper|fuller)\b/.test(text))return;
  if(/\b(?:thicker|fatter|chunkier|plumper|fuller)\b[^.,;]{0,28}\b(?:arms|limbs|legs|flippers|tentacles)\b|\b(?:arms|limbs|legs|flippers|tentacles)\b[^.,;]{0,24}\b(?:thicker|fatter|chunkier|plumper|fuller)\b/.test(text))return width;
}

function volume(c:Concept,groups:Branch[],prior:Surface|undefined,oldWidth?:number):Surface {
  const t=c.tool;
  if(t.method!=='volume') throw Error('Choose a cross-section profile first.');
  const limbs=groups.flatMap(g=>Array.from({length:g.count},(_,i)=>({...g,name:g.count===1?g.name:g.name+' '+(i+1)})));
  if(limbs.length>12) throw Error('Use at most twelve independently sewn roots on one shell.');
  // A centred stitched smile belongs on one panel. Reserve a centre panel
  // instead of splitting the embroidery over a seam down the face.
  const minSides=Math.max(t.sides,limbs.length);
  const retain=prior&&t.sides===prior.sides&&limbs.length===prior.limbs.length&&
    limbs.every((limb,i)=>limb.name.toLowerCase()===prior.limbs[i].name.toLowerCase());
  const sides=retain?prior.sides:t.face==='smile' && minSides<=10 ? (minSides<=6 ? 6 : 10) : minSides;
  const eyes:Surface['embroidery']=t.face==='none'?[]:[-1,1].map(side=>({
    name:side<0?'Left eye':'Right eye',style:'circle',size:.55,widthMm:clamp(c.height*.05,5,28),
    sector:0,triangle:0,frontPosition:{lateral:side*.43,height:.55}
  }));
  if(t.face==='smile') eyes.push({name:'Smile',style:'arc',sector:0,triangle:0,
    frontPosition:{lateral:sides%4===0?.21:0,height:.43},size:.6,widthMm:clamp(c.height*.11,9,38)});
  return {kind:'surface',sides,stations:structuredClone(t.sections),gap:retain?prior.gap:clamp(Math.round(c.height*.32),55,155),
    contrast:!!t.underside,...(t.underside?{undersideColor:t.underside}:{}),embroidery:retain&&eyes.length===(prior.embroidery?.length??0)?prior.embroidery:eyes,
    limbs:limbs.map((limb,i)=>({
      name:limb.name,sector:Math.floor((i+.5)*sides/limbs.length),center:.5,root:limb.fullness,
      reach:limb.length,tip:clamp(1-limb.taper,.15,.85),curl:limb.bend,
      ...(retain?{sector:prior.limbs[i].sector,center:prior.limbs[i].center,shoulderMm:prior.limbs[i].shoulderMm,
        straightLeadFraction:prior.limbs[i].straightLeadFraction}:{}),
      ...(!retain || oldWidth || Math.abs(prior.limbs[i].root-limb.fullness)>.001 ||
        (prior.limbs[i].curlPlane==='upright')!==limb.lift || prior.limbs[i].reach!==limb.length ||
        Math.abs(prior.limbs[i].curl)!==Math.abs(limb.bend) ? shoulder(c,limb,sides,(oldWidth??0)*1.1):{}),
      curlPlane:limb.lift?'upright':'flat',curlAtTip:retain?prior.limbs[i].curlAtTip:false,
    }))};
}

function form(c:Concept,input:Inputs,notes:string[]):Proposal['shape'] {
  const t=c.tool;
  switch(t.method){
    case 'volume': {
      const previous=input.prior?.cloudDesign?.proposal.shape;
      const prior=previous?.kind==='surface'?previous:undefined;
      const oldWidth=widerBank(input.request,t.groups,prior);
      const result=volume(c,t.groups,prior,oldWidth);
      if(oldWidth){
        if(result.limbs.some(l=>(l.shoulderMm??0)<=oldWidth+.5))
          throw Error('The requested wider limbs need more clearance. Keep the previous size locks and increase the base span or length, or soften the bend.');
        notes.push('Increased each limb’s shoulder width from '+oldWidth+' to '+result.limbs[0].shoulderMm+' mm.');
      }
      return result;
    }
    case 'wrap': return {kind:'enclosure',silhouette:t.outline,corner:Math.min(c.width/2,c.depth/2,t.radius),
      contour:t.corners,base:t.filled?'filled':'open',reinforce:t.reinforce,gap:Math.round(clamp(.25*Math.max(c.width,c.depth),55,165)),
      ...(t.pocket&&{pocket:{...t.pocket,contrast:false}})};
    case 'fitted': {
      const previous=input.prior?.cloudDesign?.proposal.shape;
      const dress=t.style==='bridal-slip';
      const body={...(input.prior?.cloudDesign?.garmentMeasurements??blocks[t.block]),...input.measures};
      if(dress&&(t.lining||t.pockets))throw Error('The fitted foundation is unlined with no pockets. Keep the openings and choose a separate slip if appropriate.');
      if(!dress&&t.layer)throw Error('Choose a fitted skirt anchor before adding a shaped overskirt.');
      const minHem=body.hip+t.hipEase+(dress?120:0);
      if(t.sweep<minHem){
        if(/\b(?:sweep|hem circumference)\D{0,10}\d/i.test(input.request)) throw Error('The selected hem is narrower than the hip and required ease.');
        t.sweep=minHem;
        notes.push('Added room over the hip at the hem.');
      }
      const shape:Extract<Proposal['shape'],{kind:'garment'}>={kind:'garment',style:t.style,block:t.block,lengthMm:c.height,
        bustEaseMm:t.ease,waistEaseMm:t.waistEase,hipEaseMm:t.hipEase,hemSweepMm:t.sweep,
        ...(dress ? {necklineDropMm:t.neckline,paneling:'princess' as const,...(t.layer&&{overskirt:t.layer})} :
          {collarHeightMm:t.collar,cuffDepthMm:t.cuff,
            ...(previous?.kind==='garment'&&previous.style===t.style&&previous.waistbandDepthMm?
              {waistbandDepthMm:previous.waistbandDepthMm}:{}),lining:t.lining?'full' as const:'unlined' as const,
            pockets:t.pockets?'patch' as const:'none' as const})};
      if(!dress){
        const old=previous?.kind==='garment'&&previous.style===t.style?previous:undefined;
        applyPatchRequest(shape,input.request,old);
        jacketFinish(shape,body,input.request,input.units,old);
        sizeBomber(shape,body,old,input.request,input.units,input.locks.height??input.prior?.cloudDesign?.locks.height,input.measures?.arm,input.prior?.componentDesign?.bomber);
        if(input.bomberEdit)applyBomberEdit(shape,input.bomberEdit);
        if(c.height!==shape.lengthMm){
          c.height=shape.lengthMm;
          notes.push('Used a '+c.height+' mm shoulder-to-hem sample for the '+shape.zipperMm+' mm separating zipper.');
        }
      }
      return shape;
    }
    case 'carry': return {kind:'bag',style:t.style,lining:t.lining,pocket:t.pocket,closure:t.closure,
      ...(t.style!=='pouch'&&{strapLengthMm:t.strapLength,strapWidthMm:t.strapWidth})};
    case 'block': {
      if(t.style==='tailored'||t.style==='measured-skirt'||t.style==='tailoring')throw Error('Use the woven block with the band measurements.');
      const options=getCatalogDesign(t.style)?.options??[];
      const option=(key:string,value:number)=>{
        const opt=options.find(o=>o.key===key);
        if(!opt)return undefined;
        const resolved=clamp(value,opt.min??value,opt.max??value);
        if(value!==resolved)notes.push('Adjusted '+key+' to the supported range.');
        return resolved;
      };
      return {kind:'catalog',selection:{foundation:t.style,referenceBlock:t.block,
        easePercent:option(t.style==='paco'?'seatEase':'chestEase',t.easePercent),lengthBonusPercent:option('lengthBonus',t.lengthBonusPercent)}};
    }
    default: throw Error('Use the traced outline tool for this profile.');
  }
}

function compileConcept(original:Concept,input:Inputs) {
  const keepFit=input.provider&&input.prior?.stitch?.window&&/\b(?:opening|pocket|window)\b/i.test(input.request)
    &&/\b(?:only|just|alone|keep (?:the |my )?(?:jacket )?fit)\b/i.test(input.request);
  const trim=!!input.prior?.componentDesign?.bomber&&(sleeveOnly(input.request)||trimOnly(input.request)||accessOnly(input.request));
  const previousConcept=keepFit||trim?conceptOf(input.prior):undefined;
  const c=conceptSchema.parse(trim&&previousConcept?previousConcept:previousConcept&&original.tool.method==='fitted'&&previousConcept.tool.method==='fitted'
    ?{...previousConcept,operations:original.operations}:original);
  const notes:string[]=[];
  for (const [key,mm] of Object.entries(input.locks)) if (mm!=null) c[key as keyof Locks]=mm;
  const t=c.tool;
  if(t.method==='program')return buildProgram(c,programInput(input));
  if(t.method==='block'&&(t.style==='tailoring'||t.style==='measured-skirt')){
    if(c.operations?.length&&t.style!=='measured-skirt')throw Error('Set the measured block controls directly. Preserve the features requested.');
    const v=input.prior?.constructionId===t.style?Number(input.prior?.options?.atelierVariant??0):0;
    const variation=/\b(different|another|alternative|new take|redo)\b/i.test(input.request)?v+1:0;
    const spec=measuredWearable(t.style,input.request,c.color,input.units,input.prior,variation,t.block,{
      height:input.locks.height??c.height,easePercent:t.easePercent,lengthBonusPercent:t.lengthBonusPercent,
      material:c.material,allowance:input.allowance,operations:c.operations});
    spec.sourceType=input.source;
    if(novice.test(input.request))spec.proficiencyLevel=1;
    return {spec,concept:conceptOf(spec)??c,notes};
  }
  const was=input.prior?.stitch;
  const host=t.method==='block'&&(t.style==='tailored'||t.style==='paco'&&(was?.trousers||isTailored(input.request)||officeTrousers(input.request)))?'trouser':
    t.method==='fitted'&&t.style==='bomber'?'jacket':t.method==='carry'?'bag':undefined;
  const inherit=host==='trouser'?was?.trousers:host==='bag'?was?.bays||was?.route:was?.window||was?.collar||was?.lining;
  if(c.operations?.length&&!host)throw Error('Choose an operation that belongs on these pieces.');
  // Some planners copy easePercent into a millimetre operation. A maker's
  // explicit fit choice always wins. Keep the existing fit or sample when
  // the guessed allowance is too small for this woven block.
  const proposedEase=c.operations?.find(a=>a.op==='ease')?.mm;
  if(host==='trouser'&&proposedEase!=null&&proposedEase<50&&!/\bease\b/i.test(input.request)){
    c.operations=c.operations?.filter(a=>a.op!=='ease');
    notes.push('The suggested seat allowance was too small for woven trousers. Kept the existing or sample allowance.');
  }
  // The zipLength operation belongs to the pocket, not the centre front.
  if(host==='jacket'&&separatingZip(input.request,input.units)!==undefined)
    c.operations=c.operations?.filter(a=>a.op!=='zipLength');
  const program=host==='trouser'?resolveTrousers(input.request,input.units,inherit?was:undefined,c.operations,input.program):
    host?resolvePlan(host,input.request,input.units,inherit?was:undefined,c.operations,input.program):undefined;
  // Store the resolved program, never replay a previous turn's commands.
  delete c.operations;
  if(program?.trousers){
    const t0=program.trousers;
    for(const key of ['pitch','travel'] as const){
     const proposed=original.operations?.find(a=>a.op===key)?.mm;
     if(proposed!=null&&Math.abs(proposed-t0[key])>.001)notes.push('Used '+t0[key]+' mm '+key+' to keep matched fasteners and the requested adjustment.');
    }
    const spec=trouserSpec(program,input.units,input.request,input.prior,c);
    spec.sourceType=input.source;
    if(t.method==='block')t.style='tailored';
    return {spec,concept:c,notes};
  }
  if(program&&(t.method==='carry'||t.method==='fitted')&&(program.window||program.lining||program.route||program.bays)&&!t.lining){
    if(/unlined|no lining|without (?:a )?lining/i.test(input.request))throw Error('These inserts need an inner attachment layer. Keep the lining or remove the insert.');
    t.lining=true;notes.push('Added lining to support the inside features.');
  }
  if(t.method==='outline'){
    fitReach(c,input.prior,input.request,input.locks,notes);
    if(input.locks.depth && t.build!=='gusset') throw Error('Use a gusset sidewall for an exact requested thickness.');
    const allowance=input.allowance??6;
    let spec:ConfirmedDraftSpec|undefined;
    for(const seamMm of (input.allowance?[allowance]:[allowance,5,4])){
      try{
        spec=freeformSpec({kind:'freeform',contour:t.contour,smooth:t.smooth,construction:t.build,details:t.details,
          seamMm,openingMm:0},{name:c.title,width:c.width,height:c.height,depth:c.depth,
          color:c.color,units:input.units,sourceType:input.source,material:c.material});
        if(seamMm!==allowance)notes.push('Used a '+seamMm+' mm seam allowance around the tighter turns.');
        break;
      }catch(err){if(seamMm===4||input.allowance||!/allowance/i.test(String(err)))throw err}
    }
    if(!spec) throw Error('The outline needs more room at the tightest corner.');
    return {spec,concept:c,notes};
  }
  const shape=form(c,input,notes);
  const proposal=proposalSchema.parse({version:1,name:c.title,color:c.color,material:c.material,
    dimensions:{width:c.width,height:c.height,depth:c.depth},shape});
  if(proposal.shape.kind==='surface'){
    if(normalizeSectionHeights(proposal))notes.push('Spaced the cross sections within the requested height.');
    const n=reconcileAttachmentBanks(proposal,{},input.units);
    if(n)notes.push('Broadened the base within the original dimensions to fit all the attachments.');
    const turn=reconcileAppendageDirections(proposal,{},input.units,input.request);
    if(turn)notes.push(turn);
    if(t.method==='volume')t.sections=structuredClone(proposal.shape.stations);
  }
  const saved:SavedDesign={version:1,proposal,provider:input.provider,model:input.model,locks:input.locks,
    grounding:{observations:(input.observations??[]).filter(Boolean).slice(-6),uncertainties:(input.uncertainties??[]).filter(Boolean).slice(-6)}};
  const previous=input.prior?.cloudDesign;
  if(t.method==='fitted' && (input.measures || previous?.garmentMeasurements)){
    saved.garmentMeasurements=garmentMeasurementsSchema.parse({...blocks[t.block],...previous?.garmentMeasurements,...input.measures});
    saved.garmentMeasuredFields=[...new Set([...(previous?.garmentMeasuredFields??[]),...Object.keys(input.measures??{}) as (keyof GarmentMeasurements)[]])];
  }
  const old=previous?.proposal.shape;
  const next=proposal.shape;
  const compatible=old?.kind===next.kind &&
    (!(old.kind==='garment'&&next.kind==='garment'||old.kind==='bag'&&next.kind==='bag')||next.style===old.style)
    ? input.prior : undefined;
  const spec=buildCloudSpec(saved,input.units,input.source,compatible);
  if(isActivity(program))spec.stitch=program;else delete spec.stitch;
  if(novice.test(input.request))spec.proficiencyLevel=1;
  if(compatible?.options?.atelierKind && compatible.constructionId===spec.constructionId) {
    spec.options={...spec.options,atelierKind:compatible.options.atelierKind,atelierVariant:compatible.options.atelierVariant??0};
  }
  if(t.method==='block'&&spec.measurements) {
    const replacements:Record<string,number>={};
    for(const [k,v] of Object.entries(input.measures??{})) {
      const key:string=k==='bust'&&'chest' in spec.measurements?'chest':k;
      if(key in spec.measurements)replacements[key]=v;
      else throw Error('This foundation does not use '+key+' directly. Use its measurement sheet.');
    }
    spec.measurements={...spec.measurements,...(compatible?.constructionId===spec.constructionId?compatible?.measurements:{}),...replacements};
  }
  if(t.method==='fitted' && t.style==='bridal-slip' && t.layer){
    spec.subSilhouette='Fitted gown with a shaped organza overskirt';
    spec.additionalNotes+=' The overskirt is cut separately in four quarters.';
  }
  return {spec,concept:c,notes};
}

// Resolve curved limbs spatially before asking the designer to redesign.
// No quantities, confirmed sizes or required accents can be dropped here.
export function construct(original:Concept,input:Inputs) {
  try{
    const built=compileConcept(original,input);
    if(built.concept.tool.method==='program')return built;
    const dyes=shadeOptions(input.request,input.prior);
    if(Object.keys(dyes).length)built.spec.options={...built.spec.options,...dyes};
    return built;
  }
  catch(error){
    const tool=original.tool;
    if(tool.method!=='volume'||!tool.groups.length||!(error instanceof Error)) throw error;
    const mayLift=!/\b(flat|horizontal|flat[- ]lay|sideways|lying down)\b/i.test(input.request);
    const mayEase=!/\d\s*(?:°|deg)/i.test(input.request);
    const variants=[{lift:mayLift,scale:1},{lift:false,scale:.75},{lift:mayLift,scale:.8}];
    for(const {lift,scale} of variants){
      if((scale===1&&!lift)||(!mayEase&&scale!==1)) continue;
      const groups=tool.groups.map(part=>({...part,lift:part.lift||lift,bend:part.bend*scale}));
      if(JSON.stringify(groups)===JSON.stringify(tool.groups))continue;
      try {
        const result=compileConcept({...original,tool:{...tool,groups}},input);
        result.notes.push([lift?'Turned the curves upward to clear adjacent seams.':'',
          scale<1?'Eased estimated bend angles by '+Math.round((1-scale)*100)+'% to make room for stitching.':''].filter(Boolean).join(' '));
        return result;
      } catch { /* keep the original, more useful diagnostic for the planner */ }
    }
    throw error;
  }
}

export function conceptOf(spec?:ConfirmedDraftSpec):Concept|undefined {
  if(spec?.options?.atelierKind==='program'&&spec.componentDesign?.drafting){
    const recovered=conceptSchema.safeParse({title:spec.objectName,color:spec.primaryColor,
      material:spec.options?.stretchBase??spec.fabricType,...spec.scaleMm,tool:spec.componentDesign.drafting.source});
    return recovered.success?recovered.data:undefined;
  }
  if(spec?.constructionId==='measured-skirt'||spec?.constructionId==='tailoring'){
    const d=spec.scaleMm;
    return conceptSchema.parse({title:spec.objectName,material:spec.fabricType,color:spec.primaryColor,
      width:d.width,height:d.height,depth:d.depth??100,tool:{method:'block',style:spec.constructionId,
        block:spec.baseSize==='Reference B'?'B':'A',easePercent:Math.min(35,Math.round(spec.constructionId==='measured-skirt'
          ?100*Number(spec.options?.hipEaseMm??45)/(spec.measurements?.hip??960):Number(spec.options?.chestEase??10))),
        lengthBonusPercent:Math.max(0,Math.min(100,Math.round(spec.constructionId==='measured-skirt'
          ?100*(Number(spec.options?.hemSweepMm??1500)/(spec.measurements?.hip??960)-1):Number(spec.options?.lengthBonus??19))))}});
  }
  const t=spec?.stitch?.trousers;
  if(t&&spec)return conceptSchema.parse({title:spec.objectName,material:spec.fabricType,color:spec.primaryColor,
    width:t.seat/2,height:t.frontRise+t.inseam,depth:t.hem,
    tool:{method:'block',style:'tailored',block:'A',easePercent:Math.min(35,Math.round(t.ease*100/t.seat)),lengthBonusPercent:0}});
  const plan=spec?.cloudDesign?.proposal;
  if(!plan)return;
  const shape=plan.shape;
  let tool:Concept['tool']|undefined;
  if (shape.kind==='garment') tool={method:'fitted',style:shape.style,block:shape.block,ease:shape.bustEaseMm,
    waistEase:shape.waistEaseMm,hipEase:shape.hipEaseMm,sweep:shape.hemSweepMm,neckline:shape.necklineDropMm??35,
    lining:shape.lining==='full',pockets:shape.pockets==='patch',cuff:shape.cuffDepthMm??58,collar:shape.collarHeightMm??38,layer:shape.overskirt??null};
  if(shape.kind==='bag')tool={method:'carry',style:shape.style,closure:shape.closure,lining:shape.lining,pocket:shape.pocket,
    strapLength:shape.strapLengthMm??620,strapWidth:shape.strapWidthMm??32};
  if(shape.kind==='surface')tool={method:'volume',sections:shape.stations,sides:shape.sides,groups:shape.limbs.map(l=>({
    count:1,name:l.name,length:l.reach,fullness:l.root,taper:1-l.tip,bend:l.curl,lift:l.curlPlane==='upright'})),
    face:shape.embroidery?.length ? shape.embroidery.some(e=>e.style==='arc')?'smile':'eyes':'none',
    underside:shape.undersideColor??null};
  if(shape.kind==='enclosure')tool={method:'wrap',outline:shape.silhouette,corners:shape.contour,radius:shape.corner,
    filled:shape.base==='filled',reinforce:shape.reinforce,pocket:shape.pocket?{widthMm:shape.pocket.widthMm,heightMm:shape.pocket.heightMm,
      topInsetMm:shape.pocket.topInsetMm,centerFraction:shape.pocket.centerFraction}:null};
  if(shape.kind==='catalog'&&shape.selection.foundation!=='hi'&&shape.selection.foundation!=='jaeger'){
    const selection=shape.selection;
    tool={method:'block',style:selection.foundation,block:selection.referenceBlock,easePercent:selection.easePercent??8,lengthBonusPercent:selection.lengthBonusPercent??0};
  }
  const parsed=conceptSchema.safeParse({title:plan.name,color:plan.color,material:plan.material,...plan.dimensions,tool});
  return parsed.success?parsed.data:undefined;
}
