import { constructionRequest, onlyWorkOrder, workOrderSpec } from '../stitch/workOrder';
import {extraPocket,carrier,unsupportedCarrier,carriedSize,portHelp,mountedPort} from '../stitch/requirements';
import {resolvePlan,routeWanted,bayWanted,isActivity,novice,trouserSpec,isTailored,pants} from '../stitch/actions';
import {construct,conceptOf} from './construct';
import {numericRevision,styleShift} from './localVariation';
import bodies from '../../docs/qa/campaign-bodies.json';
import {buildCloudSpec} from '../ai/compile';
import {savedDesignSchema,type Proposal} from '../ai/protocol';
import {getCatalogDesign} from '../local/catalogInfo';
import {planGenerativeTurn,specWithIntent} from '../local/generativeIntake';
import {resolvePrimaryColorHex} from '../local/geometryTools';
import {buildIntakeSpec, matchConstruction} from '../local/intake';
import {dimensionsInText, lengthMm, namedLength, projectLength} from '../local/intakeDimensions';
import {getRecipeInfo} from '../local/recipeInfo';
import type {ConfirmedDraftSpec, UnitSystem} from '../types/pattern';
import {measuredWearable,wearableKind,officeTrousers,resolveTrousers} from './wearables';
import {localGarment} from './localGarment';
import {localSurface} from './localSurface';

const swatches:Record<string,string>={
  orange:'#ED8148', amber:'#E6A04A', sage:'#87A28A', ivory:'#F4E8D6', cinnamon:'#985434', rust:'#AC5439', terracotta:'#C2684D',
  apricot:'#F3A579', brown:'#77452F', blush:'#E0ACA7', moss:'#748053', butter:'#F1D58A', indigo:'#3D4C72',
};
const defaults:Record<string,string>={
  radial:'#ED8148',paired:'#86AC68',pillow:'#AC7082',bomber:'#985434','bridal-slip':'#F4E8D6',teagan:'#5D7A8B',
  tote:'#87A28A',backpack:'#406566',pouch:'#CC835D',skirt:'#B06956','measured-skirt':'#B06956',tailoring:'#334760',
};
const colorWords=new RegExp('\\b('+Object.keys(swatches).join('|')+
  '|navy blue|forest green|royal blue|hot pink|sky blue|black|white|gr[ae]y|plum|pink|purple|lavender|lilac|red|yellow|green|blue|navy|teal|turquoise|cream|beige|coral|burgundy|maroon|tan|gold|silver|olive|magenta|charcoal|mint|mauve|mustard)\\b','i');
