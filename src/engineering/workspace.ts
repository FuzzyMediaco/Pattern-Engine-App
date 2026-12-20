import {shadeOptions} from './materialShade';
import {centerMeasure,resolveCenter,pairDrop,stripPeaks,movePair} from './sectionMeasure';
import {resolveProgramAllowance} from './programCompile';
import {clothWidths,namedLength,normalizeFractions} from '../local/intakeDimensions';
import {reconcileSpan} from './joinedSpan';
import {sizeProposal} from './proposalSizing';
import {checkLapFit} from './fitLimits';
import {lapDimensions} from './wrapClosure';
import {conceptSchema,type Concept} from '../atelier/contract';
import type {Inputs} from '../atelier/construct';
import type {ConfirmedDraftSpec,SourceType,UnitSystem} from '../types/pattern';
import {novice,resolveInterface,type Actions} from '../stitch/actions';
import {emptyPlan,stitchSchema,type StitchPlan} from '../stitch/plan';
import {change} from '../stitch/changes';
import {compileProgram,type ProgramTool} from './program';

type Feature=NonNullable<ProgramTool['features']>[number];
export type ProgramInput=Pick<Inputs,'units'|'source'|'allowance'|'request'|'program'> & {
  stretch?:{material:string;percent:number};shades?:ReturnType<typeof shadeOptions>;
  previousDesign?:ConfirmedDraftSpec['componentDesign'];isRevision?:boolean;previous?:StitchPlan;stockWidth?:number;sectionHeightMm?:number;previousPeaks?:ReturnType<typeof stripPeaks>;level?:number;proposalLocks?:Inputs['locks'];
};
export function programInput(input:Inputs):ProgramInput{
  const {units,source,allowance,request,program,prior}=input;
  const stockWidth=prior?.options?.atelierKind==='program'&&prior.options.fabricWidthBasis!=='estimate'?
    Number(prior.options.fabricWidthMm)||undefined:undefined;
  const sectionHeightMm=Number(prior?.options?.sectionHeightMm)||undefined;
  const previousPeaks=sectionHeightMm!==undefined&&pairDrop(request,units)?stripPeaks(prior?.componentDesign):undefined;
  const percent=Number(prior?.options?.stretchPercent);
  const stretch=percent>0&&percent<=250&&prior?.options?.atelierKind==='program'
    ?{material:String(prior.options.stretchBase??''),percent}:undefined;
  return {units,source,allowance,request,program,stretch,shades:shadeOptions(request,prior),stockWidth,sectionHeightMm,previousPeaks,proposalLocks:input.provider?input.locks:undefined,level:prior?.proficiencyLevel,
    previousDesign:prior?.options?.atelierKind==='program'?prior.componentDesign:undefined,
    isRevision:!!prior,previous:prior?.options?.atelierKind==='program'?prior.stitch:undefined};
}

export function programPlan(features:Feature[]=[]){
  const p=emptyPlan();
  for(const f of features){
    if(f.kind==='window'&&!p.window)p.window={widthMm:f.widthMm,heightMm:f.heightMm,zipMm:f.zipMm};
    if(f.kind==='lining'&&!f.panel)p.lining=f.fabric==='silk'||f.fabric==='synthetic'?f.fabric:'cotton';
    if(f.kind==='route'||f.kind==='organizer'){
      const {kind,panel,...measurements}=f;
      if(kind==='route')p.route=measurements as StitchPlan['route'];
      else p.bays=measurements as StitchPlan['bays'];
    }
  }
  return p.lining||p.window||p.route||p.bays?stitchSchema.parse(p):undefined;
}

