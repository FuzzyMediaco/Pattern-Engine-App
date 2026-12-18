import { z } from 'zod';

// Values are small arithmetic expressions, never JS, SVG, selectors, or URLs.
// Keep these shapes independent of geometry packages on the provider side.
const safeName = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,29}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s) && !['prototype', 'NaN', 'Infinity'].includes(s));
const id = safeName;
const scalar = z.union([
  z.number().finite().min(-30000).max(30000),
  z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[ A-Za-z0-9_()+*/.,-]+$/),
]);
const edge = z
  .string()
  .min(3)
  .max(120)
  .regex(/^[A-Za-z][\w]{0,29}\.(?:(?:[1-9]\d?|\*|next)\.)?[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?$/);
const piece = z
  .object({
    id,
    form: z.enum(['rect', 'ellipse', 'disc', 'tube', 'gore', 'band', 'path', 'strip']),
    size: z.array(scalar).min(1).max(3).optional(),
    profile: id.optional(),
    points: z.array(z.array(scalar).min(2).max(6)).min(2).max(40).optional(),
    copies: z.number().int().min(1).max(16).optional(),
    mirror: z.boolean().optional(),
    label: z
      .string()
      .trim()
      .min(1)
      .max(56)
      .regex(/^[^<>\u0000-\u001f]+$/)
      .optional(),
    material: z.enum(['Main', 'Contrast', 'Lining', 'Interfacing']).optional(),
  })
  .strict();
const join = z
  .object({
    a: edge,
    b: edge,
    kind: z.enum(['match', 'ease', 'gather', 'overlay']).optional(),
    orientation: z.enum(['same', 'opposite']).optional(),
    ratio: scalar.optional(),
    gap: scalar.optional(),
    zip: scalar.optional(),
    opening: scalar.optional(),
    at: scalar.optional(),
  })
  .strict();
const finish = z
  .object({ edge, how: z.enum(['hem', 'open', 'bind', 'finish']), allowance: scalar.optional() })
  .strict();
const pocket = z
  .object({
    wall: id,
    width: scalar,
    height: scalar,
    top: scalar,
    center: scalar.optional(),
    contrast: z.boolean().optional(),
  })
  .strict();
export const programTool = z
  .object({
    method: z.literal('program'),
    contrastColor: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .optional(),
    lets: z
      .record(safeName, scalar)
      .refine((o) => Object.keys(o).length <= 24)
      .optional(),
    panels: z.array(piece).min(1).max(24),
    joins: z.array(join).max(72).optional(),
    finishes: z.array(finish).max(72).optional(),
    fill: z.boolean().optional(),
    pocket: pocket.optional(),
  })
  .strict();
export type ProgramTool = z.infer<typeof programTool>;

export const programInstructions = `program: author a new cut and seam network for shapes beyond the standard tools. Use a small set of panels with meaningful names. Example for two curved faces around a measured contrast gusset:
{"method":"program","panels":[{"id":"face","form":"ellipse","size":["width","height"],"copies":2,"mirror":true},{"id":"wall","form":"band","profile":"face","size":["depth"],"material":"Contrast"}],"joins":[{"a":"wall.seamStart","b":"wall.seamEnd"},{"a":"face.1.all","b":"wall.near"},{"a":"face.2.all","b":"wall.far","gap":80}],"fill":true}
Use outermost concept width,height,depth in mm as variables. Scalars can be numbers or strings using + - * / ( ) pi sa min max sqrt hypot sin cos abs round ceil floor, lets:{key:scalar}, walk(priorPanel.edge). No JS. Panel forms and size order: rect [w,h,optional corner radius] edges top right bottom left, disc [diameter], ellipse [w,h], tube [largeDiameter,smallDiameter,axisHeight] seams seamStart,seamEnd and large,small rims, gore [diameter,height] copies 4-16 edges right,left, band [depth] requires profile panel id, near/far and seamStart,seamEnd. path instead takes points:[[x,y],...] clockwise, y down, rows [x,y] for lines or [cx,cy,x,y] [cx1,cy1,cx2,cy2,x,y] for curves or [centerX,centerY,signedRadians,x,y] for an arc up to pi, automatically closed, edges e1,e2,... . strip takes points of paired xyz rows [lx,ly,lz,rx,ry,rz] for flattening, edges base,right,crown,left. Optional copies (1-16), mirror true for pairs, label, material Main/Contrast/Lining/Interfacing. Optional top-level contrastColor hex with a leading # for Contrast panels.
Use id.edge or id.copy.edge, copies numbered from 1. Edge all or contiguous start:end allowed. Pair id.*.right to id.next.left to sew a ring. Join defaults to matched seam. Use orientation same or opposite. Choose one optional gap (turn through then close), zip (usable teeth on straight edge) or opening (permanent seam slot, at fraction 0.1 to 0.9). Optional kind ease/gather requires ratio lengthA/lengthB, overlay attaches a backing. Every unused edge needs finishes:[{"edge":"wall.far","how":"hem","allowance":20}] (hem/open/bind/finish). fill:true needs a closed shell and gap >=50. Optional pocket:{wall:bandId,width,height,top} on straight wall. No invented marks or unsupported hardware.`;
