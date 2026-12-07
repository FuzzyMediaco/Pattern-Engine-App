import {z} from 'zod';
import { cadProgramSchema } from './cadProgramSchema';

const name=z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{0,23}$/);
const label=z.string().trim().min(1).max(59);
const mm=z.number().min(10).max(3000);
const offset=z.number().min(-3500).max(3500);
const projection=z.enum(['front','floor','side']);
const color=z.string().regex(/^#[a-f0-9]{6}$/i);
const material=z.enum(['Main','Contrast','Lining','Interfacing']);
const xy=z.tuple([offset,offset]);
const xyz=z.tuple([offset,offset,offset]);

// A compact, typed wire format shared by every inference provider. Cardinality
// of a curve operation is checked before it can enter the drawing kernel.
const path=z.array(z.array(z.number().min(-.5).max(1.5)).min(2).max(6)).min(3).max(25);
const port=z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{0,37}\.[a-zA-Z][a-zA-Z0-9-]{0,27}$/);
const measurement=z.object({
  label, targetMm:z.number().min(2).max(9000),
  edges:z.array(port).min(1).max(12),
}).strict();
const part=z.object({
  id:name, label, method:z.enum(['sheet','shell','padded','wrap']),
  path:path.optional(), copyOf:name.optional(),
  size:z.tuple([mm,mm]),
  depth:z.number().min(0).max(1500).optional(),
  plane:projection,
  at:xyz,
  angle:z.number().min(-180).max(180).optional(),
  flipDepth:z.boolean().optional(),
  material, reverseMaterial:material.optional(),
  opening:z.enum(['turn','zip']).optional(),
  openingEdge:z.number().int().min(1).max(25).optional(),
  turnGapMm:z.number().min(50).max(350).optional(),
  zipperMm:z.number().min(100).max(900).optional(),
}).strict();

export const cadShapeSchema=z.object({
  kind:z.literal('cad'),
  version:z.literal(1),
  parts:z.array(part).min(1).max(18),
  seams:z.array(z.object({
    a:port,b:port,
    mode:z.enum(['match','ease','gather','stretch']),
    orientation:z.enum(['opposite','same']),
    ratio:z.number().min(.3).max(5).optional(),
    turningGapMm:z.number().min(50).max(350).optional(),
    zipperMm:z.number().min(100).max(900).optional(),
  }).strict()).max(60),
  finishes:z.array(z.object({edge:port,treatment:z.enum(['finish','hem','open','bind']),
    allowanceMm:z.number().min(0).max(50).optional(),turns:z.number().int().min(1).max(2).optional()}).strict()).max(90),
  onlays:z.array(z.object({piece:name,host:name,offset:xy,
    openingEdge:z.number().int().min(1).max(25).optional()}).strict()).max(12),
  branches:z.array(z.object({
    host:name, hostEdge:z.number().int().min(1).max(25), center:z.number().min(.1).max(.9),
    child:name, rootEdge:z.number().int().min(1).max(25),
  }).strict()).max(12).optional(),
  contrastColor:color.optional(),
  stretchPercent:z.number().min(0).max(200).optional(),
  measures:z.array(measurement).max(16).optional(),
  separate:z.array(name).max(7).optional(),
}).strict();

export type CadShape=z.infer<typeof cadShapeSchema>;

// Registration is stored with editable cutting geometry. Offsets are in
// normalized flat millimeters; the physical pose is independent of layout.
const frame=z.object({plane:projection,at:xyz,angle:z.number().min(-180).max(180),flipDepth:z.boolean().optional()}).strict();
export const cadRegistrationSchema=z.object({
  faces:z.array(z.object({piece:z.string().max(48),frame,level:offset,padding:z.number().min(-350).max(350).optional(),
    reflected:z.boolean(), color:color.optional()}).strict()).max(64),
  walls:z.array(z.object({piece:z.string().max(48),profile:z.string().max(48),frame,
    depth:z.number().positive().max(1500),color:color.optional()}).strict()).max(18),
  onlays:z.array(z.object({piece:name,host:name,offset:xy,
    openingEdge:z.number().int().min(1).max(25).optional()}).strict()).max(12),
  measures:z.array(measurement).max(16).optional(),
  separate:z.array(name).max(7).optional(),
}).strict();
export type CadRegistration=z.infer<typeof cadRegistrationSchema>;
export type CadFrame=z.infer<typeof frame>;

export { cadProgramSchema } from './cadProgramSchema';
export type { CadProgram } from './cadProgramSchema';

// V1 keeps its original construction and saved placement. Reading it must
// not invent engineering intent that was never part of the saved project.
export const cadDocumentSchema = z.union([cadShapeSchema, cadProgramSchema]);
export type CadDocument = z.infer<typeof cadDocumentSchema>;
