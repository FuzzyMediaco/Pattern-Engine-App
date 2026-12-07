import { z } from 'zod';
import {stepAnswerSchema,stepContextSchema} from './sewingStep';
import {sewingEvidenceSchema} from './sewingEvidence';
import { garmentMeasurementsSchema, garmentPlanSchema } from './garmentPlan';
import { catalogPlanSchema } from './catalogPlan';
import { bagPlanSchema } from './bagPlan';
import { cadShapeSchema, cadProgramSchema } from '../local/developable/cadSchema';

const short = z.string().trim().min(1).max(80);
const detail = z.string().trim().min(1).max(600);
const mm = z.number().min(20).max(1800);
export const designProviderSchema = z.enum(['openai', 'anthropic', 'cloudflare']);
export type DesignProvider = z.infer<typeof designProviderSchema>;

const axis = z.enum(['height', 'width', 'depth']);
const material = z.enum(['fleece', 'minky', 'felt', 'cotton', 'canvas', 'denim', 'linen', 'satin', 'twill', 'taffeta', 'wool']);
const station = z.tuple([z.number().min(0).max(1), z.number().min(.05).max(1), z.number().min(.05).max(1),
  z.number().min(-.5).max(.5), z.number().min(-.5).max(.5)]);
const limb = z.object({
  name: short, sector: z.number().int().min(0).max(11),
  center: z.number().min(.25).max(.75), root: z.number().min(0).max(1),
  reach: z.number().min(24).max(850), tip: z.number().min(.15).max(.85),
  curl: z.number().min(-155).max(155),
  shoulderMm: z.number().min(16).max(200).optional(), curlAtTip: z.boolean().optional(),
  straightLeadFraction: z.number().min(0).max(.6).optional(),
  curlPlane:z.enum(['flat','upright']).optional(),
}).strict();
const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);

export const designShapeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('surface'), sides: z.number().int().min(6).max(12),
    stations: z.array(station).min(3).max(9), limbs: z.array(limb).max(12),
    contrast: z.boolean(), undersideColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), gap: z.number().min(55).max(180),
    embroidery: z.array(z.object({name:short,style:z.enum(['circle','arc']).optional(),sector:z.number().int().min(0).max(11),
      triangle:z.number().int().min(0).max(15),frontPosition:z.object({
        lateral:z.number().min(-.85).max(.85),height:z.number().min(.04).max(.96),
      }).strict().optional(),size:z.number().min(.2).max(.7),widthMm:z.number().min(3).max(120).optional()}).strict()).max(12).optional(),
  }).strict(),
  z.object({
    kind: z.literal('enclosure'), silhouette: z.enum(['rounded', 'ellipse', 'polygon']),
    corner: z.number().min(0).max(250), contour: z.array(point).max(12),
    pocket: z.object({widthMm:z.number().min(55).max(900),heightMm:z.number().min(45).max(900),
      topInsetMm:z.number().min(12).max(1200),centerFraction:z.number().min(0).max(1),contrast:z.boolean(),
      color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()}).strict().optional(),
    base: z.enum(['open', 'filled']), reinforce: z.boolean(), gap: z.number().min(55).max(200),
  }).strict(),
  garmentPlanSchema, catalogPlanSchema, bagPlanSchema, cadShapeSchema, cadProgramSchema,
]);
export const proposalSchema = z.object({
  version: z.literal(1), name: short, material, color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  dimensions: z.object({ height: mm, width: mm, depth: mm }).strict(), shape: designShapeSchema,
}).strict();
export type Proposal = z.infer<typeof proposalSchema>;
export type Axis = z.infer<typeof axis>;

const grounding = z.object({
  observations: z.array(detail).max(6), uncertainties: z.array(detail).max(6),
}).strict();
const reviewState = z.object({
  model: short, status: z.enum(['passed', 'needs-work', 'unavailable']), findings: z.array(detail).max(6),
}).strict();
const matches = z.object({ height: mm.optional(), width: mm.optional(), depth: mm.optional() }).strict();
export const savedDesignSchema = z.object({
  version: z.literal(1), proposal: proposalSchema, locks: matches, garmentMeasurements:garmentMeasurementsSchema.optional(),
  garmentMeasuredFields:z.array(garmentMeasurementsSchema.keyof()).max(garmentMeasurementsSchema.keyof().options.length).optional(),
  provider: designProviderSchema.optional(), model: short.optional(),
  grounding, review: reviewState.optional(),
}).strict();
export type SavedDesign = z.infer<typeof savedDesignSchema>;

export const planResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('plan'), proposal: proposalSchema, grounding, makerMessage: detail.optional(), changes: z.array(detail).min(1).max(6) }).strict(),
  z.object({ kind: z.literal('question'), message: detail, choices: z.array(short).max(3), grounding, diagnostics:z.array(detail).max(3).optional() }).strict(),
  z.object({ kind: z.literal('unsupported'), message: detail, choices: z.array(short).max(3), grounding, diagnostics: z.array(detail).max(3).optional() }).strict(),
]);
export const reviewResponseSchema = z.object({
  verdict: z.enum(['pass', 'revise', 'uncertain']),
  findings: z.array(detail).min(1).max(6),
}).strict();

