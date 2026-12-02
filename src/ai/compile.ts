import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../types/pattern';
import ClipperLib from 'clipper-lib';
import { appendageAnchor, developAppendage } from '../local/developable/appendage';
import { attachLimb } from '../local/developable/compose';
import type { ComponentForm, Design, Endpoint } from '../local/developable/design';
import { buildForm, formRanges } from '../local/developable/forms';
import { distance, pt, sampleGeometry, type Edge, type Geometry, type Point } from '../local/developable/geometry';
import { type Loft } from '../local/developable/loft';
import { loftDesign } from '../local/developable/loftDesign';
import { formatLength } from '../local/intakeDimensions';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import type { Axis, BriefChecks, Proposal, SavedDesign } from './protocol';

const port = (panel: string, edge: string): Endpoint => ({ panel, edge, copy: 0 });
const seam = (a: Endpoint, b: Endpoint): Design['joins'][number] => ({ a, b, mode: 'match', orientation: 'opposite' });

function developSurface(plan: Proposal, shape: Extract<Proposal['shape'], { kind: 'surface' }>, allowance: number): Design {
  const { sides, stations, limbs, contrast, gap } = shape;
  if (stations[0][0] !== 0 || stations.at(-1)?.[0] !== 1)
    throw Error('Start the surface at zero and end it at the full finished height.');
  // The model chooses shape in a normalized sketch frame. Develop the
  // chosen silhouette at the exact supplied body envelope dimensions.
  const axes = [[1,3,plan.dimensions.width], [2,4,plan.dimensions.depth]] as const;
  const bounds = axes.map(([size,shift,target]) => {
    const lo = Math.min(...stations.map(s => s[shift]-s[size]/2));
    const hi = Math.max(...stations.map(s => s[shift]+s[size]/2));
    return {mid:(hi+lo)/2, scale:target/(hi-lo)};
  });
  const [x,z] = bounds;
  const loft: Loft = {
    id: 'body', sides,
    stations: stations.map(([level, width, depth, across, forward]) => ({
      height: level * plan.dimensions.height, width: width*x.scale, depth: depth*z.scale,
      across: (across-x.mid)*x.scale, forward: (forward-z.mid)*z.scale,
    })),
  };
  for (const [i,station] of loft.stations.entries()) {
    if (Math.min(station.width,station.depth) < 20)
      throw Error('Body section ' + (i+1) + ' needs at least 20 mm in width and depth after scaling.');
    if (i && station.height-loft.stations[i-1].height < 15)
      throw Error('Leave at least 15 mm vertically between body sections ' + i + ' and ' + (i+1) + '.');
  }
  const design = loftDesign(loft, true);
  design.joins[sides-1].turningGapMm = gap;
  design.panels[sides].label = 'Crown';
  design.panels[sides+1].label = 'Underside';
  if (contrast) design.panels[sides+1].material = 'Contrast';
  const footprints: { name: string; outline: {X: number;Y: number}[] }[] = [];
  const bySector = new Map(limbs.map(limb => [limb.sector, limb]));
  if (bySector.size !== limbs.length || limbs.some(limb => limb.sector >= sides))
    throw Error('Give each appendage its own attachment sector on the underside.');

  design.joins = design.joins.flatMap(link => {
    if (link.a.edge !== 'bottom') return [link];
    const sector = Number(link.b.edge.slice(6));
    const limb = bySector.get(sector);
    if (!limb) return [link];
    const {bank,across,outward,origin} = appendageAnchor(loft,sector,limb.center);
    const setback = Math.max(12, allowance+4);
    const maxRoot = Math.min(160, 2*(Math.min(limb.center,1-limb.center)*bank - setback));
    const safeRoot = Math.max(20,2*allowance+10);
    if (maxRoot < safeRoot)
      throw Error(limb.name + ' needs more stitching room next to its attachment. Move it toward the center or widen the bottom section.');
    const mouth = safeRoot + limb.root*(maxRoot-safeRoot);
    const safeTip = Math.max(8,2*allowance+2);
    const tip = safeTip + limb.tip*(Math.min(120,mouth-2)-safeTip);
    const { geometry } = developAppendage({kind:'swept-appendage',reach:limb.reach,mouth,tipWidth:tip,curlDegrees:limb.curl});
    const samples = sampleGeometry(geometry).points;
    const outline = samples.map(p => ({
      X:Math.round(1000*(origin[0]+p.x*outward[0]+p.y*across[0])),
      Y:Math.round(1000*(origin[2]+p.x*outward[2]+p.y*across[2])),
    }));
    for (const other of footprints) {
      const solver = new ClipperLib.Clipper();
      solver.AddPath(outline,ClipperLib.PolyType.ptSubject,true);
      solver.AddPath(other.outline,ClipperLib.PolyType.ptClip,true);
      const intersection: typeof outline[] = [];
      const fill = ClipperLib.PolyFillType.pftNonZero;
      if (solver.Execute(ClipperLib.ClipType.ctIntersection,intersection,fill,fill) &&
          intersection.some(path => Math.abs(ClipperLib.Clipper.Area(path)) > 10_000_000))
        throw Error(limb.name + ' crosses ' + other.name + ' in the proposed layout. Space their attachments or adjust their curl.');
    }
    footprints.push({name:limb.name,outline});
    return attachLimb(design, link, sector, limb.name, limb.reach, limb.curl, mouth, contrast, tip, limb.center);
  });
  return design;
}

