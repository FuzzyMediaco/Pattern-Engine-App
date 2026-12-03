import { z } from 'zod';

export const cadId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
const label = z.string().trim().min(1).max(100);
const note = z.string().trim().min(1).max(360);
const mm = z.number().min(-30_000).max(30_000);
const fraction = z.number().min(0).max(1);
const provenance = z.enum(['supplied', 'measured', 'reference', 'inferred', 'default']);
export const scalarSchema = z.union([mm, z.strictObject({
  ref: cadId,
  scale: z.number().min(-20).max(20).optional(),
  offset: mm.optional(),
})]);
export const pointExpressionSchema = z.strictObject({ x: scalarSchema, y: scalarSchema });
const edge = { id: cadId, to: pointExpressionSchema };
export const outlineExpressionSchema = z.strictObject({
  start: pointExpressionSchema,
  edges: z.discriminatedUnion('kind', [
    z.strictObject({ ...edge, kind: z.literal('line') }),
    z.strictObject({ ...edge, kind: z.literal('quadratic'), control: pointExpressionSchema }),
    z.strictObject({ ...edge, kind: z.literal('cubic'), control1: pointExpressionSchema, control2: pointExpressionSchema }),
    z.strictObject({ ...edge, kind: z.literal('arc'), center: pointExpressionSchema, radians: z.number().min(-Math.PI).max(Math.PI) }),
  ]).array().min(2).max(120),
});
export const parameterSchema = z.strictObject({
  id: cadId, value: scalarSchema, unit: z.literal('mm'), provenance, locked: z.boolean().optional(),
});
export const edgeIntervalSchema = z.strictObject({
  id: cadId,
  first: cadId,
  last: cadId.optional(),
  from: fraction.optional(),
  to: fraction.optional(),
}).refine(value => (value.from ?? 0) < (value.to ?? 1), { message: 'The named interval must have positive length.' });

