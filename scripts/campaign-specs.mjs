import { readFileSync } from 'node:fs';

export const briefs = JSON.parse(readFileSync(new URL('../docs/qa/campaign-briefs.json', import.meta.url)));
export const bodies = JSON.parse(readFileSync(new URL('../docs/qa/campaign-bodies.json', import.meta.url)));
const catalog = JSON.parse(readFileSync(new URL('../src/local/catalogMetadata.json', import.meta.url)));
const groups = [
  'Tops and outer layers',
  'Lower body',
  'Bags and cases',
  'Accessories and utility',
  'Home',
  'Plush',
];
export const groupOf = (id) => groups[[10, 18, 26, 32, 42, 50].findIndex((n) => Number(id.slice(1)) <= n)];
export function makeSpec(brief, profile = brief.profile, level) {
  const design = catalog.designs.find((d) => d.id === brief.construction);
  const i = Number(brief.id.slice(1)) - 1;
  const sizes = !['hi', 'octoplushy'].includes(brief.construction);
  const measurements = profile && sizes ? { ...bodies[profile] } : undefined;
  const dims = { width: brief.width ?? 400, height: brief.height ?? 550 };
  if (brief.depth !== undefined) dims.depth = brief.depth;
  const size = measurements ? 'Body ' + profile : 'Custom';
  return {
    constructionId: brief.construction,
    objectName: brief.object,
    category: groupOf(brief.id),
    subSilhouette: brief.object,
    primaryColor: 'Plum',
    unitSystem: 'mm',
    baseSize: size,
    scaleMm: dims,
    targetDimensionsSummary: design
      ? measurements
        ? 'Measured body ' + profile
        : 'Design size ' + (brief.options?.size ?? 100) + '%'
      : Object.entries(dims)
          .map(([key, n]) => key + ' ' + n + ' mm')
          .join(', '),
    seamAllowanceMm: brief.allowance ?? design?.defaultSa ?? 10,
    fabricType: brief.fabric,
    closures: brief.closures || [],
    features: brief.features || [],
    gradingStyle: 'single-size',
    sourceType: 'prompt',
    proficiencyLevel: level ?? [1, 4, 7, 10][i % 4],
    additionalNotes: '',
    measurements,
    options: { fabricWidthMm: 1500, ...brief.options },
  };
}
export const cases = briefs.flatMap((brief) => {
  const primary = { id: brief.id, path: brief.id, slot: 'primary', spec: makeSpec(brief) };
  if (Number(brief.id.slice(1)) > 18) return [primary];
  const size = brief.profile === 'A' ? 'B' : 'A';
  return [
    primary,
    { id: brief.id, path: brief.id + '/alternate-size', slot: 'alternate', spec: makeSpec(brief, size) },
  ];
});