const image = z.object({
  mimeType: z.literal('image/jpeg'),
  base64: z.string().min(20).max(180_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
}).strict();
const designContext = z.object({
  request: z.string().trim().max(1500), prior: savedDesignSchema.optional(),
  locks: matches, units: z.enum(['mm', 'cm', 'in']),
  current: z.object({ name: short, description: detail, material: short, dimensions: matches }).strict().optional(),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: detail }).strict()).max(6),
  grounding: grounding.optional(),
}).strict();
export const designRequestSchema = z.discriminatedUnion('stage', [
  z.object({
    stage:z.literal('guide'),provider:z.enum(['openai','anthropic']),question:z.string().trim().min(1).max(700),
    step:stepContextSchema,photos:z.tuple([]),photoConsent:z.literal(false),
  }).strict(),
  z.object({
    stage: z.literal('plan'), provider: designProviderSchema.optional(), context: designContext, photoConsent: z.boolean(), photos: z.array(image).max(3),
    kernel: z.object({ id: z.uuid(), action: z.enum(['run', 'cancel']) }).strict().optional(),
  }).strict(),
  z.object({
    stage: z.literal('review'), provider: designProviderSchema.optional(), ticket: z.uuid(), context: designContext, proposal: proposalSchema,
    sewingEvidence:sewingEvidenceSchema.optional(), renders: z.array(image).min(1).max(2), baselineRender:image.optional(),
    photoConsent: z.boolean(), photos: z.array(image).max(3),
  }).strict(),
]);
export type DesignRequest = z.infer<typeof designRequestSchema>;
export type Context = z.infer<typeof designContext>;
export type VisionImage = z.infer<typeof image>;
export type ProviderUsage = { model: string; inputTokens?: number; outputTokens?: number; resolvedModel?: string; reportedNeurons?: number };

export const planReplySchema = z.object({
  stage: z.literal('plan'), result: planResponseSchema, model: short,
  ticket: z.uuid().optional(),
  checkpoint: z.uuid().optional(),
}).strict();
export const guideReplySchema=z.object({stage:z.literal('guide'),result:stepAnswerSchema,model:short}).strict();
export const reviewReplySchema = z.object({
  stage: z.literal('review'), result: reviewResponseSchema, model: short,
  replacement: proposalSchema.optional(),
  closerThanInitial:z.literal(true).optional(),
  ticket: z.uuid().optional(),
}).strict();

const briefChecksSchema = z.object({
  appendageCount: z.number().int().min(0).max(12).optional(),
  maxReachToHeight: z.number().min(.1).max(5).optional(),
  minReachToHeight: z.number().min(.1).max(5).optional(),
  minWidthToHeight: z.number().min(.1).max(5).optional(),
  widestSection: z.object({min:z.number().min(0).max(1),max:z.number().min(0).max(1)}).strict().optional(),
  embroideryCount: z.number().int().min(0).max(12).optional(),
  eyeCount: z.number().int().min(0).max(12).optional(),
  pairedEyes: z.boolean().optional(),
  hasSmile: z.boolean().optional(),
  roundEnds: z.boolean().optional(),
  broadRoundBody:z.boolean().optional(), thickLimbs:z.boolean().optional(), inwardLimbTips:z.boolean().optional(),
  contrastUnderside: z.boolean().optional(),
  externalPocket:z.boolean().optional(),
  enclosureBase: z.enum(['open','filled']).optional(),
  reinforce: z.boolean().optional(),
  corners: z.number().int().min(3).max(12).optional(),
}).strict();
export type BriefChecks = z.infer<typeof briefChecksSchema>;

/** Evaluate feasibility separately so the planning model has to specify
 * geometry after the intake model identifies a supported method. */
export const intakeDecisionSchema = z.object({
  method: z.enum(['cad','surface','enclosure','garment','catalog','bag','question','unsupported']),
  message: z.string().trim().max(600), choices: z.array(short).max(3), grounding, checks: briefChecksSchema,
}).strict();

const plan = planResponseSchema.options[0];
const selectedPlan = {
  'cad-kernel':plan.extend({proposal:proposalSchema.extend({shape:cadProgramSchema})}),
  cad:plan.extend({proposal:proposalSchema.extend({shape:cadShapeSchema})}),
  garment:plan.extend({proposal:proposalSchema.extend({shape:garmentPlanSchema})}),
  catalog:plan.extend({proposal:proposalSchema.extend({shape:catalogPlanSchema})}),
  bag:plan.extend({proposal:proposalSchema.extend({shape:bagPlanSchema})}),
  surface: plan.extend({ proposal: proposalSchema.extend({shape:designShapeSchema.options[0]}) }),
  enclosure: plan.extend({ proposal: proposalSchema.extend({shape:designShapeSchema.options[1]}) }),
};
export const planForMethod = (method: keyof typeof selectedPlan): z.ZodType<z.infer<typeof plan>> =>
  selectedPlan[method];
