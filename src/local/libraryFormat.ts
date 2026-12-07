import { savedDesignSchema } from "../ai/protocol";
import { designIntentSchema } from './developable/compose';
import { z } from 'zod';
import { componentDesignSchema, componentSizesSchema } from './developable/design';
import { geometrySchema } from './developable/geometry';
import type { UniversalPatternBundle } from '../types/pattern';
import { safePreviewUrl, sanitizeDiagramSvg } from './librarySvg.ts';

export const maxProjectBytes = 32 * 1024 * 1024;
const text = z.string().max(16000);
const label = z.string().max(512);
const name = label.min(1);
const strings = z.array(text).max(512);
const unit = z.enum(['in', 'cm', 'mm']);
const source = z.enum(['image', 'prompt', 'quiz', 'voice']);
const skill = z.number().int().min(1).max(10);
const millimetres = z.number().min(-30000).max(30000);
const length = z.number().min(0).max(30000);
const point = z.object({ x: millimetres, y: millimetres });
const points = z.array(point).min(3).max(12000);
const vector = z.object({ x: millimetres, y: millimetres, z: millimetres });
const path = z
  .string()
  .max(1000000)
  .regex(/^[MmLlHhVvCcSsQqTtAaZzEe\d\s,.+\-]*$/);
const color = z.string().regex(/^#[a-fA-F\d]{3,8}$/);
const pieceKey = name.regex(/^[\p{L}\p{N}_. :/()\-]+$/u);
const diagram = z
  .string()
  .max(5 * 1024 * 1024)
  .transform(sanitizeDiagramSvg);
const safeKey = z
  .string()
  .max(120)
  .regex(/^[\w.-]+$/)
  .refine((k) => !['__proto__', 'constructor', 'prototype'].includes(k));

const edgeCopy = z.number().int().min(0).max(511);
const edgePosition = z.number().min(0).max(24000);
const edgeRef = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('rim'),
    piece: pieceKey,
    copy: edgeCopy,
    start: edgePosition,
    end: edgePosition,
  }),
  z.object({
    kind: z.literal('line'),
    piece: pieceKey,
    copy: edgeCopy,
    points: z.array(point).min(2).max(12000),
  }),
]);
const marks = z
  .array(
    z.object({
      kind: z.enum(['notch', 'opening', 'nap', 'stretch', 'placement', 'slit','hem-fold']),
      label,
      points: z.array(point).min(2).max(12000),
      copy: edgeCopy.optional(),
    }),
  )
  .max(32768);
