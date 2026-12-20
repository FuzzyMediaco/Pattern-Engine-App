import {resolveCord} from './drawcord';
import {gapPlan} from './turning';
import {turningLoad,type TurningLoad} from './turningMaterial';
import {continuous,drawingLength,pairSubdivisions,segmentRun} from './turningWalk';
import {sector,developedLap} from './wrapClosure';
import {DraftConstraint,type Reading} from './diagnostic';
import {
  componentDesignSchema,
  type ComponentForm,
  type ComponentPanel,
  type Design,
  type Endpoint,
} from '../local/developable/design';
import { buildForm } from '../local/developable/forms';
import { distance, pt, sampleGeometry, type Edge, type Point } from '../local/developable/geometry';
import { attachPatchPocket } from '../local/developable/patchPocket';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import { arithmetic } from './programArithmetic';
import { checks, dependencyGraph, meetsTarget, solveConstraints } from './constraints';
import { fitSeamDimensions } from './fitSeams';
import { expandProgram } from './methods';
import { programTool, type ProgramTool, type Drafting, type Shaping } from './programSchema';
import { shapePanel } from './shaping';
import { namedPath, transformed, type Aliases } from './programPath';
import { curves, curveLength, station, intersection, type Curve } from './curves';
import { programFeaturesSchema } from './featureSchema';
import { applyProgramFeatures } from './layers';

type Panel = ProgramTool['panels'][number];
type Value = (expression: number | string, unit?:'mm'|'rad') => number;
type Span = { edge: string; mm: number; foldedMm:number; straight: boolean; points: Point[]; curves:Curve[] };
type Table = { piece: ComponentPanel; edges: Span[]; aliases: Map<string, Span[]> };
type Rail = { id: string; copy: number; parts: Span[]; name: string };
const copies = (n: number) => Array.from({ length: n }, (_, i) => i);
const length = (parts: Span[]) => parts.reduce((n, p) => n + p.mm, 0);
const folded = (parts: Span[]) => parts.reduce((n, p) => n + p.foldedMm, 0);
const label = (ref: Rail) => ref.id + '.' + (ref.copy + 1) + '.' + ref.name;
const end = (r: Rail, part: Span[] = r.parts): Endpoint => ({
  panel: r.id,
  copy: r.copy,
  edge: part[0].edge,
  ...(part.length > 1 && { through: part[part.length - 1].edge }),
});
const mm = (n: number) => Number(n.toFixed(3)) + ' mm';

function form(p: Panel, number: Value,closures?:ReturnType<typeof expandProgram>['tool']['features']): ComponentForm {
  const args = p.size?.map(x=>number(x,'mm')) ?? [];
  if ((p.profile !== undefined) !== (p.form === 'band')) throw Error('Only a band requires a profile panel ID.');
  if ((p.points !== undefined) !== (p.form === 'path' || p.form === 'strip'))
    throw Error('Provide point rows only for a custom path or developed strip.');
  const check = (n: number, m = n) => {
    if (args.length < n || args.length > m)
      throw Error(p.id + ' needs ' + n + (n !== m ? ' or ' + m : '') + ' size fields for its ' + p.form + '.');
  };
  switch (p.form) {
    case 'lap': {
      check(3);
      const rows=closures?.filter(f=>f.kind==='wrapClosure'&&f.panel===p.id);
      if(rows?.length!==1||rows[0].kind!=='wrapClosure')throw Error('Choose a single matching wrapClosure for '+p.id+'.');
      return developedLap(args[0],args[1],args[2],number(rows[0].overlapMm,'mm')).form;
    }
    case 'sector':
      check(3);
      return sector(args[0],args[1],args[2]).form;
    case 'rect':
      check(2, 3);
      return { kind: 'panel', width: args[0], height: args[1], corner: args[2] ?? 0 };
    case 'disc':
      check(1);
      return { kind: 'circle', diameter: args[0] };
    case 'ellipse':
      check(2);
      return { kind: 'ellipse', width: args[0], height: args[1] };
    case 'tube':
      check(3);
      return { kind: 'frustum', largeDiameter: args[0], smallDiameter: args[1], axialLength: args[2] };
    case 'band':
      check(1);
      return { kind: 'band', profile: p.profile!, depth: args[0], integrated:true };
    case 'gore':
      check(2);
      return { kind: 'gore', diameter: args[0], height: args[1], panels: p.copies ?? 0 };
    case 'strip': {
      check(0);
      return {
        kind: 'developed-strip',
        rows: p.points!.map((row) => {
          if (row.length !== 6) throw Error('Every strip row needs two XYZ points.');
          const [a, b, c, d, e, f] = row.map(x=>number(x,'mm'));
          return [
            [a, b, c],
            [d, e, f],
          ];
        }),
      };
    }
    case 'path': {
      check(0);
      const [origin, ...rows] = p.points!.map((row) => row.map((x,i)=>number(x,row.length===5 && i===2?'rad':'mm')));
      if (origin.length !== 2) throw Error('Start a custom path at a single [x,y] point.');
      const start = pt(origin[0], origin[1]);
      const edges = rows.map((row, i): Edge => {
        const id = 'e' + (i + 1),
          to = pt(row[row.length - 2], row[row.length - 1]);
        if (row.length === 2) return { id, kind: 'line', to };
        const c = pt(row[0], row[1]);
        if (row.length === 4) return { id, kind: 'quadratic', control: c, to };
        if (row.length === 5) return { id, kind: 'arc', center: c, radians: row[2], to };
        if (row.length === 6) return { id, kind: 'cubic', control1: c, control2: pt(row[2], row[3]), to };
        throw Error('Use a line, Bézier segment or circular arc on ' + p.id + '.');
      });
      if (distance(edges[edges.length - 1].to, start) > 1e-5)
        edges.push({ id: 'e' + (edges.length + 1), kind: 'line', to: start });
      return { kind: 'outline', geometry: { version: 1, start, edges } };
    }
  }
}

function register(piece: ComponentPanel, prior: ComponentPanel[], budget: { vertices: number }, names:Aliases): Table {
  const { geometry, edgeGroups } = buildForm(piece.form, prior);
  const { points, ranges } = sampleGeometry(geometry);
  budget.vertices += piece.quantity * points.length;
  if (points.length > 1800 || budget.vertices > 18000)
    throw Error('Split the project into simpler curves before drafting.');
  if (hasCrossingBoundary(points)) throw Error(piece.id + ' crosses its own boundary. Redraw the affected edges.');
  const area =
    points.reduce((a, p, i) => {
      const q = points[(i + 1) % points.length];
      return a + p.x * q.y - p.y * q.x;
    }, 0) / 2;
  if (area < 10)
    throw Error(piece.id + ' needs a clockwise, noncollapsed boundary with Y measured down the sheet.');
  const lines = new Set(geometry.edges.filter((e) => e.kind === 'line').map((e) => e.id));
  const native = curves(geometry);
  const edges = Array.from(edgeGroups ?? ranges, ([edge, { start, end }]) => {
    let sum = 0;
    for (let i = start; i < end; i++) sum += distance(points[i], points[(i + 1) % points.length]);
    const path = points.slice(start, end);
    path.push(points[end % points.length]);
    const section = native.filter(({edge:e}) => {
      const r = ranges.get(e.id)!;
      return r.start >= start && r.end <= end;
    });
    if (section.length) sum = section.reduce((total,c)=>total+curveLength(c),0);
    return { edge, mm: sum, foldedMm:sum, straight: lines.has(edge), points: path, curves:section };
  });
  const aliases = new Map<string, Span[]>([['all', edges]]);
  for (const e of edges) aliases.set(e.edge, [e]);
  for (const [name, ids] of names) {
    const first = edges.findIndex(e=>e.edge===ids[0]);
    const group = edges.slice(first,first+ids.length);
    if (first < 0 || group.length !== ids.length || group.some((e,i)=>e.edge!==ids[i]))
      throw Error('Stale interval ' + name + ' after a path operation.');
    aliases.set(name,group);
  }
  const byPrefix = (name: string, prefix: string) => {
    const list = edges.filter((e) => e.edge.startsWith(prefix));
    if (list.length) aliases.set(name, list);
  };
  switch (piece.form.kind) {
    case 'frustum':
      byPrefix('large', 'largeRim');
      byPrefix('small', 'smallRim');
      break;
    case 'band':
      byPrefix('near', 'near-');
      byPrefix('far', 'far-');
      break;
    case 'developed-strip':
      byPrefix('left', 'left');
      byPrefix('right', 'right');
      break;
  }
  return { piece, edges, aliases };
}

