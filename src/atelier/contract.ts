import {modelCall} from '../engineering/patches';
import {recordSchema,turnKind} from '../engineering/project';
import {programTool} from '../engineering/programSchema';
import {feature} from '../stitch/assurance';
import {actionsSchema} from '../stitch/actions';
import {stitchSchema} from '../stitch/plan';
import {z} from 'zod';

// Design intent is an editable input to the drafting engine. No executable
// source, SVG, URLs or model-generated cut coordinates cross this boundary.
const fraction=z.number().min(0).max(1);
const pt=z.tuple([fraction,fraction]);
const label=z.string().trim().min(1).max(70);
const mm=z.number().min(20).max(1800);
const tint=z.string().regex(/^#[A-Fa-f0-9]{6}$/);
const details=z.object({name:label.max(48),path:z.array(pt).min(2).max(16)}).strict();
export const contourTool=z.object({
  method:z.literal('outline'), contour:z.array(pt).min(5).max(44), smooth:z.boolean(),
  build:z.enum(['padded','gusset','flat']), details:z.array(details).max(8)
}).strict();
const section=z.tuple([fraction,z.number().min(.05).max(1),z.number().min(.05).max(1),
  z.number().min(-.5).max(.5),z.number().min(-.5).max(.5)]);
const branch=z.object({
  name:label,count:z.number().int().min(1).max(12),length:mm.max(850),fullness:fraction,
  taper:fraction,bend:z.number().min(-155).max(155),lift:z.boolean()
}).strict();
const volume=z.object({
  method:z.literal('volume'), sections:z.array(section).min(3).max(9),
  sides:z.number().int().min(6).max(12),groups:z.array(branch).max(12),
  face:z.enum(['none','eyes','smile']), underside:tint.nullable()
}).strict();
const panel=z.object({
  method:z.literal('fitted'), style:z.enum(['bomber','bridal-slip']),
  block:z.enum(['A','B']), ease:z.number().min(25).max(260),waistEase:z.number().min(18).max(300),
  hipEase:z.number().min(30).max(260),sweep:z.number().min(700).max(3500),
  neckline:z.number().min(6).max(78),lining:z.boolean(),pockets:z.boolean(),
  cuff:z.number().min(35).max(90),collar:z.number().min(12).max(50),
  layer:z.object({dropMm:mm.min(200).max(1200),ridgeMm:z.number().min(0).max(450),phase:fraction,
    peaks:z.number().int().min(2).max(6)}).strict().nullable()
}).strict();
const bag=z.object({method:z.literal('carry'),style:z.enum(['tote','backpack','pouch']),
  closure:z.enum(['zipper','drawstring','open']),lining:z.boolean(),pocket:z.boolean(),
  strapLength:mm.max(1450),strapWidth:mm.max(75)}).strict();
const foundation=z.object({method:z.literal('block'),
  style:z.enum(['teagan','simon','hugo','sven','paco','sandy','tailored','measured-skirt','tailoring']),
  block:z.enum(['A','B']),easePercent:z.number().min(0).max(35),lengthBonusPercent:z.number().min(-20).max(100)
}).strict();
const surround=z.object({method:z.literal('wrap'),outline:z.enum(['ellipse','rounded','polygon']),
  corners:z.array(pt).max(12),radius:z.number().min(0).max(250),filled:z.boolean(),reinforce:z.boolean(),
  pocket:z.object({widthMm:mm.max(900),heightMm:mm.max(900),topInsetMm:mm,centerFraction:fraction}).strict().nullable()
}).strict();
const builtins=[contourTool,volume,panel,bag,foundation,surround] as const;
// Keep the provider's JSON grammar finite while retaining an expressive,
// locally parsed arithmetic and panel language. Never interpret source.
export const wireTool=z.discriminatedUnion('method',[...builtins,
  z.object({method:z.literal('program'),definition:z.string().min(2).max(6400)}).strict()
]);
export const conceptSchema=z.object({
  operations:actionsSchema.optional(),
  title:label, material:z.enum(['fleece','minky','felt','cotton','canvas','denim','linen','satin','twill','taffeta','wool']),
  color:tint, width:mm,height:mm,depth:mm,
  tool:z.discriminatedUnion('method',[...builtins,programTool]),
}).strict();
export const turnSchema=z.object({
  action:z.enum(['create','edit','alternative','answer','question','limit']),
  message:z.string().trim().min(1).max(510),
  observed:z.array(z.string().trim().max(160)).max(5),
  inferred:z.array(z.string().trim().max(160)).max(5),
  options:z.array(z.string().min(2).max(6400)).min(1).max(2).nullish(),
  concept:conceptSchema.nullable(),calls:z.array(modelCall).min(1).max(16).nullish(),
}).strict();
// Separate identity lets the provider adapter omit all catalog tools.
export const blankTurnSchema=turnSchema.clone();
export const visualSchema=z.object({
  verdict:z.enum(['consistent','revise','uncertain']), note:z.string().min(1).max(320),
  correction:z.string().max(390),
}).strict();
export const lockSchema=z.object({width:mm.optional(),height:mm.optional(),depth:mm.optional()}).strict();
export type Locks=z.infer<typeof lockSchema>;
export type Concept=z.infer<typeof conceptSchema>;
export type Turn=z.infer<typeof turnSchema>;
export type Provider='openai'|'anthropic';
export type VisualCheck=z.infer<typeof visualSchema>;
export const researchSource=z.object({
  title:z.string().max(170),url:z.string().max(520).url().regex(/^https:\/\//),note:z.string().max(490)
}).strict();
export const contextSchema=z.object({
  methods:z.array(z.object({method:z.string().max(32),tags:z.array(z.string().max(40)).max(30),successes:z.number().int().nonnegative()}).strict()).max(3),
  sources:z.array(researchSource).max(3)
}).strict();
export const workNotes=contextSchema.extend({
  learned:z.boolean(), attempts:z.number().int().min(1).max(9), reviews:z.number().int().min(0).max(2),
  checks:z.array(z.string().max(150)).max(12),reviewer:z.string().max(96).optional()
});
export const designState=z.object({
  bench:z.object({version:z.literal(2),round:z.number().int().min(1).max(9),stepsLeft:z.number().int().min(0).max(8)}).strict().optional(),
  intent:turnKind.optional(),billingKey:z.uuid().optional(),blind:z.boolean().optional(),
  sketch:z.object({contour:z.array(pt).min(3).max(44),aspect:z.number().min(.01).max(100),smooth:z.boolean()}).strict().optional(),
  comparison:z.string().max(2400).optional(),inspection:z.string().max(3400).optional(),
  engineering:z.literal(1).optional(),methodTicket:z.uuid().optional(),methodOrigin:conceptSchema.optional(),
  program:stitchSchema.optional(),
  version:z.literal(1), brief:z.string().max(1500), current:conceptSchema.optional(),locks:lockSchema,
  observations:z.array(z.string().max(160)).max(8), history:z.array(z.string().max(600)).max(8),
  units:z.enum(['mm','in','cm']), fit:z.string().max(600).optional(),
  feedback:z.string().max(1450).optional(), evidence:z.string().max(3000).optional()
}).strict();
export type DesignState=z.infer<typeof designState>;

export const revisionSchema=z.object({
  engineering:workNotes.optional(),record:recordSchema.optional(),
  version:z.union([z.literal(1),z.literal(2)]),features:z.array(feature).max(9).optional(),project:z.uuid(),parent:z.string().max(180).optional(),
  privateContour:z.boolean().optional(),
  source:z.enum(['openai','anthropic','device','drawing','editor']),model:z.string().max(120).optional(),
  turns:z.array(z.object({by:z.enum(['maker','studio']),text:z.string().max(1500)})).max(30),
  current:conceptSchema.optional(),locks:lockSchema,observations:z.array(z.string().max(160)).max(8),
  assumptions:z.array(z.string().max(200)).max(10),repairs:z.array(z.string().max(500)).max(12),check:visualSchema.optional(),
}).strict().refine(r=>r.version===1?!r.features:!!r.features,'Check the feature list for this project revision.');
export type Revision=z.infer<typeof revisionSchema>;