const dims = z.object({ height: length, width: length, depth: length.optional() });
const constructionGraph = z.object({
  version: z.literal(1),
  sizes: z
    .array(
      z.object({
        size: name,
        brief: z.object({
          constructionId: safeKey.optional(),
          componentDesign: componentDesignSchema.optional(),
          options: z.record(safeKey, z.union([z.number(), z.boolean(), text])).optional(),
          features: strings.optional(),
          closures: strings.optional(),
          dimensions: dims,
          measurements: z.record(safeKey, millimetres),
          fabric: text,
          fabricWidthMm: length.positive(),
          seamAllowanceMm: length,
        }),
        joins: z
          .array(
            z.object({
              id: name,
              a: edgeRef,
              b: edgeRef,
              step: name,
              orientation: z.enum(['same', 'opposite']),
              easeRatio: z.number().positive().max(100),
              toleranceMm: z.number().positive().max(1.5).optional(),
              registerEnds: z.boolean().optional(),
              correspondence: z.array(z.object({ a:z.number().min(0).max(1), b:z.number().min(0).max(1) })).max(12).optional(),
              connection: z.enum(['hardware', 'removable', 'overlay']).optional(),
              mechanics: z.enum(['match', 'ease', 'gather', 'stretch']).optional(),
              insertion: text.optional(),
              overlay: z.enum(['b', 'both']).optional(),
              lane: label.optional(),
            }),
          )
          .max(16384),
        finishes: z
          .array(
            z.object({
              ref: edgeRef,
              kind: z.enum(['finish', 'hem', 'fold', 'opening']),
              label,
              step: name,
              allowanceMm: length.optional(),
            }),
          )
          .max(32768),
        measures: z
          .array(
            z.object({
              label,
              targetMm: length,
              markLabel: label.optional(),
              toleranceMm: z.number().min(.05).max(15).optional(),
              takeUpMm: length.optional(),
              comparison: z.enum(['exact', 'minimum']),
              terms: z
                .array(
                  z.object({ ref: edgeRef, factor: z.number().min(-1000).max(1000).optional() }),
                )
                .max(2048),
              span: z.object({ piece: pieceKey, axis: z.enum(['width', 'height']) }).optional(),
              cutSpan: z.object({ piece: pieceKey, axis: z.enum(['width', 'height']) }).optional(),
            }),
          )
          .max(4096),
        openings: z
          .array(
            z.object({
              label,
              refs: z.array(edgeRef).min(1).max(2048),
              minimumMm: length,
              step: name,
            }),
          )
          .max(4096),
        allowances: z.array(z.object({ ref: edgeRef, mm: z.number().min(0).max(75) })).max(7680).optional(),
        guideMarks: z.array(z.object({
          ref: z.object({ kind:z.literal('line'), piece:pieceKey, copy:edgeCopy, points:z.array(point).min(2).max(48) }),
          kind: z.enum(['notch', 'opening', 'nap', 'stretch', 'placement', 'slit','hem-fold']), label,
        })).max(8192).optional(),
        finishedItems: z.array(z.array(z.object({ piece:pieceKey, copy:edgeCopy })).min(1).max(96)).max(32).optional(),
        separateItems: z
          .array(z.object({ piece: pieceKey, copy: edgeCopy }))
          .max(256)
          .optional(),
        blockers: strings,
      }),
    )
    .min(1)
    .max(64),
});
const assembly = z.object({
  formType: z.enum([
    'curved-panel',
    'dome-gore',
    'cylinder-tube',
    'tapered-limb',
    'gusset-strip',
    'folded-collar',
    'pleated-skirt-panel',
    'strap-band',
    'applique-badge',
    'stuffed-cushion',
  ]),
  position: vector,
  rotationDeg: vector,
  scale: vector,
  bendAngleDeg: millimetres,
  thicknessMm: length,
  mirrorDuplicate: z.boolean().optional(),
  radialInstances: z.number().int().min(1).max(128).optional(),
  radialRadius: millimetres.optional(),
  radialTiltDeg: millimetres.optional(),
  colorHex: color.optional(),
  materialFinish: z
    .enum([
      'minky-plush',
      'woven-cotton',
      'denim-twill',
      'satin-silk',
      'canvas-waxed',
      'rib-knit',
      'felt-matte',
      'leather-trim',
    ])
    .optional(),
  explodeOffset: vector.optional(),
  partSummary: text.optional(),
});
const piece = z.object({
  geometry: geometrySchema.optional(),
  constructionMarks: marks.optional(),
  pieceKey,
  name,
  cutQty: z.number().int().min(1).max(999),
  cutOnFold: z.boolean(),
  mirror: z.boolean(),
  fabricZone: z.enum(['Main', 'Lining', 'Interfacing', 'Contrast']),
  materialGroup: label.optional(),
  materialSpec: text.optional(),
  stockWidthMm: z.number().min(250).max(3500).optional(),
  directionalNap: z.boolean().optional(),
  materialColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  widthMm: length.positive(),
  heightMm: length.positive(),
  verticesMm: points,
  seamAllowanceVerticesMm: points.optional(),
  pathD: path.min(1),
  seamAllowancePathD: path,
  grainlineStart: point,
  grainlineEnd: point,
  foldEdgeStart: point.optional(),
  foldEdgeEnd: point.optional(),
  gradedContours: z
    .array(
      z.object({
        constructionMarks: marks.optional(),
        grainlineStart: point.optional(),
        grainlineEnd: point.optional(),
        foldEdgeStart: point.optional(),
        foldEdgeEnd: point.optional(),
        sizeLabel: name,
        geometry: geometrySchema.optional(),
        darts: z.array(z.object({ tip: point, leg1: point, leg2: point })).max(64).optional(),
        dashArray: label.regex(/^(?:none|[\s\d,.]+)$/),
        strokeColor: color,
        points,
        pathD: path,
        cutPoints: points.optional(),
        cutPathD: path.min(1).optional(),
        marksPathD: path.optional(),
      }),
    )
    .max(64),
  notches: z
    .array(
      z.object({
        x: millimetres,
        y: millimetres,
        angleDeg: millimetres,
        type: z.enum(['single', 'double', 'center']),
      }),
    )
    .max(1024),
  darts: z.array(z.object({ tip: point, leg1: point, leg2: point })).max(1024),
  seamEdges: z
    .array(
      z.object({
        edgeName: name,
        startVertexIdx: z.number().int().nonnegative(),
        endVertexIdx: z.number().int().nonnegative(),
        matingPieceKey: label.optional(),
        matingEdgeName: label.optional(),
        computedLengthMm: z.number().nonnegative().optional(),
      }),
    )
    .max(1024),
  sewingNotes: text,
  assembly3D: assembly.optional(),
  catalogDrawing: z
    .object({ svg: diagram.pipe(z.string().min(1)), cutInstructions: text })
    .optional(),
});
const step = z.object({
  sourceInstruction: text.optional(),
  joinIds: strings.optional(),
  stepNumber: z.number().int().nonnegative(),
  title: name,
  instruction: text,
  piecesUsed: strings,
  pieceKeysUsed: strings.optional(),
  stitchEdgeHint: z.enum(['top', 'bottom', 'left', 'right', 'center', 'perimeter']).optional(),
  actionCaption: text.optional(),
  diagramSvg: diagram,
});
const material = z.object({ item: label, spec: text, quantity: label });
const check = z.object({
  pieceA: label,
  edgeA: label,
  lengthAMm: z.number().nonnegative(),
  pieceB: label,
  edgeB: label,
  lengthBMm: z.number().nonnegative(),
  deltaMm: z.number().nonnegative(),
  status: z.enum(['pass', 'adjusted', 'warn']),
});
const spec = z.object({
  intent: designIntentSchema.optional(),
  cloudDesign: savedDesignSchema.optional(),
  componentDesign: componentDesignSchema.optional(),
  componentSizes: componentSizesSchema.optional(),
  constructionId: safeKey.optional(),
  measurements: z.record(safeKey, millimetres).optional(),
  options: z.record(safeKey, z.union([z.number(), z.boolean(), label])).optional(),
  features: strings.optional(),
  panelJoins: z
    .array(
      z.object({
        a: z.number().int().nonnegative(),
        b: z.number().int().nonnegative(),
        edgeA: z.number().int().nonnegative(),
        edgeB: z.number().int().nonnegative(),
      }),
    )
    .max(4096)
    .optional(),
  customPieces: z
    .array(
      z.object({
        name,
        shape: z.enum(['rectangle', 'ellipse', 'polygon']),
        width: length,
        height: length,
        count: z.number().int().min(1).max(999),
        fold: z.boolean().optional(),
        edgeTreatments: z
          .record(z.string().regex(/^\d{1,3}$/), z.enum(['hem', 'finish', 'opening']))
          .optional(),
        note: text.optional(),
        points: z
          .array(z.tuple([millimetres, millimetres]))
          .max(12000)
          .optional(),
      }),
    )
    .max(150)
    .optional(),
  objectName: name,
  category: label,
  subSilhouette: label,
  primaryColor: label,
  targetDimensionsSummary: text,
  scaleMm: z.object({ height: length, width: length, depth: length.optional() }),
  unitSystem: unit,
  baseSize: label,
  seamAllowanceMm: length,
  fabricType: text,
  closures: strings,
  gradingStyle: z.enum(['multi-size', 'single-size']),
  sourceType: source,
  proficiencyLevel: skill.optional(),
  additionalNotes: text,
});