function reflectedContour(geometry: Geometry): Geometry {
  const reflect = ({x,y}: Point) => pt(-x,y);
  // Reflection flips orientation. Reverse the traversal as well and keep
  // each edge ID attached to its original spatial edge of the enclosure.
  const edges = geometry.edges.map((edge,i): Edge => {
    const to = reflect(geometry.edges[i-1]?.to ?? geometry.start);
    switch (edge.kind) {
      case 'line': return {...edge,to};
      case 'quadratic': return {...edge,to,control:reflect(edge.control)};
      case 'cubic': return {...edge,to,control1:reflect(edge.control2),control2:reflect(edge.control1)};
      case 'arc': return {...edge,to,center:reflect(edge.center)};
    }
  }).reverse();
  return {version:1,start:reflect(geometry.start),edges};
}

function developEnclosure(plan: Proposal, shape: Extract<Proposal['shape'], { kind: 'enclosure' }>): Design {
  const { width, depth, height } = plan.dimensions;
  let form: ComponentForm;
  if (shape.silhouette === 'polygon') {
    const { contour } = shape;
    if (contour.length < 3 || [0, 1].some(axis => Math.min(...contour.map(p => p[axis])) !== 0 || Math.max(...contour.map(p => p[axis])) !== 1))
      throw Error('A polygon needs at least three vertices and must span the entire normalized width and depth.');
    const signed = contour.reduce((sum, [x,y], i) => {
      const [nx,ny] = contour[(i+1) % contour.length];
      return sum + x*ny - nx*y;
    }, 0);
    const points = signed < 0 ? [...contour].reverse() : contour;
    const vertices = points.map(([x,y]) => pt(x*width,y*depth));
    if (hasCrossingBoundary(vertices) || Math.abs(signed) < .01)
      throw Error('Order the polygon vertices around one continuous, non-crossing outline.');
    form = { kind: 'outline', geometry: { version: 1, start: vertices[0],
      edges: vertices.map((_, i) => ({ kind: 'line', id: 'side'+(i+1), to: vertices[(i+1)%vertices.length] })),
    } };
  } else if (shape.silhouette === 'ellipse') {
    form = { kind: 'ellipse', width, height: depth };
  } else {
    form = { kind: 'panel', width, height: depth, corner: shape.corner };
  }
  const ranges = [...formRanges(form).keys()];
  const panels: Design['panels'] = [
    { id: 'face', label: 'Top panel', quantity: 1, material: 'Main', form },
    { id: 'wall', label: 'Sidewall', quantity: 1, material: 'Main', form: { kind: 'band', profile: 'face', depth: height } },
  ];
  const joins = [
    seam(port('wall','seamEnd'),port('wall','seamStart')),
    ...ranges.map(edge => seam(port('face',edge),port('wall','near-'+edge))),
  ];
  const finishes: Design['finishes'] = [];
  if (shape.base === 'filled') {
    const bottom = reflectedContour(buildForm(form).geometry);
    panels.push({ id: 'base', label: 'Bottom panel', quantity: 1, material: 'Main', form: {kind:'outline',geometry:bottom} });
    joins.push(...ranges.map(edge => seam(port('base',edge),port('wall','far-'+edge))));
    const { points, ranges: spans } = sampleGeometry(bottom);
    const length = (edge: string) => {
      const span = spans.get(edge)!;
      let size = 0;
      for (let i=span.start; i<span.end; i++) size += distance(points[i],points[(i+1)%points.length]);
      return size;
    };
    const cutEdge = [...ranges].sort((a,b) => length(b)-length(a))[0];
    joins.find(j => j.a.panel === 'base' && j.a.edge === cutEdge)!.turningGapMm = shape.gap;
  } else {
    finishes.push(...ranges.map(edge => ({ edge: port('wall','far-'+edge), treatment: 'open' as const })));
  }
  if (shape.reinforce) {
    panels.push({ id: 'reinforcement', label: 'Top reinforcement', quantity: 1, material: 'Interfacing', form });
    joins.unshift(...ranges.map(edge => ({
      ...seam(port('reinforcement',edge),port('face',edge)), orientation: 'same' as const, overlay: true,
    })));
  }
  return { version: 1, panels, joins, finishes, ...(shape.base === 'filled' && { fill: 'loose-fiber' }) };
}