function spans(table: Table, name: string): Span[] {
  const group = table.aliases.get(name);
  if (group) return group;
  // A square-cornered rectangle follows the same clockwise order as a
  // four-line custom path. Existing saved interval inventories stay exact.
  if(/^e[1-4]$/.test(name)&&table.piece.form.kind==='panel'&&!table.piece.form.corner&&table.edges.length===4)
    return [table.edges[Number(name[1])-1]];
  const [from, to] = name.split(':');
  if (!to) throw Error('Unknown edge ' + name + ' on ' + table.piece.id + '. Available edges are ' + [...table.aliases.keys()].join(', ') + '.');
  const a = table.edges.findIndex((s) => s.edge === (table.aliases.get(from)?.[0].edge ?? from)),
    b = table.edges.findIndex((s) => s.edge === (table.aliases.get(to)?.at(-1)?.edge ?? to));
  if (a < 0 || b < a)
    throw Error(
      'Choose an ordered interval on ' +
        table.piece.id +
        '. Available edges are ' +
        [...table.aliases.keys()].join(', ') +
        '.',
    );
  return table.edges.slice(a, b + 1);
}

// A backing cannot pivot at a corner to follow a different host. Check the
// full sampled walk after a rigid translation and rotation, including bends.
function aligns(a: Rail, b: Rail) {
  const path = (r: Rail) => [r.parts[0].points[0], ...r.parts.flatMap((s) => s.points.slice(1))];
  const x = path(a),
    y = path(b);
  if (x.length !== y.length) return false;
  const angle = (p: Point[]) => Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
  const theta = angle(x) - angle(y),
    c = Math.cos(theta),
    s = Math.sin(theta);
  return y.every((point, i) => {
    const dx = point.x - y[0].x,
      dy = point.y - y[0].y;
    return distance(x[i], pt(x[0].x + c * dx - s * dy, x[0].y + s * dx + c * dy)) <= 0.5;
  });
}

// Bound the tree before schema parsing, which otherwise constructs a
// validation error per child even for an overlong array. Reject circular
// in-memory input as well as unsafe object keys dropped by JSON decoders.
function boundedTree(input:unknown) {
  let entries=0, chars=0;
  const stack=new Set<object>();
  function scan(value:unknown) {
    if (++entries>24000 || stack.size>20 || chars>128000)
      throw Error('Simplify the program to fewer than 128000 bytes.');
    if (typeof value==='string') {
      chars+=value.length;
      if (value.length>180) throw Error('Shorten the program entry.');
    } else if (value && typeof value==='object') {
      if (stack.has(value)) throw Error('Remove the circular program reference.');
      if (Array.isArray(value) && value.length>128) throw Error('Split the oversized program array.');
      stack.add(value);
      for (const key of Object.keys(value)) {
        if (key==='prototype' || Object.hasOwn(Object.prototype,key)) throw Error('Unsafe program identifier '+key+'.');
        chars+=key.length;
        scan((value as Record<string,unknown>)[key]);
      }
      stack.delete(value);
    }
  }
  scan(input);
}

/** Translate data into the existing, auditable component graph. Time and memory
 * are bounded before the more expensive offset and graph validation passes. */
export function compileProgram(
  input: ProgramTool,
  dimensions: { width: number; height: number; depth: number },
  allowanceMm: number,
  fabric = '',
): Design {
  return evaluate(input,dimensions,allowanceMm,fabric);
}
type Scope={width:number;height:number;depth:number};
type Query={id:string;edge:string|null};
type Inspection={
  candidate:'measure-only';unit:'mm';allowanceMm:number;rails:Reading[];remaining:number
};

