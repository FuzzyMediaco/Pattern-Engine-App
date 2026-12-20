import {centerMeasure} from '../engineering/sectionMeasure';
import { designProviderSchema, type DesignProvider, planReplySchema, guideReplySchema, reviewReplySchema, type Axis, type Context, type DesignRequest, type SavedDesign, type VisionImage } from './protocol';
import type { ConfirmedDraftSpec, IntakeMessage, UnitSystem } from '../types/pattern';
import { clothWidths, lengthNumber, lengthQuantity, normalizeFractions } from '../local/intakeDimensions';

export const canUseCloud = () => /^https?:$/.test(window.location.protocol);

export const providerNames: Record<DesignProvider, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', cloudflare: 'Cloudflare',
};

export interface CloudStatus {
  providers: DesignProvider[];
  pausedProviders: Exclude<DesignProvider,'cloudflare'>[];
  trialAvailable: boolean;
  transcriptionAvailable?:boolean;
  legacyCloudflare?: boolean;
}
export const unavailableCloudStatus: CloudStatus = {providers: [], pausedProviders: [], trialAvailable: false};

export async function cloudStatus(signal: AbortSignal, trialPass?: string): Promise<CloudStatus> {
  if (!canUseCloud()) return unavailableCloudStatus;
  const response = await fetch('/api/design/status', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    headers: trialPass ? {Authorization: 'Bearer ' + trialPass} : {},
  });
  if (!response.ok) throw Error('The studio could not check online design access.');
  const data = await response.json();
  // Workers predating provider selection advertised a single Cloudflare service.
  const providers = data.providers === undefined ? (data.enabled === true ? ['cloudflare' as const] : []) :
    designProviderSchema.array().parse(data.providers);
  const pausedProviders = designProviderSchema.exclude(['cloudflare']).array().parse(data.pausedProviders ?? []);
  return {providers, pausedProviders, transcriptionAvailable:data.transcriptionAvailable===true, trialAvailable: data.trialAvailable === true, legacyCloudflare: data.providers === undefined && data.enabled === true};
}

export interface DesignConnection {
  trialPass?: string;
  legacyCloudflare?: boolean;
}

