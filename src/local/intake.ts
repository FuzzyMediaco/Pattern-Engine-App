import { fittedSkirt } from './developable/fit';
import { starterDesign, starterNames, type Starter } from './developable/starters';
import { expandedDetails, matchExpanded } from './expandedInfo';
import type {
  ConfirmedDraftSpec,
  IntakeMessage,
  SearchCitation,
  SourceType,
  UnitSystem,
} from '../types/pattern';
import { catalogMeasurement, getCatalogDesign, matchCatalogDesign } from './catalogInfo';
import {
  dimensionsInText,
  formatLength,
  lengthMm,
  namedLength,
  projectLength,
} from './intakeDimensions';
import { getRecipeInfo, recipeInfo } from './recipeInfo';
import { describeReferencePhoto } from './intakePhoto';
import { generativeKind, planGenerativeTurn } from './generativeIntake';

export interface IntakeParams {
  userText: string;
  history: IntakeMessage[];
  rejectionCount: number;
  unitSystem: UnitSystem;
  proficiencyLevel?: number;
  includeQuickOptions?: boolean;
  imageBase64?: string;
  imageMimeType?: string;
  referencePhotos?: { base64: string; mimeType: string }[];
  previousSpec?: ConfirmedDraftSpec | null;
  sourceType?: SourceType;
}

interface Construction {
  id: string;
  name: string;
  category: string;
  description: string;
  fabric: string;
  width: number;
  height: number;
  depth?: number;
  closure: string[];
}

const constructionDetails: Record<string, [string, string, string, string]> = {
  octopus: ['Soft toy', 'Segmented head and radial arms', 'Fleece', 'Hand-closed stuffing opening'],
  plush: [
    'Soft toy',
    'Two shaped body panels with optional ears and appliqué',
    'Fleece',
    'Hand-closed stuffing opening',
  ],
  tote: ['Bag', 'Boxed base and handles', 'Canvas', 'Open top'],
  backpack: ['Bag', 'Pack body and shoulder straps', 'Canvas', 'Drawstring'],
  pouch: ['Bag', 'Small pouch with a top closure', 'Canvas', 'Zipper'],
  cushion: ['Home', 'Cushion cover with overlapping back panels', 'Cotton', 'Envelope opening'],
  skirt: ['Clothing', 'Gathered panels and elastic waistband', 'Cotton', 'Elastic waistband'],
  roll: ['Organizer', 'Roll-up panel with tool slots', 'Canvas', 'Tie'],
};
const matchers: [string, RegExp][] = [
  ['octopus', /\b(?:octopus|octopi)\b/i],
  ['backpack', /\b(?:backpack|rucksack|knapsack|daypack)\b/i],
  [
    'roll',
    /\b(?:(?:tool|knife|brush|pencil|paintbrush|crochet|wrench)\s+(?:organi[zs]er|roll)|roll[- ]up organi[zs]er)\b/i,
  ],
  ['tote', /\b(?:tote|shopper|shopping bag|market bag)s?\b/i],
  ['pouch', /\b(?:pouch|pencil case|toiletry bag|zip(?:per)? bag)(?:es|s)?\b/i],
  ['cushion', /\b(?:cushion|pillow)(?:cases?|s)?\b/i],
  ['skirt', /\bskirt\b/i],
  ['plush', /\b(?:stuffed (?:animal|bear|bunny)|teddy(?: bear)?|bunny|plush(?:ie|y)?|soft toy)\b/i],
];