// Share the entire solver and curve walk with issuance. The probe exits
// before claim/finish and never constructs a partial Design or print ticket.
export function measureProgram(input:ProgramTool,dimensions:Scope,allowanceMm:number,fabric:string,queries:Query[]){
  if(!Array.isArray(queries)||!queries.length||queries.length>12||queries.some(q=>
    !q||typeof q.id!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,29}$/.test(q.id)||
    q.edge!==null&&(typeof q.edge!=='string'||!/^[A-Za-z][\w-]{0,47}(?::[A-Za-z][\w-]{0,47})?$/.test(q.edge))))
    throw Error('Choose 1 to 12 named panels and a local edge or null to list its rails.');
  return evaluate(input,dimensions,allowanceMm,fabric,queries);
}
// A recorded allowance is part of the program. Disagreeing paper settings
// must fail replay rather than quietly moving the cutting line.
export function resolveProgramAllowance(tool:ProgramTool,explicit?:number){
  if(explicit!==undefined&&tool.allowanceMm!==undefined&&Math.abs(explicit-tool.allowanceMm)>1e-7)
    throw Error('Reconcile the saved program seam allowance with the paper settings.');
  return explicit??tool.allowanceMm??8;
}
function evaluate(input:ProgramTool,dimensions:Scope,allowanceMm:number,fabric:string):Design;
function evaluate(input:ProgramTool,dimensions:Scope,allowanceMm:number,fabric:string,queries:Query[]):Inspection;
function evaluate(input:ProgramTool,dimensions:Scope,allowanceMm:number,fabric:string,queries?:Query[]):Design|Inspection {
  boundedTree(input);
  const source = programTool.parse(input);
  resolveProgramAllowance(source,allowanceMm);
  if (
    ![dimensions.width, dimensions.height, dimensions.depth].every(
      (n) => Number.isFinite(n) && n > 0 && n <= 3500,
    ) ||
    !Number.isFinite(allowanceMm) ||
    allowanceMm < 0 ||
    allowanceMm > 35
  )
    throw Error('Check programme dimensions and seam allowance in millimetres.');
  const drafting:Drafting = {
    version:1, solver:'bounded-1', source, dimensions:{width:dimensions.width,height:dimensions.height,depth:dimensions.depth},
    allowanceMm, dependencies:[], methods:[], calls:[], groups:[], separate:[],
    variables:[], checks:[], notches:[], resources:{vertices:0,cuts:0,evaluations:1,bytes:0,work:0},
  };
  const {tool:expanded,units} = expandProgram(source,drafting);
  const tool = fitSeamDimensions(expanded);
  drafting.dependencies = dependencyGraph(tool);
  const panels=new Map(tool.panels.map(p=>[p.id,p]));
  if (panels.size!==tool.panels.length) throw Error('Use a distinct panel ID for each cut.');
  const ordered=drafting.dependencies.filter(d=>d.id.startsWith('panel.')).map(d=>panels.get(d.id.slice(6))!);
  const maxCuts = tool.groups?.length ? 96 : 64;
  const reads = new Map(drafting.dependencies.map(x=>[x.id,x.reads]));
  const required = new Set((tool.constraints??[]).map(c=>'check.'+c.id));
  for (const id of required) for (const key of reads.get(id)??[]) required.add(key);
  const spend = (amount:number) => {
    drafting.resources.work += amount;
    if (drafting.resources.work > 1_000_000) throw Error('Simplify the curves or reduce the solver work.');
  };
  function draft(values:Record<string,number>, trial=false) {
    spend(1);
    const shaping:Shaping[]=[];
    const map = new Map<string, Table>();
    function lookup(id: string) {
      const item = map.get(id);
      if (!item) throw Error('Define panel ' + id + ' before referencing its edges.');
      return item;
    }
    const measurements = (ref:string) => {
      const [id,key,tail] = ref.split('.');
      const table = lookup(id);
      if (ref.split('.').length>3 || tail && !(+key >= 1 && +key <= table.piece.quantity))
        throw Error('Choose a physical copy of ' + id + ' to walk.');
      return spans(table,tail ?? key);
    };
    const read = (ref:string) => measurements(ref).flatMap(s=>s.curves);
    const path = (ref:string) => measurements(ref).flatMap((s,i)=>i?s.points.slice(1):s.points);
    // X, Y and tangent queries commonly refer to one station. Never reuse
    // an observation across solver trials where the panel may have moved.
    const stations=new Map<string,ReturnType<typeof station>>();
    const crossings=new Map<string,Point>();
    const { calculate: n, verify } = arithmetic(dimensions, allowanceMm, {...tool.lets,...values},
      ref => length(measurements(ref)), {
        units, typed:true, spend,
        folded:ref=>folded(measurements(ref)),
        position:(ref,mm)=>{
          const key=ref+'@'+mm;
          const known=stations.get(key);
          if (known) return known;
          const list=read(ref);
          spend(100+list.length*10);
          const position=station(list,mm);
          stations.set(key,position);
          return position;
        },
        crossing:(a,b)=>{
          const key=a+'@'+b;
          const known=crossings.get(key);
          if (known) return known;
          const left=path(a),right=path(b);
          spend(left.length*right.length);
          const hit=intersection(left,right);
          crossings.set(key,hit);
          return hit;
        },
      });
    const design: Design = {
      version: 1,
      panels: [],
      joins: [],
      finishes: [],
      ...(tool.contrastColor && { undersideColor: tool.contrastColor }),
      ...(tool.fill && { fill: 'loose-fiber' }),
    };
    const budget = { vertices: 0 };
    let cuts = tool.pocket ? 1 : 0;
    for (const p of ordered) {
      if (trial&&!required.has('panel.'+p.id)) continue;
      spend(8+(p.points?.length??0)+(p.path?.length??0));
      if (map.has(p.id)) throw Error('Use a distinct panel ID instead of repeating ' + p.id + '.');
      const quantity = p.copies ?? 1;
      if ((cuts += quantity) > maxCuts) throw Error('Limit the assembled groups to ' + maxCuts + ' physical cuts.');
      if (p.mirror && quantity % 2 !== 0) throw Error('Mirror ' + p.id + ' in complete pairs.');
      const names:Aliases = new Map();
      let shape:ComponentForm;
      if (p.form==='path' && p.profile) {
        // A material copy depends on the final boundary, including registered
        // subedges. It never inherits stitching, folds or material implicitly.
        if (p.path || p.start || p.points || p.size)
          throw Error('Choose either a linked profile or an independent outline for '+p.id+'.');
        const source=lookup(p.profile);
        const boundary=source.piece.form;
        if (shaping.some(s=>s.panel===p.profile) ||
          !['panel','outline','circle','ellipse'].includes(boundary.kind))
          throw Error('Link a flat unshaped profile. Give folded or developed parts a separate outline.');
        shape=structuredClone(boundary);
        for(const [key,group] of source.aliases) {
          if(key!=='all' && (group.length!==1 || group[0].edge!==key))
            names.set(key,group.map(e=>e.edge));
        }
      } else shape = p.path || p.start ? {kind:'outline',geometry:namedPath(p,n,read,names)}
        : form(p,n,tool.features);
      if (p.transforms||p.shape) {
        const formCheck=componentDesignSchema.shape.panels.element.shape.form.safeParse(shape);
        if (!formCheck.success) throw Error('Check dimensions for '+p.id+'. '+formCheck.error.issues[0].message);
      }
      if (shape.kind === 'band') {
        const profile = lookup(shape.profile);
        for (const [key,group] of profile.aliases) {
          if (key === 'all' || group.length === 1 && group[0].edge === key) continue;
          names.set('near-'+key,[...group].reverse().map(e=>'near-'+e.edge));
          names.set('far-'+key,group.map(e=>'far-'+e.edge));
        }
      }
      let shaped:Shaping|undefined;
      if (p.transforms || p.path) {
        // Once a surface has been flattened, allow editing its paper rails
        // without pretending the modified sheet still has its native pose.
        // Preserve named multi-segment seams by physical walk, not positions
        // in the path array (a single arc produces many mesh samples).
        const {geometry:g,edgeGroups}=buildForm(shape,design.panels);
        if(shape.kind==='frustum'||shape.kind==='band'){
          const set=(alias:string,prefix:string)=>{
            const list=g.edges.map(e=>e.id).filter(name=>name.startsWith(prefix));
            if(list.length)names.set(alias,list);
          };
          if(shape.kind==='frustum'){set('large','largeRim');set('small','smallRim');}
          else {set('near','near-');set('far','far-');}
        }
        if(edgeGroups){
          const spans=sampleGeometry(g).ranges;
          for(const [alias,{start,end}] of edgeGroups){
            const list=[...spans].filter(([,r])=>r.start>=start&&r.end<=end).map(([id])=>id);
            if(!list.length||spans.get(list[0])!.start!==start||spans.get(list.at(-1)!)!.end!==end)
              throw Error('Align '+alias+' to complete edges before transforming '+p.id+'.');
            names.set(alias,list);
          }
        }
        // A self-walk is scoped to the last fully defined boundary. Keep
        // intermediate rails out of the final design, vertex budget and caches.
        const invalidate=()=>{stations.clear();crossings.clear()};
        shape = {kind:'outline',geometry:transformed(g,p,n,names,boundary=>{
          const staged=register({id:p.id,label:p.label??p.id,material:p.material??'Main',
            form:{kind:'outline',geometry:boundary},quantity,mirror:p.mirror??false},
            design.panels,{vertices:0},names);
          spend(staged.edges.reduce((s,e)=>s+e.points.length,0));
          invalidate();
          map.set(p.id,staged);
        })};
        if(map.delete(p.id))invalidate();
      }
      if (p.shape) {
        if (shape.kind!=='panel' && shape.kind!=='outline')
          throw Error('Apply shaping to a flat panel or named path.');
        const result=shapePanel(p.id,buildForm(shape).geometry,p.shape,n,names);
        shape={kind:'outline',geometry:result.geometry};
        shaped=result.record;
        shaping.push(shaped);
      }
      const next: ComponentPanel = {
        id: p.id,
        label: p.label ?? p.id.replace(/_/g, ' '),
        material: p.material ?? 'Main',
        quantity,
        mirror: p.mirror ?? false,
        form: shape,
      };
      const checked = componentDesignSchema.shape.panels.element.safeParse(next);
      if (!checked.success) throw Error('Check dimensions for ' + p.id + '. ' + checked.error.issues[0].message);
      const table=register(next, design.panels, budget, names);
      spend(table.edges.reduce((s,e)=>s+e.points.length,0)*quantity);
      if (shaped) for (const interval of [...shaped.intervals,...shaped.crossing?.intervals??[]])
        spans(table,interval.edge)[0].foldedMm=interval.foldedMm;
      map.set(p.id,table);
      design.panels.push(next);
    }
    if (!trial) verify();
    return {map,lookup,design,n,budget,shaping};
  }
  let solution:Record<string,number> = {};
  if (tool.constraints?.length || tool.variables?.length) {
    // A range can describe an editable input even when there is no
    // equation to solve. Bind its declared value for this compilation,
    // rechecking bounds. Never search for an unrequested replacement.
    const inputs=tool.variables??[];
    const controls=tool.constraints?.length ? inputs : inputs.map(p=>({...p,locked:true}));
    const result = solveConstraints(controls, values=>checks(tool.constraints??[],draft(values,true).n),reads);
    solution = result.values;
    drafting.resources.evaluations = result.evaluations;
    drafting.variables = result.variables;
    drafting.checks = result.checks;
  }
  const {map,lookup,design,n,budget,shaping} = draft(solution);
  if (shaping.length) drafting.shaping=shaping;
  for (const call of drafting.calls) {
    const inputs=source.methods!.find(m=>m.id===call.id)!.inputs;
    call.values={};
    for (const [key,unit] of Object.entries(inputs)) if (unit!=='panel')
      call.values[key]={unit,value:n(call.as+'_'+key,unit)};
  }
  if (tool.constraints?.length) checks(tool.constraints,n).forEach(c=>{
    if (!meetsTarget(c)) throw Error('Recheck constraint '+c.id+' on the complete assembly.');
  });

  const mm3=(n:number)=>Number(n.toFixed(3));
  const reading=(handle:string,parts:Span[]):Reading=>({
    handle,rawMm:mm3(length(parts)),finishedMm:mm3(folded(parts))
  });
  const describe=(r:Rail)=>reading(label(r),r.parts);
  const available=(t:Table)=>[...t.aliases.entries()].slice(0,14).map(([edge,parts])=>
    reading(t.piece.id+'.'+edge,parts));
  if(queries){
    const seen=new Map<string,Reading>();
    for(const q of queries){
      const t=lookup(q.id);
      const names=q.edge===null?[...t.aliases.keys()]:[q.edge];
      for(const name of names){
        const handle=q.id+'.'+name;
        if(!seen.has(handle))seen.set(handle,reading(handle,spans(t,name)));
      }
    }
    const rails=[...seen.values()].slice(0,14);
    return {candidate:'measure-only',unit:'mm',allowanceMm,rails,remaining:seen.size-rails.length};
  }
  function rails(handle: string, expandNext = false) {
    const [id, key, tail] = handle.split('.');
    const table = lookup(id),
      name = tail ?? key,
      count = table.piece.quantity;
    let parts:Span[];
    try{parts=spans(table,name)}
    catch(e){
      throw new DraftConstraint((e as Error).message,{
        operation:'register',constraint:'handle',piece:id,rails:available(table),unit:'count',
        choices:['Use a resolved edge handle on this panel.', 'Split a boundary where only an interval is needed.']
      });
    }
    if (!tail && count !== 1) throw Error('Give ' + id + ' a copy number (1–' + count + ') or * for every copy.');
    if (tail && key === 'next' && !expandNext) throw Error('Use next only with a matching * on the first edge.');
    const indices = !tail
      ? [0]
      : key === '*'
        ? copies(count)
        : key === 'next'
          ? copies(count).map((i) => (i + 1) % count)
          : [Number(key) - 1];
    if (indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count))
      throw Error('There are ' + count + ' copies of ' + id + '.');
    return indices.map((copy) => ({ id, copy, parts, name }));
  }

  // Claim each physical edge once. A backing uses the host as a non-consuming
  // overlay. A seam slot subdivides one claim rather than masking a second join.
  const claims = new Map<string,string>();
  function claim(r: Rail, owner:string) {
    for (const part of r.parts) {
      const k = r.id + '.' + (r.copy + 1) + '.' + part.edge;
      if (claims.has(k)) throw new DraftConstraint(k + ' was used twice. Split the edge or remove a duplicate join.',{
        operation:'claim',constraint:'duplicate',piece:r.id,rails:[reading(k,[part])],unit:'count',
        actual:2,expected:1,choices:[claims.get(k)+' and '+owner+' overlap this physical rail. Remove only the redundant claim.','Name two disjoint subedges and register each once.']
      });
      claims.set(k,owner);
    }
  }
  function finish(edge: Endpoint, treatment: Design['finishes'][number]['treatment'], allowance?: number, folds?:2) {
    if (design.finishes.length >= 200) throw Error('Simplify the edge finishes.');
    if(folds===2&&(treatment!=='hem'||allowance===undefined||allowance<6))
      throw Error('An equal double turn needs a hem with at least 3 mm of cloth per fold.');
    design.finishes.push({ edge, treatment, ...(allowance !== undefined && { allowanceMm: allowance }),...(folds&&{folds}) });
  }
  function stitch(j: Design['joins'][number]) {
    if (design.joins.length >= 180) throw Error('Simplify the join groups.');
    design.joins.push(j);
  }
  const pendingGaps:{host:Endpoint;resolve:(load:TurningLoad)=>void}[]=[];
  for (const [index, sew] of (tool.joins ?? []).entries()) {
    if(sew.chain!==undefined){
      // Match an ordered list of independent edges to a single walked
      // boundary. An inverse traversal reverses both the interval order
      // on B and the sewing direction inside each interval.
      if((sew.kind&&sew.kind!=='match')||sew.ratio!==undefined||sew.opening!==undefined||
         sew.gap!==undefined||sew.zip!==undefined||sew.at!==undefined)
        throw Error('Give openings and take-up a dedicated edge outside the chain.');
      const b=rails(sew.b);
      const a=rails(sew.a);
      if(sew.chain==='reverse')a.reverse();
      else if(sew.chain!=='copies')for(const ref of sew.chain.split(',')){
        a.push(...rails(ref));
        if(a.length>32)throw Error('Join at most 32 physical edges in a single walk.');
      }
      if(b.length!==1||a.length<2)throw Error('Match a chain of at least two edges to a single continuous run.');
      const target=b[0];
      for(const side of [target,...a]){
        if(Math.abs(folded(side.parts)-length(side.parts))>.00001||length(side.parts)<3)
          throw Error('Resolve shaping separately and allow at least 3 mm per chain interval.');
        claim(side,'joins['+index+']');
      }
      const total=a.reduce((sum,row)=>sum+length(row.parts),0),goal=length(target.parts);
      const tolerance=sew.toleranceMm??1;
      if(Math.abs(total-goal)>tolerance+1e-6)throw new DraftConstraint(
        'The combined run measures '+mm(total)+' against '+mm(goal)+' on '+label(target)+'. Recalculate the individual edge lengths to match.',{
          operation:'join',index,constraint:'length',piece:target.id,unit:'mm',actual:mm3(total),expected:mm3(goal),
          rails:[describe(target),...a.slice(0,2).map(describe)],
          choices:['Set the final run to the remaining measured length.', 'Split at a separate shaping seam.']
        });
      const orientation=sew.orientation??'opposite';
      // Measure all stations along the concatenated source. The target
      // uses the same walk in its own orientation. A transfer exactly on
      // a junction belongs to both adjoining pieces and one target.
      let previous=0;
      const named=new Set<string>();
      for(const mark of sew.notches??[]){
        const x=n(mark.at,'mm'),y=x*goal/total;
        if(named.has(mark.id)||x<=previous||x>=total)
          throw Error('Use distinct, increasing internal chain stations at '+mark.id+'.');
        if(mark.mate!==undefined&&Math.abs(n(mark.mate,'mm')-y)>.01)
          throw Error('Rewalk '+mark.id+' at '+mm(y)+' on the matched continuous edge.');
        named.add(mark.id);
        previous=x;
        const record=(side:Rail,distance:number)=>{
          if(drafting.notches.length>=512)throw Error('Split the registration marks into smaller groups.');
          const span=length(side.parts);
          const position=Math.max(0,Math.min(span,distance));
          drafting.notches.push({id:mark.id,...end(side),distanceMm:position,fraction:position/span});
        };
        let offset=0;
        for(const side of a){
          const span=length(side.parts);
          if(x>=offset-.01&&x<=offset+span+.01)record(side,x-offset);
          offset+=span;
        }
        record(target,orientation==='same'?y:goal-y);
      }
      let cursor=0;
      for(const [k,side] of a.entries()){
        const start=cursor/total;
        cursor+=length(side.parts);
        const stop=k===a.length-1?1:cursor/total;
        const walk=orientation==='same'?{from:start,to:stop}:{from:1-stop,to:1-start};
        stitch({
          a:end(side),b:{...end(target),walk},mode:'match',registerEnds:true,orientation,
          ...(sew.toleranceMm!==undefined&&{toleranceMm:tolerance}),
          instruction:'With right sides together, join '+side.id+' copy '+(side.copy+1)+' to section '+(k+1)+' of '+a.length+
            ' on '+target.id+' copy '+(target.copy+1)+'. Follow the continuous seam from '+mm(cursor-length(side.parts))+' to '+
            mm(cursor)+' measured from the '+(orientation==='same'?'start':'end')+' mark. Match the registration marks and sew at '+mm(allowanceMm)+'.'
        });
      }
      continue;
    }
    const cyclic=sew.a.includes('.*.');
    const partner=cyclic&&!map.has('next')&&/^next\.[^.]+$/.test(sew.b)
      ?sew.a.split('.')[0]+'.'+sew.b:sew.b;
    const left = rails(sew.a),
      right = rails(partner, cyclic);
    if (left.length !== right.length)
      throw new DraftConstraint('Paired seam ' + (index + 1) + ' requires one partner for each physical copy.',{
        operation:'join',index,constraint:'paired-copies',piece:left[0].id,unit:'count',actual:left.length,expected:right.length,
        rails:[describe(left[0]),describe(right[0])],choices:['Match each physical copy exactly once. Specify copy numbers when using partial runs.']
      });
    const kind = sew.kind ?? 'match',
      overlay = kind === 'overlay',
      mode = overlay ? 'match' : kind;
    const special = [sew.opening, sew.gap, sew.zip].filter((x) => x !== undefined).length;
    if (special > 1 || (kind !== 'match' && special) || (sew.at !== undefined && sew.opening === undefined))
      throw Error('Use only one opening, turning gap or zipper on a matched seam.');
    for (const [i, a] of left.entries()) {
      const b = right[i];
      claim(a,'joins['+index+']');
      if (!overlay) claim(b,'joins['+index+']');
      const l = length(a.parts),
        r = length(b.parts);
      // Length ratios can be measured from physical copies, including
      // unequal wildcard partners. A scalar denominator is a distance
      // only if it explicitly names the measured length of its mate.
      const expr=typeof sew.ratio==='string'?sew.ratio.replace(/\s+/g,''):'';
      const quotient=expr.match(/^walk\(([^)]+)\)\/(\d+(?:\.\d+)?)$/);
      const measured=mode!=='match'&&(expr==='auto'||(
        quotient && quotient[1]===sew.a && Math.abs(Number(quotient[2])-r)<1e-5));
      const ratio=measured?l/r:sew.ratio===undefined?1:n(sew.ratio,'ratio');
      if (!Number.isFinite(ratio) || (mode === 'match' ? ratio !== 1 : Math.abs(ratio-1)<1e-8 || ratio > 4 || ratio < 0.3))
        throw Error('Use a plain match for equal lengths. For gather or ease give lengthA/lengthB or ratio "auto" within 0.3 to 4.');
      if (mode==='ease' && Math.max(ratio,1/ratio)>1.15)
        throw Error('This much take-up needs a gather or a redesigned seam.');
      const foldA=!overlay&&Math.abs(l-folded(a.parts))>1e-6;
      const foldB=!overlay&&Math.abs(r-folded(b.parts))>1e-6;
      const takeUp=foldA||foldB;
      if (takeUp && (foldA&&foldB || kind!=='match' || special || sew.notches))
        throw Error('Join one folded edge at a time to an unshaped mate using its automatic registration marks.');
      if (Math.abs((foldA?folded(a.parts):l) - (foldB?folded(b.parts):r) * ratio) > (sew.toleranceMm ?? 1) + 1e-6)
        throw new DraftConstraint(
          label(a) +
            ' measures ' +
            mm(l) +
            ' but ' +
            label(b) +
            ' measures ' +
            mm(r) +
            '. Recalculate the matching edge with walk() or state the intended ratio.',
          {operation:'join',index,constraint:'length',piece:a.id,rails:[describe(a),describe(b)],unit:'mm',
           actual:mm3(folded(a.parts)),expected:mm3(folded(b.parts)*ratio),tolerance:sew.toleranceMm??1,
           choices:['Drive the dependent side from walk() or folded() of its mate.',
             'If fullness is part of the brief, declare a measured gather. Keep the locked seams.']},
        );
      const orientation =
        sew.orientation ??
        (overlay ||
        a.name === 'far' ||
        b.name === 'far' ||
        (a.name === 'all' && b.name === 'all') ||
        (a.id === b.id && a.name === b.name)
          ? 'same'
          : 'opposite');
      if (overlay && (a.id === b.id || orientation !== 'same' || !aligns(a, b)))
        throw Error(
          'Align the backing and host curves in the same direction. Use the same outline for both layers.',
        );
      const direction =
        orientation === 'same' ? 'Match the start marks together.' : 'Match each start mark to the other end.';
      const names = label(a) + ' and ' + label(b);
      if (takeUp) {
        const shaped=foldA?a:b;
        const primary=shaping.find(s=>s.panel===shaped.id)!;
        const record=primary.crossing?.intervals[0].edge===shaped.parts[0].edge?
          {...primary,...primary.crossing,finishedMm:primary.crossing.intervals.reduce((sum,p)=>sum+p.foldedMm,0)}:primary;
        if (shaped.parts.length!==record.intervals.length ||
          shaped.parts.some((p,i)=>p.edge!==record.intervals[i].edge))
          throw Error('Match the whole shaped interval '+record.panel+'.'+record.edge+' to a dedicated mate.');
        const gather=record.op==='gather';
        let x=0,y=0;
        const intervals=shaped.parts.map((part,index)=>{
          const dx=foldA?part.mm:part.foldedMm, dy=foldA?part.foldedMm:part.mm;
          x+=dx/(foldA?l:folded(b.parts));
          y+=dy/(foldB?r:folded(a.parts));
          return {a:index===shaped.parts.length-1?1:x,b:index===shaped.parts.length-1?1:y,ratio:gather?l/r:1};
        });
        if (foldB && orientation==='opposite') {
          // The B intervals are described in cut order. Reverse both
          // cumulative maps when walking them from the other end.
          const reversed=intervals.slice(0,-1).reverse().map(q=>({...q,a:1-q.a,b:1-q.b}));
          intervals.splice(0,reversed.length,...reversed);
        }
        stitch({orientation,a:end(a),b:end(b),intervals,mode:gather?'gather':'match',
          ...(gather&&{ratio:l/r}),...(sew.toleranceMm&&{toleranceMm:sew.toleranceMm}),
          instruction:'Check the '+record.op+' before attaching '+names+'. '+direction+
            ' Match the registration marks at the finished length of '+mm(record.finishedMm)+'. Keep folds in place and stitch through all layers.'});
        continue;
      }
      const intervals:NonNullable<Design['joins'][number]['intervals']>=[];
      if (sew.notches) {
        let lastA = 0, lastB = 0;
        const seen = new Set<string>();
        const section=(x:number,y:number,where:string)=>{
          // A solver residual below one micron is not a deliberate ease
          // distribution and cannot usefully be marked on a paper pattern.
          const local=Math.abs((x-lastA)-(y-lastB))<.001 ? 1 : (x-lastA)/(y-lastB);
          if ((kind==='match'||overlay) && Math.abs((x-lastA)-(y-lastB))>(sew.toleranceMm??1)+1e-6)
            throw Error(where+' does not match the walked seam.');
          if (mode!=='match') {
            if (local<.3-1e-8 || local>4+1e-8 || (ratio-1)*(local-1)<-1e-8 ||
              mode==='ease' && Math.max(local,1/local)>1.15+1e-8)
              throw Error(where+' exceeds the local '+mode+' limit or reverses the take-up.');
            intervals.push({a:x/l,b:y/r,ratio:Math.abs(local-1)<1e-8?1:local});
          }
        };
        for (const notch of sew.notches) {
          if (seen.has(notch.id)) throw Error('Repeated notch ' + notch.id + '.');
          seen.add(notch.id);
          const x = n(notch.at,'mm'), y = notch.mate === undefined ? x * r / l : n(notch.mate,'mm');
          if (!(x>lastA && y>lastB && x<l && y<r)) throw Error('Order notch ' + notch.id + ' along both seam walks.');
          section(x,y,'Notch '+notch.id);
          for (const [rail,d] of [[a,x],[b,orientation==='opposite' ? r-y : y]] as const) {
            if (drafting.notches.length >= 512) throw Error('Split the registration marks into smaller groups.');
            drafting.notches.push({id:notch.id,...end(rail),fraction:d/length(rail.parts),distanceMm:d});
          }
          lastA = x; lastB = y;
        }
        section(l,r,'The final notch');
      }
      const base = { orientation, mode, ...(sew.toleranceMm && {toleranceMm:sew.toleranceMm}), ...(overlay && { overlay: true }), ...(mode !== 'match' && { ratio }) };
      if (intervals.length) {
        stitch({...base,a:end(a),b:end(b),intervals});
        continue;
      }
      if (sew.opening !== undefined || sew.zip !== undefined) {
        if (![a,b].every(p=>p.parts.every((part,k)=>part.straight &&
          (!k || sew.opening!==undefined && continuous(p.parts[k-1],part)))))
          throw Error('Use individual straight edges for a zipper or a straight continuous run for an access slot.');
        if (sew.opening !== undefined) {
          const size = n(sew.opening,'mm'),
            center = sew.at !== undefined ? n(sew.at,'ratio') : 0.5;
          if (
            size < 15 ||
            size > 1000 ||
            center < 0.1 ||
            center > 0.9 ||
            Math.min(l, r) * Math.min(center, 1 - center) - size / 2 < 12 - 1e-6
          )
            throw new DraftConstraint('Keep at least 12 mm of stitching on each end of a 15–1000 mm slot.',{
              operation:'access',index,constraint:'slot-length',piece:a.id,unit:'mm',actual:mm3(size),
              expected:mm3(Math.max(0,Math.min(1000,2*(Math.min(l,r)*Math.min(center,1-center)-12)))),
              rails:[describe(a),describe(b)],choices:[
                'The expected value is the maximum slot at this center. Use at least 15 mm. Keep both anchors.',
                'For a fixed opening use a longer run or move its center within the straight seam.']
            });
          const flip = orientation === 'opposite';
          const sub = (rail: Rail, part: 'before' | 'after' | 'opening', c: number) => ({
            ...end(rail),
            window: { part, spanMm: size, center: c },
          });
          finish(sub(a, 'opening', center), 'open');
          finish(sub(b, 'opening', flip ? 1 - center : center), 'open');
          for (const first of [true, false])
            stitch({
              ...base,
              a: sub(a, first ? 'before' : 'after', center),
              b: sub(b, first !== flip ? 'before' : 'after', flip ? 1 - center : center),
              registerEnds: true,
              instruction:
                'Place ' +
                names +
                ' right sides together. ' +
                direction +
                ' Sew the marked section ' +
                (first ? 'before' : 'after') +
                ' the ' +
                mm(size) +
                ' slot. Backstitch at the opening. ' +
                (first
                  ? 'Keep the slot unsewn.'
                  : 'Press the allowances open. Turn under and topstitch around the slot, reinforcing both ends. Test access.'),
            });
        } else {
          const zip = n(sew.zip!,'mm');
          if (zip < 100 || zip > 900) throw Error('Use an invisible zipper between 100 and 900 mm long.');
          if (Math.max(Math.abs(l - zip), Math.abs(r - zip)) > 1)
            throw new DraftConstraint('Use a zipper fitted to the ' + mm(l) + ' seam on ' + label(a) + '.',{
              operation:'access',index,constraint:'zip-length',piece:a.id,unit:'mm',actual:mm3(zip),expected:mm3(l),
              rails:[describe(a),describe(b)],choices:['Split both seam rails at the zipper stops.','Use a measured faced zip opening on a clear host.']
            });
          stitch({
            ...base,
            a: end(a),
            b: end(b),
            registerEnds: true,
            zipperMm: zip,
            zipperStyle: 'invisible',
            instruction:
              'Fit ' +
              mm(zip) +
              ' of usable invisible zipper teeth along ' +
              names +
              '. ' +
              direction +
              ' Open the zipper and pin each tape right sides together to its edge. Sew near the coil with an invisible zipper foot. Check both stops and leave it open for turning.',
          });
        }
        continue;
      }

      // Split compatible profiles into individually walked seam pairs. A ring
      // gets a single turning gap on the last repetition, away from corners.
      const mates = orientation === 'same' ? b.parts : [...b.parts].reverse();
      const sections =
        a.parts.length === mates.length && a.parts.every((p, k) => Math.abs(p.mm - mates[k].mm * ratio) <= (sew.toleranceMm??1)+1e-6);
      const gapValue = i === left.length-1 ? sew.gap : undefined;
      const opposite=orientation==='opposite',tolerance=sew.toleranceMm??1;
      const pairs=sections?a.parts.map((p,k)=>({a:[p],b:[mates[k]]})):
        gapValue!==undefined?pairSubdivisions(a.parts,b.parts,opposite,tolerance):
        overlay||a.name==='all'&&b.name==='all'?undefined:[{a:a.parts,b:b.parts}];
      if (!pairs) throw Error('Match the corner sequence along '+names+' or name individual edges for the join.');
      // A short baste-on attachment can land wholly inside a longer host
      // edge. Register both its ends in the print and the sewing guide.
      // New registered spans have an explicit clearance constraint. Never
      // rewrite the assembly instructions of pre-existing saved overlays.
      const inset=overlay&&b.parts.length===1&&/^railFit\d+_\d+Span$/.test(b.name)&&
        tool.constraints?.some(c=>c.id===b.name.slice(0,-4)+'Room');
      const seams=pairs.map(pair=>({...base,a:end(a,pair.a),b:end(b,pair.b),
        ...(inset&&{registerEnds:true,instruction:'Transfer both end marks to '+b.id+' copy '+(b.copy+1)+
          '. Position '+a.id+' copy '+(a.copy+1)+' on the wrong side of the flat panel, matching A to A and B to B. '+
          'Baste between the marks, then secure the '+mm(l)+' attachment with a second row of stitching in the allowance. Keep the rest of the panel free.'})}));
      seams.forEach(stitch);
      if (gapValue!==undefined) {
        const requested=gapValue==='auto'?undefined:n(gapValue,'mm');
        // Wait for physical copies, backing layers and working hardware.
        // Resolve only this requested seam, retaining every unrelated join.
        pendingGaps.push({host:seams[0].a,resolve(load){
          const plan=gapPlan({panel:a.id,index,pairs,opposite,tolerance,allowance:allowanceMm,
            input:source.turning,filled:!!tool.fill,load,rails:[describe(a),describe(b)],requested});
          const {from,to,size}=plan;
          const run=segmentRun(pairs,from,to,opposite);
          const joint=design.joins.indexOf(seams[from]);
          if (joint<0 || seams.slice(from,to+1).some((seam,j)=>design.joins[joint+j]!==seam))
            throw Error('Keep the paired turning seams together.');
          const multi=run.a.length>1||run.b.length>1;
          // Preserve existing single-span records when the former
          // opening and both banks remain unchanged.
          const measured=multi||Math.abs(drawingLength(run.a)-drawingLength(run.b))>.000001||
            requested===undefined&&plan.materialChange;
          const instruction='Place '+a.id+' copy '+(a.copy+1)+' against '+b.id+' copy '+(b.copy+1)+
            ' with right sides together. '+direction+' Sew at '+mm(allowanceMm)+
            '. Backstitch at both stops. Test the folded cloth and actual fittings on a sample. Plan for '+
            mm(plan.stack)+' of cloth around a tool or fitting up to '+mm(plan.rigid)+' across.';
          design.joins.splice(joint,to-from+1,{...base,a:end(a,run.a),b:end(b,run.b),
            turningGapMm:size,...(measured&&{registerEnds:true,instruction})});
        }});
      }
    }
  }
  for (const [index,row] of (tool.finishes ?? []).entries()) {
    for (const r of rails(row.edge)) {
      claim(r,'finishes['+index+']');
      const turn=shaping.find(s=>s.panel===r.id&&s.allowanceMm&&r.parts.some(p=>p.edge===s.intervals[0].edge));
      // A generic finish on a row of edges can include an already shaped
      // hem. Split the run at the turn and keep its full measured extension.
      // A contradictory finish or an explicit nonzero mismatch still fails.
      if(turn&&row.folds===2)throw Error('Specify the double turn as a hem finish only. Remove the second shaping operation on that edge.');
      if(turn&&((row.how==='finish'&&(row.allowance===undefined||n(row.allowance,'mm')===0))||
          (row.how==='hem'&&r.parts.length>1&&row.allowance===undefined))){
        for(const edge of r.parts){
          const foldedEdge=edge.edge===turn.intervals[0].edge;
          const stock=foldedEdge?turn.allowanceMm:row.allowance===undefined?allowanceMm:0;
          finish(end(r,[edge]),foldedEdge?'hem':row.how,stock);
        }
        continue;
      }
      const allowance = row.allowance !== undefined ? n(row.allowance,'mm') : turn?.allowanceMm ?? (row.how === 'bind' ? 0 : allowanceMm);
      if (turn && (r.parts.length!==1||row.how!=='hem'||Math.abs(allowance-turn.allowanceMm)>1e-6))
        throw Error('Finish '+turn.panel+'.'+turn.edge+' separately with a '+mm(turn.allowanceMm)+' turn-up.');
      if (row.how === 'hem' && allowance < 5) throw Error('A turned hem needs at least 5 mm.');
      finish(end(r), row.how, allowance, row.folds);
    }
  }
  for (const s of shaping) if (s.allowanceMm) {
    for (const copy of copies(lookup(s.panel).piece.quantity)) {
      const edge=s.intervals[0].edge;
      if (!design.finishes.some(f=>f.edge.panel===s.panel&&f.edge.copy===copy&&f.edge.edge===edge&&f.treatment==='hem')) {
        const rail=rails(s.panel+'.'+(copy+1)+'.'+edge)[0];
        claim(rail,'shaped hem');
        finish(end(rail),'hem',s.allowanceMm);
      }
    }
  }
  for (const table of map.values()) {
    const p = table.piece;
    for (const index of copies(p.quantity)) {
      const unused = table.edges.filter((e) => !claims.has(p.id + '.' + (index + 1) + '.' + e.edge));
      if (unused.length)
        throw new DraftConstraint(
          'Join or finish ' +
            p.id +
            ' copy ' +
            (index + 1) +
            ' along ' +
            unused.map((e) => e.edge).join(', ') +
            '.',
          {operation:'finish',constraint:'free-edge',piece:p.id,unit:'count',actual:unused.length,expected:0,
           rails:unused.slice(0,14).map(e=>reading(p.id+'.'+(index+1)+'.'+e.edge,[e])),
           choices:['Join every unclaimed structural edge to its matching part.', 'Finish a perimeter only if intentionally open.']},
        );
    }
  }
  // A finished free edge is not proof that this physical copy is attached.
  // Check graph reachability before the optional surface-mounted pocket is added.
  const key = (e: Pick<Endpoint,'panel'|'copy'>) => e.panel + '.' + (e.copy + 1);
  const neighbors = new Map<string, Set<string>>();
  for (const { id: panel, quantity } of design.panels) {
    for (const i of copies(quantity)) neighbors.set(panel + '.' + (i + 1), new Set());
  }
  for (const { a, b } of design.joins) {
    neighbors.get(key(a))!.add(key(b));
    neighbors.get(key(b))!.add(key(a));
  }
  const connected = new Set<string>(), components: Set<string>[]=[];
  for (const root of [design.panels[0].id,...drafting.separate]) {
    const first = root + '.1';
    if (connected.has(first)) throw Error('Detachable group ' + root + ' has a fixed seam to another component.');
    const pending = new Set([first]);
    for (const id of pending) {
      connected.add(id);
      for (const other of neighbors.get(id)!) pending.add(other);
    }
    const separate=tool.groups?.find(g=>g.detachable&&g.panels[0].id===root);
    if (separate?.panels.some(p=>copies(p.copies??1).some(c=>!pending.has(p.id+'.'+(c+1)))))
      throw Error('Keep all copies of detachable group '+separate.id+' connected to each other.');
    components.push(pending);
  }
  if (connected.size!==neighbors.size) {
    // The model needs both sides of the fault. Identify components first.
    // Report finished rails before occupied ones, without guessing a join.
    const islands:Set<string>[]=[];
    const seen=new Set(connected);
    for(const id of neighbors.keys()){
      if(seen.has(id))continue;
      const group=new Set([id]);
      for(const member of group){
        seen.add(member);
        for(const other of neighbors.get(member)!)group.add(other);
      }
      islands.push(group);
    }
    const id=[...islands[0]][0];
    function sample(members:Set<string>){
      const readings:Reading[]=[],sewn:Reading[]=[];
      for(const copyId of members){
        for(const e of lookup(copyId.split('.')[0]).edges){
          const handle=copyId+'.'+e.edge;
          const list=claims.get(handle)?.startsWith('finishes[')?readings:sewn;
          if(list.length<7) list.push(reading(handle,[e]));
        }
      }
      return readings.concat(sewn).slice(0,7);
    }
    const names=(group:Set<string>)=>[...group].join(', ').slice(0,56);
    throw new DraftConstraint(id+' is detached. Connect its sewing edges to the assembly.',{
      operation:'join',constraint:'detached',piece:id,unit:'count',
      actual:components.length+islands.length,expected:components.length,
      rails:[...sample(islands[0]),...sample(components[0])],choices:[
        'Disconnected: '+names(islands[0])+'. Main: '+names(components[0])+'.',
        'All edges already have claims. Replace a finish with a measured join or baste an attachment to an interval of its host using overlay.',
        'Only an intended independent finished item may have its own detachable group. Never detach an intended attachment.']
    });
  }

  // Baste the backing and insert zippers while their hosts are still flat.
  // Preserve authored order within each phase, including paired slot seams.
  const phase = (j: Design['joins'][number]) => (j.overlay ? 0 : j.zipperMm ? 1 : 2);
  design.joins.sort((a, b) => phase(a) - phase(b));
  if (tool.pocket) {
    const q = tool.pocket;
    attachPatchPocket(
      design,
      q.wall,
      {
        widthMm: n(q.width,'mm'),
        heightMm: n(q.height,'mm'),
        centerFraction: q.center === undefined ? 0.5 : n(q.center,'ratio'),
        topInsetMm: n(q.top,'mm'),
        contrast: q.contrast ?? false,
      },
      allowanceMm,
    );
  }
  if (tool.features?.length) {
    const features = programFeaturesSchema.parse(tool.features.map(f =>
      Object.fromEntries(Object.entries(f).map(([k,v])=>[k,
        k.endsWith('Mm') && typeof v==='string' ? n(v,'mm') : v]))));
    applyProgramFeatures(design,features,allowanceMm,dimensions);
  }
  for (const members of components) {
    const gaps=pendingGaps.filter(gap=>members.has(key(gap.host)));
    if (!gaps.length) continue;
    const load=turningLoad(design,members,fabric);
    for (const gap of gaps) gap.resolve(load);
  }

  // A transition belongs to the physical seam. Its two endpoints, an
  // interval name and the concrete segments all share a single state.
  if (tool.states) {
    type Action={state:'flat'|'open'|'closed'|'folded',close:boolean,open:boolean,reopen:boolean,fold:boolean};
    const actions=new Map<string,Action>();
    const fresh=():Action=>({state:'flat',close:false,open:false,reopen:false,fold:false});
    function keys(e:Endpoint) {
      const rail=spans(lookup(e.panel),e.edge+(e.through?':'+e.through:''));
      spend(rail.length);
      return rail.map(s=>key(e)+'.'+s.edge);
    }
    for (const j of design.joins) if (!j.overlay) {
      const action=fresh();
      action.close=!j.a.window && !j.b.window;
      action.open=!!(j.zipperMm||j.turningGapMm);
      action.reopen=!!j.zipperMm;
      for (const id of [...keys(j.a),...keys(j.b)]) actions.set(id,action);
    }
    for (const {edge,treatment} of design.finishes) for (const id of keys(edge)) {
      const action=actions.get(id)??fresh();
      action.fold=treatment==='hem';
      action.open=treatment==='open';
      actions.set(id,action);
    }
    const transitions=new Set<string>();
    for (const state of tool.states) {
      if (transitions.has(state.id)) throw Error('Duplicate state transition ' + state.id + '.');
      transitions.add(state.id);
      const changed=new Set<Action>();
      for (const rail of rails(state.edge)) for (const part of rail.parts) {
        spend(1);
        const action=actions.get(rail.id+'.'+(rail.copy+1)+'.'+part.edge);
        if (action&&changed.has(action)) continue;
        if (!action || action.state!==state.from || state.from===state.to)
          throw Error('Invalid starting state at ' + state.id + ' on ' + state.edge + '.');
        const possible=state.to==='folded'?action.fold:state.to==='closed'?action.close:
          state.from==='closed'?action.reopen:action.open;
        if (!possible) throw Error('No matching sewing action for state ' + state.id + ' on ' + state.edge + '.');
        action.state=state.to;
        changed.add(action);
      }
    }
    drafting.states=tool.states;
  }
  // Each detachable item must have its own way to turn, even when
  // another component in the assembly already has an opening.
  for (const members of components) {
    const seams=design.joins.filter(j=>members.has(key(j.a)));
    const gap=seams.some(j=>j.turningGapMm);
    const free=design.finishes.some(f=>members.has(key(f.edge)));
    if (design.panels.some(p=>(p.form.kind==='gore'||panels.get(p.id)?.form==='gore')&&members.has(p.id+'.1')) && !gap)
      throw Error('Leave a marked turning gap on a gore seam for filling.');
    if (design.fill && (!gap || free))
      throw Error('A filled shell needs a closing turning gap and cannot have a free edge.');
    if (!gap&&!free&&!seams.some(j=>j.zipperMm)&&
        !design.motion?.some(m=>(m.kind==='zip'||m.kind==='placket')&&members.has(key(m))))
      throw Error('This closed construction needs a zipper or a turning gap on '+[...members][0]+'.');
  }
  // Keep user-facing intervals ahead of their expanded technical segments
  // so that short inspection reports can still name the original curves.
  drafting.inspection = [...map.values()].map(({piece,aliases})=>({
    panel:piece.id,copies:piece.quantity,intervals:[...aliases.entries()]
      .sort(([,a],[,b])=>Number(b.length>1)-Number(a.length>1)).map(([name,parts])=>({
      name,edge:parts[0].edge,...(parts.length>1&&{through:parts.at(-1)!.edge}),mm:length(parts),foldedMm:folded(parts),
    })),
  }));
  drafting.resources.vertices = tool.features || tool.pocket
    ? design.panels.reduce((sum,p)=>sum+p.quantity*sampleGeometry(buildForm(p.form,design.panels).geometry).points.length,0)
    : budget.vertices;
  drafting.resources.cuts = design.panels.reduce((sum,p)=>sum+p.quantity,0);
  spend(design.joins.length + design.finishes.length + drafting.notches.length);
  if(source.drawcord){
    drafting.drawcord=resolveCord({...design,drafting},source.drawcord);
    spend(drafting.drawcord.legs.length*2);
  }
  drafting.resources.expandedBytes=new TextEncoder().encode(JSON.stringify({drafting,design})).length;
  if (drafting.resources.expandedBytes>700000)
    throw Error('Reduce the expanded intervals or method calls before saving the program.');
  design.drafting = drafting;
  return componentDesignSchema.parse(design);
}
