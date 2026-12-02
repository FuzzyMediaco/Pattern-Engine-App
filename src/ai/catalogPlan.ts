import { z } from 'zod';
import type { SavedDesign } from './protocol';
import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../types/pattern';
import { getCatalogDesign } from '../local/catalogInfo';
import referenceBodies from '../../docs/qa/campaign-bodies.json';

/** These parameters match the options of the pinned Hi and Jaeger CAD engines.
 * The reference blocks are named, reproducible example bodies, not estimated user measurements. */
export const catalogPlanSchema = z.object({
  kind: z.literal('catalog'),
  selection: z.discriminatedUnion('foundation', [
    z.object({
      foundation: z.literal('hi'),
      scalePercent: z.number().min(5).max(500),
    }).strict(),
    z.object({
      foundation: z.literal('jaeger'),
      referenceBlock: z.enum(['A', 'B']),
      buttons: z.enum(['1','2','3']),
      chestEasePercent: z.number().min(-4).max(20),
      waistEasePercent: z.number().min(8).max(25),
      hipsEasePercent: z.number().min(8).max(20),
      lengthBonusPercent: z.number().min(10).max(25),
    }).strict(),
  ]),
}).strict();

export function catalogCloudSpec(
  design: SavedDesign, unitSystem: UnitSystem, sourceType: SourceType, prior?: ConfirmedDraftSpec,
): ConfirmedDraftSpec {
  const plan = design.proposal;
  const {selection} = catalogPlanSchema.parse(plan.shape);
  if (Object.keys(design.locks).length) {
    throw Error('These foundations use a reference body or a percentage scale. Choose one of those sizing methods or a construction that supports the exact finished dimensions.');
  }
  const catalog = getCatalogDesign(selection.foundation)!;
  const blazer = selection.foundation === 'jaeger';
  const fabricCompatible = blazer ? ['cotton', 'linen', 'denim', 'wool'] : ['cotton', 'fleece', 'minky'];
  if (!fabricCompatible.includes(plan.material)) {
    throw Error(blazer ? 'Choose a woven suiting fabric for the tailored blazer.' : 'Choose a low-stretch plush fabric for the shark.');
  }
  const reference = blazer ? referenceBodies[selection.referenceBlock] as Record<string,number> : undefined;
  const measurements = reference && Object.fromEntries(catalog.measurements.map(key => [key, reference[key]]));
  const options: NonNullable<ConfirmedDraftSpec['options']> = blazer ? {
    buttons: selection.buttons, chestEase: selection.chestEasePercent, waistEase: selection.waistEasePercent,
    hipsEase: selection.hipsEasePercent, lengthBonus: selection.lengthBonusPercent,
  } : { size: selection.scalePercent };
  const sizing = blazer
    ? 'Reference body '+selection.referenceBlock+' · chest '+reference!.chest+' mm, waist '+reference!.waist+' mm, hips '+reference!.hips+' mm'
    : 'Hi shark at '+selection.scalePercent+'% of the foundation size';
  return {
    constructionId: selection.foundation, cloudDesign: design, objectName: plan.name,
    category: blazer ? 'Clothing' : 'Plush', subSilhouette: catalog.info,
    primaryColor: plan.color, targetDimensionsSummary: sizing, scaleMm: {...plan.dimensions},
    unitSystem, baseSize: blazer ? 'Reference '+selection.referenceBlock : selection.scalePercent+'%',
    seamAllowanceMm: prior?.constructionId === selection.foundation ? prior.seamAllowanceMm : catalog.defaultSa,
    fabricType: plan.material, closures: blazer ? ['buttons'] : [], gradingStyle: 'single-size', sourceType,
    ...(measurements && {measurements}), options: {...options, fabricWidthMm: prior?.options?.fabricWidthMm ?? 1500},
    proficiencyLevel: prior?.proficiencyLevel ?? 6,
    additionalNotes: blazer ? 'Uses a reference block. Check all body measurements and sew a toile before cutting final fabric.'
      : 'Hi plush construction. Make a sample to assess the actual stuffed shape and size.',
  };
}
