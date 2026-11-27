import { expandedRecipeInfo, matchExpanded, type ExpandedId } from './expandedInfo';
import type { ConfirmedDraftSpec } from '../types/pattern.ts';

export type RecipeId =
  | 'octopus'
  | 'plush'
  | 'tote'
  | 'backpack'
  | 'pouch'
  | 'cushion'
  | 'skirt'
  | 'roll'
  | ExpandedId;
type Dimension = 'height' | 'width' | 'depth';
export interface RecipeOption {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: 'mm' | 'count';
}
export interface RecipeInfo {
  id: RecipeId;
  name: string;
  dimensions: Dimension[];
  measurements: string[];
  options: RecipeOption[];
  features: string[];
  defaultScaleMm: { height: number; width: number; depth?: number };
}

const strapOptions = (length: number): RecipeOption[] => [
  { key: 'strapLengthMm', label: 'Strap length', value: length, min: 65, max: 1800, unit: 'mm' },
  { key: 'strapWidthMm', label: 'Finished strap width', value: 25, min: 8, max: 75, unit: 'mm' },
];

export const recipeInfo: RecipeInfo[] = [
  ...expandedRecipeInfo,
  {
    id: 'octopus',
    name: 'Gored octopus plush',
    dimensions: ['height', 'width'],
    measurements: [],
    options: [
      { key: 'limbs', label: 'Tentacles', value: 8, min: 4, max: 12, unit: 'count' },
      { key: 'gores', label: 'Head gores', value: 6, min: 4, max: 12, unit: 'count' },
    ],
    features: ['applique'],
    defaultScaleMm: { height: 250, width: 520 },
  },
  {
    id: 'plush',
    name: 'Two-panel stuffed toy',
    dimensions: ['height', 'width'],
    measurements: [],
    options: [],
    features: ['ears', 'applique'],
    defaultScaleMm: { height: 240, width: 160 },
  },
  {
    id: 'tote',
    name: 'Boxed tote',
    dimensions: ['height', 'width', 'depth'],
    measurements: [],
    options: strapOptions(600),
    features: ['pocket', 'lining', 'zipper', 'applique'],
    defaultScaleMm: { height: 340, width: 320, depth: 90 },
  },
  {
    id: 'backpack',
    name: 'Soft daypack',
    dimensions: ['height', 'width', 'depth'],
    measurements: [],
    options: strapOptions(650),
    features: ['pocket', 'lining', 'zipper', 'applique'],
    defaultScaleMm: { height: 380, width: 270, depth: 100 },
  },
  {
    id: 'pouch',
    name: 'Boxed pouch',
    dimensions: ['height', 'width', 'depth'],
    measurements: [],
    options: strapOptions(250),
    features: ['lining', 'pocket', 'straps', 'drawstring', 'applique'],
    defaultScaleMm: { height: 120, width: 180, depth: 50 },
  },
  {
    id: 'cushion',
    name: 'Cushion cover',
    dimensions: ['height', 'width'],
    measurements: [],
    options: [],
    features: ['zipper', 'pocket', 'lining', 'applique'],
    defaultScaleMm: { height: 400, width: 400 },
  },
  {
    id: 'skirt',
    name: 'Gathered elastic-waist skirt',
    dimensions: ['height', 'width'],
    measurements: ['waist', 'hip'],
    options: [],
    features: ['pocket', 'lining', 'applique'],
    defaultScaleMm: { height: 600, width: 510 },
  },
  {
    id: 'roll',
    name: 'Roll-up organiser',
    dimensions: ['height', 'width'],
    measurements: [],
    options: [{ key: 'slotCount', label: 'Tool slots', value: 6, min: 2, max: 24, unit: 'count' }],
    features: ['applique'],
    defaultScaleMm: { height: 280, width: 430 },
  },
];
export function getRecipeInfo(id?: string): RecipeInfo | undefined {
  return recipeInfo.find((recipe) => recipe.id === id);
}
export function inferRecipeId(name: string): RecipeId | undefined {
  const expanded = matchExpanded(name);
  if (expanded) return expanded;
  if (/octopus|cephalopod|tentacle/i.test(name)) return 'octopus';
  if (/backpack|rucksack|daypack|knapsack/i.test(name)) return 'backpack';
  if (/roll.?up|tool.?roll|brush.?roll|wrap.?case|organizer|organiser/i.test(name)) return 'roll';
  if (/pouch|pencil.?case|cosmetic.?bag|dopp/i.test(name)) return 'pouch';
  if (/tote|handbag|carryall|shopping.?bag|bag/i.test(name)) return 'tote';
  if (/pillow|cushion/i.test(name)) return 'cushion';
  if (/skirt/i.test(name)) return 'skirt';
  if (/plush|stuffed|soft toy|animal|bear|bunny|rabbit|doll|cat toy|creature/i.test(name))
    return 'plush';
}

export function minimumDimension(id: string, dimension: string): number {
  if (dimension === 'depth') return 0;
  // A folded beret band is much narrower than a hat crown or body panel.
  return id === 'beret' && dimension === 'height' ? 10 : 25;
}

export function validateRecipeSpec(
  spec: ConfirmedDraftSpec,
  info = getRecipeInfo(spec.constructionId),
): void {
  if (!info) return;
  const check = (value: unknown, label: string, min: number, max: number, integer = false) => {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    ) {
      throw new Error(
        `Enter ${label} between ${min} and ${Math.floor(max)}${integer ? ' as a whole number' : ' mm'}.`,
      );
    }
  };
  for (const dimension of info.dimensions) {
    const v = spec.scaleMm?.[dimension];
    if (dimension === 'depth' && v == null) continue;
    const max =
      dimension === 'depth'
        ? Math.min(1200, 0.8 * spec.scaleMm.width, 0.8 * spec.scaleMm.height)
        : 3500;
    check(v, dimension, minimumDimension(info.id,dimension), max);
  }
  check(spec.seamAllowanceMm, 'seam allowance', 1, 35);
  if (info.id === 'beret' || info.id === 'bucket-hat') {
    check(spec.measurements?.head, 'head circumference', 350, 750);
    const openingDiameter = (spec.measurements!.head + 8) / Math.PI;
    if (spec.scaleMm.width <= openingDiameter)
      throw new Error('The outer diameter must exceed the diameter of the head opening.');
  }
  if (info.id === 'skirt') {
    check(spec.measurements?.waist, 'body waist circumference', 200, 2400);
    check(spec.measurements?.hip ?? spec.measurements?.hips, 'body hip circumference', 200, 3000);
  }
  for (const option of info.options) {
    const value = spec.options?.[option.key];
    if (value != null)
      check(value, option.label.toLowerCase(), option.min, option.max, option.unit === 'count');
  }
  if (spec.options?.fabricWidthMm !== undefined)
    check(spec.options.fabricWidthMm, 'usable fabric width', 250, 3500);
}