export function matchConstruction(text: string): string | undefined {
  if (/\b(?:component (?:design|workbench)|tapered (?:fabric )?cover|stuffed ellipsoid|cross[- ]section (?:cover|plush)|branched stuffed (?:creature|animal)|fitted (?:pencil )?skirt|fitted rounded cover|single bound panel)\b/i.test(text))
    return 'components';
  const exact = recipeInfo.find(
    (recipe) => recipe.name.toLowerCase() === text.trim().toLowerCase(),
  );
  if (exact) return exact.id;
  // An object that merely contains a familiar noun still needs its own construction.
  if (
    /\b(?:dress|jumpsuit|tent|harness|costume|onesie|romper|sleeping bag|pannier)\b/i.test(text) &&
    !/\bdress shirt\b/i.test(text)
  )
    return undefined;
  const expanded = matchExpanded(text);
  if (expanded) return expanded;
  const catalog = matchCatalogDesign(text);
  if (catalog && !['tote', 'pillow', 'plush'].includes(catalog)) return catalog;
  if (/\b(?:roll[- ]top|framed|hiking|ruckframe)\s+(?:backpack|daypack)\b/i.test(text))
    return undefined;
  // A gathered skirt cannot produce fitted, pleated or panelled constructions.
  if (
    /\b(pleated|pencil|a[- ]line|bias[- ]cut|wrap|tiered|mermaid)\b/i.test(text) &&
    /\bskirt\b/i.test(text)
  )
    return undefined;
  if (/\b(?:trousers|jogging pants|jogger pants|elastic[- ]waist pants)\b/i.test(text))
    return 'paco';
  if (/\b(?:stretch glove|five[- ]finger gloves)\b/i.test(text)) return 'glove';
  if (/^\s*(?:a |an )?(?:tailored )?jacket\s*$/i.test(text)) return 'jaeger';
  if (/^\s*(?:custom )?(?:polygon|panels?)\s*$/i.test(text)) return 'panel';
  return matchers.find(([, re]) => re.test(text))?.[0];
}

export function constructionInfo(id: string): Construction | undefined {
  if (id === 'components') return {
    id, name: 'Component design', category: 'Custom',
    description: 'Join measured panels and developed surfaces by their stitch edges.',
    fabric: 'Cotton twill', width: 240, height: 260, closure: [],
  };
  const recipe = getRecipeInfo(id);
  if (recipe) {
    const [category, description, fabric, closure] = constructionDetails[id] || expandedDetails[id];
    return {
      id,
      name: recipe.name,
      category,
      description,
      fabric,
      closure: [closure],
      ...recipe.defaultScaleMm,
    };
  }
  const design = getCatalogDesign(id);
  if (!design) return undefined;
  return {
    id,
    name: design.name,
    category: design.group,
    description: design.info,
    fabric: design.fabric,
    width: id === 'hi' ? 250 : 300,
    height: id === 'hi' ? 1000 : 400,
    closure: [],
  };
}

const colorWords =
  /\b(navy blue|forest green|royal blue|hot pink|sky blue|black|white|gray|grey|ivory|plum|pink|purple|lavender|lilac|red|orange|yellow|green|blue|navy|teal|turquoise|brown|cream|beige|coral|burgundy|maroon|tan|gold|silver|olive|magenta|indigo|charcoal|sage|mint|mauve|mustard|blush)\b/i;
const fabricWords =
  /\b(waxed canvas|cotton canvas|stretch fleece|cotton jersey|quilting cotton|cotton twill|four-way stretch knit|sweatshirt knit|minky|fleece|canvas|linen|felt|denim|jersey|satin|silk|wool|leather|cotton|muslin|velvet|rayon|polyester|nylon|flannel|twill|knit)\b/i;
const featureWords: Record<string, string> = {
  pocket: 'pockets?',
  lining: 'lining|lined',
  ears: 'ears?',
  applique: 'appliqu[eé]s?',
  straps: 'straps?',
  zipper: 'zip(?:per|ped)?',
  drawstring: 'drawstring',
};
const examples = ['Boxed tote bag', 'Octopus plush', 'Gathered skirt', 'Tool roll'];
const numberWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  sixteen: 16,
  twenty: 20,
};
function normalizePhrase(text: string) {
  return text
    .replace(
      /(\d)?([¼½¾⅛⅜⅝⅞])/g,
      (_, whole: string, fraction: string) =>
        (whole ? whole + ' ' : '') +
        ({ '¼': '1/4', '½': '1/2', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }[
          fraction
        ] || ''),
    )
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen|twenty)\b(?=[ -]+(?:inches|inch|cm|mm|pockets?|slots?|tentacles?|gores?|arms?|limbs?))/gi,
      (word) => String(numberWords[word.toLowerCase()]),
    );
}
const currentBodyTerms =
  /\b(?:height|width|depth|wide|wider|taller|narrower|shorter|deeper|high|tall|deep|long|length|size|waist|chest|hips?|sleeves?|shoulder|neck|wrist|biceps?|seam|fabric|colou?r|pockets?|straps?|limbs?|arms?|gores?|slots?|panels?|lining|lined|unlined|zipper|drawstring|handles?|appliqu[eé]|ears?|finish|use these|draft it|looks good|same|confirm|yes)\b/i;
