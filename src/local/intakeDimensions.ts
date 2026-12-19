import type { UnitSystem } from '../types/pattern';

const quantity = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`;
const unit = String.raw`(?:inches|inch|in\b|["″]|millimet(?:er|re)s?|mm\b|centimet(?:er|re)s?|cm\b|feet|foot|ft\b|['′])`;

// Match a complete numeric measurement before interpreting its units. The
// confirmed-size parser needs one extra decimal of precision after conversion.
export { quantity as lengthQuantity };
// A voice transcript may retain number words. Normalize an entire explicit
// distance or leave it alone. Do not turn quantities ("two pockets") into
// body measurements or parse the last word of a larger unsupported number.
const ones='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const cardinal=[...ones,...tens,'hundred','thousand','point'].join('|');
const spokenDistance=new RegExp('\\b((?:'+cardinal+')(?:[ -]+(?:'+cardinal+'|and|a|half|quarter)){0,12})(?=[ -]+(?:inches|inch|millimet(?:er|re)s?|centimet(?:er|re)s?|mm|cm|feet|foot)\\b)','gi');
function under100(words:string[]){
  if(words.length===1&&ones.includes(words[0]))return ones.indexOf(words[0]);
  const t=tens.indexOf(words[0]);
  if(t<0)return;
  if(words.length===1)return (t+2)*10;
  const o=ones.indexOf(words[1]);
  if(words.length===2&&o>0&&o<10)return (t+2)*10+o;
}
function spokenSize(raw:string,words:string,offset:number,phrase:string){
  if(/(?:\b(?:thousand|million|minus|negative|point|between|to|about|roughly|approximately|from)\s+[\w -]*\band|\d|\d\s+point)[ -]+$/i.test(phrase.slice(0,offset)))return raw;
  const tokens=words.toLowerCase().split(/[ -]+/);
  let n=0;
  if(tokens[1]==='hundred'){
    const h=ones.indexOf(tokens[0]);
    if(h<=0||h>9)return raw;
    n=h*100;tokens.splice(0,2);
    if(tokens[0]==='and')tokens.shift();
  }
  if(!tokens.length)return String(n);
  const tail=tokens.findIndex(w=>w==='and'||w==='point');
  const count=under100(tail<0?tokens:tokens.slice(0,tail));
  if(count===undefined)return raw;
  n+=count;
  if(tail===-1)return String(n);
  const remaining=tokens.slice(tail+1);
  if(tokens[tail]==='and'){
    const suffix=remaining.join(' ');
    if(suffix==='a half'||suffix==='one half')return String(n+.5);
    if(suffix==='a quarter'||suffix==='one quarter')return String(n+.25);
  }else if(remaining.length&&remaining.every(x=>ones.indexOf(x)>=0&&ones.indexOf(x)<=9)){
    return n+'.'+remaining.map(x=>ones.indexOf(x)).join('');
  }
  return raw;
}
// Convert typographic fractions (e.g. 12½) and mixed inch notation (12-1/2)
// before matching. A slash must never make the denominator a separate size.
export function normalizeFractions(text: string) {
  return text.replace(spokenDistance,spokenSize).replace(/[¼½¾⅐-⅞]/gu, c => ' '+c.normalize('NFKC'))
    .replace(/(\d)\s*[⁄/]\s*(?=\d)/gu, '$1/')
    .replace(/(\d)-(?=\d+\/\d+)/g, '$1 ');
}

export function lengthNumber(value: string): number {
  return value
    .trim()
    .split(/\s+/)
    .reduce((total, term) => {
      const [num, den] = term.split('/').map(Number);
      return total + (den === undefined ? num : num / den);
    }, 0);
}

export function lengthMm(value: string, suffix: string | undefined, fallback: UnitSystem): number {
  const number = lengthNumber(value);
  const u = (suffix || fallback).toLowerCase();
  const factor = /^(cm|centi)/.test(u)
    ? 10
    : /^(mm|milli)/.test(u)
      ? 1
      : /^(ft|foot|feet|'|′)/.test(u)
        ? 304.8
        : 25.4;
  return Math.round(number * factor * 100) / 100;
}

export function mmPerUnit(units:UnitSystem):number {
  return units==='in' ? 25.4 : units==='cm' ? 10 : 1;
}

export function formatLength(value: number, units: UnitSystem): string {
  return `${Number((value/mmPerUnit(units)).toFixed(2))} ${units}`;
}

export function namedLength(text: string, names: string, units: UnitSystem): number | undefined {
  text = normalizeFractions(text);
  const before = new RegExp(
    String.raw`\b(?:${names})\b(?:\s+(?:of|is|to|at|about|measures?))?\s*[:=]?\s*(${quantity})[ -]*(${unit})?`,
    'i',
  ).exec(text);
  const after = new RegExp(
    String.raw`\b(${quantity})[ -]*(${unit})?\s*(?:in\s+)?(?:${names})\b`,
    'i',
  ).exec(text);
  const match = before || after;
  return match ? lengthMm(match[1], match[2], units) : undefined;
}

export function dimensionsInText(text: string, units: UnitSystem) {
  text = normalizeFractions(text);
  const values: { width?: number; height?: number; depth?: number } = {};
  const dim = String.raw`(${quantity})[ -]*(${unit})?`;
  const tuple = new RegExp(String.raw`\b${dim}\s*[x×]\s*${dim}(?:\s*[x×]\s*${dim})?`, 'i').exec(text);
  if (tuple) {
    const shared = tuple[6] || tuple[4] || tuple[2] || units;
    values.width = lengthMm(tuple[1], tuple[2] || shared, units);
    values.height = lengthMm(tuple[3], tuple[4] || shared, units);
    if (tuple[5]) values.depth = lengthMm(tuple[5], tuple[6] || shared, units);
  }
  const dimensions = {
    width: ['width', 'wide|across'],
    height: ['height|length', 'tall|high|long'],
    depth: ['depth', 'deep'],
  };
  // Named dimensions take precedence over a dimension tuple. Exclude dimensions of components.
  const body = text.replace(
    /\b(?:strap|arm|sleeve|pocket|ear|leg|cuff|body|garment|inseam|hem)\s+(?:length|width|depth|height)\b[^,;]*?(?=(?:\s+and\b|,|;|$))/gi,
    '',
  );
  for (const key of ['width', 'height', 'depth'] as const) {
    const [nouns, adjectives] = dimensions[key];
    const trailing = new RegExp(
      String.raw`\b(${quantity})[ -]*(${unit})?\s*(?:${adjectives})\b`,
      'i',
    ).exec(body);
    const mm = trailing ? lengthMm(trailing[1], trailing[2], units) : namedLength(body, nouns, units);
    if (mm !== undefined) values[key] = mm;
  }
  return values;
}

export function singleLength(text: string, units: UnitSystem): number | undefined {
  text = normalizeFractions(text);
  const match = new RegExp(String.raw`^\s*(${quantity})[ -]*(${unit})?\s*$`, 'i').exec(text);
  return match ? lengthMm(match[1], match[2], units) : undefined;
}

export function projectLength(text: string) {
  text = normalizeFractions(text);
  return new RegExp(String.raw`\b(${quantity})[ -]*(${unit})`, 'i').exec(text);
}

// A stock measurement lives on the roll. Keep the range of its words
// so the same number cannot also override a finished width or height.
export function clothWidths(source:string,units:UnitSystem){
  const cloth=String.raw`(?:(?:usable|washed|available)\s+)?(?:fabric|cloth|roll(?:\s+of\s+(?:fabric|cloth))?)`;
  const number=String.raw`(\b${quantity})[ -]*(${unit}|[”]|m(?:et(?:er|re)s?)?\b|y(?:d|ard)s?\b)`;
  const width=String.raw`(?:wide|in\s+width)\b`;
  const patterns=[
    String.raw`\b${cloth}\s+width(?:\s+(?:of|is|to|at|measures?))?\s*[:=]?\s*${number}?`,
    String.raw`\bwidth\s+of\s+(?:my\s+|the\s+)?${cloth}(?:\s+(?:is|to|at))?\s*[:=]?\s*${number}?`,
    String.raw`\b${cloth}\s+(?:(?:that(?:'s| is)|is|measures?|at)\s+)?${number}[ -]*${width}`,
    String.raw`${number}[ -]*${width}\s+${cloth}\b`,
  ];
  return patterns.flatMap(pattern=>Array.from(source.matchAll(new RegExp(pattern,'gi')),m=>({
    from:m.index,to:m.index+m[0].length,
    mm:/^m(?:et(?:er|re)s?)?$/i.test(m[2])?lengthNumber(m[1])*1000:
      /^y/i.test(m[2])?lengthNumber(m[1])*914.4:lengthMm(m[1],m[2],units)
  }))).sort((a,b)=>a.from-b.from);
}