export function buildCloudSpec(design: SavedDesign, units: UnitSystem, sourceType: SourceType, prior?: ConfirmedDraftSpec): ConfirmedDraftSpec {
  const plan = design.proposal;
  const allowance = prior?.seamAllowanceMm ?? (plan.shape.kind === 'surface' ? 5 : 10);
  for (const [axis, mm] of Object.entries(design.locks))
    if (mm !== plan.dimensions[axis as Axis]) throw Error('The proposal changed the confirmed ' + axis + '.');
  const graph = plan.shape.kind === 'surface' ?
    developSurface(plan, plan.shape, allowance) : developEnclosure(plan, plan.shape);
  return {
    constructionId: 'components', componentDesign: graph, cloudDesign: design,
    objectName: plan.name, category: plan.shape.kind === 'surface' ? 'Plush' : 'Home & Accessories',
    subSilhouette: plan.shape.kind === 'surface' ? 'Developed stuffed surface' : 'Perimeter-fitted enclosure',
    primaryColor: plan.color, scaleMm: plan.dimensions, unitSystem: units,
    targetDimensionsSummary: summarizeCloudDesign(plan, units),
    baseSize: prior?.baseSize ?? 'Custom', seamAllowanceMm: allowance,
    fabricType: plan.material, options: prior?.options, gradingStyle: 'single-size',
    closures: [], sourceType,
    additionalNotes: 'Check the measurements and fit in sample fabric. The assembled view is a digital approximation.',
  };
}

export function summarizeCloudDesign(plan: Proposal, units: UnitSystem) {
  const dims = plan.dimensions;
  return formatLength(dims.height, units) + ' high × ' + formatLength(dims.width, units) +
    ' wide × ' + formatLength(dims.depth, units) + ' deep' + (plan.shape.kind === 'surface' ? ' (body)' : '');
}

/** Label, color and fabric edits do not count as new geometry. Canonical
 * graph comparison also catches model replies that only rename the plan. */
export function geometrySignature(design?: Design) {
  return design && JSON.stringify({
    panels: design.panels.map(({label: _label, material: _material, ...panel}) => panel),
    joins: design.joins, lofts: design.lofts, finishes: design.finishes,
  });
}