const beginsNewRequest =
  /^\s*(?:(?:i(?:'d like| would like| want| need| am making)|(?:please )?(?:sew|draft|design|create|make))\s+(?:me\s+)?(?:a|an|some|another)\s+|(?:make|change|switch) (?:it|this|that) (?:in)?to (?:a|an)\s+)/i;

function readMeasurements(
  text: string,
  id: string,
  units: UnitSystem,
  old: Record<string, number> = {},
) {
  const values = { ...old };
  const definition = getCatalogDesign(id);
  const keys = definition?.measurements || getRecipeInfo(id)?.measurements || [];
  for (const key of keys) {
    const field = catalogMeasurement(key);
    const terms = [key.replace(/([a-z])([A-Z])/g, '$1 $2'), field.label];
    if (key === 'hips') terms.push('hip');
    if (key === 'hip') terms.push('hips');
    const escaped = terms.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    if (field.unit === 'degrees') {
      const match = new RegExp(`(?:${escaped})\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)`, 'i').exec(text);
      if (match) values[key] = Number(match[1]);
    } else {
      const measured = namedLength(text, escaped, units);
      if (measured !== undefined) values[key] = measured;
    }
  }
  return values;
}

function readOptions(
  text: string,
  id: string,
  units: UnitSystem,
  initial: ConfirmedDraftSpec['options'],
) {
  const values = { ...initial };
  const counts: Record<string, string> = {
    limbs: 'limbs?|arms?|tentacles?',
    gores: 'gores?',
    slotCount: id === 'roll' ? 'slots?|pockets?' : 'slots?',
  };
  for (const [key, noun] of Object.entries(counts)) {
    const match = new RegExp(`\\b(\\d+)\\s+(?:${noun})\\b`, 'i').exec(text);
    if (match && getRecipeInfo(id)?.options.some((o) => o.key === key))
      values[key] = Number(match[1]);
  }
  for (const [key, noun] of [
    ['strapLengthMm', 'strap length'],
    ['strapWidthMm', 'strap width'],
  ]) {
    if (!getRecipeInfo(id)?.options.some((o) => o.key === key)) continue;
    const mm = namedLength(text, noun, units);
    if (mm !== undefined) values[key] = mm;
  }
  for (const option of getCatalogDesign(id)?.options || []) {
    const label = option.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (option.unit === 'mm') {
      const value = namedLength(text, label, units);
      if (value !== undefined) values[option.key] = value;
    } else if (option.unit === 'boolean') {
      const v = new RegExp(`\\b(?:(no|without|with)\\s+)?${label}\\b`, 'i').exec(text);
      if (v) values[option.key] = !v[1] || v[1].toLowerCase() === 'with';
    } else {
      const v = new RegExp(`\\b${label}\\s*[:=]?\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(text);
      if (v) values[option.key] = Number(v[1]);
    }
  }
  return values;
}

export function buildIntakeSpec(
  id: string,
  text: string,
  units: UnitSystem,
  level = 4,
  previous?: ConfirmedDraftSpec | null,
  sourceType: SourceType = 'prompt',
): ConfirmedDraftSpec {
  const def = constructionInfo(id);
  if (!def) throw new Error('Choose a construction before drafting.');
  const prior = previous?.constructionId === id ? previous : undefined;
  const dims = dimensionsInText(text, units);
  const sizes = {
    ...(prior?.scaleMm || {
      width: def.width,
      height: def.height,
      ...(def.depth ? { depth: def.depth } : {}),
    }),
    ...dims,
  };
  // For a new soft toy, a single requested dimension sets its scale. Keep explicit
  // width/height pairs and later single-measurement edits exactly as entered.
  if (!prior && (id === 'octopus' || id === 'plush')) {
    if (dims.height !== undefined && dims.width === undefined) {
      sizes.width = Math.round(((dims.height * def.width) / def.height) * 10) / 10;
    } else if (dims.width !== undefined && dims.height === undefined) {
      sizes.height = Math.round(((dims.width * def.height) / def.width) * 10) / 10;
    }
  }
  const measures = readMeasurements(text, id, units, prior?.measurements);
  const options = readOptions(text, id, units, prior?.options);
  // “14-inch octopus with a 1 cm seam allowance” contains two independent lengths.
  const sizeClause = text.split(/\bwith(?:out)?\b|,|;/i)[0];
  const specifiedScale =
    /\b(?:seam|allowance|strap|button|zipper|arm length|cuff|ease|hem)\b/i.test(sizeClause)
      ? null
      : projectLength(sizeClause);
  if (id === 'hi' && (dims.height || specifiedScale)) {
    const length = dims.height || lengthMm(specifiedScale![1], specifiedScale![2], units);
    options.size = length / 10;
    sizes.height = length;
  }
  const features = new Set(prior?.features || []);
  for (const [name, words] of Object.entries(featureWords)) {
    if (!getRecipeInfo(id)?.features.includes(name)) continue;
    if (
      new RegExp(
        `\\b(?:no|without|remove|omit)\\s+(?:(?:the|a|any)\\s+)?(?:${words})\\b`,
        'i',
      ).test(text) ||
      (name === 'lining' && /\bunlined\b/i.test(text))
    )
      features.delete(name);
    else if (new RegExp(`\\b(?:${words})\\b`, 'i').test(text)) features.add(name);
  }
  const sa =
    namedLength(text, 'seam allowances?|sa', units) ??
    prior?.seamAllowanceMm ??
    (id === 'glove' ? 3 : 10);
  if (!Object.keys(dims).length && !Object.keys(measures).length) {
    const scalar = specifiedScale;
    if (scalar && !getCatalogDesign(id)) {
      const mm = lengthMm(scalar[1], scalar[2], units);
      const ratio = mm / sizes.height;
      sizes.height = mm;
      sizes.width = Math.round(sizes.width * ratio * 10) / 10;
      if (sizes.depth) sizes.depth = Math.round(sizes.depth * ratio * 10) / 10;
    }
  }
  const presetSize = /\b(?:size|in)\s+(xs|s|m|l|xl|2xl|small|medium|large)\b/i.exec(text)?.[1];
  const enteredClosure =
    /\b(?:with (?:a |an )?)?(zipper|drawstring|elastic waistband|envelope opening|open top)\b/i.exec(
      text,
    )?.[1];
  const removedClosure = /\b(?:without|remove|no|omit)\s+(?:(?:a|the)\s+)?(zipper|drawstring)\b/i
    .exec(text)?.[1]
    ?.toLowerCase();
  const oldClosures = (prior?.closures || def.closure).filter(
    (c) => c.toLowerCase() !== removedClosure,
  );
  const closure =
    !removedClosure &&
    enteredClosure &&
    (def.closure.some((c) => c.toLowerCase() === enteredClosure.toLowerCase()) ||
      features.has(enteredClosure.toLowerCase()))
      ? enteredClosure
      : undefined;
  const title =
    id === 'pouch' && (closure === 'drawstring' || features.has('drawstring'))
      ? 'Drawstring pouch'
      : def.name;
  const catalog = getCatalogDesign(id);
  const target = catalog?.measurements.length
    ? 'Uses individual body measurements'
    : id === 'components'
      ? 'Dimensions set in the component workbench'
      : id === 'panel'
        ? 'Dimensions set per custom piece'
      : catalog
        ? `Pattern scale ${options.size ?? catalog.options.find((o) => o.key === 'size')?.value ?? 100}%`
        : `${formatLength(sizes.width, units)} wide × ${formatLength(sizes.height, units)} high${sizes.depth ? ` × ${formatLength(sizes.depth, units)} deep` : ''}`;
  const starter = id === 'components' ? (Object.entries({
    fitted: /fitted (?:pencil )?skirt/i, creature: /branched stuffed (?:creature|animal)/i,
    stuffed: /cross[- ]section plush/i, loft: /cross[- ]section cover/i, pod: /stuffed ellipsoid/i,
    box: /fitted rounded cover/i, flat: /single bound panel/i, cover: /tapered cover/i,
  }) as [Starter,RegExp][]).find(([,pattern])=>pattern.test(text))?.[0] : undefined;
  let componentDesign = id === 'components'
    ? structuredClone(prior?.componentDesign ?? starterDesign(starter ?? 'cover')) : undefined;
  if (componentDesign?.fit) {
    const fit={...componentDesign.fit};
    for (const [key,names] of [
      ['bodyWaist','(?<!finished )(?:body )?waist'], ['bodyHip','(?<!finished )(?:body )?hips?'], ['hipDrop','hip drop|waist to hip'],
      ['length','skirt length|finished length'], ['zipper','zipper length|zip length'],
      ['waistEase','waist ease'], ['hipEase','hip ease'],
    ] as const) {
      const value=namedLength(text,names,units);
      if (value!==undefined) { fit[key]=value; fit.confirmed=false; }
    }
    if (JSON.stringify(fit)!==JSON.stringify(componentDesign.fit)) {
      try { componentDesign=fittedSkirt(fit); }
      catch { componentDesign={...componentDesign,fit}; }
    }
  }
  const wall = componentDesign?.panels.find(p => p.form.kind === 'frustum');
  if (wall?.form.kind === 'frustum') {
    const large = namedLength(text, 'large(?: opening)? diameter', units);
    const small = namedLength(text, 'small(?: opening)? diameter', units);
    const length = namedLength(text, 'axial length|finished length', units);
    if (large !== undefined || small !== undefined || length !== undefined) {
      wall.dimensionSource = 'supplied';
      if (large !== undefined) wall.form.largeDiameter = large;
      if (small !== undefined) {
        wall.form.smallDiameter = small;
        const cap = componentDesign!.panels.find(p => p.id === 'cap');
        if (!prior && cap?.form.kind === 'circle') {
          cap.form.diameter = small;
          cap.dimensionSource = 'supplied';
        }
      }
      if (length !== undefined) wall.form.axialLength = length;
    }
  }
  const multi = /\bmulti[- ]size|nested (?:sizes|grading)\b/i.test(text);
  const single = /\bsingle[- ]size|one size\b/i.test(text);
  return {
    ...prior,
    constructionId: id,
    ...(componentDesign && { componentDesign }),
    objectName: prior?.objectName || (starter ? starterNames[starter] : title),
    category: def.category,
    subSilhouette: def.description,
    primaryColor: text.match(colorWords)?.[1] || prior?.primaryColor || 'Natural',
    targetDimensionsSummary: target,
    scaleMm: sizes,
    unitSystem: units,
    baseSize: presetSize?.toUpperCase() || prior?.baseSize || 'Custom',
    seamAllowanceMm: sa,
    fabricType: text.match(fabricWords)?.[1] || prior?.fabricType || def.fabric,
    closures: closure ? [closure] : oldClosures,
    gradingStyle: multi
      ? 'multi-size'
      : single
        ? 'single-size'
        : prior?.gradingStyle || 'single-size',
    sourceType,
    proficiencyLevel: level,
    additionalNotes: prior?.additionalNotes
      ? `${prior.additionalNotes}\n${text}`.slice(-4000)
      : text.slice(-4000),
    features: [...features],
    measurements: measures,
    options,
  };
}

export async function processLocalIntake(params: IntakeParams) {
  const { userText: input, unitSystem, proficiencyLevel, previousSpec } = params;
  const text = normalizePhrase(input.trim());
  const opts = params.includeQuickOptions !== false;
  const negative =
    /^\s*(?:no(?:pe)?(?:[,.!?]|$)|wrong\b|that's wrong|that is wrong|that's not|that isn't|not what i meant)/i.test(
      text,
    );
  const rejected = params.rejectionCount + (negative ? 1 : 0);
  const previousTurn =
    params.history.at(-1)?.role === 'assistant' ? params.history.at(-1) : params.history.at(-2);
  const photos = params.referencePhotos?.slice(0, 3) ??
    (params.imageBase64 ? [{ base64: params.imageBase64, mimeType: params.imageMimeType || '' }] : []);
  const hasPhoto = photos.length > 0;
  const pendingPhoto =
    previousTurn?.role === 'assistant' && !hasPhoto ? previousTurn.photoHint : undefined;
  let photoText = '';
  let photoOptions = pendingPhoto?.suggestions || [];
  let suggestedColor = pendingPhoto?.color;
  let readablePhoto = false;
  if (hasPhoto) {
    const reports = [];
    for (const photo of photos) reports.push(await describeReferencePhoto(photo.base64, photo.mimeType));
    readablePhoto = reports.some(report => report.readable);
    photoOptions = [...new Set(reports.flatMap(photo => photo.suggestions))].slice(0, 3);
    const colors = [...new Set(reports.flatMap(photo => photo.color ? [photo.color] : []))];
    suggestedColor = colors.length === 1 ? colors[0] : undefined;
    photoText = reports.length === 1 ? reports[0].description :
      (photoOptions.length ? 'The views suggest ' + photoOptions.join(', ') + '. ' : '') +
      'Confirm the construction and supply real dimensions for the draft.';
  }
  // Discard rejected names before matching the replacement requested by a maker.
  const intendedText = text
    .split(/\b(?:instead of|rather than)\b/i)[0]
    .replace(
      /\b(?:not|isn.t|don.t want)\s+(?:a|an|the)\b[^,.!?]*?(?=\s+(?:but|it.s|make|i mean)\b|[,!.?]|$)/gi,
      '',
    );
  let id = matchConstruction(intendedText);
  if (!id && pendingPhoto) {
    const ordinal = /^(?:the )?(first|second|third)(?: one| option)?[.!]?$/i
      .exec(text)?.[1]
      ?.toLowerCase();
    const choice = ordinal
      ? ['first', 'second', 'third'].indexOf(ordinal)
      : /^(?:yes|confirm|that one)[!.]?$/i.test(text) && photoOptions.length === 1
        ? 0
        : -1;
    if (choice >= 0 && photoOptions[choice]) id = matchConstruction(photoOptions[choice]);
  }
  const afterNew =
    beginsNewRequest.test(text) ||
    /\b(?:dress|tent|jumpsuit|organizer|quilt|vest|harness|bra|bikini|coat|hat|jeans|shirt|skirt|backpack|pouch|costume|corset)\b/i.test(
      text,
    );
  if (
    !id &&
    !hasPhoto &&
    !pendingPhoto &&
    previousSpec?.constructionId &&
    !negative &&
    !afterNew &&
    (currentBodyTerms.test(text) ||
      colorWords.test(text) ||
      fabricWords.test(text) ||
      /\d/.test(text) ||
      /^(?:draft|generate)(?: it| pattern)?$/i.test(text))
  )
    id = previousSpec.constructionId;
  const priorPhoto = previousSpec?.sourceType === 'image' && id === previousSpec.constructionId;
  const recentPhoto = Boolean(pendingPhoto);
  const source: SourceType =
    hasPhoto || priorPhoto || recentPhoto ? 'image' : params.sourceType || 'prompt';
  const shared = {
    isRejection: negative,
    triggerQuizFailsafe: rejected >= 2,
    searchCitations: [] as SearchCitation[],
    identifiedObject: undefined,
    photoHint: undefined as IntakeMessage['photoHint'],
  };
  const composed = generativeKind(intendedText, previousSpec, hasPhoto && readablePhoto, id);
  if (composed && (text || readablePhoto)) {
    if (previousSpec?.constructionId==='components' && !previousSpec.intent &&
        previousSpec.componentDesign?.panels.some(panel=>panel.form.kind==='swept-appendage')) {
      return {...shared, assistantReply:'The current seam plan has hand-edited components. Use Edit dimensions and components to keep those edits, or start a new project to generate a new arrangement.',
        quickOptions:[], readyToDraft:false, confirmedSpec:undefined};
    }
    if (/\b(?:rigid (?:wire|frame)|poseable with wire|load[- ]bearing)\b/i.test(text)) {
      return {...shared, assistantReply:'I can draft the soft sewn shell. Choose a stuffed design or use a separately engineered insert.',
        quickOptions:[], readyToDraft:false, confirmedSpec:undefined};
    }
    try {
      const base = buildIntakeSpec(composed === 'octopus' ? 'octopus' : 'components', intendedText,
        unitSystem, proficiencyLevel, previousSpec, source);
      if (previousSpec && ((previousSpec.intent?.kind==='plush-shell'&&previousSpec.intent.subject===composed)
          || (composed==='octopus'&&previousSpec.constructionId==='octopus'))) {
        base.objectName=previousSpec.objectName;
        base.fabricType=text.match(fabricWords)?.[1] ?? previousSpec.fabricType;
        base.primaryColor=text.match(colorWords)?.[1] ?? previousSpec.primaryColor;
        base.seamAllowanceMm=namedLength(text,'seam allowances?|sa',unitSystem) ?? previousSpec.seamAllowanceMm;
      }
      const plan=planGenerativeTurn(composed,intendedText,base,previousSpec,source,
        {count:photos.length, readable:readablePhoto, compatible:photoOptions.some(label=>/octopus/i.test(label)), color: colorWords.test(intendedText) ? undefined : suggestedColor});
      return {...shared, confirmedSpec:plan.spec, assistantReply:plan.reply, quickOptions:opts ? plan.choices ?? [] : [],readyToDraft:false};
    } catch(error) {
      return {...shared, confirmedSpec:undefined, assistantReply:error instanceof Error ? error.message : 'Check the design measurements.',
        quickOptions:[],readyToDraft:false};
    }
  }
  if (/\b(?:animatronic|robotic|motorized|articulated|moving joints|wearable)\b/i.test(intendedText) && /\b(?:octopus|axolotl|plush)\b/i.test(intendedText)) {
    return {...shared, confirmedSpec:undefined, assistantReply:'I can draft a soft sewn shell. A moving or wearable construction needs its own engineered structure. Would you like a stuffed version?',
      quickOptions:opts?['Stuffed octopus plush']:[],readyToDraft:false};
  }
  if (!id && hasPhoto && readablePhoto && previousSpec && /^(?:make it like this|use (?:this|the) (?:photo|reference))[.!?]*$/i.test(text)) {
    return {...shared, confirmedSpec:previousSpec, assistantReply:'I kept the current construction and measurements. Tell me which feature from the reference to use, such as the body shape, pocket, or trim.',
      quickOptions:[],readyToDraft:false};
  }
  if (!id || (hasPhoto && !text)) {
    const alternatives = /\b(?:bag|purse|pack|backpack)\b/i.test(text)
      ? ['Boxed tote bag', 'Backpack', 'Zipper pouch', 'Custom pieces']
      : /\b(?:skirt|dress|garment)\b/i.test(text)
        ? ['Gathered skirt', 'Circle skirt', 'Custom pieces']
        : examples;
    const reply =
      photoText ||
      (negative
        ? 'Tell me the new construction you want.'
        : 'Which construction would you like to draft?');
    return {
      ...shared,
      photoHint:
        hasPhoto || (pendingPhoto && !negative && !afterNew)
          ? { color: text.match(colorWords)?.[1] ?? suggestedColor, suggestions: photoOptions }
          : undefined,
      assistantReply: photoText
        ? reply
        : `${reply} Choose a supported design or open Component design to combine measured shapes for your project.`,
      quickOptions: opts ? (photoOptions.length ? photoOptions : alternatives) : [],
      readyToDraft: false,
      confirmedSpec: undefined,
    };
  }
  if (
    /\b(?:wider|taller|shorter|narrower|deeper|shallower|increase|decrease|reduce|enlarge|scale by)\b/i.test(
      text,
    ) &&
    !/\b(?:to|at)\s+\d+/.test(text)
  ) {
    return {
      ...shared,
      assistantReply:
        'What finished dimensions should the updated project have? For example, enter “width 350 mm” or “12 in wide × 16 in high”.',
      quickOptions: [],
      readyToDraft: false,
      confirmedSpec: previousSpec ?? undefined,
    };
  }
  const spec = buildIntakeSpec(
    id,
    intendedText,
    unitSystem,
    proficiencyLevel,
    previousSpec,
    source,
  );
  // Explicit maker input always wins over a visual estimate, including same-turn confirmation.
  if (suggestedColor && !colorWords.test(intendedText)) spec.primaryColor = suggestedColor;
  if (/\b(?:minus|negative)\s+(?:\d|one|two)|(?:^|[\s=:])[-−]\d/.test(text))
    return {
      ...shared,
      assistantReply: 'Enter positive measurements for the draft.',
      quickOptions: [],
      readyToDraft: false,
      confirmedSpec: undefined,
    };
  const rawSizes = [...Object.values(spec.scaleMm), spec.seamAllowanceMm];
  if (rawSizes.some((n) => typeof n === 'number' && (!Number.isFinite(n) || n <= 0))) {
    return {
      ...shared,
      assistantReply:
        'Enter positive finished dimensions and seam allowance, then review the draft.',
      quickOptions: [],
      readyToDraft: false,
      confirmedSpec: undefined,
    };
  }
  const bodyFields = getCatalogDesign(id)?.measurements.length || getRecipeInfo(id)?.measurements.length;
  const instruction = bodyFields
    ? 'Review the measurement fields before drafting.'
    : 'Check the suggested dimensions and options, then generate when ready.';
  return {
    ...shared,
    assistantReply: `${photoText ? `${photoText} ` : ''}${spec.objectName}. ${spec.subSilhouette}. ${instruction}`,
    quickOptions: [],
    readyToDraft: false,
    confirmedSpec: spec,
  };
}
