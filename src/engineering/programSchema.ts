import { z } from 'zod';
import { programFeaturesSchema, type ProgramFeature } from './featureSchema';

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
    .regex(/^[ A-Za-z0-9_()+*/.,:-]+$/),
]);
const edge = z
  .string()
  .min(3)
  .max(120)
  .regex(/^[A-Za-z][\w]{0,29}\.(?:(?:[1-9]\d?|\*|next)\.)?[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?$/);

const point = z.tuple([scalar, scalar]);
const edgeName = z.string().regex(/^[A-Za-z][\w-]{0,47}$/);
const step = z.discriminatedUnion('op', [
  z.object({ op:z.literal('line'), id, to:point }).strict(),
  z.object({ op:z.literal('quadratic'), id, control:point, to:point }).strict(),
  z.object({ op:z.literal('cubic'), id, control1:point, control2:point, to:point }).strict(),
  z.object({ op:z.literal('arc'), id, center:point, radians:scalar, to:point }).strict(),
  z.object({ op:z.literal('polyline'), id, points:z.array(point).min(1).max(40) }).strict(),
  z.object({ op:z.literal('parametric'), id, x:scalar, y:scalar, dx:scalar, dy:scalar,
    steps:z.number().int().min(1).max(40) }).strict(),
  z.object({ op:z.literal('trace'), id, edge, from:scalar.optional(), to:scalar.optional(),
    reverse:z.boolean().optional() }).strict(),
]);
const transform = z.discriminatedUnion('op', [
  z.object({ op:z.literal('scoop'), edge:edgeName, at:scalar, span:scalar, depth:scalar }).strict(),
  z.object({ op:z.literal('split'), edge:edgeName, at:scalar, ids:z.tuple([id,id]) }).strict(),
  z.object({ op:z.literal('join'), edges:z.array(edgeName).min(2).max(40), id }).strict(),
  z.object({ op:z.literal('rotate'), center:point, radians:scalar }).strict(),
  z.object({ op:z.literal('mirror'), a:point, b:point }).strict(),
  z.object({ op:z.literal('translate'), by:point }).strict(),
  z.object({ op:z.literal('offset'), mm:scalar }).strict(),
]);
const shape = z.discriminatedUnion('op', [
  z.object({ op:z.literal('dart'), edge:edgeName, at:scalar, amount:scalar, depth:scalar }).strict(),
  z.object({ op:z.enum(['pleat','tuck','spread']), edge:edgeName, at:scalar, amount:scalar }).strict(),
  z.object({ op:z.enum(['gather','hem','casing']), edge:edgeName, amount:scalar }).strict(),
]);
const piece = z
  .object({
    id,
    form: z.enum(['rect', 'lap', 'sector', 'ellipse', 'disc', 'tube', 'gore', 'band', 'path', 'strip']),
    size: z.array(scalar).min(1).max(3).optional(),
    profile: id.optional(),
    points: z.array(z.array(scalar).min(2).max(6)).min(2).max(40).optional(),
    start:point.optional(),
    path:z.array(step).min(1).max(40).optional(),
    transforms:z.array(transform).min(1).max(12).optional(),
    shape:shape.optional(),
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
    chain: z.string().min(1).max(180).refine(s=>{
      if(s==='copies'||s==='reverse')return true;
      const parts=s.split(',');
      return parts.length<=15&&parts.every(name=>edge.safeParse(name).success&&!name.includes('.next.'));
    }).optional(),
    ratio: scalar.optional(),
    gap: scalar.optional(),
    zip: scalar.optional(),
    opening: scalar.optional(),
    at: scalar.optional(),
    toleranceMm:z.number().min(0.01).max(1.5).optional(),
    notches:z.array(z.object({ id, at:scalar, mate:scalar.optional() }).strict()).min(1).max(20).optional(),
  })
  .strict();
const finish = z
  .object({ edge, how: z.enum(['hem', 'open', 'bind', 'finish']), allowance: scalar.optional(), folds:z.literal(2).optional() })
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

const unit = z.enum(['mm','rad','ratio']);
const bound = z.number().min(-30000).max(30000);
const parameter = z.object({
  id, unit, value:bound, min:bound, max:bound, locked:z.boolean().optional(),
}).strict();
const constraint = z.object({
  id, actual:scalar, target:scalar, unit, tolerance:z.number().nonnegative().max(100),
  relation:z.enum(['equal','atLeast','atMost']).optional(),
}).strict();
const variables = z.record(id, scalar).refine(o => Object.keys(o).length <= 24);
const apply = z.object({
  op:z.literal('apply_method'), id, as:id, repeat:z.number().int().min(1).max(16).optional(),
  targets:z.record(id,id).refine(o => Object.keys(o).length <= 12),
  values:z.record(id,z.object({unit, value:scalar}).strict()).refine(o => Object.keys(o).length <= 12),
}).strict();
const body = {
  panels:z.array(piece).max(24),
  joins:z.array(join).max(72).optional(),
  finishes:z.array(finish).max(72).optional(),
};
const checks = z.array(constraint).max(16);
const state = z.object({
  id, edge, from:z.enum(['flat','open','closed']), to:z.enum(['open','closed','folded']),
}).strict();
// Reuse the feature vocabulary without giving formulas control over
// material roles, flags, copy identifiers or operation names. Physical
// bounds on mm fields are checked again after evaluating their expressions.
type Parametric<T> = T extends object ? {
  [K in keyof T]: K extends `${string}Mm` ? string|number : T[K]
} : never;
export type FeatureTemplate = Parametric<ProgramFeature>;
const template = z.union(programFeaturesSchema.element.options.map(schema=>
  z.object(Object.fromEntries(Object.entries(schema.shape).map(([name,field])=>
    [name,name.endsWith('Mm')?z.union([field,scalar]):field]))).strict()
)) as unknown as z.ZodType<FeatureTemplate>;
const define = z.object({
  op:z.literal('define_method'), id, version:z.number().int().min(1).max(9999),
  inputs:z.record(id,z.enum(['mm','rad','ratio','panel'])).refine(o => Object.keys(o).length <= 12),
  effects:z.array(z.enum(['cut','join','finish','shape','feature','state'])).min(1).max(6),
  preconditions:checks,
  body:z.object({ ...body, lets:variables.optional(), calls:z.array(apply).max(12).optional(),
    features:z.array(template).min(1).max(16).optional(),states:z.array(state).min(1).max(48).optional() }).strict(),
  checks,
}).strict();
const group = z.object({ id, ...body, detachable:z.boolean().optional() }).strict();
export const programTool = z
  .object({
    method: z.literal('program'),
    allowanceMm:z.number().finite().min(0).max(35).optional(),
    turning:z.object({stackMm:z.number().min(.15).max(60),toolDiameterMm:z.number().min(2).max(180),
      largestRigidMm:z.number().min(0).max(270).optional()}).strict().optional(),
    contrastColor: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .optional(),
    ...body,
    panels:z.array(piece).max(64),
    joins:z.array(join).max(180).optional(),
    finishes:z.array(finish).max(200).optional(),
    lets:variables.optional(),
    methods:z.array(define).min(1).max(12).optional(),
    calls:z.array(apply).min(1).max(24).optional(),
    groups:z.array(group).min(1).max(8).optional(),
    variables:z.array(parameter).min(1).max(8).optional(),
    constraints:z.array(constraint).min(1).max(24).optional(),
    states:z.array(state).min(1).max(48).optional(),
    features:z.array(z.union([programFeaturesSchema.element, z.object({
      kind:z.literal('zip'), panel:id.optional(), copy:z.number().int().min(1).max(16).optional(),
      lengthMm:scalar, centerMm:scalar.optional(), topMm:scalar.optional(), hingeMm:scalar.optional(),
    }).strict()])).min(1).max(32).optional(),
    drawcord:edge.optional(),
    fill: z.boolean().optional(),
    pocket: pocket.optional(),
  })
  .strict().refine(p => !!(p.panels.length || p.calls?.length || p.groups?.length),
    'Define at least one panel or call a method that creates one.');
export type ProgramTool = z.infer<typeof programTool>;
export type ExpandedProgram = Omit<ProgramTool,'features'>&{features?:FeatureTemplate[]};

export type Panel = ProgramTool['panels'][number];
export type Constraint = z.infer<typeof constraint>;
export type Parameter = z.infer<typeof parameter>;
export type Unit = z.infer<typeof unit>;
export type MethodDefinition = z.infer<typeof define>;
export type MethodCall = z.infer<typeof apply>;
export type PathStep = z.infer<typeof step>;
export type Shape = z.infer<typeof shape>;

const named = z.string().min(1).max(120);
const count = z.number().int().min(0).max(1e8);
const coordinate = z.object({x:bound,y:bound}).strict();
const shapeIntervals=z.array(z.object({edge:edgeName,mm:bound,foldedMm:bound}).strict()).min(1).max(4);
const shapingSchema = z.object({
  panel:id, edge:edgeName, op:z.enum(['dart','pleat','tuck','gather','spread','hem','casing']),
  rawMm:bound, finishedMm:bound, takeUpMm:bound, allowanceMm:bound,
  intervals:shapeIntervals,
  crossing:z.object({edge:edgeName,intervals:shapeIntervals}).strict().optional(),
  marks:z.array(z.object({label:named,from:coordinate,to:coordinate}).strict()).max(4),
  grainRadians:z.number().finite(),
}).strict();
export type Shaping = z.infer<typeof shapingSchema>;
const inspection = z.object({
  panel:id, copies:count, intervals:z.array(z.object({
    name:named, edge:edgeName, through:edgeName.optional(), mm:bound, foldedMm:bound,
  }).strict()).max(256),
}).strict();
export const draftingSchema = z.object({
  version:z.literal(1), solver:z.literal('bounded-1'),
  source:programTool,
  drawcord:z.object({
    mm:z.number().min(140).max(12000),diameterMm:z.literal(3),tailMm:z.literal(150),
    legs:z.array(z.object({panel:id,copy:z.number().int().min(0).max(63),edge:edgeName,
      reverse:z.boolean(),mm:z.number().min(49.99).max(12000)}).strict()).min(1).max(200)
  }).strict().optional(),
  dimensions:z.object({width:bound,height:bound,depth:bound}).strict(), allowanceMm:bound,
  dependencies:z.array(z.object({id:named,reads:z.array(named).max(320)}).strict()).max(1024),
  shaping:z.array(shapingSchema).max(128).optional(),
  inspection:z.array(inspection).max(64).optional(),
  methods:z.array(z.object({id,version:count,dependencies:z.array(id).max(12),work:count}).strict()).max(12),
  calls:z.array(z.object({id,as:id,handles:z.array(id).max(64),
    targets:z.record(id,id).optional(),
    values:z.record(id,z.object({unit,value:z.number().finite()}).strict()).optional(),
    preconditions:z.array(id).max(16).optional(), checks:z.array(id).max(16).optional(),
  }).strict()).max(64),
  states:z.array(state).max(48).optional(),
  groups:z.array(z.object({id,handles:z.array(id).max(24)}).strict()).max(8),
  separate:z.array(id).max(8),
  checks:z.array(z.object({id:named,actual:z.number(),target:z.number(),unit,tolerance:z.number(),
    residual:z.number(), relation:z.enum(['equal','atMost','atLeast']).optional()}).strict()).max(128),
  variables:z.array(parameter).max(8),
  notches:z.array(z.object({id,panel:id,copy:count,edge:edgeName,through:edgeName.optional(),
    fraction:z.number().min(0).max(1),distanceMm:z.number().nonnegative()}).strict()).max(512),
  resources:z.object({vertices:count,cuts:count,evaluations:count,bytes:count,expandedBytes:count.optional(),work:count}).strict(),
}).strict();
export type Drafting = z.infer<typeof draftingSchema>;

// Blind sessions receive only the language contract, with no solved design.
export const programGrammar = `Program fields are panels (required array), optional allowanceMm, joins, finishes, fill, lets, variables, constraints, features, methods, calls, groups, states and contrastColor (#rrggbb). No code or URLs. Use short alphanumeric IDs starting with a letter. Coordinates in mm, clockwise, y down. Scalars are numbers or arithmetic strings with + - * / ( ) width height depth sa pi min max sqrt hypot sin cos tan asin acos atan2 abs round ceil floor. Use mm(n), cm(n) or inches(n) around a numeric distance in a mixed formula such as width*mm(10)/height. Never convert width, height, depth or walk() twice. Angles are radians. Use radians(degrees), sweep(arcMm,radiusMm) or arcLength(radiusMm,radians). lets maps names to scalars. Reference earlier panels with walk(panel.edge) in mm, folded(panel.edge) after take-up, xAt/yAt/angleAt(panel.edge,mm), crossX/crossY(panel.edge,panel.edge).
Set allowanceMm to the requested global seam allowance as a numeric 0–35 mm. Omit for the default 8 mm on a new design. Preserve on edits. Zero means zero, never omission. The symbol sa uses this amount. Draft stitch dimensions, never add the seam stock to panel sizes. Each free hem uses finish allowance in mm for the whole turn-up. Only for two equal turns specify folds:2 with the total allowance, never the individual turn. Omit folds for other finishes. Do not add seam stock again at the hem.
Panel {id,form,size?,copies?:1..16,mirror?:boolean,material?:Main|Contrast|Lining|Interfacing}. Forms and size order: rect [w,h,radius?] and sector [rawTopArc,rawBottomArc,slantHeight] edges top right bottom left, disc [diameter], ellipse [w,h], tube [largeDiameter,smallDiameter,axisHeight] seams seamStart,seamEnd and large,small rims, gore [diameter,height] 4..16 copies edges right,left, band [depth] also requires profile:earlierPanelId, edges near (reverse), far (forward), seamStart, seamEnd. strip uses points of paired xyz rows [lx,ly,lz,rx,ry,rz] with edges base,right,crown,left.
Form path uses points starting [x,y], then rows [x,y] for lines, [cx,cy,x,y] or [cx1,cy1,cx2,cy2,x,y] for Béziers, [centerX,centerY,signedRadians,x,y] for arcs up to pi. Auto-closes, edges e1,e2,... Alternatively give start:[x,y] and path array of {op,id,...} where line needs to:[x,y], quadratic control,to, cubic control1,control2,to, arc center,radians,to, polyline points, trace edge and optional from/to in mm and reverse, parametric x,y,dx,dy as functions of t from 0 to 1 and steps 1..40. Apply transforms after development using an array of {op,...}: split edge (use all for perimeter),at in mm such as walk(id.all)/3 on the input outline,ids:[leftId,rightId], join edges:[orderedIds],id, mirror a,b points, rotate center,radians, translate by:[dx,dy], offset mm. For curved relief use {op:"scoop",edge,at,span,depth} with center at measured mm on one curve e.g. "walk(id.top)/2", span along the rail, depth perpendicular into the fabric (<=65% of span). Keeps original edge name. On lap use only top or bottom, clear of the overlap. Optional shape {op,edge,amount} adds mm on one straight edge: gather, hem, casing, pleat/tuck/spread (also at in mm), dart (at,depth). Sides and exit can be curves. Full-depth slash needs one transverse exit clear of corners, plus half the tuck width if tucked. Walk each mate with folded(panel.edge), including the exit.
For a plain rect, set ONE size to "fit()" to walk its matched seam after folds or divide a continuous rim among chained copies. Keep the mating edge fixed. Use panel.edge, panel.copy.edge (1-based), all for perimeter or first:last for a run. For rings pair panel.*.right with panel.next.left. Use panel.*.edge on finishes that repeat for every copy. Every physical edge needs exactly one join {a,b} or finish {edge,how:hem|open|bind|finish,allowance?,folds?:2}. To join MANY ends to one continuous curve, use a single matched join with a the first edge, b the whole target and chain a comma-separated string of additional a handles without spaces. If a uses *, chain "copies" concatenates the copies in order or "reverse" in descending order. Their COMBINED length must match b. For a clockwise ring with *.right joined to next.left, walk top in copy order and bottom in reverse order. A chain already marks every junction. Measure any extra notches along the combined ordered run. Keep zips, shaping and gaps on separate joins. An open rim needs no turning gap. Join options orientation:same|opposite, kind:match (default), ease or gather requires ratio="auto" to measure both rails or lengthA/lengthB, overlay bastes a to b without consuming b. Optional toleranceMm, notches:[{id,at,mate?}] in matched walk mm. On matched seams choose one gap ("auto" preferred, or explicit 50..500 turning then close). Turning can cross smooth subdivisions of the same matched rail. Keep bends gentle and permanent slots straight. Account for the folded stack and attached hardware. Optional root turning:{stackMm,toolDiameterMm,largestRigidMm?} for measured compressed thickness and tool or rigid component size. Alternatively choose, zip (100..900 entire straight seam) or opening (permanent slot on straight seam, optional at fraction). A closed shell needs turning access. fill:true requires gap.
For a drawstring around one bound opening set drawcord to a single panel.copy.edge on that rim, e.g. "base.1.top". Use full matched side seams and straight bound banks with 22 mm clear depth. The compiler follows the entire loop, marks a 12 mm gap and adds a 20 mm casing tape, 3 mm cord and lock. A feature generates its own cuts. For a permanently flat-backed panel, use a lining feature on the host (only fabric and thicknessMm parameters), no duplicate panel. For separate layers sewn right sides together then turned, use a Main face and a second panel {id:"inner",form:"path",profile:"face",material:"Lining"} with no points, path or size. Replace face with the original flat panel ID. This repeats its actual outline and edge names through edits. Match corresponding edges with orientation same. On ONE straight join set gap in mm. No lining feature, overlay, opening, fill or edge finish on this turned pair. Features {kind,panel?} use measured surfaces: lining (fabric cotton|silk|synthetic), interfacing, padding, facing (panel,edge,through?,depthMm), placket (lengthMm,overlapMm,pitchMm,hardwareMm,fastener button or snap), pocket (widthMm,heightMm), window (widthMm,heightMm,zipMm), zip (lengthMm,hingeMm? may be expressions), tab (widthMm,travelMm,fastener:button|snap|buckle|elastic|cord,hardwareMm,overlapMm,pitchMm?,stretchPct?). Pocket, window, zip, tab, placket accept copy,centerMm,topMm. For a lapped cylinder or taper use form lap size [finishedTopGirth,finishedBottomGirth,axialHeight] including ease but EXCLUDING lap. The compiler adds proportional overlap at the wider end. Keep both closed girths at least as large as the measured girths. Finish all four edges like rect, add interfacing, then wrapClosure (panel,count 2..20, fastener:snap|button, hardwareMm, overlapMm on narrow rim min diameter+16, scales with girth). Use tab only to gather cloth, never to join opposite sides. loops (count 1..16, widthMm of stay elastic, pitchMm at least diameterMm+6, diameterMm of payload, payloadLengthMm on surface, stretchPct and recoveryPct from samples) makes stitched holders. Route needs kind route, side left|right, plugWidthMm,plugHeightMm,bendMm,batteryWidthMm,batteryHeightMm,batteryDepthMm. For a removable two-ended extension use kind cableRun, panel, portSpacingMm (vertical), plugWidthMm, plugHeightMm, plugLengthMm, returnWidthMm, returnHeightMm, returnLengthMm, cableDiameterMm, bendMm, leadMm. Optional copy, centerMm, topMm, depthMm (verified working depth when no perimeter band). Textile ports only, no fixed sockets. Organizer needs kind organizer,bottleDiameterMm,bottleHeightMm,insulationMm,divider:boolean,gripMm.
Optional variables [{id,unit:mm|rad|ratio,value,min,max,locked?}] and constraints [{id,actual,target,unit,tolerance,relation?:equal|atLeast|atMost}]. Constraint tolerance 0..100, use 0.1 mm for measured curves, 0 only for an exact equation. Avoid redundant constraints on fixed inputs. Use one declaration per name, never repeat variables in lets. Without equations, input values stay fixed. Lock confirmed measurements. Define new methods [{op:"define_method",id,version:1,inputs:{name:unit or panel},effects:[cut|shape|join|finish|feature|state],preconditions:[constraints],body:{panels,lets?,calls?,joins?,finishes?,features?,states?},checks:[constraints]}]. Use calls [{op:"apply_method",id,as,targets:{input:panelId},values:{input:{unit,value}},repeat?:1..16}]. Inside methods each feature must name its panel, and Mm fields may be expressions. Earlier definitions only. Generated IDs as_panel or as_1_panel with repeat index i. Groups {id,panels,joins?,finishes?,detachable?} share IDs across seams. Use full panel rows once, inside their group. An ordered trailing subset of already declared panels can instead move into groups by ID. Each panel takes at most one shape object, never an array. Keep labels under 56 characters. For a set put the first item in panels. Each other independent finished item needs its own detachable:true group, distinct IDs and complete joins within that group. A filled item needs its own turning gap. Never detach a required attachment to resolve a failed join. States {id,edge,from:flat|open|closed,to:open|closed|folded} require supporting actions.`;

export const programInstructions = `program: author a new cut and seam network. Example for curved faces with a measured contrast gusset:
{"method":"program","panels":[{"id":"face","form":"ellipse","size":["width","height"],"copies":2,"mirror":true},{"id":"wall","form":"band","profile":"face","size":["depth"],"material":"Contrast"}],"joins":[{"a":"wall.seamStart","b":"wall.seamEnd"},{"a":"face.1.all","b":"wall.near"},{"a":"face.2.all","b":"wall.far","gap":80}],"fill":true}
${programGrammar}`;
