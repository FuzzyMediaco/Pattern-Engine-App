import type { UnitSystem } from '../types/pattern';

const quantity = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`;
const unit = String.raw`(?:inches|inch|in\b|["″]|millimet(?:er|re)s?|mm\b|centimet(?:er|re)s?|cm\b|feet|foot|ft\b|['′])`;

export function lengthMm(value: string, suffix: string | undefined, fallback: UnitSystem): number {
  const number = value
    .trim()
    .split(/\s+/)
    .reduce((total, term) => {
      const [num, den] = term.split('/').map(Number);
      return total + (den === undefined ? num : num / den);
    }, 0);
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
  const match = new RegExp(String.raw`^\s*(${quantity})[ -]*(${unit})?\s*$`, 'i').exec(text);
  return match ? lengthMm(match[1], match[2], units) : undefined;
}

export function projectLength(text: string) {
  return new RegExp(String.raw`\b(${quantity})[ -]*(${unit})`, 'i').exec(text);
}