const bundle = z.object({
  constructionGraph: constructionGraph.optional(),
  id: name,
  title: name,
  category: label,
  subSilhouette: label,
  primaryColor: label,
  sourceType: source,
  proficiencyLevel: skill.default(4),
  unitSystem: unit,
  baseSize: label,
  seamAllowanceMm: length,
  availableSizes: strings,
  driveReferencesUsed: strings.default([]),
  searchCitations: z
    .array(
      z.object({
        title: text,
        uri: z
          .string()
          .max(4096)
          .regex(/^https?:\/\//i),
      }),
    )
    .max(100)
    .default([]),
  finishedPreviewImageUrl: z
    .string()
    .max(10 * 1024 * 1024)
    .optional()
    .transform(safePreviewUrl),
  finishedPreviewCaption: text.optional(),
  draftSpec: spec.optional(),
  pieces: z
    .array(piece)
    .min(1)
    .max(256)
    .refine((ps) => new Set(ps.map((p) => p.pieceKey)).size === ps.length, 'Duplicate piece key'),
  techPack: z.object({
    fabricSummary: text,
    estimatedYardage: text,
    materials: z.array(material).max(512),
    notions: z.array(material).max(512),
    cuttingInstructions: strings,
    cuttingLayoutSvg: diagram,
    assemblySteps: z.array(step).max(300),
  }),
  validation: z.object({
    blockers: strings.optional(),
    passed: z.boolean(),
    maxDeltaMm: z.number().nonnegative(),
    symbolCompletenessScore: z.number().min(0).max(100),
    seamParityChecks: z.array(check).max(4096),
    summaryNotes: strings,
  }),
  createdAt: z
    .string()
    .max(64)
    .refine((value) => Number.isFinite(Date.parse(value)), 'Invalid date'),
});

export function readProjectJson(content: string): UniversalPatternBundle {
  if (content.length > maxProjectBytes)
    throw new Error('Choose a Pattern Engine JSON file smaller than 32 MB.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('This file does not contain valid JSON.');
  }
  const result = bundle.safeParse(parsed);
  if (!result.success) {
    const field = result.error.issues[0]?.path.join('.');
    throw new Error(
      'This is not a complete Pattern Engine project' + (field ? ' (check ' + field + ').' : '.'),
    );
  }
  return result.data;
}

export async function readProjectFile(file: File): Promise<UniversalPatternBundle> {
  if (file.size > maxProjectBytes)
    throw new Error('Choose a Pattern Engine JSON file smaller than 32 MB.');
  return readProjectJson(await file.text());
}