export const stockSchema = z.strictObject({
  id: cadId, label, group: z.enum(['Main', 'Contrast', 'Lining', 'Interfacing']),
  widthMm: scalarSchema.optional(),
  thicknessMm: z.number().min(.05).max(20).optional(),
  stretchAcross: z.number().min(0).max(2).optional(),
  nap: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export const cutSchema = z.strictObject({
  id: cadId, label, material: cadId, quantity: z.number().int().min(1).max(16),
  mirror: z.boolean().optional(), foldEdge: cadId.optional(),
  grain: z.tuple([pointExpressionSchema, pointExpressionSchema]).optional(),
  allowances: z.strictObject({ edge: cadId, mm: scalarSchema }).array().max(120).optional(),
});
export const pieceProgramSchema = cutSchema.extend({
  outline: outlineExpressionSchema,
  edges: edgeIntervalSchema.array().max(120).optional(),
  internal: z.strictObject({
    id: cadId, kind: z.enum(['placement', 'fold', 'opening']),
    points: pointExpressionSchema.array().min(2).max(48),
  }).array().max(24).optional(),
});

export const edgeHandleSchema = z.strictObject({ piece: cadId, copy: z.number().int().min(0).max(15), edge: cadId });
const fastenerSchema = z.enum(['button', 'snap', 'hook-loop', 'buckle']);
const operation = { id: cadId, after: cadId.array().max(16).optional() };
export const cadOperations = {
  'transform': z.strictObject({
    ...operation, op: z.literal('transform'), source: cadId, output: cutSchema,
    angleDegrees: z.number().min(-360).max(360).optional(), reflect: z.boolean().optional(),
    dx: scalarSchema.optional(), dy: scalarSchema.optional(),
    scaleX: z.number().min(.1).max(10).optional(), scaleY: z.number().min(.1).max(10).optional(),
  }),
  'layer': z.strictObject({
    ...operation, op: z.literal('layer'), source: cadId, output: cutSchema,
    role: z.enum(['lining', 'interfacing', 'batting', 'reinforcement', 'divider']),
  }),
  'span': z.strictObject({
    ...operation, op: z.literal('span'), piece: cadId, interval: edgeIntervalSchema,
  }),
  'strip': z.strictObject({
    ...operation, op: z.literal('strip'), edge: edgeHandleSchema, output: cutSchema,
    style: z.enum(['binding', 'piping', 'facing', 'gusset', 'casing', 'strap']),
    widthMm: scalarSchema, endEaseMm: scalarSchema.optional(),
  }),
  'tube': z.strictObject({
    ...operation, op: z.literal('tube'), output: cutSchema,
    largeDiameterMm: scalarSchema, smallDiameterMm: scalarSchema, axialLengthMm: scalarSchema,
  }),
  'perimeter-band': z.strictObject({
    ...operation, op: z.literal('perimeter-band'), source: cadId, output: cutSchema, widthMm: scalarSchema,
  }),
  'join-edges': z.strictObject({
    ...operation, op: z.literal('join-edges'),
    a: cadId, b: cadId, aCopy: z.number().int().min(0).max(15), bCopy: z.number().int().min(0).max(15),
    kind: z.enum(['seam','overlay']),
    orientation: z.enum(['same','opposite']),
    pairs: z.strictObject({ a:cadId, b:cadId }).array().min(1).max(60),
    opening: z.strictObject({ edge:cadId, mm:scalarSchema }).optional(),
    zipper: z.strictObject({ edge:cadId, style:z.enum(['separating','closed-end','invisible']), teethMm:scalarSchema }).optional(),
  }),
  'finish-edges': z.strictObject({
    ...operation, op: z.literal('finish-edges'), piece:cadId,
    edges:cadId.array().min(1).max(80), treatment:z.enum(['finish','hem','bind','open']),
    copy:z.number().int().min(0).max(15).optional(),
  }),
  'skirt-panel': z.strictObject({
    ...operation, op: z.literal('skirt-panel'), output: cutSchema,
    finishedWaistMm: scalarSchema, finishedHipMm: scalarSchema, hemMm: scalarSchema,
    lengthMm: scalarSchema, hipDropMm: scalarSchema, dartIntakeMm: scalarSchema, dartDepthMm: scalarSchema,
    openingMm: scalarSchema,
  }),
  'patch-pocket': z.strictObject({
    ...operation, op: z.literal('patch-pocket'), source: cadId, host: cadId,
    openingEdge: cadId, location: pointExpressionSchema,
    hostCopy: z.number().int().min(0).max(15), pocketCopy: z.number().int().min(0).max(15),
    lipMm: scalarSchema,
  }),
  'sleeve': z.strictObject({
    ...operation, op: z.literal('sleeve'), front: edgeHandleSchema, back: edgeHandleSchema, output: cutSchema,
    bicepMm: scalarSchema, wristMm: scalarSchema, lengthMm: scalarSchema,
  }),
  'bodice': z.strictObject({
    ...operation, op: z.literal('bodice'), front: cutSchema, back: cutSchema,
    chestMm: scalarSchema, easeMm: scalarSchema, shoulderMm: scalarSchema, lengthMm: scalarSchema,
    armholeDepthMm: scalarSchema, neckWidthMm: scalarSchema, frontNeckDropMm: scalarSchema, backNeckDropMm: scalarSchema,
  }),
  'loft': z.strictObject({
    ...operation, op: z.literal('loft'), outputs: cutSchema.array().min(6).max(12),
    stations: z.strictObject({
      height: scalarSchema, width: scalarSchema, depth: scalarSchema, offsetX: scalarSchema.optional(), offsetZ: scalarSchema.optional(),
    }).array().min(2).max(9),
  }),
  'dart': z.strictObject({
    ...operation, op: z.literal('dart'), edge: edgeHandleSchema, position: fraction,
    intakeMm: scalarSchema, depthMm: scalarSchema,
  }),
  'fold': z.strictObject({
    ...operation, op: z.literal('fold'), edge: edgeHandleSchema, depthMm: scalarSchema,
    kind: z.enum(['hem', 'tuck', 'pleat', 'casing']),
  }),
  'miter-hem': z.strictObject({
    ...operation, op: z.literal('miter-hem'), piece: cadId, depthMm: scalarSchema,
  }),
  'placement': z.strictObject({
    ...operation, op: z.literal('placement'), piece: cadId, mark: cadId,
    points: pointExpressionSchema.array().min(2).max(48), purpose: z.enum(['overlay', 'fold', 'opening']),
  }),
  'fastener': z.strictObject({
    ...operation, op: z.literal('fastener'), kind: fastenerSchema,
    a: edgeHandleSchema, b: edgeHandleSchema,
    count: z.number().int().min(1).max(24), insetMm: scalarSchema, sizeMm: scalarSchema,
  }),
} as const;
export const cadOperationSchema = z.discriminatedUnion('op', [
  cadOperations.transform, cadOperations.layer, cadOperations.span, cadOperations.strip,
  cadOperations.tube, cadOperations['perimeter-band'], cadOperations['join-edges'], cadOperations['finish-edges'], cadOperations['skirt-panel'], cadOperations['patch-pocket'],
  cadOperations.sleeve, cadOperations.bodice, cadOperations.loft, cadOperations.dart,
  cadOperations['miter-hem'], cadOperations.fold, cadOperations.placement, cadOperations.fastener,
]);
export const jointSchema = z.strictObject({
  id: cadId, a: edgeHandleSchema, b: edgeHandleSchema,
  kind: z.enum(['seam', 'overlay', 'fold', 'hardware', 'removable']),
  orientation: z.enum(['same', 'opposite']),
  mode: z.enum(['match', 'ease', 'gather', 'stretch']).optional(),
  ratio: z.number().min(.3).max(5).optional(),
  toleranceMm: z.number().min(.01).max(1.5).optional(),
  correspondence: z.strictObject({ a: fraction, b: fraction }).array().max(12).optional(),
  openingMm: scalarSchema.optional(),
  zipper: z.strictObject({ style: z.enum(['separating', 'closed-end', 'invisible']), teethMm: scalarSchema }).optional(),
  feature: cadId.optional(),
  after: cadId.array().max(16).optional(),
  instruction: note.optional(),
});
export const constructionFinishSchema = z.strictObject({
  id: cadId, edge: edgeHandleSchema, kind: z.enum(['finish', 'hem', 'bind', 'open']),
  turns: z.number().int().min(1).max(2).optional(),
});
const member = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('piece'), piece: cadId, copy: z.number().int().min(0).max(15), layer: z.number().int().min(-8).max(8).optional() }),
  z.strictObject({ kind: z.literal('assembly'), assembly: cadId }),
]);
export const assemblyProgramSchema = z.strictObject({
  id: cadId, label, members: member.array().min(1).max(96), purpose: z.enum(['finished', 'subassembly', 'removable']),
  construction: z.enum(['flat', 'shell', 'padded']).optional(),
});
export const measureSchema = z.strictObject({
  id: cadId, label, targetMm: scalarSchema, toleranceMm: z.number().min(.05).max(15),
  scope: z.enum(['body', 'finished', 'cut', 'component']), provenance,
  axis: z.enum(['width', 'height', 'depth']).optional(),
  cut: z.strictObject({ piece:cadId, axis:z.enum(['width','height']) }).optional(),
  terms: z.strictObject({ edge: edgeHandleSchema, multiplier: z.number().min(.1).max(4).optional() }).array().max(32),
  takeUp: cadId.array().max(24).optional(),
});
export const evidenceRequestSchema = z.strictObject({
  id: cadId, label: z.string().trim().min(1).max(160), handles: cadId.array().min(1).max(24),
});

