import { designProviderSchema, type DesignProvider, planReplySchema, guideReplySchema, reviewReplySchema, type Axis, type Context, type DesignRequest, type SavedDesign, type VisionImage } from './protocol';
import type { ConfirmedDraftSpec, IntakeMessage, UnitSystem } from '../types/pattern';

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
  kernelTrial?: boolean;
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
  return {providers, pausedProviders, kernelTrial:data.kernelTrial===true, transcriptionAvailable:data.transcriptionAvailable===true, trialAvailable: data.trialAvailable === true, legacyCloudflare: data.providers === undefined && data.enabled === true};
}

export interface DesignConnection {
  trialPass?: string;
  legacyCloudflare?: boolean;
  kernelTrial?: boolean;
}

async function send(data: DesignRequest, signal: AbortSignal, connection: DesignConnection) {
  if (!canUseCloud()) throw Error('Online design needs the hosted studio.');
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (data.provider && (data.provider !== 'cloudflare' || data.stage === 'plan' && data.kernel) && connection.trialPass) headers.Authorization = 'Bearer ' + connection.trialPass;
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
  if(!canUseCloud()||!connection.trialPass)throw Error('OpenAI transcription needs the unlocked online studio.');
  const response=await fetch('/api/design/transcribe',{method:'POST',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'audio/wav','X-Pattern-Engine-Audio-Consent':'openai',Authorization:'Bearer '+connection.trialPass},
    body:clip,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
  const data=await response.json().catch(()=>null);
  if(!response.ok||typeof data?.text!=='string'||data.provider!=='openai'||data.model!=='gpt-transcribe')
    throw Error(typeof data?.error==='string'?data.error:'OpenAI did not return a usable transcript.');
  return data.text as string;
}

let resumablePlan: { id: string; fingerprint: string } | undefined;

export async function sendPlan(data: Extract<DesignRequest, {stage: 'plan'}>, signal: AbortSignal, connection: DesignConnection = {}) {
  const trial = connection.kernelTrial && !connection.legacyCloudflare &&
    (new URLSearchParams(window.location.search).get('cad') === 'kernel' || data.context.prior?.proposal.shape.kind === 'cad-kernel');
  if (!trial) return planReplySchema.parse(await send(data, signal, connection));
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
  const fingerprint = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  const id = resumablePlan?.fingerprint === fingerprint ? resumablePlan.id : crypto.randomUUID();
  resumablePlan = { id, fingerprint };
  const cancel = () => {
    if (resumablePlan?.id === id) resumablePlan = undefined;
    void send({ ...data, kernel: { id, action: 'cancel' } }, AbortSignal.timeout(6000), connection).catch(() => {});
  };
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const reply = planReplySchema.parse(await send({ ...data, kernel: { id, action: 'run' } }, signal, connection));
    if (resumablePlan?.id === id) resumablePlan = undefined;
    return reply;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function askSewingStep(data:Extract<DesignRequest,{stage:'guide'}>,signal:AbortSignal,connection:DesignConnection) {
  return guideReplySchema.parse(await send(data,signal,connection));
}

export async function sendReview(data: Extract<DesignRequest, {stage: 'review'}>, signal: AbortSignal, connection: DesignConnection = {}) {
  return reviewReplySchema.parse(await send(data, signal, connection));
}

// Measurements for an attached part belong to its own construction. Clauses
// retain that subject across a list ("pocket, 160 mm wide and 110 mm deep").
function belongsToObject(text:string, start:number, end:number) {
  const clauses=text.slice(0,start).split(/[!?;\n]|\.(?=\s|$)/);
  const before=clauses.at(-1) ?? '';
  const after=text.slice(end).split(/[,.!?;\n]/)[0];
  if (/^\s*(?:overall|in total|for the whole (?:object|project))\b/i.test(after)) return true;
  if (/\b(?:overall|entire|whole|total)\s+(?:(?:finished\s+)?[\p{L}-]+\s+){0,3}$/iu.test(before)) return true;
  // Additions and material instructions can name a previously unknown part.
  // Its measurement belongs to the part even if its noun is outside the catalog.
  if (/(?:^|[,–—])\s*(?:with|featuring|including|add|attach|insert|sew on|use)\s+(?:[\p{L}\d'-]+\s+){1,12}$/iu.test(before))
    return false;
  // A new statement with a different named subject can specify an arbitrary
  // part. Leave that dimension in the brief for the CAD author to scope.
  const subject=/^\s*(?:the\s+|its\s+)?([\p{L}-]+(?:\s+[\p{L}-]+){0,7}?)\s+(?:is|are|measures?|should\s+(?:be|measure))\s*$/iu.exec(before);
  const noun=subject?.[1].match(/[\p{L}-]+$/u)?.[0].toLowerCase();
  if (clauses.length>1 && noun && !/^(?:it|this|that|they|these|height|width|depth|object|project)$/i.test(noun) &&
    !clauses[0].toLowerCase().match(/[\p{L}-]+/gu)?.includes(noun)) return false;
  // A measurement can modify the next named part in a list.
  const following=after.match(/^\s+([\p{L}-]+)\b/iu)?.[1];
  if (clauses.length>1 && /,\s*$/.test(before) && following && !/^(?:and|or|with|by|x|overall|in)$/i.test(following)) return false;
  const part='(?:patch pocket|pocket|sleeve|strap|handle|arm|leg|limb|fin|tail|wing|eye|collar|cuff|gusset|waistband|zipper|flap|hem|armhole)s?';
  if (new RegExp('^\\s*(?:[-–]\\s*)?(?:(?:of|on)\\s+(?:(?:the|its|each|a)\\s+)?)?(?:finished\\s+)?'+part+'\\b','i').test(after)) return false;
  const subjects=new RegExp('\\b('+part+'|overall|entire|whole|body|mantle|cover|organizer|bag|dress|jacket|toy|octopus|object|project)\\b','gi');
  const last=Array.from(before.matchAll(subjects)).at(-1)?.[1];
  return !last || !new RegExp('^'+part+'$','i').test(last);
}

// A distance between opposite exterior limits can specify an overall axis even
// when the user never says “height”. Recognize named opposite pairs only.
const endpointPairs: [Axis, string, string][] = [
  ['height', '(?:flat\\s+)?(?:base|bottom|floor)', '(?:top|crown)'],
  ['width', 'left(?:\\s+(?:side|edge))?', 'right(?:\\s+(?:side|edge))?'],
  ['depth', 'front(?:\\s+(?:side|edge))?', 'back(?:\\s+(?:side|edge))?'],
];
const endpointQuantity = '(\\d+(?:\\.\\d+)?)\\s*-?\\s*(millimeters?\\b|mm\\b|centimeters?\\b|cm\\b|inches\\b|inch\\b|in\\b|[”″"])';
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

// Only explicit physical quantities can lock or override a dimension. An
// image or the model's own text cannot create confirmed measurements.
export function readLocks(text: string, previous?: ConfirmedDraftSpec): SavedDesign['locks'] {
  const locks: SavedDesign['locks'] = {...previous?.cloudDesign?.locks};
  if (previous?.intent?.kind === 'plush-shell' && previous.intent.heightConfirmed) locks.height = previous.intent.height;
  const expressions: {pattern: RegExp; a?: number; axis?: Axis; q: number; u: number}[] = [
    ...endpointExpressions,
    { pattern: /(\d+(?:\.\d+)?)\s*-?\s*(mm|millimeters?|cm|centimeters?|inches|inch|in\b|[”″"])\s*(?:-?\s*)(height|tall|high|width|wide|depth|deep)\b/ig, a: 3, q: 1, u: 2 },
    { pattern: /\b(height|tall|high|width|wide|depth|deep)\s*(?:(?:is|of|to|at)\s+|[:=]\s*)?(\d+(?:\.\d+)?)\s*-?\s*(mm\b|millimeters?\b|cm\b|centimeters?\b|inches\b|inch\b|in\b|[”″"])/ig, a: 1, q: 2, u: 3 },
  ];
  const found=expressions.flatMap(({pattern,a,axis,q,u})=>
    Array.from(text.matchAll(pattern),match=>({match,a,axis,q,u}))).sort((left,right)=>left.match.index-right.match.index);
  const observed=new Set<Axis>();
  for (const {match,a,axis,q,u} of found) {
    if (!belongsToObject(text,match.index,match.index+match[0].length)) continue;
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
    const scale = /^(mm|milli)/i.test(match[u]) ? 1 : /^(cm|centi)/i.test(match[u]) ? 10 : 25.4;
    const mm = Math.round(Number(match[q])*scale*1000)/1000;
    if (mm < 20 || mm > 1800) throw Error('The confirmed ' + key + ' must be between 20 and 1,800 mm for the supported cloud shapes.');
    locks[key] = mm;
    observed.add(key);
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
