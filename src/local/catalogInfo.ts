// A compact manifest lets intake run without loading a second copy of the drafting worker.
// catalog.test.ts verifies it against the pinned construction engine.
import metadata from './catalogMetadata.json';

export interface CatalogOption {
  key: string;
  label: string;
  value: number | boolean | string;
  unit: 'mm' | 'degrees' | '%' | 'count' | 'select' | 'boolean';
  min?: number;
  max?: number;
  choices?: string[];
}

export interface CatalogDesign {
  id: string;
  name: string;
  group: string;
  fabric: string;
  info: string;
  measurements: string[];
  options: CatalogOption[];
  defaultSa: number;
  source?: string;
}

const matchers: [string, RegExp][] = [
  ['tracksuit', /\b(track\s?suit|sweat\s?suit|hoodie and joggers)\b/i],
  ['jaeger', /\b(jaeger|tailored jacket|suit jacket|sport[s ]?coat|blazer)\b/i],
  ['kimono', /\b(kimono|wrap robe|bathrobe|robe)\b/i],
  ['tamiko', /\b(tamiko|zero[ -]waste top)\b/i],
  ['simon', /\b(simon|button[ -]down|button[ -]up|dress shirt|collared shirt)\b/i],
  ['teagan', /\b(teagan|t[ -]?shirt|tee(?: shirt)?)\b/i],
  ['hugo', /\b(hugo|hoodie|hooded sweatshirt)\b/i],
  ['sven', /\b(sven|sweatshirt|crewneck pullover)\b/i],
  ['paco', /\b(paco|joggers?|trousers?|sweatpants)\b/i],
  ['sandy', /\b(sandy|circle skirt)\b/i],
  ['glove', /\b(stretch gloves?|gloves?)\b/i],
  ['octoplushy', /\b(octoplushy|freesewing octopus)\b/i],
  ['hi', /\b(shark|hi plush)\b/i],
  ['panel', /\b(custom (?:pieces?|panels?|polygons?)|polygon pieces?|authored pieces?)\b/i],
];

export const neckbandOptions: CatalogOption[] = [
  {
    key: 'neckbandRatio',
    label: 'Neckband length relative to the neckline',
    unit: '%',
    value: 90,
    min: 70,
    max: 100,
  },
  {
    key: 'neckbandWidth',
    label: 'Finished neckband width',
    unit: 'mm',
    value: 15,
    min: 8,
    max: 35,
  },
];
const nativeDesigns = metadata.designs as CatalogDesign[];
export const catalogDesigns: CatalogDesign[] = nativeDesigns.map((d) => {
  if (d.id === 'tracksuit') {
    const options = ['hugo', 'paco'].flatMap((id) => {
      const garment = id === 'hugo' ? 'Hoodie' : 'Joggers';
      return nativeDesigns
        .find((part) => part.id === id)!
        .options.map((field) => ({
          ...field,
          key: id + '.' + field.key,
          label: garment + ' · ' + field.label,
        }));
    });
    return { ...d, options };
  }
  if (['teagan', 'sven'].includes(d.id))
    return {
      ...d,
      measurements: [...new Set([...d.measurements, 'head'])],
      options: [...d.options, ...neckbandOptions],
    };
  if (d.id === 'tamiko') return { ...d, measurements: [...new Set([...d.measurements, 'head'])] };
  return d;
});

export function getCatalogDesign(id?: string) {
  return catalogDesigns.find((d) => d.id === id);
}

export function matchCatalogDesign(text: string) {
  return matchers.find(([, pattern]) => pattern.test(text))?.[0];
}

export function catalogMeasurement(key: string) {
  const degrees = key === 'shoulderSlope';
  const [label, help] = (metadata.measurements as Record<string, string[]>)[
    key === 'hip' ? 'hips' : key
  ] || [key, 'Enter the measured length.'];
  return {
    label,
    help,
    unit: degrees ? ('degrees' as const) : ('mm' as const),
    min: degrees ? 0 : 10,
    max: degrees ? 45 : 3500,
  };
}
