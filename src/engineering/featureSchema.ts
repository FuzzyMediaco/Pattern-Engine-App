import {z} from 'zod';
import {windowSchema,routeSchema,baysSchema} from '../stitch/plan';

// Coordinates are millimetres in the normalized stitch-line frame. Copy
// numbers at the language boundary are one-based, as on the printed pieces.
const id=z.string().regex(/^[A-Za-z][\w-]{0,47}$/);
const mm=z.number().finite().positive().max(3500);
const surface={
  panel:id.optional(),copy:z.number().int().min(1).max(16).optional(),
  centerMm:mm.optional(),topMm:mm.optional(),
};
const layer=z.object({
  kind:z.enum(['lining','interfacing','padding']),
  panel:id.optional(),fabric:z.enum(['cotton','silk','synthetic','canvas','fusible','batting']).optional(),
  thicknessMm:mm.max(20).optional(),
}).strict();
export const programFeaturesSchema=z.array(z.discriminatedUnion('kind',[
  layer,
  z.object({kind:z.literal('facing'),panel:id,edge:id,through:id.optional(),depthMm:mm.min(12),thicknessMm:mm.max(5).optional()}).strict(),
  z.object({...surface,kind:z.literal('pocket'),widthMm:mm.min(40),heightMm:mm.min(30)}).strict(),
  z.object({...surface,kind:z.literal('window'),...windowSchema.shape}).strict(),
  z.object({kind:z.literal('route'),panel:id.optional(),...routeSchema.shape}).strict(),
  z.object({...surface,kind:z.literal('cableRun'),panel:id,portSpacingMm:mm.min(80).max(2000),
    plugWidthMm:mm.min(5).max(60),plugHeightMm:mm.min(3).max(45),plugLengthMm:mm.min(6).max(130),
    returnWidthMm:mm.min(5).max(60),returnHeightMm:mm.min(3).max(45),returnLengthMm:mm.min(6).max(130),
    cableDiameterMm:mm.min(1).max(15),bendMm:mm.min(5).max(120),leadMm:mm.min(100),depthMm:mm.min(25).optional()}).strict(),
  z.object({kind:z.literal('organizer'),panel:id.optional(),...baysSchema.shape}).strict(),
  z.object({...surface,kind:z.literal('zip'),lengthMm:mm.min(55).max(1500),hingeMm:mm.min(18).optional()}).strict(),
  z.object({...surface,kind:z.literal('placket'),lengthMm:mm.min(75).max(1100),overlapMm:mm.min(15).max(80),
    pitchMm:mm.min(15).max(150),hardwareMm:mm.min(4).max(35),fastener:z.enum(['button','snap'])}).strict(),
  z.object({kind:z.literal('wrapClosure'),panel:id,count:z.number().int().min(2).max(20),
    fastener:z.enum(['snap','button']),hardwareMm:mm.min(6).max(35),overlapMm:mm.min(22).max(350)}).strict(),
  z.object({...surface,kind:z.literal('loops'),count:z.number().int().min(1).max(16),
    widthMm:mm.min(6).max(80),pitchMm:mm.min(12).max(250),diameterMm:mm.min(4).max(200),
    payloadLengthMm:mm.min(12).max(600),stretchPct:mm.max(220),recoveryPct:mm.max(100)}).strict(),
  z.object({...surface,kind:z.literal('tab'),widthMm:mm.min(15),travelMm:mm.max(500),pitchMm:mm.min(8).optional(),
    fastener:z.enum(['button','snap','buckle','elastic','cord']),hardwareMm:mm.min(4),overlapMm:mm.min(10),
    stretchPct:mm.max(250).optional()}).strict(),
])).min(1).max(16);
export type ProgramFeature=z.infer<typeof programFeaturesSchema>[number];

export const motionSchema=z.array(z.object({
  kind:z.enum(['zip','hinge','button','snap','buckle','elastic','cord','pocket','port','bottle','refill','divider','placket','leadPort','cable','loop','lap']),
  panel:id,copy:z.number().int().min(0).max(15),axis:z.tuple([z.number().finite(),z.number().finite()]),
  minMm:z.number().min(0),maxMm:mm,clearanceMm:z.number().min(0),
  positionsMm:z.array(z.number().min(0)).min(2).max(64),
  apertureMm:z.tuple([mm,mm]).optional(),
  hardwareMm:z.tuple([mm,mm]).optional(),
  hardwareDepthMm:mm.optional(),
  checks:z.array(z.object({label:z.string().max(120),clearanceMm:z.number().finite().min(0)}).strict()).max(8).optional(),
  bendRadiusMm:mm.optional(),overlapMm:mm.optional(),anchorMm:mm.optional(),
}).strict()).max(128);
export type Motion=z.infer<typeof motionSchema>[number];