// Translate the bounded edit vocabulary once. The resulting instructions
// are part of the program, so a subsequent replay needs no request text.
function editedFeatures(tool:ProgramTool,operations:Actions,input:ProgramInput,notes:string[]){
  let out=[...(tool.features??[])];
  const pockets:Actions=[],inserts:Actions=[];
  const adjusted=new Set<string>();
  const extension=out.some(f=>f.kind==='cableRun')&&!out.some(f=>f.kind==='route');
  for(const a of operations){
    if(extension&&(a.op==='remove-cable'||a.op==='plugWidth'||a.op==='plugHeight'||a.op==='bend')){
      const runs=out.filter(f=>f.kind==='cableRun');
      if(runs.length!==1||adjusted.has(a.op))throw Error('Select one extension lead and one value for each plug dimension.');
      adjusted.add(a.op);
      if(a.op==='remove-cable'){out=out.filter(f=>f!==runs[0]);continue;}
      if(a.mm===null)continue;
      const second=/\b(?:plug [b2]|(?:second|return|lower) (?:plug|connector))\b/i.test(input.request);
      const key=a.op==='bend'?'bendMm':a.op==='plugWidth'?(second?'returnWidthMm':'plugWidthMm'):(second?'returnHeightMm':'plugHeightMm');
      const plug=second?'(?:plug [b2]|(?:second|return|lower) (?:plug|connector))':'(?:plug(?: [a1])?|connector)';
      const label=a.op==='bend'?'bend radius':plug+(a.op==='plugWidth'?'(?: width)?':' (?:height|thickness)');
      const value=change(input.request,label,runs[0][key],input.units)??a.mm;
      out=out.map(f=>f===runs[0]?{...runs[0],[key]:value}:f);
      continue;
    }
    if(/^(?:cotton-lining|silk-lining|zip-window|remove-window|windowWidth|windowHeight|zipLength)$/.test(a.op))pockets.push(a);
    else if(/^(?:bottle|remove-bay|wipe|remove-wipes|divider|remove-divider|cable|remove-cable|grip|battery|insulation|plug|bend)/.test(a.op))inserts.push(a);
    else if(a.op==='travel'||a.op==='pitch'){
      if(a.mm===null)continue;
      if(adjusted.has(a.op))throw Error('Choose one value for '+a.op+'.');
      const tabs=out.filter(f=>f.kind==='tab');
      if(tabs.length!==1)throw Error('Select one measured adjustment tab before changing '+a.op+'.');
      const tab=tabs[0],key=a.op==='travel'?'travelMm':'pitchMm';
      const prior=tab[key]??tab.travelMm;
      const names=a.op==='travel'?'(?:(?:tab|total) )?(?:travel|adjustment(?: range)?)':'(?:button |snap )?(?:pitch|spacing)';
      const value=change(input.request,names,prior,input.units)??a.mm;
      out=out.map(f=>f===tab?{...tab,[key]:value}:f);
      adjusted.add(a.op);
    }else throw Error(a.op+' needs its measured attachment interface. Define that cut and its matched seam in the panel program.');
  }
  for(const group of [['cotton-lining','silk-lining'],['zip-window','remove-window'],['cable-left','cable-right','remove-cable'],
    ['bottle-bay','remove-bay'],['wipes','remove-wipes'],['divider','remove-divider']]){
    if(operations.filter(a=>group.includes(a.op)).length>1)throw Error('Choose one operation for '+group.join(' or ')+'.');
  }
  const explicit=programPlan(out);
  if(!operations.length&&!input.program&&(!input.previous||tool.calls?.length))return out;
  const p={...emptyPlan(),...input.previous};
  if(explicit)for(const key of ['window','route','bays','lining'] as const)if(explicit[key])Object.assign(p,{[key]:explicit[key]});
  const manual=input.program&&stitchSchema.parse(input.program);
  if(manual?.collar||manual?.trousers)throw Error('A shaped collar or waist needs its own measured attachment edges.');
  const {units,request}=input;
  const detail=manual??(pockets.length?resolveInterface('panel',request,units,p,pockets):p);
  const carry=manual??(inserts.length?resolveInterface('cavity',request,units,p,inserts):p);
  // An organizer edit mentioning USB must not add a second battery route.
  if(extension&&!manual&&!inserts.some(a=>/^(cable|battery)/.test(a.op)))carry.route=null;
  if(pockets.some(a=>a.mm!==null)&&!detail.window)throw Error('Add a zipper window before specifying its dimensions.');
  if(inserts.some(a=>/^(plug|battery|bend)/.test(a.op)&&a.mm!==null)&&!carry.route)throw Error('Add a cable path before sizing its connector.');
  if(inserts.some(a=>/^(bottle|insulation|grip|wipe|divider)/.test(a.op)&&a.mm!==null)&&!carry.bays)throw Error('Add the matching insert before sizing its contents.');
  function update(kind:Feature['kind'],feature:Feature|undefined){
    const applies=(f:Feature)=>f.kind===kind&&!(f.kind==='lining'&&f.panel);
    const previous=out.filter(applies);
    if(previous.length>1)throw Error('Select the specific '+kind+' feature to adjust.');
    if(!feature)out=out.filter(f=>!applies(f));
    else if(!previous.length)out.push(feature);
    else out=out.map(f=>applies(f)?{...f,...feature} as Feature:f);
  }
  if(manual||pockets.some(a=>a.op.endsWith('-lining'))||!explicit?.lining){
    update('lining',detail.lining?{kind:'lining',fabric:detail.lining}:undefined);
  }
  if(manual||pockets.some(a=>!a.op.endsWith('-lining'))||!explicit?.window)update('window',detail.window?{kind:'window',...detail.window}:undefined);
  if(manual||inserts.some(a=>/cable|battery|plug|bend/.test(a.op))||!explicit?.route)update('route',carry.route?{kind:'route',...carry.route}:undefined);
  if(manual||inserts.some(a=>!/cable|battery|plug|bend/.test(a.op))||!explicit?.bays)update('organizer',carry.bays?{kind:'organizer',...carry.bays}:undefined);
  if((carry.route||carry.bays||detail.window)&&!out.some(f=>f.kind==='lining')){
    if(/unlined|no lining|without (?:a )?lining/i.test(request))throw Error('Keep the inner attachment layer or remove the inside feature.');
    out.push({kind:'lining',fabric:'cotton'});
    notes.push('Added cotton flat lining for the inside attachments.');
  }
  return out;
}

