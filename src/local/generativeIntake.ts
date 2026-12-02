import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../types/pattern';
import { composeDesign, designIntentSchema, type DesignIntent, type PlushIntent } from './developable/compose';
import { dimensionsInText, formatLength, lengthMm, namedLength, projectLength } from './intakeDimensions';

export const plushSubject = (text: string) =>
  /\b(?:octopus|octopi)\b/i.test(text) ? 'octopus' : /\baxolotl\b/i.test(text) ? 'axolotl' : undefined;

const referenceWords = /\b(?:like (?:this|that|the (?:photo|reference))|photo|reference)\b/i;
const paddedTop = /\b(?:padded|quilted) (?:top|face|panel)|(?:pad|quilt) (?:the |its )?top\b/i;
const roundedCover = /\bfitted rounded cover\b/i;
const changes = /\b(?:different|another|redo|revise|make it|change|longer|shorter|thicker|thinner|curled|curlier|narrower|wider|less round|rounder|elongated)\b/i;

export function generativeKind(text: string, prior: ConfirmedDraftSpec | null | undefined, hasPhoto: boolean, matched?: string) {
  if (/\b(?:costume|animatronic|electronic|robotic|motorized|articulated|wearable)\b/i.test(text)) return;
  const subject = plushSubject(text);
  if (subject) return subject;
  if (matched && matched !== 'components' && matched !== 'plush') return;
  const priorPlush = prior?.intent?.kind === 'plush-shell' ? prior.intent : undefined;
  if ((priorPlush || prior?.constructionId === 'octopus') && (!matched || matched === 'plush' ||
        (matched==='components' && changes.test(text) && !roundedCover.test(text))) &&
      (hasPhoto || changes.test(text) || /\d|\b(?:arms?|tentacles?|head|body|contrast)\b/i.test(text)))
    return priorPlush?.subject ?? 'octopus';
  if (roundedCover.test(text) ||
      (prior?.intent?.kind === 'padded-cover' && (!matched || roundedCover.test(text))) ||
      (paddedTop.test(text) && prior?.objectName === 'Fitted rounded cover')) return 'cover';
}

function defaultPlush(subject: PlushIntent['subject'], height: number, heightConfirmed: boolean): PlushIntent {
  const ocean = subject === 'octopus';
  return {
    version:1, kind:'plush-shell', subject, height, heightConfirmed,
    bodyWidth:Math.round(height * (ocean ? 1.15 : 1.12) * 1000) / 1000, bodyDepth:Math.round(height * (ocean ? 1.10 : 2.45) * 1000) / 1000,
    armReach:height * (ocean ? .76 : .55), curl:ocean ? 60 : 38, arms:ocean ? 8 : 4,
    head:'rounded', contrast:true, proportion:'balanced',
  };
}

const counts: Record<string,number> = {four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};

export function formatDesignSummary(intent:DesignIntent,unit:UnitSystem) {
  const length=(n:number)=>formatLength(n,unit);
  return intent.kind==='plush-shell'
    ? length(intent.height)+' finished height · '+length(intent.bodyWidth)+' body width'
    : length(intent.width)+' × '+length(intent.length)+' face · '+length(intent.depth)+' drop';
}

export function specWithIntent(spec: ConfirmedDraftSpec, unvalidated: DesignIntent): ConfirmedDraftSpec {
  const parsed=designIntentSchema.safeParse(unvalidated);
  if (!parsed.success) {
    const key=String(parsed.error.issues[0].path[0] || 'dimensions');
    if(key==='height') throw Error('Enter a finished plush height from 200 to 650 mm (about 8 to 25½ inches).');
    throw Error('Check ' + key.replace(/([A-Z])/g,' $1').toLowerCase() + '. It falls outside the supported range for this construction.');
  }
  const intent=parsed.data;
  const scaleMm=intent.kind==='plush-shell'
    ? {height:intent.height,width:intent.bodyWidth,depth:intent.bodyDepth}
    : {height:intent.length,width:intent.width,depth:intent.depth};
  return {...spec,constructionId:'components',intent,componentDesign:composeDesign(intent),scaleMm,targetDimensionsSummary:formatDesignSummary(intent,spec.unitSystem)};
}