export const cadProgramSchema = z.strictObject({
  kind: z.literal('cad-kernel'), version: z.literal(2), units: z.literal('mm'),
  revision: z.strictObject({ id: cadId, parent: cadId.optional() }),
  parameters: parameterSchema.array().max(80),
  materials: stockSchema.array().min(1).max(10),
  pieces: pieceProgramSchema.array().max(64),
  features: cadOperationSchema.array().max(96),
  joints: jointSchema.array().max(180),
  finishes: constructionFinishSchema.array().max(200),
  assemblies: assemblyProgramSchema.array().min(1).max(32),
  measures: measureSchema.array().max(40),
  evidence: evidenceRequestSchema.array().max(40).optional(),
});

export type CadProgram = z.infer<typeof cadProgramSchema>;
export type Scalar = z.infer<typeof scalarSchema>;
export type PointExpression = z.infer<typeof pointExpressionSchema>;
export type OutlineExpression = z.infer<typeof outlineExpressionSchema>;
export type CadTool = z.infer<typeof cadOperationSchema>;
export type CadCut = z.infer<typeof cutSchema>;
export type EdgeHandle = z.infer<typeof edgeHandleSchema>;
export type EdgeInterval = z.infer<typeof edgeIntervalSchema>;
export type CadJoint = z.infer<typeof jointSchema>;
