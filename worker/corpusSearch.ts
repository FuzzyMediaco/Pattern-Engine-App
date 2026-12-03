import type { CorpusComparison, CorpusMatch, CorpusRequest } from '../src/corpus/types';

export interface Outline {
  role: 'cut' | 'base';
  side: string;
  basis: string;
  width: number;
  height: number;
  perimeter: number;
  segments: number[];
}

export interface ComparisonRecord {
  design: string | null;
  pieceCount: number | null;
  pieceNames: Record<string, number>;
  positive: string[];
  negative: string[];
  outlines: Record<string, Outline>;
  stitch: Record<string, number>;
}

export interface CorpusRecord extends ComparisonRecord {
  id: string;
  title: string;
  designTitle: string;
  publisher: string;
  designer: string;
  family: string;
  format: 'PDF' | 'SVG';
  source: string | null;
  pdf: string | null;
  svg?: [shard: number, offset: number, length: number];
  category: string;
  subcategory: string;
  description: string;
  profile: string | null;
  sizes: string[];
  approximate: boolean;
  pieces: string[];
  fabrics: string[];
  notions: string[];
  titleTokens: string[];
  context: string[];
  weak: string[];
}

export interface CorpusIndex {
  version: 1;
  sourceSha256: string;
  idf: Record<string, number>;
  weights: Record<string, number>;
  profiles: Record<string, {label: string; values: Record<string, number>}>;
  records: CorpusRecord[];
}

const aliases: Record<string, string> = {
  tee:'tshirt', tees:'tshirt', tshirts:'tshirt', ashirt:'tank', tanktop:'tank', tanktops:'tank', singlet:'tank',
  hooded:'hood', hoodies:'hoodie', sweatshirts:'sweatshirt', zip:'zipper', zipped:'zipper', zippered:'zipper',
  zips:'zipper', zippers:'zipper', lined:'lining', linings:'lining', pockets:'pocket', gussets:'gusset',
  buttons:'button', snaps:'snap', sleeves:'sleeve', straps:'strap', cuffs:'cuff', drawstrings:'drawstring',
  laptops:'laptop', purse:'handbag', purses:'handbag', handbags:'handbag', rucksack:'backpack',
  backpacks:'backpack', satchel:'bag', totes:'tote', stuffed:'plush', stuffie:'plush', stuffies:'plush',
  plushie:'plush', plushies:'plush', toy:'plush', toys:'plush', dresses:'dress', skirts:'skirt', trousers:'pants',
  trouser:'pants', bonnets:'bonnet', bibs:'bib', aprons:'apron', childrens:'child', kids:'child', babies:'baby',
  infant:'baby', bras:'bra', mittens:'mitten', gloves:'glove', bags:'bag', covers:'cover',
};
const stop = new Set(('a an the i me my you can could want need make making sew sewing sewn cut pattern patterns ' +
  'with without of for to on as is in into and or that this which from one some something using able about would please ' +
  'find looking have has by it be are do how size sized cm mm inch inches chest waist hips hip bust circumference measurement ' +
  'measurements freesewing drcos patternmaking unlined metric').split(' '));
const generic = new Set(('adult female male wear small large soft fabric toy piece print pdf round square rectangular long short ' +
  'tapered protective vintage casual fitted slim loose medium miniature washable simple light deep shallow wide narrow ' +
  'reinforced curved double lining zipper button snap pocket elastic drawstring strap gusset collar cuff hood binding ' +
  'interfacing padding sleeve reversible').split(' '));
const featureRules: Record<string, RegExp> = {
  lining:/\b(?:lined|lining)\b/, zipper:/\b(?:zip(?:per|ped|s)?|zippers)\b/,
  button:/\b(?:buttons?|buttoned|button[- ]?(?:up|down|front))\b/, snap:/\b(?:snaps?|press studs?)\b/,
  pocket:/\bpockets?\b/, gusset:/\bgussets?\b/, hook_and_loop:/\b(?:velcro|hook and loop)\b/,
  elastic:/\belastic\b/, drawstring:/\b(?:drawcord|drawstrings?)\b/, hood:/\b(?:hood|hooded|hoodie)\b/,
  strap:/\bstraps?\b/, collar:/\b(?:collar|collared)\b/, cuff:/\bcuffs?\b/,
  bias_binding:/\bbias (?:tape|binding)\b/, ribbing:/\b(?:ribb?ing|ribbed)\b|\brib[- ]knit\b/,
  interfacing:/\binterfacing\b/, padding:/\b(?:padding|batting|wadding)\b/, reversible:/\breversible\b/,
};

function ascii(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'');
}

