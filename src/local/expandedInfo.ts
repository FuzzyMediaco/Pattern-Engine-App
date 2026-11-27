import type { RecipeInfo } from './recipeInfo';

type Details = [category: string, description: string, fabric: string, closure: string];
interface Family {
  id: string;
  name: string;
  match: RegExp;
  details: Details;
  size: [number, number, number?];
  head?: boolean;
}

const families = [
  {
    id: 'bolster',
    name: 'Cylindrical bolster',
    match: /\b(bolster|neck roll)\b/i,
    size: [500, 180],
    details: [
      'Home',
      'Developed cylindrical wall with two circular ends',
      'Cotton twill',
      'Ladder-stitched opening',
    ],
  },
  {
    id: 'boxed-cushion',
    name: 'Boxed cushion',
    match: /\bbox(?:ed)? (?:seat )?cushion\b/i,
    size: [450, 400, 70],
    details: ['Home', 'Top and bottom joined to a fitted perimeter band', 'Canvas', 'Zipper'],
  },
  {
    id: 'placemat',
    name: 'Reversible placemat or coaster',
    match: /\b(placemat|place mat|coaster)s?\b/i,
    size: [430, 300],
    details: ['Home', 'Two turned layers with a topstitched edge', 'Quilting cotton', 'Turned edge'],
  },
  {
    id: 'curtain',
    name: 'Lined rod-pocket café curtain',
    match: /\b(caf[ée] curtain|rod[- ]pocket curtain)s?\b/i,
    size: [650, 500],
    details: [
      'Home',
      'Lined rectangular panel with openings for a curtain rod',
      'Cotton voile',
      'Rod pocket',
    ],
  },
  {
    id: 'cozy',
    name: 'French-press wrap cozy',
    match: /\b(?:french press|french-press|cafeti[eè]re).{0,14}co[sz](?:y|ie)\b/i,
    size: [360, 150],
    details: [
      'Home',
      'Faced adjustable wrap with hook-and-loop tape',
      'Quilted cotton',
      'Hook and loop',
    ],
  },
  {
    id: 'headband',
    name: 'Tie headband',
    match: /\b(?:tie[- ]?(?:on )?)?headband\b/i,
    size: [820, 65],
    details: ['Accessories', 'Shaped reversible band with self-tie ends', 'Cotton lawn', 'Ties'],
  },
  {
    id: 'wrap-belt',
    name: 'Self-tie wrap belt',
    match: /\b(?:wrap|obi|sash) belt\b/i,
    size: [1700, 100],
    details: ['Accessories', 'Wide centre panel tapering to two integral ties', 'Cotton twill', 'Ties'],
  },
  {
    id: 'triangle-ball',
    name: 'Four-panel triangle play ball',
    match: /\b(?:triangle|triangular|tetrahedral)(?: play)? ball\b/i,
    size: [170, 139],
    details: [
      'Soft toy',
      'Equilateral base and three matching side faces',
      'Quilting cotton',
      'Ladder-stitched opening',
    ],
  },
  {
    id: 'snake',
    name: 'Tapered stuffed snake',
    match: /\b(?:plush |stuffed |toy )?snake(?: plush| soft toy)?\b/i,
    size: [650, 95],
    details: [
      'Soft toy',
      'Two longitudinal panels taper to a tail',
      'Cotton velour',
      'Ladder-stitched opening',
    ],
  },
  {
    id: 'bucket-hat',
    name: 'Bucket hat with faced brim',
    match: /\bbucket hat\b/i,
    size: [295, 90],
    head: true,
    details: [
      'Accessories',
      'Cylindrical crown and two-layer annular brim',
      'Cotton twill',
      'Measured head opening',
    ],
  },
  {
    id: 'beret',
    name: 'Flat beret',
    match: /\bberet\b/i,
    size: [285, 28],
    head: true,
    details: [
      'Accessories',
      'Disk crown, shaped underside and folded head band',
      'Wool flannel',
      'Measured head opening',
    ],
  },
] as const satisfies readonly Family[];

export type ExpandedId = (typeof families)[number]['id'];
export const expandedRecipeInfo: RecipeInfo[] = families.map((f) => ({
  id: f.id,
  name: f.name,
  dimensions: f.size.length === 3 ? ['width', 'height', 'depth'] : ['width', 'height'],
  measurements: 'head' in f ? ['head'] : [],
  options: [],
  features: [],
  defaultScaleMm: {
    width: f.size[0],
    height: f.size[1],
    ...('2' in f.size ? { depth: Number(f.size[2]) } : {}),
  },
}));
export const expandedDetails: Record<string, Details> = Object.fromEntries(
  families.map((f) => [f.id, f.details]),
);
export const expandedIds = (category: string) =>
  families.filter((f) => f.details[0] === category).map((f) => f.id);
export const matchExpanded = (name: string) => families.find((f) => f.match.test(name))?.id;
export function isExpanded(id?: string): id is ExpandedId {
  return families.some((f) => f.id === id);
}