async function send(data: Exclude<DesignRequest,{stage:'methods'}>, signal: AbortSignal, connection: DesignConnection) {
  if (!canUseCloud()) throw Error('Online design needs the hosted studio.');
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (data.provider && data.provider !== 'cloudflare' && connection.trialPass) headers.Authorization = 'Bearer ' + connection.trialPass;
  let body = data;
  if (data.provider === 'cloudflare' && connection.legacyCloudflare) {
    const prior = data.context.prior;
    body = {...data, provider: undefined, context: {...data.context,
      prior: prior ? {...prior, provider: undefined, model: undefined} : undefined,
    }};
  }
  const response = await fetch('/api/design', {
    method: 'POST', headers, cache: 'no-store', redirect: 'error',
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw Error(typeof result?.error === 'string' ? result.error : 'The selected design service is unavailable.');
  return result;
}

export async function transcribeVoiceClip(clip:ArrayBuffer,signal:AbortSignal,connection:DesignConnection) {
  if(!canUseCloud())throw Error('OpenAI transcription needs the hosted studio.');
  // Account sessions are checked by the Worker. Only legacy trials carry a bearer token.
  const headers:Record<string,string>={'Content-Type':'audio/wav','X-Pattern-Engine-Audio-Consent':'openai'};
  if(connection.trialPass) headers.Authorization='Bearer '+connection.trialPass;
  const response=await fetch('/api/design/transcribe',{method:'POST',redirect:'error',cache:'no-store',credentials:'same-origin',
    headers,
    body:clip,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
  const data=await response.json().catch(()=>null);
  if(!response.ok||typeof data?.text!=='string'||data.provider!=='openai'||data.model!=='gpt-transcribe')
    throw Error(typeof data?.error==='string'?data.error:'OpenAI did not return a usable transcript.');
  return data.text as string;
}

export async function sendPlan(data: Extract<DesignRequest, {stage: 'plan'}>, signal: AbortSignal, connection: DesignConnection = {}) {
  return planReplySchema.parse(await send(data, signal, connection));
}

export async function askSewingStep(data:Extract<DesignRequest,{stage:'guide'}>,signal:AbortSignal,connection:DesignConnection) {
  return guideReplySchema.parse(await send(data,signal,connection));
}

export async function sendReview(data: Extract<DesignRequest, {stage: 'review'}>, signal: AbortSignal, connection: DesignConnection = {}) {
  return reviewReplySchema.parse(await send(data, signal, connection));
}

// A rectangle, band or panel can itself be the project. Restrict the
// component reading to words which locate one cut within a larger assembly.
// Keep short material or shape modifiers ("upper quilted cotton panel").
const locationWord='(?:upper|lower|top|bottom|left|right|side|front|back|rear|middle|cent(?:er|re)|central|inner|outer|inside|outside|end|first|second|third|last|each|both|attached|detachable)';
const cutNoun='(?:panel|piece|section|segment|band|strip|insert|layer|patch|rectangle|triangle|trapezoid|wedge|block|tab)';
const locatedCut=locationWord+'[ -]+(?:[a-z]{2,20}[ -]+){0,2}'+cutNoun;
const beforeCut=new RegExp('\\b'+locationWord+'[ -]+$','i');
const afterCut=new RegExp('^[ -]+'+cutNoun+'s?\\b','i');

// In "a cover with two side panels measures ..." the subject is still
// the cover. Without a main verb, or with "panels that measure ...",
// the measurement stays on the panels. Keep the enclosing noun in scope.
const descriptiveCut=new RegExp('\\s+(?:with|including|featuring)\\s+(?:[a-z0-9]{1,20}[ -]+){0,3}'+
  locatedCut+'s?,?(?=\\s+(?:is|measures|should be|must be|will be)\\s)','gi');

// In "attach a new ... . The ... should be 10 mm high", the repeated
// subject identifies the addition, even for a hand-coined name. Limit the
// reference to this turn. Stop at a preposition instead of treating the
// object of "to the ..." as another added part.
function namesRecentAddition(text:string,start:number,before:string){
  const clause=before.slice(-180).toLowerCase();
  const subject=Array.from(clause.matchAll(/\b(?:the|this|that|each|both)\s+([\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*){0,6})/gu)).at(-1);
  if(!subject)return false;
  const head=(words:string)=>words.split(/\s+(?:is|are|should|must|will|at|for|to|on|that|with|along|of|over|through|in|into|inside|across|under|from|and|or|but|using|measures?|needs?|has|have|can|so|be|by)\b/u)[0].trim().split(/\s+/).at(-1);
  const noun=head(subject[1]);
  if(!noun||/^(?:whole|overall|total|project|object|assembly|height|length|width|depth)$/.test(noun))return false;
  const end=start-clause.length+subject.index;
  const earlier=text.slice(Math.max(0,end-560),end).toLowerCase();
  return Array.from(earlier.matchAll(/\b(?:add|attach|insert|mount|sew on)\s+(?:(?:a|an|some|another|two|the)\s+)?([\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*){0,7})/gu))
    .some(m=>head(m[1])===noun);
}

// Measurements for an attached part belong to its own construction. Clauses
// retain that subject across a list ("pocket, 160 mm wide and 110 mm deep").
function belongsToObject(text:string, start:number, end:number, jacket:boolean) {
  const before=text.slice(0,start).split(/[!?;\n]|\.(?=\s|$)/).at(-1) ?? '';
  const after=text.slice(end).split(/[,.!?;\n]/)[0];
  if (/^\s*(?:overall|in total|for the whole (?:object|project))\b/i.test(after)) return true;
  if (/\b(?:overall|entire|whole|total)\s+(?:(?:finished\s+)?[\p{L}-]+\s+){0,3}$/iu.test(before)) return true;
  if(namesRecentAddition(text,start,before))return false;
  // Additions and material instructions can name a previously unknown part.
  // Its measurement belongs to the part even if its noun is outside the catalog.
  if (/(?:^|[,–—])\s*(?:with|featuring|including|add|attach|insert|sew on|use)\s+(?:[\p{L}\d'-]+\s+){1,12}$/iu.test(before))
    return false;
  // A hardware part may be smaller than the smallest complete pattern.
  // Keep its dimensions in the brief even for a newly invented part name.
  const owned=before.match(/\bits\s+([\p{L}\d'’ -]{1,76}?)\s+(?:(?:is|measures?|should be|will be)\s+)?$/iu);
  if(owned&&!/^(?:(?:outside|finished|final|body|external|total|overall|full|maximum|assembled|whole|entire|approximate)\s*)+$/i.test(owned[1]))return false;
  const connector='(?:(?:USB[- ]?[AC]|charging|power|barrel|cable|magnetic|male|female)\\s+){0,3}(?:plug|connector|socket|buckle|grommet|snap|button|rivet|eyelet)s?';
  if(new RegExp('\\b'+connector+'\\s*(?:(?:is|measures?|should be|will be)\\s+)?$','i').test(before)||
      new RegExp('^\\s*'+connector+'\\b','i').test(after))return false;
  // In "the lower 20 mm high band" the measurement splits the noun phrase.
  if(beforeCut.test(before)&&afterCut.test(after))return false;
  // A relational phrase can locate a part AFTER its dimension and cloth
  // modifiers. The raw brief still carries the part measurement to the CAD.
  if(new RegExp('^[ -]+(?:[a-z]{2,20}[ -]+){0,3}'+cutNoun+
      's?\\s+(?:above|below|under|beneath|beside|between|across|attached to|inside|along)\\b','i').test(after))return false;
  // A tab can be the complete object. Only give its width to a
  // garment component when a jacket is the subject of this brief or edit.
  const jacketTrim=jacket?'(?:woven |canvas |fabric |end ){0,3}tab|rib band|':'';
  const part='(?:'+locatedCut+'|'+jacketTrim+'patch pocket|pocket|sleeve|strap|handle|arm|leg|limb|fin|tail|wing|eye|collar|cuff|gusset|waistband|zipper|flap|hem|armhole)s?';
  if (new RegExp('^\\s*(?:[-–]\\s*)?(?:(?:of|on)\\s+(?:(?:the|its|each|a)\\s+)?)?(?:finished\\s+)?'+part+'\\b','i').test(after)) return false;
  // An explicit total height after a counted list of appendages often
  // resumes the main subject. Keep "X tall each" and dimensions inside
  // a component clause local to that component.
  if (/\b(?:height|tall|high)\b/i.test(text.slice(start,end))&&
      !/^\s*(?:each|per|on each|apiece)\b/i.test(after)&&
      /\S\s+with\s+(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:[a-z-]+\s+){0,3}(?:arms|legs|limbs|fins|wings|tails),\s*$/i.test(before))
    return true;
  const subjects=new RegExp('\\b('+part+'|overall|entire|whole|body|mantle|cover|organizer|bag|dress|jacket|toy|octopus|object|project|design|assembly|assembled)\\b','gi');
  const last=Array.from(before.replace(descriptiveCut,' ').matchAll(subjects)).at(-1)?.[1];
  return !last || !new RegExp('^'+part+'$','i').test(last);
}

// A distance between opposite exterior limits can specify an overall axis even
// when the user never says “height”. Recognize named opposite pairs only.
const endpointPairs: [Axis, string, string][] = [
  ['height', '(?:flat\\s+)?(?:base|bottom|floor)', '(?:top|crown)'],
  ['width', 'left(?:\\s+(?:side|edge))?', 'right(?:\\s+(?:side|edge))?'],
  ['depth', 'front(?:\\s+(?:side|edge))?', 'back(?:\\s+(?:side|edge))?'],
];
const endpointQuantity = '(' + lengthQuantity + ')\\s*-?\\s*(millimet(?:er|re)s?\\b|mm\\b|centimet(?:er|re)s?\\b|cm\\b|inches\\b|inch\\b|in\\b|[”″"])';
const axisLabel = '(height|tall|high|width|wide|depth|deep)';
const determiner = '(?:(?:the|its)\\s+)?';
const endpointExpressions = endpointPairs.flatMap(([axis, from, to]) => {
  const connector = '[\\s–-]+to[\\s–-]+' + determiner;
  const ends = '(?:' + from + connector + to + '|' + to + connector + from + ')\\b';
  const span = '(?:from\\s+)?' + determiner + ends;
  return [
    {pattern: new RegExp(endpointQuantity + '\\s+' + span, 'gi'), axis, q: 1, u: 2},
    {pattern: new RegExp('\\b' + span + '\\s*(?:(?:measures?|is|of)\\s+|[:=]\\s*)?' + endpointQuantity, 'gi'), axis, q: 1, u: 2},
  ];
});

// A size directly modifying a stuffed figure describes its height, as in
// “a twelve-inch stuffed animal”. Do not interpret a fabric width, component
// measurement, size range or unlabelled photograph as a scale.
const figureSize = new RegExp('\\b'+endpointQuantity+
  '(?=[ -]+(?:(?:round|soft|plush|stuffed|cuddly|baby)[ -]+){0,3}'+
  '(?:octopus|turtle|tortoise|doll|teddy(?: bear)?|soft toy|plush(?:ie| toy)?|stuffed (?:toy|animal)|figure|sculpture)'+
  '(?=\\s*(?:$|[.,;!?]|(?:with|made|from|in|using|and|that|wearing|for|like|based|as)\\b)))','i');

function lockedMm(quantity:string,unit:string,axis:Axis){
  const scale=/^(mm|milli)/i.test(unit)?1:/^(cm|centi)/i.test(unit)?10:25.4;
  const mm=Math.round(lengthNumber(quantity)*scale*1000)/1000;
  if(!Number.isFinite(mm))throw Error('Check the fraction for the '+axis+'. The denominator must be greater than zero.');
  if(mm<20||mm>1800)throw Error('The confirmed '+axis+' must be between 20 and 1,800 mm for the supported cloud shapes.');
  return mm;
}

// Only explicit physical quantities can lock or override a dimension. An
// image or the model's own text cannot create confirmed measurements.
export function readLocks(text: string, previous?: ConfirmedDraftSpec): SavedDesign['locks'] {
  text=normalizeFractions(text);
  const locks: SavedDesign['locks'] = {...previous?.cloudDesign?.locks};
  if (previous?.intent?.kind === 'plush-shell' && previous.intent.heightConfirmed) locks.height = previous.intent.height;
  const expressions: {pattern: RegExp; a?: number; axis?: Axis; q: number; u: number}[] = [
    ...endpointExpressions,
    { pattern: new RegExp(endpointQuantity+'\\s*-?\\s*'+axisLabel+'\\b','ig'), a: 3, q: 1, u: 2 },
    { pattern: new RegExp('\\b'+axisLabel+'\\s*(?:(?:is|of|to|at)\\s+|[:=]\\s*)?'+endpointQuantity,'ig'), a: 1, q: 2, u: 3 },
  ];
  const found=expressions.flatMap(({pattern,a,axis,q,u})=>
    Array.from(text.matchAll(pattern),match=>({match,a,axis,q,u}))).sort((left,right)=>left.match.index-right.match.index);
  const jacket=!!previous?.componentDesign?.bomber||/\b(?:bomber|jacket|waistband)\b/i.test(text);
  const stock=clothWidths(text,previous?.unitSystem??'in');
  const cross=centerMeasure(text,previous?.unitSystem??'in');
  if(cross)stock.push(cross);
  const observed=new Set<Axis>();
  for (const {match,a,axis,q,u} of found) {
    if (stock.some(s=>match.index<s.to&&match.index+match[0].length>s.from))continue;
    if (!belongsToObject(text,match.index,match.index+match[0].length,jacket)) continue;
    if (/(?:about|roughly|approximately|up to|at least|at most|between|\d+(?:\.\d+)?(?:\s+(?:inches|inch|in|mm|cm))?\s*(?:[-–]|to|and))\s*$/i.test(text.slice(0, match.index))) continue;
    const label = a === undefined ? '' : match[a].toLowerCase();
    const key: Axis = axis ?? (/height|tall|high/.test(label) ? 'height' : /width|wide/.test(label) ? 'width' : 'depth');
    // Later body or hardware measurements should not replace an earlier
    // explicitly stated envelope in the same turn. An explicit overall
    // correction can still take precedence.
    const suffix=text.slice(match.index+match[0].length);
    const prefix=text.slice(0,match.index).split(/[.!?;\n]/).at(-1)??'';
    if(observed.has(key)&&!/\b(?:overall|entire|whole|total|instead|actually)\b/i.test(prefix)&&
      !/^\s*(?:overall|in total)\b/i.test(suffix))continue;
    locks[key]=lockedMm(match[q],match[u],key);
    observed.add(key);
  }
  const figure=!observed.has('height')&&figureSize.exec(text);
  if(figure){
    // Only a direct request can set this shorthand. “Clothes for a 12-inch
    // doll” and “The photo shows a 12-inch toy” are contextual descriptions.
    const prefix=text.slice(0,figure.index).trim();
    if(/^(?:(?:please|now|next|i want(?: to)?|make|create|start(?: with)?|sew|design|draft|me|a|an|the|round|soft|stuffed|plush|baby|small|large|new)\b[, ]*)*$/i.test(prefix))
      locks.height=lockedMm(figure[1],figure[2],'height');
  }
  return locks;
}

const objectSubjects = {
  jacket:/\b(bomber|jacket|blazer|coat)\b/i, dress:/\b(dress|gown)\b/i,
  separates:/\b(trousers|pants|skirt|shirt|hoodie)\b/i, bag:/\b(bag|pouch|backpack|tote)\b/i,
  enclosure:/\b(cover|cushion)\b/i, octopus:/\boctopus\b/i, turtle:/\b(turtle|tortoise)\b/i,
  toy:/\b(stuffed|plush|soft toy|shark)\b/i,
};

const subjectOf = (text: string) => Object.entries(objectSubjects).find(([,test])=>test.test(text))?.[0];

/** Isolate a clearly requested new object. Ambiguous descriptions and requests
 * about parts keep their context, even when they use the verb “make”. */
export function startsNewDesign(text: string, currentName: string) {
  if (/^\s*(?:(?:let.s|I want to)\s+)?(?:start over|start (?:a )?new (?:design|project)|new (?:project|design))\b/i.test(text)) return true;
  // An explicit restart can describe something we have never seen.
  // Protect work on a new part of the current object and intent to resize.
  const fresh=text.match(/^\s*(?:(?:and )?(?:now|next|instead)[,:]?\s+)?(?:please\s+)?(?:let.s\s+)?(?:start|begin)\s+(?:me\s+)?(?:an?|some)\s+(?:new\s+)?(.+)/i);
  if(fresh&&!/^(?:different|larger|smaller|bigger|shorter|longer|new version|revision|measurement|variant|variation|(?:zip(?:per|ped)? |inside |outside |back |front |side |patch |welt )*(?:pocket|dart|hem|strap|sleeve|seam|step|lesson|layer|lining|panel|zipper|collar|cuff|band|section|piece|attachment|component))\b/i.test(fresh[1])&&
      !/\b(?:for (?:this|my|the) (?:one|project|design)|on this|on the current|of (?:this|the same))\b/i.test(fresh[1]))return true;
  const ordering = text.match(/^\s*(?:(?:and )?(?:now|next|instead)[,:]?\s+)?(?:please\s+)?(?:make|draft|design|create|sew)\s+(?:me\s+)?(?:an?|some)\s+(.+)/i);
  if (!ordering || /^(?:larger|smaller|bigger|rounder|more|less|shorter|longer|thicker|thinner)\b/i.test(ordering[1])) return false;
  const oldSubject=subjectOf(currentName),nextSubject=subjectOf(ordering[1]);
  return Boolean(oldSubject && nextSubject && oldSubject!==nextSubject);
}

export function designContext(text: string, units: UnitSystem, history: IntakeMessage[], previous?: ConfirmedDraftSpec,
  earlier?: Context): Context {
  const locks = { ...earlier?.locks, ...readLocks(text, previous) };
  const recent = history.filter(m => !m.isError && m.text.trim());
  return {
    request: text, units, locks, prior: previous?.cloudDesign,
    current: previous && !previous.cloudDesign ? {name:previous.objectName.slice(0,80),
      description:previous.subSilhouette.slice(0,600),material:previous.fabricType.slice(0,80),
      dimensions:Object.fromEntries(Object.entries(previous.scaleMm).filter(([,mm])=>mm>=20&&mm<=1800)),
    } : undefined,
    grounding: earlier?.grounding,
    history: recent.slice(-7,-1).map(({role,text}) => ({role,text:text.slice(0,600)})),
  };
}

export async function resizeReference(url: string): Promise<VisionImage> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,512/Math.max(image.width,image.height));
  canvas.width = Math.max(1,Math.round(image.width*scale));
  canvas.height = Math.max(1,Math.round(image.height*scale));
  const context = canvas.getContext('2d');
  if (!context) throw Error('Unable to prepare this reference or preview.');
  context.fillStyle = '#ffffff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  return { mimeType: 'image/jpeg', base64: canvas.toDataURL('image/jpeg',.82).split(',')[1] };
}