export function describeCloudRevision(previous: Proposal, next: Proposal, units: UnitSystem) {
  const changes: string[] = [];
  for (const axis of ['height','width','depth'] as const) {
    if (previous.dimensions[axis] !== next.dimensions[axis])
      changes.push('Changed '+axis+' to '+formatLength(next.dimensions[axis],units)+'.');
  }
  const a = previous.shape, b = next.shape;
  if (a.kind !== b.kind) return [...changes, 'Changed the construction and its seam layout.'];
  if (a.kind === 'surface' && b.kind === 'surface') {
    if (a.sides !== b.sides) changes.push('Changed the shell from '+a.sides+' to '+b.sides+' panels.');
    if (JSON.stringify(a.stations) !== JSON.stringify(b.stations)) changes.push('Reshaped the body cross-sections.');
    if (a.limbs.length !== b.limbs.length) changes.push('Changed the appendage count to '+b.limbs.length+'.');
    const previousBySector = new Map(a.limbs.map(limb=>[limb.sector,limb]));
    const updated = b.limbs.filter(limb => {
      const prior = previousBySector.get(limb.sector);
      return !prior || (['center','root','reach','tip','curl'] as const).some(key => limb[key] !== prior[key]);
    });
    if (updated.length) {
      const sample = updated.find(limb=>previousBySector.get(limb.sector)?.reach !== limb.reach);
      const prior = sample && previousBySector.get(sample.sector);
      changes.push('Revised '+updated.length+' appendage '+(updated.length===1?'pattern':'patterns')+'.'+
        (sample && prior ? ' '+sample.name+' centerline is now '+formatLength(sample.reach,units)+
          ' (was '+formatLength(prior.reach,units)+').' : ''));
    }
  } else if (a.kind === 'enclosure' && b.kind === 'enclosure') {
    if (a.silhouette !== b.silhouette || a.corner !== b.corner || JSON.stringify(a.contour) !== JSON.stringify(b.contour))
      changes.push('Redrafted the face and matched sidewall to its perimeter.');
    if (a.base !== b.base) changes.push(b.base === 'filled' ? 'Added a bottom panel and turning opening.' : 'Removed the bottom panel for an open cover.');
    if (a.reinforce !== b.reinforce) changes.push(b.reinforce ? 'Added a matching reinforcement layer.' : 'Removed the reinforcement layer.');
  }
  if ((b.kind === 'surface' || b.base === 'filled') && a.gap !== b.gap) changes.push('Changed the planned turning gap to '+formatLength(b.gap,units)+'.');
  return changes;
}

/** Check measurable design intent independently of whether the sewing graph
 * is valid. An otherwise printable plan can still miss its brief. */
export function checkBrief(plan: Proposal, checks: BriefChecks) {
  const {height,width} = plan.dimensions;
  const shape = plan.shape;
  if (checks.minWidthToHeight !== undefined && width/height < checks.minWidthToHeight)
    throw Error('The proposed body is narrower than the interpreted brief. Its width must be at least '+checks.minWidthToHeight+' times its height.');
  if (shape.kind === 'surface') {
    if (checks.appendageCount !== undefined && shape.limbs.length !== checks.appendageCount)
      throw Error('The brief needs '+checks.appendageCount+' appendages.');
    for (const limb of shape.limbs) {
      if (checks.maxReachToHeight !== undefined && limb.reach/height > checks.maxReachToHeight)
        throw Error(limb.name+' is too long for the brief. Keep its centerline to '+Math.floor(checks.maxReachToHeight*height)+' mm or less.');
      if (checks.minReachToHeight !== undefined && limb.reach/height < checks.minReachToHeight)
        throw Error(limb.name+' is too short for the brief. Give it a centerline of at least '+Math.ceil(checks.minReachToHeight*height)+' mm.');
    }
  } else {
    if (checks.enclosureBase !== undefined && shape.base !== checks.enclosureBase)
      throw Error(checks.enclosureBase === 'open' ? 'The brief calls for an open base.' : 'The brief calls for a filled base.');
    if (checks.reinforce !== undefined && shape.reinforce !== checks.reinforce)
      throw Error(checks.reinforce ? 'The brief calls for reinforcement.' : 'The brief omits reinforcement.');
    if (checks.corners !== undefined && (shape.silhouette !== 'polygon' || shape.contour.length !== checks.corners))
      throw Error('The requested face has '+checks.corners+' polygon corners.');
  }
}