function words(text: string) {
  const normalized = ascii(text)
    .replace(/\b(?:t[\s-]*shirt|tee[\s-]*shirt)s?\b/g,' tshirt ')
    .replace(/\ba-shirts?\b|\btank[\s-]*tops?\b/g,' tank ')
    .replace(/\bsleeveless ((?:(?:knit|jersey|stretch|athletic|summer)\s+)*)(?:shirt|top)s?\b/g,' tank $1 ')
    .replace(/\bshirts? with short sleeves?\b|\bshort[- ]sleeved shirts?\b/g,' tshirt short sleeve ')
    .replace(/\bhooded\s+(?:sweatshirts?|tops?)\b/g,' hoodie ')
    .replace(/\b(?:full[\s-]circle|circular)\s+skirts?\b/g,' circle skirt ')
    .replace(/\bsoft\s+toys?\b/g,' plush ')
    .replace(/\bturtle[\s-]neck\b/g,' turtleneck ');
  return (normalized.match(/[a-z]{2,}/g) ?? []).filter(token=>!stop.has(token))
    .map(token=>Object.hasOwn(aliases, token) ? aliases[token] : token);
}

export function requestedFeatures(text: string) {
  const excluded = new Set<string>();
  const useful = ascii(text).replace(
    /\b(?:without|no)\s+(?:(?:a|an|any)\s+)?(lining|zipper|zip|buttons?|snaps?|pockets?|hood|drawstring|elastic|cuffs?)\b/g,
    (_, feature: string) => {
      excluded.add(Object.hasOwn(aliases,feature) ? aliases[feature] : feature);
      return ' ';
    },
  );
  if (/\bunlined\b/i.test(text)) excluded.add('lining');
  if (/\bsleeveless\b|\b(?:without|no) sleeves?\b/i.test(text)) excluded.add('sleeve');
  const included = Object.keys(featureRules).filter(feature=>featureRules[feature].test(useful) && !excluded.has(feature));
  return { included, excluded: [...excluded] };
}

const bodyFields = ('chest bust highBust waist hips hip seat neck head biceps inseam shoulderToShoulder hpsToWaistBack ' +
  'hpsToWaistFront waistToFloor waistToHips waistToKnee shoulderToElbow shoulderToWrist crotchDepth crossSeam crossSeamFront ' +
  'seatBack waistBack waistToArmpit knee upperLeg ankle heel wrist waistToSeat waistToUnderbust waistToUpperLeg bustFront ' +
  'bustSpan hpsToBust underbust highBustFront bustPointToUnderbust').split(' ');
const fields = new Map(bodyFields.map(field=>[field.toLowerCase(),field]));
fields.set('hip','hips');
fields.set('high bust','highBust');
fields.set('inside leg','inseam');
const length = String.raw`(\d+(?:\.\d+)?)\s*(mm|cm|inches|inch|in|")(?![a-z])`;
const inlineFields = 'high bust|chest|bust|waist|hips?|neck|head|inseam|inside leg|biceps';
const inline = new RegExp(String.raw`\b(${inlineFields})\s*(?:of\s*|[:=]\s*)?${length}|${length}\s*(${inlineFields})\b`,'gi');

export function bodyInputs({description,measurements}: CorpusRequest) {
  const values: Record<string, number> = {};
  const add = (name: string, n: string, unit: string) => {
    const field = fields.get(name.toLowerCase());
    if (!field) throw new Error('Use a named body measurement such as chest=96 cm or waist=30 in.');
    const mm = Math.round(Number(n)*(unit.toLowerCase()==='mm' ? 1 : unit.toLowerCase()==='cm' ? 10 : 25.4)*1000)/1000;
    if (!Number.isFinite(mm) || mm < 5 || mm > 3000) throw new Error('Enter body measurements between 5 mm and 3000 mm.');
    if (values[field] !== undefined && values[field] !== mm) throw new Error('The '+field+' measurements conflict. Keep one confirmed value.');
    values[field] = mm;
  };
  for (const match of description.matchAll(inline)) {
    const nearby = description.slice(Math.max(0, match.index-20), match.index+match[0].length+12);
    if (/\b(?:finished|stretch)\b/i.test(nearby) || /\d/.test(description[match.index-1] ?? '')) continue;
    add(match[1] ?? match[6],match[2] ?? match[4],match[3] ?? match[5]);
  }
  const entries = measurements.split(/[,;\n]/).map(v=>v.trim()).filter(Boolean);
  if (entries.length>8) throw new Error('Enter up to eight body measurements.');
  const explicit = new RegExp(String.raw`^([a-z ]+?)\s*[:=]\s*${length}$`,'i');
  for (const entry of entries) {
    const m = explicit.exec(entry);
    if (!m) throw new Error('Use chest=96 cm or waist=30 in. Separate measurements with commas or new lines.');
    add(m[1],m[2],m[3]);
  }
  if (Object.keys(values).length>8) throw new Error('Enter up to eight body measurements.');
  return values;
}