const different=/\b(?:different|another|alternative|variation|something else|try again|rethink|new take|more creative|don't like|do not like|redo|start over|new version|new design)\b/i;
const unsupported='I need a different construction for that idea. Sketch the outline to draft a custom shape or switch to AI design for a more complex project.';

export function classify(text:string) {
  if (/\b(?:tent|harness|pannier|parachute|life jacket|climbing gear|costume)\b/i.test(text)) throw Error(unsupported);
  if (/\boctop(?:us|i)\b/i.test(text)) return 'radial';
  if (/\b(?:turtle|tortoise)\b/i.test(text)) return 'paired';
  if (/\baxolotl\b/i.test(text)) return 'axolotl';
  if (/\bfitted rounded cover\b/i.test(text)) return 'cover';
  const wearable=wearableKind(text);
  if(wearable)return wearable;
  if (/\bbomber\b/i.test(text)) return 'bomber';
  if (/\b(?:(?:wedding|bridal|slip|evening) (?:dress|gown)|bridal slip|wedding gown)\b/i.test(text)||
    /\b(?:dress|gown)\b/i.test(text)&&/\b(?:eiffel|rocky|mountain|alpine)\b/i.test(text)) return 'bridal-slip';
  if (/\b(?:pillow|cushion)s?\b/i.test(text)&&!/\b(?:cover|case|zipper|envelope|pocket|lining)\b/i.test(text)) return 'pillow';
  const found=matchConstruction(text);
  if((found==='skirt'||found==='sandy')&&(!/\bskirt\b/i.test(text)||/\b(?:vent|equipment|ottoman|faucet|awning|sidewall|drape|table|drip|draft skirt|furniture)\b/i.test(text)))throw Error(unsupported);
  if(!found&&/^(?:(?:make|draft|sew)(?: me)? )?(?:a )?(?:classic |plain )?shirt[.!?]?$/i.test(text)) return 'simon';
  // A generic stuffed shape or a blank panel is not a match for a novel object.
  if (found==='plush'||found==='panel'||found==='components'&&!/fitted (?:pencil )?skirt/i.test(text)) throw Error(unsupported);
  return found;
}

function filled(text:string, color:string, units:UnitSystem, prior:ConfirmedDraftSpec|undefined, variant:number) {
  const previous=prior?.cloudDesign,old=previous?.proposal;
  const shape=old?.shape.kind==='enclosure'?old.shape:undefined;
  const dims=dimensionsInText(text,units);
  const edge=Object.keys(dims).length||/\b(?:allowance|corner|thickness)\b/i.test(text)?null:projectLength(text);
  const side=edge?lengthMm(edge[1],edge[2],units):undefined;
  // A 16 × 18 pillow describes the face. The enclosure is drawn lying flat
  // so its height is the thickness of the boxing, not its second face axis.
  const w=dims.width??namedLength(text,'diameter',units)??side;
  const d=dims.height??namedLength(text,'diameter',units)??side;
  const h=dims.depth??namedLength(text,'thickness|thick',units);
  const locks={...previous?.locks,...(w!==undefined&&{width:w}),...(d!==undefined&&{depth:d}),...(h!==undefined&&{height:h})};
  const width=locks.width??old?.dimensions.width??400,depth=locks.depth??old?.dimensions.depth??400;
  const height=locks.height??old?.dimensions.height??Math.round(.225*Math.min(width,depth));
  const ellipse=/\b(?:round|circular|ellipse|oval)\b/i.test(text)?true:/\b(?:square|boxy|rectangle|rectangular)\b/i.test(text)?false:
    variant?shape?shape.silhouette!=='ellipse':variant%2===1:shape?.silhouette==='ellipse';
  const oldCorner=!variant&&shape?.silhouette==='rounded'&&!/\b(?:square|boxy|rectangle|rectangular)\b/i.test(text)?shape.corner:undefined;
  const corner=namedLength(text,'corner radius',units)??oldCorner??Math.min(225,Math.round(Math.min(width,depth)*
    (/\bsquare\b/i.test(text)?.025:variant?.23+.105*Math.sin(variant*2.4):.085)));
  const material=text.toLowerCase().match(/\b(?:linen|cotton|wool|canvas|minky|fleece|denim)\b/)?.[0] as Proposal['material']|undefined;
  return buildCloudSpec({version:1,proposal:{version:1,name:ellipse?'Oval boxed pillow':'Boxed pillow',
    material:material??old?.material??'linen',color,dimensions:{width,depth,height},
    shape:{kind:'enclosure',silhouette:ellipse?'ellipse':'rounded',corner:ellipse?0:corner,contour:[],base:'filled',
      reinforce:false,gap:Math.min(170,Math.max(60,Math.round(.31*Math.min(width,depth))))}},
    grounding:{observations:[],uncertainties:['The finished loft depends on how firmly the pillow is filled.']},locks},units,'prompt',prior);
}

// Keep the local and remote editors interoperable. The same validated inputs
// are retained on a saved project, with no provider or model attribution.
function editableFoundation(spec:ConfirmedDraftSpec,id:string,text:string,units:UnitSystem,color:string,prior?:ConfirmedDraftSpec) {
  const options=spec.options??{};
  const has=(feature:string)=>spec.features?.includes(feature)??false;
  let shape:Proposal['shape'];
  let material:Proposal['material']='cotton';
  const {width,height,depth}=spec.scaleMm;
  const isBag=id==='tote'||id==='backpack'||id==='pouch';
  const locks:Partial<Proposal['dimensions']>={};
  if(isBag) {
    const dimensions=dimensionsInText(text.replace(/\bhandle /gi,'strap '),units);
    Object.assign(locks,prior?.cloudDesign?.locks,dimensions);
    const removeZip=/\b(?:no|without|remove)(?: (?:the|a))? zip(?:per|ped)?\b/i.test(text);
    const requestZip=!removeZip&&/\bzip(?:per|ped|pered)?\b/i.test(text);
    const zip=requestZip||!removeZip&&(has('zipper')||spec.closures?.some(c=>/zip/i.test(c)));
    const drawstring=!requestZip&&(/\b(?:drawstring|cinch)\b/i.test(text)||spec.closures?.some(c=>/drawstring/i.test(c)));
    const closure=drawstring||!zip&&(id==='backpack'||id==='pouch'&&removeZip)?'drawstring':zip||id==='pouch'?'zipper':'open';
    spec.features=spec.features?.filter(f=>f!=='zipper'&&f!=='drawstring');
    spec.closures=closure==='open'?[]:[closure];
    const strap=Number(options.strapLengthMm??(id==='tote'?600:id==='pouch'?250:650));
    const strapWidth=Number(options.strapWidthMm??25);
    shape={kind:'bag',style:id,closure,lining:has('lining'),pocket:has('pocket'),wristLoop:id==='pouch'&&has('straps'),
      strapLengthMm:strap,strapWidthMm:strapWidth};
    const fabric=spec.fabricType.toLowerCase().match(/\b(?:linen|twill|denim|canvas|cotton)\b/)?.[0];
    if(!fabric)throw Error('Choose a stable woven canvas, denim, cotton, linen or twill for this bag.');
    material=fabric as Proposal['material'];
  } else if(id==='teagan'||id==='simon'||id==='hugo'||id==='paco'||id==='sven'||id==='sandy') {
    const settings=getCatalogDesign(id)!.options;
    const number=(key:string)=>Number(options[key]??settings.find(o=>o.key===key)?.value);
    const ease=number(id==='paco'?'seatEase':'chestEase');
    shape={kind:'catalog',selection:{foundation:id,referenceBlock:spec.baseSize==='Reference B'?'B':'A',
      ...(Number.isFinite(ease)&&{easePercent:ease}),lengthBonusPercent:number('lengthBonus')}};
    if(id==='simon'||id==='sandy') material=spec.fabricType.toLowerCase().match(/\b(?:linen|twill|wool|denim|taffeta|satin|cotton)\b/)?.[0] as Proposal['material']??'cotton';
  } else return spec;
  const saved=savedDesignSchema.safeParse({version:1,proposal:{version:1,shape,name:spec.objectName,material,color,
    dimensions:{width,height,depth:depth??width/2}},locks,grounding:{observations:[],uncertainties:[]}});
  // The older manual blocks allow sizes or details the design tool doesn't
  // expose. Keep them usable without advertising a lossless shared edit.
  if(saved.success&&!has('applique')&&!(isBag&&depth===undefined)) {
    const shared=buildCloudSpec(saved.data,units,'prompt',prior);
    spec.cloudDesign=shared.cloudDesign;
    if(isBag) {
      spec.options={...shared.options,...options};
      spec.features=shared.features;
    }
  } else delete spec.cloudDesign;
  return spec;
}

function foundation(id:string,text:string,units:UnitSystem,prior:ConfirmedDraftSpec|undefined,variant:number,color:string) {
  if(id==='axolotl'||id==='cover') {
    const seed=buildIntakeSpec('components',text,units,prior?.proficiencyLevel??4,prior);
    if(variant&&prior?.intent?.kind==='plush-shell') {
      const intent=prior.intent;
      return specWithIntent(seed,{...intent,armReach:Math.round((1+.18*styleShift(variant))*.55*intent.height)});
    }
    const edit=variant&&prior?.intent?.kind==='padded-cover'?prior.intent.padded?'remove padded top':'add padded top':text;
    const result=planGenerativeTurn(id,edit,seed,prior,'prompt',{count:0,readable:false,compatible:false});
    if(!result.spec) throw Error(result.reply);
    return result.spec;
  }
  const spec=buildIntakeSpec(id,text.replace(/\bhandle (length|width)\b/gi,'strap $1'),units,prior?.proficiencyLevel??4,prior);
  const recipe=getRecipeInfo(id), catalog=getCatalogDesign(id);
  const fields=catalog?.measurements??recipe?.measurements??[];
  if (fields.length) {
    const chest=namedLength(text,'bust|chest',units);
    const block=prior?.baseSize?.includes('B')||(!prior&&((chest??0)>=1000||/\b(?:block B|large|XL)\b/i.test(text)))?'B':'A';
    const reference:Record<string,number>=bodies[block];
    spec.measurements={...Object.fromEntries(fields.filter(k=>Number.isFinite(reference[k])).map(k=>[k,reference[k]])),...spec.measurements};
    if (chest!==undefined&&fields.includes('chest')) spec.measurements.chest=chest;
    spec.baseSize='Reference '+block;
    spec.targetDimensionsSummary='Sample '+block+' with any supplied measurements. Check fit before cutting.';
    spec.additionalNotes='Unspecified body measurements use reference block '+block+'. Make a toile and check fit on the wearer first.';
  }
  if (catalog&&!prior&&namedLength(text,'sa|seam allowances?',units)===undefined) spec.seamAllowanceMm=catalog.defaultSa;
  const options={...spec.options};
  const direction=styleShift(variant);
  const roomy=/\b(?:looser|relaxed|roomy|roomier|oversized|baggier)\b/i.test(text);
  const fitted=/\b(?:fitted|slim|closer|tighter|more fitted)\b/i.test(text);
  const longer=/\b(?:longer|lengthen|extend|long)\b/i.test(text);
  const shorter=/\b(?:shorter|shorten|crop|cropped|short)\b/i.test(text);
  for (const field of catalog?.options??[]) {
    const ease=field.key==='chestEase'||field.key==='seatEase';
    if (!ease&&field.key!=='lengthBonus'||typeof field.value!=='number'||field.min===undefined||field.max===undefined) continue;
    const delta=ease?(roomy?1:fitted?-1:direction):(longer?1:shorter?-1:direction);
    if (!delta||text.toLowerCase().includes(field.label.toLowerCase())) continue;
    const center=direction?field.value:Number(options[field.key]??field.value);
    options[field.key]=Math.min(field.max,Math.max(field.min,Math.round(center+.32*delta*(field.max-field.min))));
  }
  if(id==='skirt'&&spec.measurements) {
    const dims=dimensionsInText(text,units);
    if(!dims.height&&(longer||shorter)) spec.scaleMm.height=Math.round(spec.scaleMm.height*(longer?1.15:.84));
    if(!dims.width&&(variant||/\b(?:wider|fuller)\b/i.test(text))) {
      const panel=Math.max(spec.measurements.waist*1.55,spec.measurements.hip+70)/2;
      spec.scaleMm.width=Math.round(panel*(1.35+.16*(direction||1)));
    }
  }
  if(id==='tote'||id==='backpack'||id==='pouch') {
    const strap=recipe?.options.find(x=>x.key==='strapLengthMm');
    const specified=namedLength(text,'(?:strap|handle) length',units);
    const handles=/\b(?:straps?|handles?|wrist loop)\b/i.test(text);
    if(strap&&(variant||handles)) {
      const size=direction?strap.value:Number(options.strapLengthMm??strap.value);
      const change=handles&&longer?.25:handles&&shorter?-.25:direction*.34;
      options.strapLengthMm=specified??Math.min(strap.max,Math.max(strap.min,Math.round(size*(1+change))));
      if(direction&&!namedLength(text,'(?:strap|handle) width',units)) options.strapWidthMm=Math.round(25+10*direction);
    }
    if(id==='pouch'&&variant&&!spec.features?.includes('straps')) spec.features=[...spec.features??[],'straps'];
    if(/\b(?:wrist loop|wristlet)\b/i.test(text)&&id==='pouch') spec.features=[...new Set([...spec.features??[],'straps'])];
  }
  spec.options=options;
  return editableFoundation(spec,id,text,units,color,prior);
}

/** On-device parameter editing. No model call, remote retrieval or photo upload.
 * Unknown constructions are refused so that a previous project is never passed
 * off as a newly invented object. */
export function localDesign(text:string, prior?:ConfirmedDraftSpec, units:UnitSystem='in', variant=0):ConfirmedDraftSpec {
  text=numericRevision(text);
  if(prior && !variant && onlyWorkOrder(text))return workOrderSpec(prior,text,prior);
  return workOrderSpec(localDraft(constructionRequest(text),prior,units,variant),text,prior);
}

function localDraft(text:string, prior:ConfirmedDraftSpec|undefined, units:UnitSystem, variant:number):ConfirmedDraftSpec {
  const request=text.trim().replaceAll('’',"'");
  if (!request&&!prior) throw Error('Describe a project, such as a lined tote or a T-shirt.');
  const isBag=routeWanted.test(request)||bayWanted.test(request);
  const carry=carrier(request);
  const previousBag=prior?.cloudDesign?.proposal.shape.kind==='bag'?prior.constructionId:undefined;
  const active=previousBag&&(prior?.stitch?.route||prior?.stitch?.bays);
  const revision=!!active&&!/\b(?:switch to|new project|instead make|make me a|now make)\b/i.test(request)&&
    /^(?:add|remove|move|use|change|replac|shift|increase|decrease|shorten|make (?:it|the|this)|split|raise|lower|give it|widen|thicker)\b/i.test(request);
  if(mountedPort(request))throw Error(portHelp);
  if(isBag&&(!carry&&!previousBag||!carry&&unsupportedCarrier.test(request)))throw Error('Choose the carrier for this insert. I can measure a tote, backpack or boxed pouch. I won’t change another object into a bag.');
  const found=revision?previousBag:isBag?carry??previousBag:classify(request);
  const editingSuit=prior?.constructionId==='tailoring'&&(!found||found==='paco'||found==='jaeger'||found==='bomber'&&/\b(?:no|not|instead of|without) (?:a )?bomber/i.test(request))&&
    !/\b(?:new project|start over|instead make|switch to)\b/i.test(request);
  const selected=editingSuit?'tailoring':found;
  if(selected!=='tailoring'&&(isTailored(request)||officeTrousers(request)||prior?.stitch?.trousers&&(!selected||pants.test(request)))){
    const base=prior?.stitch?.trousers?prior:undefined;
    return trouserSpec(resolveTrousers(request,units,base?.stitch),units,request,base);
  }
  if(isBag||prior?.stitch&&(prior.stitch.bays||prior.stitch.route)&&(!selected||selected===prior.constructionId)){
    const base=prior?.cloudDesign?.proposal.shape.kind==='bag'&&(!selected||selected===prior.constructionId)?prior:undefined;
    const current=conceptOf(base);
    const bay=bayWanted.test(request);
    const route=routeWanted.test(request);
    const style=selected==='pouch'?'pouch' as const:selected==='tote'?'tote' as const:'backpack' as const;
    if(revision&&carry&&carry!==previousBag)throw Error('That change needs a second bag. Keep this design and start a separate '+carry+' project.');
    const concept=current??{title:bay?'Insulated organizer':'Cable-ready pack',material:'canvas' as const,color:'#406566',
       width:bay?420:340,depth:bay?185:160,height:route?430:330,
       tool:{method:'carry' as const,style,lining:true,closure:'zipper' as const,pocket:false,strapLength:selected==='tote'?570:860,strapWidth:32}};
    if(concept.tool.method==='carry'){
      if(extraPocket(request))concept.tool.pocket=true;
      if(/\b(?:without|remove|no|omit) (?:the )?(?:front |patch )pocket/i.test(request))concept.tool.pocket=false;
    }
    const dimensions=dimensionsInText(carriedSize(request),units);
    const locks={...base?.cloudDesign?.locks,...dimensions};
    if(base&&different.test(request)&&!locks.width)concept.width=Math.round(concept.width*1.16);
    const {spec}=construct(concept,{request,units,source:'prompt',locks,prior:base});
    if(spec.stitch?.bays?.bottle===false&&!spec.stitch.route&&spec.objectName==='Insulated organizer')spec.objectName='Lined organizer';
    spec.options={...spec.options,atelierKind:spec.constructionId??'backpack'};
    return spec;
  }
  const old=prior?.cloudDesign?.proposal.shape;
  const previous=prior?.options?.atelierKind??(old?.kind==='garment'?old.style:prior?.constructionId);
  if(!selected&&prior&&/\b(?:instead make|now make|switch to|start a|new project|make me a|make an?)\b/i.test(request)&&!different.test(request)) throw Error(unsupported);
  const kind=selected??previous;
  if (typeof kind!=='string'||kind==='components'||kind==='plush') throw Error(unsupported);
  if (previous!==kind) prior=undefined;
  const index=Number(prior?.options?.atelierVariant)||0;
  const variation=Number.isSafeInteger(variant)&&variant>0?variant:prior&&different.test(request)?index+1:0;
  const swatch=colorWords.exec(request)?.[0].toLowerCase();
  const color=request.match(/#[a-f0-9]{6}\b/i)?.[0]??(swatch?swatches[swatch]??resolvePrimaryColorHex(swatch):
    prior?.primaryColor?resolvePrimaryColorHex(prior.primaryColor):defaults[kind]??'#A37883');
  const spec=kind==='measured-skirt'||kind==='tailoring'?measuredWearable(kind,request,color,units,prior,variation):
    kind==='paired'||kind==='radial'?localSurface(kind,request,color,units,prior,variation):
    kind==='bomber'||kind==='bridal-slip'?localGarment(kind,request,color,units,prior,variation):
    kind==='pillow'?filled(request,color,units,prior,variation):
    foundation(kind,request,units,prior,variation,color);
  if(kind==='bomber'){
    const plan=resolvePlan('jacket',request,units,prior?.stitch);
    if(isActivity(plan))spec.stitch=plan;else delete spec.stitch;
  }
  return {...spec,primaryColor:kind==='tailoring'?spec.primaryColor:color,proficiencyLevel:novice.test(request)?1:prior?.proficiencyLevel??spec.proficiencyLevel??4,
    options:{...spec.options,atelierKind:kind,atelierVariant:variation||index}};
}