export function planGenerativeTurn(
  kind: NonNullable<ReturnType<typeof generativeKind>>, text: string, spec: ConfirmedDraftSpec,
  prior: ConfirmedDraftSpec | null | undefined, source: SourceType, photo: { count: number; color?: string; readable: boolean; compatible: boolean },
): { spec?:ConfirmedDraftSpec; reply:string; choices?:string[] } {
  const units=spec.unitSystem;
  const dims=dimensionsInText(text,units);
  if (kind==='cover') {
    const existing=prior?.intent?.kind==='padded-cover' ? prior.intent : undefined;
    const oldFace=prior?.objectName==='Fitted rounded cover' ? prior.componentDesign?.panels[0]?.form : undefined;
    const oldWall=oldFace ? prior?.componentDesign?.panels[1]?.form : undefined;
    const intent:DesignIntent={
      version:1,kind:'padded-cover',width:dims.width ?? existing?.width ?? (oldFace?.kind==='panel'?oldFace.width:240),
      length:dims.height ?? existing?.length ?? (oldFace?.kind==='panel'?oldFace.height:180),
      depth:dims.depth ?? existing?.depth ?? (oldWall?.kind==='band'?oldWall.depth:70),
      padded:/\b(?:without|remove|no)\b[^.?!]{0,20}\b(?:padding|pad|padded top)/i.test(text) ? false : paddedTop.test(text) || existing?.padded || false,
    };
    const modified=specWithIntent({...spec,objectName:existing&&prior ? prior.objectName : 'Fitted rounded cover',
      subSilhouette:'Rounded face and a measured sidewall',category:'Home',sourceType:source},intent);
    return {spec:modified,reply:intent.padded ? 'The cover has a separate top-padding piece. Baste it to the matching face before attaching the sidewall.' :
      'The cover uses a rounded face and matching sidewall. Its top is a single fabric layer.'};
  }

  const existing=prior?.intent?.kind==='plush-shell'&&prior.intent.subject===kind ? prior.intent : undefined;
  const legacy=kind==='octopus'&&prior?.constructionId==='octopus' ? prior : undefined;
  const bare=plushSubject(text) && !dims.width&&!dims.depth ? projectLength(text.split(/[,;]|\bwith\b/i)[0]) : null;
  const height=namedLength(text,'(?:finished )?(?:height|tall|high)',units) ?? dims.height ?? (bare ? lengthMm(bare[1],bare[2],units):undefined);
  const previous=existing ?? defaultPlush(kind,height ?? legacy?.scaleMm.height ?? (kind==='octopus'?304.8:220),!!(height ?? legacy?.scaleMm.height));
  const intent={...previous};
  const notes:string[]=[];
  if (height!==undefined) {
    if(height!==intent.height) notes.push('finished height '+formatLength(height,units));
    intent.height=height;
    intent.heightConfirmed=true;
  }
  const bodyWidth=namedLength(text,'(?:head|body) width|(?:head|body) diameter',units) ?? dims.width;
  const bodyDepth=namedLength(text,'(?:head|body) depth',units) ?? dims.depth;
  if(bodyWidth!==undefined) {intent.bodyWidth=bodyWidth;notes.push('body width '+formatLength(bodyWidth,units));}
  if(bodyDepth!==undefined) {intent.bodyDepth=bodyDepth;notes.push('body depth '+formatLength(bodyDepth,units));}
  const count=/\b(\d+|four|five|six|seven|eight|nine|ten)\s+(?:arms?|tentacles?)\b/i.exec(text)?.[1];
  if(count&&kind==='octopus') {
    intent.arms=counts[count.toLowerCase()]??Number(count);
    if (intent.arms!==previous.arms) notes.push(intent.arms+' arm openings');
  }
  const reach=namedLength(text,'(?:arm|limb|leg|tentacle) (?:centerline )?length',units);
  if(reach!==undefined) {intent.armReach=reach;notes.push('limb length '+formatLength(reach,units));}
  if(reach===undefined&&/\b(?:longer|shorter)\s+(?:curled\s+)?(?:arms?|limbs?|legs?|tentacles?)\b|\b(?:arms?|limbs?|legs?|tentacles?)\s+(?:longer|shorter)\b/i.test(text)){
    intent.armReach *= /\bshorter\b/i.test(text) ? .83 : 1.21;
    notes.push(intent.armReach < previous.armReach ? 'shorter limbs' : 'longer limbs');
  }
  if (/\b(?:thicker|thinner)\s+(?:arms?|limbs?|tentacles?)\b|\b(?:arms?|limbs?|tentacles?)\s+(?:thicker|thinner)\b/i.test(text)) {
    const fullness = intent.armFullness ?? 1;
    intent.armFullness = Math.max(.6, Math.min(1.6, fullness * (/\bthinner\b/i.test(text) ? .8 : 1.2)));
    if (intent.armFullness !== fullness) notes.push(intent.armFullness > fullness ? 'fuller arm openings' : 'narrower arm openings');
  }
  if(/\b(?:curled|curlier|curl|curving)\b/i.test(text)){
    intent.curl = Math.min(160, Math.max(88,intent.curl+32));
    if(intent.curl!==previous.curl)notes.push('more curl at the tips');
  }
  if(/\b(?:straight|straighter) (?:arms?|limbs?)\b/i.test(text)) {intent.curl=12; notes.push('straighter limbs');}
  if(/\b(?:less round|elongated|narrower|oval)\s+(?:body|head)\b|\b(?:head|body)\s+(?:less round|more oval|narrower)\b/i.test(text)){
    intent.head='elongated';
    if(bodyWidth===undefined) intent.bodyWidth *= .93;
    notes.push('a narrower, more elongated head');
  } else if(/\b(?:rounder|round)\s+(?:body|head)\b/i.test(text)) {
    intent.head='rounded';notes.push('a rounder head');
  }
  if(/\b(?:without|no|remove)\s+(?:a )?(?:contrasting|contrast)\b/i.test(text)) {
    intent.contrast=false;notes.push('one fabric on both sides');
  } else if (/\b(?:contrast|contrasting|two[- ]tone)\b/i.test(text)) {
    intent.contrast=true;notes.push('a contrasting underside');
  }

  const reference=photo.count>0 && photo.readable && (referenceWords.test(text)||!!existing||!!legacy);
  const useOctopusCues=reference && kind==='octopus' && photo.compatible;
  if (reference && !useOctopusCues && !notes.length) {
    return {
      reply:'I kept the active design and its measurements. The outline is ambiguous. Crop to the subject or tell me which feature to use.',
      choices:['Longer curled arms','Rounder head']};
  }
  if (useOctopusCues) {
    if (!/\b(?:less round|elongated|oval)\b/i.test(text)) intent.head='rounded';
    if (!/\b(?:without|no|remove)\s+(?:a )?(?:contrasting|contrast)\b/i.test(text)) intent.contrast=true;
    if (!/\b(?:straight|straighter)\b/i.test(text)) intent.curl=Math.max(100,intent.curl);
    notes.push('the reference’s rounded silhouette and separate underside as design cues');
  }
  if (!notes.length && (existing||legacy) && /\b(?:more (?:realistic|like)|actual octopus|different|another|redo|realistic)\b/i.test(text)) {
    if(intent.proportion==='natural'){
      intent.proportion='spread';intent.armReach*=1.16;intent.curl=Math.max(18,intent.curl-24);
      notes.push('a wider reach and looser arm curves');
    } else {
      intent.proportion='natural';intent.head='oval';intent.armReach*=1.16;intent.curl=Math.min(145,intent.curl+38);
      notes.push('an oval head and more varied, curled limbs');
    }
  }
  if((existing||legacy) && !notes.length && changes.test(text) && !reference) return {
    reply:'Which part should change? Try “longer curled arms”, “less round head”, or give the finished height you want.',
    choices:['Longer curled arms','Less round head'],
  };
  const title=kind==='octopus' ? 'Octopus plush' : 'Axolotl plush';
  const referenceColor=useOctopusCues && (!prior || /^natural$/i.test(prior.primaryColor)) && /^(?:tan|beige|cream|orange|gold)$/i.test(photo.color ?? '') ? photo.color : undefined;
  const next=specWithIntent({...spec, objectName:existing && prior ? prior.objectName : title, category:'Soft toy',
    subSilhouette:kind==='octopus' ? 'Shaped head and individually attached tapered arms' : 'Low body, four tapered legs, and curved tail',
    primaryColor:referenceColor ?? spec.primaryColor, fabricType:spec.fabricType==='Cotton twill' ? 'Fleece' : spec.fabricType,
    sourceType:source},intent);
  if (existing && notes.length && JSON.stringify(next.componentDesign) === JSON.stringify(prior?.componentDesign)) {
    return { reply: 'That request did not change the cutting pieces. Try adjusting the body width, arm length or number of arms.', choices: ['Wider body', 'Thinner arms'] };
  }
  const confirmation=intent.heightConfirmed ? ' Finished height '+formatLength(intent.height,units)+'.' : ' Enter the finished height before drafting.';
  return {spec:next,reply:notes.length ?
    (useOctopusCues ? 'I kept the octopus project. The draft uses ' : 'The draft now uses ') + notes.join(', ')+'.'+confirmation :
    title+' with '+(kind==='octopus' ? intent.arms+' individually sewn arms' : 'four legs and a separate tail')+' and a matched underside.'+confirmation};
}
