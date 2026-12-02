import {z} from 'zod';
import {intakeDecisionSchema} from '../src/ai/protocol';

const countOrRatio=['appendageCount','maxReachToHeight','minReachToHeight','minWidthToHeight','embroideryCount','eyeCount','corners'] as const;
const flags=['pairedEyes','hasSmile','roundEnds','broadRoundBody','thickLimbs','inwardLimbTips',
  'contrastUnderside','externalPocket','reinforce'] as const;

/** One optional field per sewing goal makes some vendor grammars enumerate
 * an exponential set of object shapes. Four required, typed lists express
 * the same sparse checks. Explicit false and an omitted goal stay distinct. */
const packedChecks=z.object({
  quantities:z.array(z.object({name:z.enum(countOrRatio),value:z.number()}).strict()).max(countOrRatio.length),
  flags:z.array(z.object({name:z.enum(flags),value:z.boolean()}).strict()).max(flags.length),
  choices:z.array(z.object({name:z.literal('enclosureBase'),value:z.enum(['open','filled'])}).strict()).max(1),
  ranges:z.array(z.object({name:z.literal('widestSection'),min:z.number(),max:z.number()}).strict()).max(1),
}).strict().describe('List only goals evidenced in the brief, references or confirmed project. Use empty lists for inapplicable goals. Each name appears at most once.');

export const packedIntakeSchema=intakeDecisionSchema.extend({checks:packedChecks});

export function unpackIntake(value:unknown) {
  const result=packedIntakeSchema.safeParse(value);
  // Reject malformed lists even if the response happens to resemble the
  // canonical local form. The regular validation retry names the checks field.
  if(!result.success)return value && typeof value==='object' ? {...value,checks:null} : value;
  const {quantities,flags,choices,ranges}=result.data.checks;
  const entries:[string,unknown][]=[...quantities,...flags,...choices].map(({name,value})=>[name,value]);
  for(const {name,min,max} of ranges)entries.push([name,{min,max}]);
  if(new Set(entries.map(([name])=>name)).size!==entries.length)return {...result.data,checks:null};
  return {...result.data,checks:Object.fromEntries(entries)};
}