// The direct compiler, Worker and server read exactly the same operation
// graph. Only bounded program inputs enter the interpreter.
export function buildProgram(original:Concept,input:ProgramInput){
  const c=conceptSchema.parse(original);
  if(c.tool.method!=='program')throw Error('Choose a panel construction.');
  const notes:string[]=[];
  const features=editedFeatures(c.tool,c.operations??[],input,notes);
  if(features.length)c.tool.features=features;
  else delete c.tool.features;
  delete c.operations;
  const relative=input.previousPeaks&&pairDrop(input.request,input.units);
  const goal=relative&&input.previousPeaks?input.previousPeaks.left+relative:undefined;
  if(goal!==undefined&&input.proposalLocks){
    if(goal<20||goal>1800||input.proposalLocks.height!==undefined&&Math.abs(goal-input.proposalLocks.height)>.1)
      throw Error('Reconcile the requested change with the confirmed height.');
    movePair(c.tool,goal,notes);
    c.height=goal;
  }
  const {width,height,depth}=c,{units,source}=input;
  // Keep joining stock independent of how far each finished edge turns.
  // A direct edit wins over a tool guess. Preserve known stock on revisions.
  const text=normalizeFractions(input.request);
  const stated=namedLength(text,'(?:joining )?seam allowances?|sa|(?:at |on )?(?:each|both) (?:sides?|edges?) for (?:the )?(?:joining |joining the )?seams?',units);
  const prior=input.previousDesign?.drafting;
  const pinned=input.allowance??stated??(prior&&(!/\b(?:seam allowances?|joining seam|sa)\b/i.test(text)||c.tool.allowanceMm===undefined)?prior.allowanceMm:undefined);
  if(pinned!==undefined&&(c.tool.allowanceMm!==undefined||pinned!==8)){
    if(c.tool.allowanceMm!==undefined&&c.tool.allowanceMm!==pinned)notes.push('Used the confirmed '+pinned+' mm seam allowance.');
    c.tool.allowanceMm=pinned;
  }
  const allowance=resolveProgramAllowance(c.tool,pinned);
  let design=input.proposalLocks?
    sizeProposal({...c,tool:c.tool},input.proposalLocks,input.request,allowance,notes,!input.isRevision&&!input.previous):
    compileProgram(c.tool,{width,height,depth},allowance,c.material);
  const center=centerMeasure(input.request,units);
  const target=center?.mm??input.sectionHeightMm;
  if(target!==undefined){
    const scope=c.tool;
    design=resolveCenter(scope,design,target,
      ()=>compileProgram(scope,{width,height,depth},allowance,c.material),notes,!!input.proposalLocks);
  }
  if(goal!==undefined&&input.previousPeaks){
    const result=stripPeaks(design);
    if(!result||Math.abs(result.width-input.previousPeaks.width)>.2||Math.abs(result.left-goal)>.2||Math.abs(result.right-goal)>.2)
      throw Error('Adjust both low points by the requested amount without changing the total width.');
  }
  if(input.previousDesign&&input.proposalLocks)
    design=reconcileSpan(c,input.previousDesign,design,input.proposalLocks,allowance,notes);
  checkLapFit(design,input.request,input.units);
  const wraps=lapDimensions(design);
  const stitch=programPlan(design.features);
  const closures=new Set<string>();
  if(design.joins.some(j=>j.zipperMm)||design.features?.some(f=>f.kind==='zip'||f.kind==='window'))closures.add('Zipper');
  for(const f of design.features??[])if(f.kind==='tab'||f.kind==='placket'||f.kind==='wrapClosure')closures.add(f.fastener);
  const widths=clothWidths(normalizeFractions(input.request),units);
  if(new Set(widths.map(x=>x.mm)).size>1)
    throw Error('Choose one usable cutting width for the first layout. Set each fabric separately in Supplies.');
  const stockWidth=widths.at(-1)?.mm??input.stockWidth;
  const roll:Record<string,number|string>=stockWidth!==undefined?{fabricWidthMm:stockWidth,fabricWidthBasis:'specified'}:
    input.proposalLocks&&!/\b(?:selv[ae]dge|fabric width|cut from my|my (?:cloth|fabric|roll)|only have)\b/i.test(input.request)?
    {fabricWidthBasis:'estimate'}:{};
  if(target!==undefined)roll.sectionHeightMm=target;
  // The stated stretch is a requirement to check on a swatch. A fiber
  // name by itself cannot imply a percentage. Do not transfer the value
  // to a different fabric, a lining or a collection of unlike materials.
  const declared=[...input.request.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:mechanical |crosswise |crossgrain )?stretch\b/gi)];
  const percent=declared.length?Number(declared[0][1]):input.stretch?.material===c.material?input.stretch.percent:undefined;
  let fabricType:string=c.material;
  if(design.panels.length===1&&declared.length<=1&&percent&&percent>0&&percent<=250&&
     !/\b(?:less than|no stretch|non[- ]stretch|lengthwise stretch)\b/i.test(input.request)){
    roll.stretchPercent=percent;
    roll.stretchBase=c.material;
    fabricType=c.material+' with '+percent+'% stretch';
  }
  const spec:ConfirmedDraftSpec={
    constructionId:'components',componentDesign:design,objectName:c.title,category:design.fill?'Plush':'Custom',
    subSilhouette:'Custom sewn assembly',primaryColor:c.color,unitSystem:units,sourceType:source,baseSize:'Custom',
    scaleMm:{width:c.width,height:c.height,depth},seamAllowanceMm:allowance,fabricType,
    targetDimensionsSummary:wraps.length===1?'Fastened circumferences '+wraps[0].closedTopMm+' and '+wraps[0].closedBottomMm+' mm. Axial height '+wraps[0].axialMm+' mm. Check ease with a sample.':'Design dimensions '+[c.width,c.height,depth].join(' × ')+' mm. Check the stitch lines for actual panel sizes.',
    closures:[...closures],
    ...(stitch&&{stitch}),gradingStyle:'single-size',proficiencyLevel:novice.test(input.request)?1:input.level??4,
    options:{atelierKind:'program',...roll,...(input.shades??shadeOptions(input.request))},additionalNotes:'Check the scale and marked openings on a sample. Fabric thickness, ease and filling affect the final shape.',
  };
  return {spec,concept:c,notes};
}

export function programSpec(c:Concept,units:UnitSystem,source:SourceType,allowance?:number):ConfirmedDraftSpec{
  return buildProgram(c,{units,source,allowance,request:''}).spec;
}
