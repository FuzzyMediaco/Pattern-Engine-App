import { z } from 'zod';
import type { SavedDesign } from './protocol';
import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../types/pattern';
import { getCatalogDesign } from '../local/catalogInfo';
import referenceBodies from '../../docs/qa/campaign-bodies.json';

const apparelFoundations = ['simon','teagan','hugo','sven','paco','sandy'] as const;
const referenceBlock = z.enum(['A','B']);

/** Parameters adapt the pinned CAD foundations. The named bodies are
 * reproducible fitting examples with their own measured profiles. */
export const catalogPlanSchema = z.object({
  kind: z.literal('catalog'),
  selection: z.discriminatedUnion('foundation', [
    z.object({
      foundation: z.literal('hi'),
      scalePercent: z.number().min(5).max(500),
    }).strict(),
    z.object({
      foundation: z.literal('jaeger'),
      referenceBlock,
      buttons: z.enum(['1','2','3']),
      chestEasePercent: z.number().min(-4).max(20),
      waistEasePercent: z.number().min(8).max(25),
      hipsEasePercent: z.number().min(8).max(20),
      lengthBonusPercent: z.number().min(10).max(25),
    }).strict(),
    z.object({
      foundation: z.enum(apparelFoundations), referenceBlock,
      easePercent: z.number().min(0).max(35).optional(),
      lengthBonusPercent: z.number().min(-20).max(100).optional(),
      pocket: z.boolean().optional(),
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
  const shark = selection.foundation === 'hi';
  const blazer = selection.foundation === 'jaeger';
  const knit = ['hugo','paco','teagan','sven'].includes(selection.foundation);
  const fabricCompatible = shark ? ['cotton', 'fleece', 'minky']
    : blazer ? ['cotton', 'linen', 'denim', 'wool']
    : knit ? ['cotton'] : ['cotton', 'linen', 'denim', 'wool', 'twill', 'satin', 'taffeta'];
  if (!fabricCompatible.includes(plan.material)) {
    throw Error(shark ? 'Choose a low-stretch plush fabric for the shark.'
      : knit ? 'This foundation uses a cotton knit with crosswise stretch.'
      : 'Choose a woven fabric suited to this garment.');
  }
  const reference = shark ? undefined : referenceBodies[selection.referenceBlock] as Record<string,number>;
  const measurements = reference && Object.fromEntries(catalog.measurements.map(key => [key, reference[key]]));
  const options: NonNullable<ConfirmedDraftSpec['options']> = shark ? {size: selection.scalePercent}
    : blazer ? {buttons: selection.buttons,chestEase: selection.chestEasePercent,waistEase: selection.waistEasePercent,
      hipsEase: selection.hipsEasePercent,lengthBonus: selection.lengthBonusPercent}
    : {};
  if (!shark && !blazer) {
    const easeKey = selection.foundation==='paco'?'seatEase':'chestEase';
    const pocketKey = selection.foundation==='paco'?'frontPockets':'chestPocket';
    for (const [key,value] of [[easeKey,selection.easePercent],['lengthBonus',selection.lengthBonusPercent],[pocketKey,selection.pocket]] as const) {
      if (value===undefined) continue;
      const field=catalog.options.find(item=>item.key===key);
      if (!field || (typeof value==='number' && (value<(field.min??value) || value>(field.max??value))))
        throw Error('The '+catalog.name+' foundation does not support that '+key+' setting.');
      options[key]=value;
    }
  }
  const sizing = shark ? 'Hi shark at '+selection.scalePercent+'% of the foundation size'
    : 'Fitting sample '+selection.referenceBlock+' · '+catalog.name;
  return {
    constructionId: selection.foundation, cloudDesign: design, objectName: plan.name,
    category: shark ? 'Plush' : 'Clothing', subSilhouette: catalog.info,
    primaryColor: plan.color, targetDimensionsSummary: sizing, scaleMm: {...plan.dimensions},
    unitSystem, baseSize: shark ? selection.scalePercent+'%' : 'Reference '+selection.referenceBlock,
    seamAllowanceMm: prior?.constructionId === selection.foundation ? prior.seamAllowanceMm : catalog.defaultSa,
    fabricType: knit ? (selection.foundation==='teagan'?'Cotton jersey':'Cotton French terry knit') : plan.material, closures: blazer || selection.foundation==='simon' ? ['buttons'] : [], gradingStyle: 'single-size', sourceType,
    ...(measurements && {measurements}), options: {...options, fabricWidthMm: prior?.options?.fabricWidthMm ?? 1500},
    proficiencyLevel: prior?.proficiencyLevel ?? 6,
    additionalNotes: shark ? 'Hi plush construction. Make a sample to assess the actual stuffed shape and size.'
      : 'Uses a reference block. Check all body measurements and sew a fitting sample before cutting final fabric.',
  };
}