const fitted = new Set(['aaron','teagan','sandy']);
const scales: Record<string,{min:number;max:number}> = {octoplushy:{min:5,max:500},hortensia:{min:20,max:200}};

function draftOption(index: CorpusIndex, record: CorpusRecord, measures: Record<string,number>,
  description: string, relevance: number, sizeConflict: boolean, conflict: string[], missing: string[]): CorpusMatch['draft'] {
  if (!record.design || relevance<25 || sizeConflict || conflict.length || missing.length) return;
  // The author scale option is independent of finished size and topology.
  // Explicit finished dimensions and redesign instructions need a different draft.
  if (/\b(?:finished|turn into|add|remove|replace|extend|resize to)\b/i.test(description) ||
      /\d+(?:\.\d+)?\s*(?:mm|cm|inches|inch|in\b|")\s*(?:tall|high|wide|long|deep)\b/i.test(description)) return;
  if (fitted.has(record.design) && record.profile && /^cis(?:Male|Female)Adult/.test(record.profile)) {
    const p=index.profiles[record.profile];
    if (!p || /\b(?:baby|infant|toddler|child|kids?)\b/i.test(description) ||
        Object.keys(measures).some(key=>!Object.hasOwn(p.values,key))) return;
    return {profile: p.label, overrides:measures};
  }
  if (Object.hasOwn(scales,record.design) && Object.keys(measures).length===0) return {scale:scales[record.design]};
}

export function searchCorpus(index: CorpusIndex, request: CorpusRequest, measures = bodyInputs(request), top=5) {
  const text = request.description.replace(inline,' ');
  const {included,excluded}=requestedFeatures(text);
  const tokens=words(text).filter(term=>!excluded.includes(term));
  const terms=[...new Set(tokens)];
  const important = terms.filter(term=>Object.hasOwn(index.idf,term) && !generic.has(term));
  if (!important.length) return [];
  const pairs=new Set(tokens.slice(1).map((term,i)=>tokens[i]+' '+term));
  const weights=terms.map(term=>Math.min(5,Object.hasOwn(index.idf,term) ? index.idf[term] : 1.8)*(generic.has(term) ? .7 : 1));
  const totalWeight=weights.reduce((a,b)=>a+b,0);
  const measured=Object.entries(measures);
  const adult=/\badult\b/i.test(request.description) || ['chest','bust','highBust'].some(key=>measures[key]>=800);
  const ranked=[];
  for (const record of index.records) {
    const title=record.titleTokens;
    if (!important.some(term=>title.includes(term))) continue;
    const phrase=title.slice(1).some((word,i)=>pairs.has(title[i]+' '+word));
    const weight=terms.reduce((sum,term,i)=>sum+weights[i]*(title.includes(term) ? 1 :
      record.context.includes(term) ? .57 : record.weak.includes(term) ? .2 : 0),0);
    let relevance=Math.min(1,weight/totalWeight*(phrase ? 1.06 : 1));
    const confirmed=[...included.filter(t=>record.positive.includes(t)),...excluded.filter(t=>record.negative.includes(t))];
    const conflicting=[...included.filter(t=>record.negative.includes(t)),...excluded.filter(t=>record.positive.includes(t))];
    const unconfirmed=[...included,...excluded].filter(t=>!confirmed.includes(t) && !conflicting.includes(t));
    const prefs=included.length+excluded.length;
    if (prefs) relevance=.82*relevance+.18*(confirmed.length-conflicting.length)/prefs;
    const profile=record.profile ? index.profiles[record.profile] : undefined;
    const comparable=measured.flatMap(([field,requested])=>{
      const ref=profile?.values[field];
      return ref && ref>0 ? [{field,requested,reference:ref}] : [];
    });
    if (measured.length) {
      const fit=comparable.reduce((sum,m)=>sum+Math.exp(-Math.abs(Math.log(m.reference/m.requested))/.12),0);
      relevance*=.86+.14*(fit+.30*(measured.length-comparable.length))/measured.length;
    }
    const sizeConflict=adult && /\b(?:baby|infant|newborn|toddler|\d+[\s-]+months?)\b/.test(ascii(record.designTitle));
    if (sizeConflict) relevance*=.25;
    if (relevance>=.12) ranked.push({record,relevance,confirmed,conflicting,unconfirmed,comparable,sizeConflict,profile});
  }
  const seen=new Set<string>();
  const matches: CorpusMatch[]=[];
  ranked.sort((a,b)=>Number(a.sizeConflict)-Number(b.sizeConflict) || b.relevance-a.relevance ||
    a.record.id.localeCompare(b.record.id));
  const lead=ranked[0]?.relevance ?? 0;
  for (const r of ranked) {
    if (seen.has(r.record.family)) continue;
    seen.add(r.record.family);
    const {id,title,publisher,designer,category,subcategory,format,source,pdf,svg,sizes,description,pieceCount,approximate,
      pieces,fabrics,notions,outlines,positive,titleTokens}=r.record;
    const relevance=round(100*r.relevance);
    matches.push({id,title,publisher,designer,category,subcategory,format,source,pdf,svg:Boolean(svg),relevance,sizes,description,
      pieceCount,approximate,pieces,fabrics,notions,observed:positive,titleTerms:terms.filter(t=>titleTokens.includes(t)),
      confirmed:r.confirmed,conflicting:r.conflicting,unconfirmed:r.unconfirmed,sizeConflict:r.sizeConflict,
      profile:r.profile ? {label:r.profile.label, values:r.comparable} : undefined,
      outlines:Object.entries(outlines).map(([name,{role,width,height,perimeter}])=>({name,role,width,height,perimeter})),
      draft:r.relevance>=.72*lead ? draftOption(index,r.record,measures,request.description,relevance,r.sizeConflict,r.conflicting,r.unconfirmed) : undefined,
    });
    if (matches.length===top) break;
  }
  return matches;
}

const ratio=(a:number,b:number)=>Math.min(a,b)/Math.max(a,b);
const round=(value:number)=>Math.round(value*100)/100;
const average=(values:number[])=>values.length ? round(100*values.reduce((a,b)=>a+b,0)/values.length) : null;
function overlap(a: Record<string,number>, b: Record<string,number>) {
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  let intersection=0, union=0;
  for (const key of keys) {
    const x=Object.hasOwn(a,key) ? a[key] : 0;
    const y=Object.hasOwn(b,key) ? b[key] : 0;
    intersection+=Math.min(x,y);union+=Math.max(x,y);
  }
  return union ? intersection/union : null;
}

function cyclic(a: number[], b: number[]) {
  if (a.length!==b.length || a.length<3 || a.length>64) return;
  const xTotal=a.reduce((sum,n)=>sum+n,0), yTotal=b.reduce((sum,n)=>sum+n,0);
  if (xTotal<=0 || yTotal<=0) return;
  const x=a.map(n=>n/xTotal), y=b.map(n=>n/yTotal);
  let best=1;
  for (const order of [y,[...y].reverse()]) {
    for (let offset=0;offset<y.length;offset++) {
      best=Math.min(best,x.reduce((d,n,i)=>d+Math.abs(n-order[(i+offset)%y.length]),0)/2);
    }
  }
  return 1-best;
}

export function compareCorpus(a:ComparisonRecord,b:ComparisonRecord,weights:CorpusIndex['weights']):CorpusComparison {
  const boxes:number[]=[], perimeters:number[]=[], seams:number[]=[];
  for (const [name,x] of Object.entries(a.outlines)) {
    const y=Object.hasOwn(b.outlines,name) ? b.outlines[name] : undefined;
    if (!y || x.role!==y.role || [x.side,y.side].includes('fold') && [x.side,y.side].includes('printed_template')) continue;
    const short=ratio(Math.min(x.width,x.height),Math.min(y.width,y.height));
    const long=ratio(Math.max(x.width,x.height),Math.max(y.width,y.height));
    boxes.push(Math.sqrt(short*long));
    const segments=a.design && a.design===b.design && x.basis===y.basis ? cyclic(x.segments,y.segments) : undefined;
    const perimeter=ratio(x.perimeter,y.perimeter);
    perimeters.push(segments===undefined ? perimeter : .8*perimeter+.2*segments);
  }
  for (const [name,value] of Object.entries(a.stitch)) if (Object.hasOwn(b.stitch,name)) seams.push(ratio(value,b.stitch[name]));
  const construction=a.positive.length && b.positive.length
    ? a.positive.filter(feature=>b.positive.includes(feature)).length/new Set([...a.positive,...b.positive]).size
    : a.positive.some(t=>b.negative.includes(t)) || b.positive.some(t=>a.negative.includes(t)) ? 0 : null;
  const names=Object.keys(a.pieceNames).length && Object.keys(b.pieceNames).length ? overlap(a.pieceNames,b.pieceNames) : null;
  const scores={
    piece_count:a.pieceCount && b.pieceCount ? round(100*ratio(a.pieceCount,b.pieceCount)) : null,
    piece_names:names===null ? null : round(100*names),
    construction:construction===null ? null : round(100*construction),
    bounding_boxes:average(boxes),printed_edge_lengths:average(perimeters),tagged_seams:average(seams),
  };
  let coverage=0, weighted=0;
  for (const [key,score] of Object.entries(scores)) {
    if (score===null) continue;
    coverage+=weights[key];
    weighted+=weights[key]*score;
  }
  return {similarity:coverage ? round(weighted/coverage) : null,coverage:round(coverage*100)/100,scores,outlinePairs:boxes.length};
}
