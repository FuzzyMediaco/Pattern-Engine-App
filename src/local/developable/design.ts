import { z } from 'zod';
import { draftingSchema } from '../../engineering/programSchema';
import {motionSchema,programFeaturesSchema} from '../../engineering/featureSchema';
import {windowSchema} from '../../stitch/plan';
import { stripSchema } from './panelStrip';
import { loftSchema } from './loft';
import { geometrySchema } from './geometry.ts';

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/);
const label = z.string().trim().min(1).max(68);
const length = z.number().min(10).max(3500);
const form = z.discriminatedUnion('kind', [
  stripSchema,
  z.object({ kind: z.literal('panel'), width: length, height: length, corner: z.number().min(0).max(1750) }).strict(),
  z.object({ kind: z.literal('circle'), diameter: length }).strict(),
  z.object({ kind: z.literal('ellipse'), width: length, height: length }).strict(),
  z.object({ kind: z.literal('frustum'), largeDiameter: length, smallDiameter: z.number().min(0).max(3500), axialLength: length }).strict(),
  z.object({ kind: z.literal('gore'), diameter: length, height: length, panels: z.number().int().min(4).max(16) }).strict(),
  z.object({ kind: z.literal('outline'), geometry: geometrySchema }).strict(),
  z.object({ kind:z.literal('swept-appendage'), reach:z.number().min(24).max(1300), mouth:z.number().min(16).max(160),
    tipWidth:z.number().min(8).max(120), curlDegrees:z.number().min(-165).max(165),
    shoulderMm:z.number().min(16).max(200).optional(), curlAtTip:z.boolean().optional(),
    straightLeadFraction:z.number().min(0).max(.6).optional(),
    quarter:z.enum(['dorsal-left','dorsal-right','ventral-left','ventral-right']).optional() }).strict(),
  z.object({ kind: z.literal('band'), profile: id, depth: length, integrated:z.literal(true).optional() }).strict(),
  z.object({ kind: z.literal('loft-sheet'), target: id, sector: z.number().int().min(0).max(11) }).strict(),
  z.object({ kind: z.literal('loft-cap'), target: id, end: z.enum(['top','bottom']) }).strict(),
  z.object({ kind: z.literal('fitted-panel'), finishedWaist: length, finishedHip: length, hem: length,
    length, hipDrop: length, dartIntake: z.number().min(5).max(70), dartDepth: length, opening: length }).strict(),
]);
const endpoint = z.object({
  panel: id, copy: z.number().int().min(0).max(15),
  edge: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  through: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/).optional(),
  walk:z.object({from:z.number().min(0).lt(1),to:z.number().positive().max(1)})
    .strict().refine(r=>r.from<r.to).optional(),
  window: z.object({ center: z.number().min(0.1).max(0.9), spanMm: z.number().min(15).max(1000),
    part: z.enum(['before','opening','first-quarter','second-quarter','after']) }).strict().optional(),
}).strict();
const piece = z.object({
  id,
  label,
  form,
  quantity: z.number().int().min(1).max(16),
  mirror: z.boolean().optional(),
  material: z.enum(['Main', 'Contrast', 'Lining', 'Interfacing']),
  dimensionSource: z.enum(['example', 'supplied', 'calibrated-trace']).optional(),
}).strict();
const finish = z.object({
  edge: endpoint,
  treatment: z.enum(['finish', 'hem', 'open', 'bind']),
  allowanceMm: z.number().min(0).max(50).optional(),
  folds:z.literal(2).optional(),
}).strict();
const join = z.object({
  a: endpoint,
  b: endpoint,
  orientation: z.enum(['same', 'opposite']),
  mode: z.enum(['match', 'gather', 'ease', 'stretch']),
  ratio: z.number().min(0.3).max(5).optional(),
  toleranceMm: z.number().positive().max(1.5).optional(),
  intervals:z.array(z.object({
    a:z.number().positive().max(1), b:z.number().positive().max(1), ratio:z.number().positive().max(5),
  }).strict()).min(2).max(21).optional(),
  turningGapMm: z.number().min(50).max(500).optional(),
  overlay: z.boolean().optional(),
  zipperStyle: z.enum(['invisible','separating']).optional(),
  zipperMm: z.number().min(100).max(900).optional(),
  instruction: z.string().trim().min(1).max(360).optional(),
  operation: z.string().min(1).max(80).optional(),
  registerEnds: z.boolean().optional(),
}).strict();
export const componentDesignSchema = z.object({
  drafting:draftingSchema.optional(),
  version: z.literal(1),
  features:programFeaturesSchema.optional(),
  motion:motionSchema.optional(),
  insertFrame:z.object({host:id,lining:id,band:id,width:length,height:length,depth:length}).strict().optional(),
  panels: z.array(piece).min(1).max(64),
  joins: z.array(join).max(180),
  finishes: z.array(finish).max(200),
  lofts: z.array(loftSchema).max(4).optional(),
  fill: z.literal('loose-fiber').optional(),
  undersideColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  freeform: z.enum(['flat','padded','gusset']).optional(),
  ornaments: z.array(z.object({
    name:z.string().trim().min(1).max(48),
    path:z.array(z.object({x:z.number().min(0).max(3500),y:z.number().min(0).max(3500)}).strict()).min(2).max(16),
  }).strict()).max(8).optional(),
  embroidery: z.array(z.object({ id, label: label.optional(), style: z.enum(['circle','arc']).optional(), panel: id, triangle: z.number().int().min(0).max(15),
    size: z.number().min(.2).max(.7), widthMm:z.number().min(3).max(120).optional(), anchor: z.tuple([z.number().min(0).max(1),z.number().min(0).max(1)]).optional() }).strict()).max(20).optional(),
  fit: z.object({
    kind: z.literal('woven-skirt'),
    confirmed: z.boolean(),
    bodyWaist: z.number().min(450).max(2200), bodyHip: z.number().min(520).max(2400),
    waistEase: z.number().min(0).max(250), hipEase: z.number().min(0).max(400),
    length: z.number().min(250).max(1450), hipDrop: z.number().min(95).max(400),
    zipper: z.number().min(140).max(400),
  }).strict().optional(),
  patchPocket:z.object({panel:id,wall:id,profileEdge:id,centerFraction:z.number().min(0).max(1),topInsetMm:length}).strict().optional(),
  measuredStretchPercent: z.number().min(0).max(200).optional(),
  bomber: z.object({
    version: z.literal(1),
    chestMm: length,
    shoulderToHemMm: length,
    zipperMm: z.number().min(100).max(900),
    zipperStopInsetMm: z.number().min(0).max(30),
    ribStretchPercent: z.number().min(15).max(100),
    measuredRibStretch: z.boolean(),
    sleeveLengthMm: z.number().min(360).max(760).optional(),
    ribRecoveryPercent: z.number().min(0).max(100).optional(),
    declaredStretchPercent: z.number().min(15).max(100).optional(),
    collarSetbackMm:z.number().min(0).max(40).optional(),
    turningGapMm:z.number().min(50).max(500).optional(),
    turningSeam:z.enum(['sleeve','side']).optional(),
    turningSide:z.enum(['left','right']).optional(),
    facingInterfacing:z.enum(['none','fusible','sew-in','nonwoven-fusible','nonwoven-sew-in']).optional(),
    frontCapEaseMm:z.number().min(0).max(30).optional(),
    backCapEaseMm:z.number().min(0).max(30).optional(),
    sleevePitchMm:z.number().min(30).max(260).optional(),
    waistTabWidthMm:z.number().min(0).max(120).optional(),
    waistTabFabric:z.enum(['canvas','shell']).optional(),
    bandWorkingPercent:z.number().min(0).max(100).optional(),
    bandReductionPercent:z.number().min(0).max(50).optional(),
    bandLengthMm:z.number().min(180).max(2500).optional(),
    bandSpanMm:z.number().min(180).max(3000).optional(),
    cuffThicknessMm: z.number().positive().max(6).optional(),
    collar:z.enum(['rib','woven','corduroy']).optional(),
    lining:z.enum(['silk','cotton','synthetic']).optional(),
    window:windowSchema.extend({cx:length,cy:length,bagWidthMm:length,dropMm:length}).optional(),
    zipperTopstitchMm:z.number().min(2).max(12).optional(),
    staystitch:z.boolean().optional(),
    backPleat:z.object({intakeMm:z.number().min(12).max(80),anchorMm:length}).strict().optional(),
    handMm:length.optional(),
    measuredHand:z.boolean().optional(),
    sleeveOpeningMm:length.optional(),
    pocket: z.object({left: length, top: length, width: length, height: length,
      tackMm:z.number().min(5).max(18).optional(),
      slant:z.object({upperMm:length,dropMm:length}).strict().optional(),
      backing:z.object({fabric:z.enum(['poplin','silk','linen','cotton','woven']),gapMm:length}).strict().optional(),
    }).strict().optional(),
  }).strict().optional(),
}).strict();

export type Design = z.infer<typeof componentDesignSchema>;
export type ComponentPanel = Design['panels'][number];
export type ComponentForm = ComponentPanel['form'];
export type Endpoint = Design['joins'][number]['a'];
export const endpointKey = (e: Endpoint) => [e.panel, e.copy, e.edge, ...(e.window ? [e.window.part] : [])].join(':');

export const componentSizesSchema = z.array(z.object({
  label: z.string().trim().min(1).max(24),
  design: componentDesignSchema,
}).strict()).max(5);
export type ComponentSizes = z.infer<typeof componentSizesSchema>;
