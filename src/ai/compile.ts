import type { ConfirmedDraftSpec, SourceType, UnitSystem } from '../types/pattern';
import { catalogCloudSpec } from './catalogPlan';
import { bagCloudSpec } from './bagPlan';
import {suggestUndersideColor} from '../local/contrastFabric';
import { attachPatchPocket } from '../local/developable/patchPocket';
import { garmentDesign } from '../local/developable/garments';
import { blocks } from './garmentPlan';
import { applySilhouette } from './plushSilhouette';
import { limbFootprint, limbSizing, footprintsOverlap, packCurlDirections } from './appendageLayout';
import {locateFrontPosition,measureFacePosition} from '../local/developable/facePlacement';
import { embroideryOnLoft } from '../local/developable/embroidery';
import { attachLimb } from '../local/developable/compose';
import type { ComponentForm, Design, Endpoint } from '../local/developable/design';
import { buildForm, formRanges } from '../local/developable/forms';
import { distance, pt, sampleGeometry, type Edge, type Geometry, type Point } from '../local/developable/geometry';
import {loftRing,type Loft} from '../local/developable/loft';
import { loftDesign } from '../local/developable/loftDesign';
import { formatLength } from '../local/intakeDimensions';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import { compileCad } from '../local/developable/cadCompile';
import { cadShapeSchema } from '../local/developable/cadSchema';
import { lowerCadProgram } from '../local/developable/cadKernel';
import type { Axis, BriefChecks, Proposal, SavedDesign } from './protocol';

const port = (panel: string, edge: string): Endpoint => ({ panel, edge, copy: 0 });
const seam = (a: Endpoint, b: Endpoint): Design['joins'][number] => ({ a, b, mode: 'match', orientation: 'opposite' });

function surfaceLoft(plan: Proposal, shape: Extract<Proposal['shape'], { kind: 'surface' }>): Loft {
  const { sides, stations } = shape;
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
  return loft;
}

type SurfaceShape=Extract<Proposal['shape'],{kind:'surface'}>;
type SurfaceMark=NonNullable<SurfaceShape['embroidery']>[number];

function placedMark(loft:Loft,mark:SurfaceMark) {
  const placed=mark.frontPosition?locateFrontPosition(loft,mark.frontPosition):{sector:mark.sector,triangle:mark.triangle,anchor:undefined};
  // A deliberate normalized position can lie on an internal diagonal. Keep
  // the intended stitch width independent of that arbitrary triangulation.
  const widthMm=mark.widthMm ?? (mark.frontPosition?
    embroideryOnLoft(loft,placed.sector,placed.triangle,mark.size,mark.style).widthMm:undefined);
  return {...placed,widthMm};
}

function developSurface(plan: Proposal, shape: Extract<Proposal['shape'], { kind: 'surface' }>, allowance: number): Design {
  const { sides, stations, limbs, contrast, gap } = shape;
  const loft = surfaceLoft(plan,shape);
  const design = loftDesign(loft, true);
  if (shape.embroidery?.length) {
    design.embroidery = shape.embroidery.map((detail,index) => {
      const {sector,triangle,anchor,widthMm}=placedMark(loft,detail);
      if (sector >= sides || triangle >= (stations.length-1)*2)
        throw Error(detail.name + ' needs a valid body panel and surface triangle.');
      if (widthMm !== undefined) embroideryOnLoft(loft,sector,triangle,detail.size,detail.style,anchor,widthMm);
      return {id:'detail-'+(index+1),label:detail.name,style:detail.style,panel:'body-panel-'+(sector+1),
        triangle,size:detail.size,...(anchor && {anchor}),...(widthMm !== undefined && {widthMm})};
    });
  }
  const rings=loft.stations.map((_,index)=>loftRing(loft,index));
  const seamLengths=Array.from({length:sides},(_,index)=>{
    const vertex=(index+1)%sides;
    return rings.slice(1).reduce((total,ring,i)=>{
      const a=rings[i][vertex],b=ring[vertex];
      return total+Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
    },0);
  });
  delete design.joins[sides-1].turningGapMm;
  const openingSeam=seamLengths[sides-1]>gap+10.01 ? sides-1 : seamLengths.indexOf(Math.max(...seamLengths));
  design.joins[openingSeam].turningGapMm=gap;
  design.panels[sides].label = 'Crown';
  design.panels[sides+1].label = 'Underside';
  if (contrast) {
    design.panels[sides+1].material = 'Contrast';
    design.undersideColor=shape.undersideColor ?? suggestUndersideColor(plan.color);
  } else if(shape.undersideColor) {
    throw Error('Select contrast fabric for the underside before assigning a second swatch.');
  }
  const footprints: { name: string; outline: {X: number;Y: number}[] }[] = [];
  const bySector = new Map(limbs.map(limb => [limb.sector, limb]));
  if (bySector.size !== limbs.length || limbs.some(limb => limb.sector >= sides))
    throw Error('Give each appendage its own attachment sector on the underside.');

  design.joins = design.joins.flatMap(link => {
    if (link.a.edge !== 'bottom') return [link];
    const sector = Number(link.b.edge.slice(6));
    const limb = bySector.get(sector);
    if (!limb) return [link];
    const {mouth,tip,profile,outline} = limbFootprint(loft,limb,allowance);
    for (const other of footprints) {
      if (footprintsOverlap(outline,other.outline))
        throw Error(limb.name + ' crosses ' + other.name + ' in the proposed layout. Space their attachments or adjust their curl.');
    }
    footprints.push({name:limb.name,outline});
    return attachLimb(design, link, sector, limb.name, limb.reach, limb.curl, mouth, contrast, tip, limb.center, profile);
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

function developEnclosure(plan: Proposal, shape: Extract<Proposal['shape'], { kind: 'enclosure' }>, allowance:number): Design {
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
  const design:Design={ version: 1, panels, joins, finishes, ...(shape.base === 'filled' && {fill:'loose-fiber' as const}) };
  if (shape.pocket) attachPatchPocket(design,'wall',shape.pocket,allowance);
  return design;
}

export function buildCloudSpec(design: SavedDesign, units: UnitSystem, sourceType: SourceType, prior?: ConfirmedDraftSpec): ConfirmedDraftSpec {
  const plan = design.proposal;
  if(plan.shape.kind==='catalog')return catalogCloudSpec(design,units,sourceType,prior);
  const allowance = prior?.seamAllowanceMm ?? (plan.shape.kind === 'surface' ? 5 : 10);
  for (const [axis, mm] of Object.entries(design.locks))
    if (mm !== plan.dimensions[axis as Axis]) throw Error('The proposal changed the confirmed ' + axis + '.');
  if(plan.shape.kind==='bag')return bagCloudSpec(design,units,sourceType,prior);
  if (plan.shape.kind === 'cad-kernel') {
    const { design: componentDesign, program, state } = lowerCadProgram(plan.shape);
    for (const [axis, mm] of Object.entries(design.locks)) {
      const measure = program.measures.find(value => value.axis === axis);
      if (!measure || Math.abs(state.mm(measure.targetMm) - mm) > 1e-6 || measure.toleranceMm > 1)
        throw Error('The confirmed ' + axis + ' needs a finished landmark measurement at ' + mm + ' mm.');
    }
    return {constructionId:'components',componentDesign,cloudDesign:design,objectName:plan.name,
      category:'Custom construction',subSilhouette:'Constructed CAD program',primaryColor:plan.color,
      unitSystem:units,sourceType,baseSize:prior?.baseSize??'Custom',seamAllowanceMm:allowance,
      scaleMm:plan.dimensions,targetDimensionsSummary:summarizeCloudDesign(plan,units),fabricType:plan.material,
      options:prior?.options,gradingStyle:'single-size',
      closures:program.joints.flatMap(joint=>joint.zipper ? [joint.zipper.style + ' zipper · ' + state.mm(joint.zipper.teethMm) + ' mm'] : []),
      additionalNotes:'Check fit and material response in a sample before cutting final fabric.'};
  }
  if(plan.shape.kind==='cad'){
    const {design:componentDesign,envelope}=compileCad(plan.shape,plan.color);
    for(const axis of ['width','height','depth'] as const){
      const locked=design.locks[axis];
      if(locked!==undefined && Math.abs(envelope[axis]-locked)>.75)
        throw Error('The assembled '+axis+' is '+envelope[axis].toFixed(2)+' mm. Adjust the actual geometry or placement to keep the confirmed '+locked+' mm.');
    }
    return {constructionId:'components',componentDesign,cloudDesign:design,objectName:plan.name,
      category:'Custom construction',subSilhouette:'Authored panels and measured seams',primaryColor:plan.color,
      unitSystem:units,sourceType,baseSize:prior?.baseSize??'Custom',seamAllowanceMm:allowance,
      scaleMm:envelope,targetDimensionsSummary:summarizeCloudDesign(plan,units),
      fabricType:plan.material,options:prior?.options,gradingStyle:'single-size',
      closures:componentDesign.joins.filter(seam=>seam.zipperMm).map(seam=>'Zipper · '+seam.zipperMm!.toFixed(1)+' mm usable teeth'),
      additionalNotes:'Use a fabric sample to check the assembled shape, movement and material response before cutting your final fabric.'};
  }
  if(plan.shape.kind==='garment'){
    const shape=plan.shape, supplied=design.garmentMeasurements ?? prior?.cloudDesign?.garmentMeasurements;
    const block=supplied ?? blocks[shape.block], graph=garmentDesign(shape,block);
    const measuredFields=design.garmentMeasuredFields ?? prior?.cloudDesign?.garmentMeasuredFields;
    const saved={...design,garmentMeasurements:supplied,garmentMeasuredFields:measuredFields};
    if(!['cotton','linen','denim','satin','twill','taffeta','wool'].includes(plan.material))
      throw Error('Choose a stable woven fashion fabric or toile fabric for this garment.');
    if(design.locks.width!==undefined || design.locks.depth!==undefined)
      throw Error('The fitted garment uses circumference and ease. Use its garment block instead of a box width or depth.');
    if(design.locks.height!==undefined && Math.abs(shape.lengthMm-design.locks.height)>.01)
      throw Error('The proposed shoulder-to-hem sample length changed the confirmed length.');
    const extents=graph.panels.flatMap(p=>p.form.kind==='developed-strip'?p.form.rows.flat():[]);
    const span=(index:number)=>Math.max(...extents.map(p=>p[index]))-Math.min(...extents.map(p=>p[index]));
    const conventional=Boolean(graph.bomber);
    return {constructionId:'components',componentDesign:graph,cloudDesign:saved,unitSystem:units,sourceType,
      objectName:plan.name,category:'Clothing',subSilhouette:conventional?
        (shape.lining==='unlined'?'Unlined set-in bomber':'Lined set-in bomber'):'Unlined fitted flared bridal slip toile',
      primaryColor:plan.color,fabricType:plan.material,baseSize:supplied?'Personal toile':'Sample '+shape.block,seamAllowanceMm:allowance,gradingStyle:'single-size',
      scaleMm:graph.bomber?{height:shape.lengthMm,width:graph.bomber.chestMm/Math.PI}:{width:span(0),height:span(1),depth:span(2)},
      targetDimensionsSummary:summarizeCloudDesign(plan,units),
      closures:[shape.style==='bomber'?'Separating zipper':'Invisible zipper'],
      additionalNotes:'Fit a toile using '+(supplied?'entered measurements and remaining values from block '+shape.block:'sample block '+shape.block)+': bust/chest '+block.bust+', waist '+block.waist+
        ', hip '+block.hip+' mm.'+
        (shape.style==='bridal-slip' && block.frontBustArc!==undefined?' Front bust arc '+block.frontBustArc+' mm before ease.':'')+
        ' Adjust torso length, bust balance, shoulder and movement on the wearer before cutting fashion fabric.'};
  }
  const graph = plan.shape.kind === 'surface' ?
    developSurface(plan, plan.shape, allowance) : developEnclosure(plan, plan.shape, allowance);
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
  if(plan.shape.kind==='garment')return 'Sample '+plan.shape.block+' · shoulder to hem '+formatLength(plan.shape.lengthMm,units);
  if(plan.shape.kind==='catalog')return 'Measured catalog sample block';
  const dims = plan.dimensions;
  return formatLength(dims.height, units) + ' high × ' + formatLength(dims.width, units) +
    ' wide × ' + formatLength(dims.depth, units) + ' deep' + (plan.shape.kind === 'surface' ? ' (body)' : '');
}

/** Resize the authored object in its own coordinate frame. All physical axes
 * change together. The hardware still has to pass the same draft checks. */
export function resizeCadDesign(spec:ConfirmedDraftSpec,multiplier:number) {
  const previous=spec.cloudDesign;
  if(!previous||!Number.isFinite(multiplier)||multiplier<.5||multiplier>2)
    throw Error('Enter a size between 50 and 200 percent of the current design.');
  const resize=(value:number)=>value*multiplier;
  const proposal=structuredClone(previous.proposal);
  const program=proposal.shape;
  if(program.kind!=='cad')throw Error('This resize tool needs an authored CAD design.');
  for(const part of program.parts){
    part.size=[resize(part.size[0]),resize(part.size[1])];
    part.at=[resize(part.at[0]),resize(part.at[1]),resize(part.at[2])];
    if(part.depth!==undefined)part.depth=resize(part.depth);
    if(part.turnGapMm!==undefined)part.turnGapMm=resize(part.turnGapMm);
    if(part.zipperMm!==undefined)part.zipperMm=resize(part.zipperMm);
  }
  for(const seam of program.seams){
    if(seam.turningGapMm!==undefined)seam.turningGapMm=resize(seam.turningGapMm);
    if(seam.zipperMm!==undefined)seam.zipperMm=resize(seam.zipperMm);
  }
  for(const item of program.onlays)item.offset=[resize(item.offset[0]),resize(item.offset[1])];
  for(const measure of program.measures??[])measure.targetMm=resize(measure.targetMm);
  if(!cadShapeSchema.safeParse(program).success)
    throw Error('This size exceeds the supported dimensions of a piece or closure. Try a size closer to the original.');
  const locks:SavedDesign['locks']={};
  for(const axis of ['width','height','depth'] as const){
    proposal.dimensions[axis]=resize(previous.proposal.dimensions[axis]);
    if(previous.locks[axis]!==undefined)locks[axis]=proposal.dimensions[axis];
    if(proposal.dimensions[axis]<20||proposal.dimensions[axis]>1800)
      throw Error('At this scale the finished design exceeds the supported range.');
  }
  return buildCloudSpec({...previous,proposal,locks,review:undefined},spec.unitSystem,spec.sourceType,spec);
}

/** Label, color and fabric edits do not count as new geometry. Canonical
 * graph comparison also catches model replies that only rename the plan. */
export function geometrySignature(design?: Design) {
  return design && JSON.stringify({
    panels: design.panels.map(({label: _label, material: _material, ...panel}) => panel),
    joins: design.joins, lofts: design.lofts, finishes: design.finishes,
    patchPocket: design.patchPocket,cad:design.cad,
    embroidery: design.embroidery?.map(({label: _label,...detail})=>detail),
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
  if(a.kind==='cad' && b.kind==='cad' && JSON.stringify(a)!==JSON.stringify(b))
    changes.push('Rebuilt the affected measured panels, connections and assembly.');
  if (a.kind === 'surface' && b.kind === 'surface') {
    if (a.sides !== b.sides) changes.push('Changed the shell from '+a.sides+' to '+b.sides+' panels.');
    if (JSON.stringify(a.stations) !== JSON.stringify(b.stations)) changes.push('Reshaped the body cross-sections.');
    if (a.limbs.length !== b.limbs.length) changes.push('Changed the appendage count to '+b.limbs.length+'.');
    if (JSON.stringify(a.embroidery)!==JSON.stringify(b.embroidery)) {
      const measured=(b.embroidery ?? []).filter(mark=>mark.widthMm!==undefined);
      changes.push('Updated the printed embroidery guides.'+(measured.length ? ' '+measured.map(mark=>mark.name+' '+formatLength(mark.widthMm!,units)+' wide').join(', ')+'.':''));
    }
    const previousBySector = new Map(a.limbs.map(limb=>[limb.sector,limb]));
    const updated = b.limbs.filter(limb => {
      const prior = previousBySector.get(limb.sector);
      return !prior || (['center','root','reach','tip','curl','shoulderMm','curlAtTip','curlPlane','straightLeadFraction'] as const).some(key => limb[key] !== prior[key]);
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
    if (a.pocket && !b.pocket) changes.push('Removed the external patch pocket and its placement lines.');
    if (b.pocket && JSON.stringify(a.pocket)!==JSON.stringify(b.pocket)) changes.push((a.pocket?'Adjusted':'Added')+' a patch pocket with a '+formatLength(b.pocket.widthMm,units)+' mouth, '+formatLength(b.pocket.heightMm,units)+' depth and measured placement on the front sidewall.');
    if (a.base !== b.base) changes.push(b.base === 'filled' ? 'Added a bottom panel and turning opening.' : 'Removed the bottom panel for an open cover.');
    if (a.reinforce !== b.reinforce) changes.push(b.reinforce ? 'Added a matching reinforcement layer.' : 'Removed the reinforcement layer.');
  }
  if (a.kind==='garment' && b.kind==='garment' && JSON.stringify(a)!==JSON.stringify(b))changes.push('Redrafted the garment from the revised reference block or garment parameters.');
  if (a.kind==='catalog' && b.kind==='catalog' && JSON.stringify(a)!==JSON.stringify(b))changes.push('Redrafted the catalog foundation with revised options.');
  if ((a.kind==='enclosure' || a.kind==='surface') && (b.kind === 'surface' || (b.kind==='enclosure' && b.base === 'filled')) && a.gap !== b.gap) changes.push('Changed the planned turning gap to '+formatLength(b.gap,units)+'.');
  return changes;
}

/** Check measurable design intent independently of whether the sewing graph
 * is valid. An otherwise printable plan can still miss its brief. */
export function checkBrief(plan: Proposal, checks: BriefChecks, locks:SavedDesign['locks']={}) {
  const {height,width} = plan.dimensions;
  const shape = plan.shape;
  applySilhouette(plan,checks,locks,surfaceLoft,false);
  if (checks.minWidthToHeight !== undefined && width/height + 1e-9 < checks.minWidthToHeight)
    throw Error('The proposed body is narrower than the interpreted brief. Its width must be at least '+checks.minWidthToHeight+' times its height.');
  if (shape.kind === 'surface') {
    if (checks.contrastUnderside !== undefined && shape.contrast !== checks.contrastUnderside)
      throw Error(checks.contrastUnderside ? 'The underside needs a contrast fabric.' : 'Use the main fabric for the underside.');
    if (checks.roundEnds) {
      const widest = Math.max(...shape.stations.map(section=>section[1]));
      const base = shape.stations[0][1], crown = shape.stations.at(-1)![1];
      if (base > .8*widest || crown > .8*widest)
        throw Error('A round stuffed body needs narrower base and crown sections. Keep each end at or below 80% of the widest section.');
    }
    if (checks.widestSection) {
      const max = Math.max(...shape.stations.map(station=>station[1]));
      if (!shape.stations.some(station=>station[0] >= checks.widestSection!.min && station[0] <= checks.widestSection!.max && station[1] >= max*.98))
        throw Error('The widest body section needs to be within the specified middle range. Give a station between '+checks.widestSection.min+' and '+checks.widestSection.max+' a width of at least '+max.toFixed(3)+', no smaller than the base.');
    }
    if (checks.embroideryCount !== undefined && (shape.embroidery?.length ?? 0) !== checks.embroideryCount)
      throw Error('The design needs '+checks.embroideryCount+' embroidered details on the body.');
    if (checks.eyeCount !== undefined && (shape.embroidery ?? []).filter(detail=>/eye/i.test(detail.name)).length !== checks.eyeCount)
      throw Error('The design needs '+checks.eyeCount+' embroidered eyes on the body.');
    if (checks.hasSmile && !(shape.embroidery ?? []).some(detail=>/smile|mouth/i.test(detail.name) && detail.style==='arc'))
      throw Error('Include the requested backstitched smile on a front body panel.');
    if (checks.pairedEyes) {
      const eyes = (shape.embroidery ?? []).filter(detail=>/eye/i.test(detail.name));
      if (eyes.length !== 2) throw Error('Add two eye embroidery details on the front of the body.');
      const loft=surfaceLoft(plan,shape);
      const positions=eyes.map(eye=>measureFacePosition(loft,placedMark(loft,eye)));
      const [a,b]=positions;
      const tolerance=Math.max(1,plan.dimensions.width*.008);
      if (positions.some((p,i)=>p.frontDepthMm<=0 || (!eyes[i].frontPosition && (p.height<.35 || p.height>.8 || Math.abs(p.lateral)>.78))) ||
          a.lateralMm*b.lateralMm>=0 || Math.abs(a.lateralMm+b.lateralMm)>tolerance ||
          Math.abs(a.heightMm-b.heightMm)>tolerance || eyes.some(eye=>eye.style==='arc' || (!eye.widthMm && eye.size<.4)))
        throw Error('Place one visible eye on each side of the front center with matched height and equal lateral offsets. Current offsets are '+
          a.lateralMm.toFixed(1)+' and '+b.lateralMm.toFixed(1)+' mm.');
    }
    if (checks.appendageCount !== undefined && shape.limbs.length !== checks.appendageCount)
      throw Error('The brief needs '+checks.appendageCount+' appendages.');
    for (const limb of shape.limbs) {
      if (checks.maxReachToHeight !== undefined && limb.reach/height - 1e-9 > checks.maxReachToHeight)
        throw Error(limb.name+' is too long for the brief. Keep its centerline to '+Math.floor(checks.maxReachToHeight*height)+' mm or less.');
      if (checks.minReachToHeight !== undefined && limb.reach/height + 1e-9 < checks.minReachToHeight)
        throw Error(limb.name+' is too short for the brief. Give it a centerline of at least '+Math.ceil(checks.minReachToHeight*height)+' mm.');
    }
  } else if (shape.kind==='bag') {
    if (checks.externalPocket!==undefined && shape.pocket!==checks.externalPocket)
      throw Error('Match the requested external patch pocket.');
  } else if(shape.kind==='enclosure') {
    if (checks.externalPocket!==undefined && Boolean(shape.pocket)!==checks.externalPocket)
      throw Error(checks.externalPocket?'The brief needs a measured external patch pocket.':'Remove the external pocket to match the brief.');
    if (checks.enclosureBase !== undefined && shape.base !== checks.enclosureBase)
      throw Error(checks.enclosureBase === 'open' ? 'The brief calls for an open base.' : 'The brief calls for a filled base.');
    if (checks.reinforce !== undefined && shape.reinforce !== checks.reinforce)
      throw Error(checks.reinforce ? 'The brief calls for reinforcement.' : 'The brief omits reinforcement.');
    const corners=shape.silhouette==='rounded'?4:shape.silhouette==='polygon'?shape.contour.length:0;
    if (checks.corners !== undefined && corners!==checks.corners)
      throw Error('The requested face has '+checks.corners+' polygon corners.');
  }
}

/** Fit the stations into the locked height and separate tightly packed rings.
 * Cross-section shapes, ordering and the two envelope ends stay fixed. */
export function normalizeSectionHeights(plan: Proposal) {
  if (plan.shape.kind !== 'surface') return false;
  const { stations } = plan.shape;
  const start = stations[0][0], end = stations.at(-1)![0];
  if (end <= start || stations.some((station,i)=>i>0 && station[0]<=stations[i-1][0]))
    throw Error('The body cross-sections must rise in order from base to crown.');
  const last = stations.length - 1;
  // Leave a small margin above the kernel's 15 mm comparison.
  const minimum = 15.01 / plan.dimensions.height;
  const levels = stations.map(([height]) => (height-start)/(end-start));
  if (minimum * last >= 1) throw Error('Fewer cross-sections are required for this finished body height.');
  for (let i = 1; i < last; i++) {
    levels[i] = Math.max(levels[i-1]+minimum, Math.min(levels[i],1-minimum*(last-i)));
  }
  const altered = stations.some(([height],i) => height !== levels[i]);
  if (altered) stations.forEach((station,i) => { station[0] = levels[i]; });
  return altered;
}

/** Reconcile a too-small bottom ring against the exact attachment geometry.
 * Keep the confirmed envelope, section heights, limb dimensions and all
 * other sections unchanged. Return the measured change for the designer. */
export function reconcileAttachmentBanks(plan: Proposal, checks: BriefChecks, units: UnitSystem) {
  if (plan.shape.kind !== 'surface' || !plan.shape.limbs.length ||
      plan.shape.stations.some(station=>station[3] !== 0 || station[4] !== 0)) return;
  const base = plan.shape.stations[0];
  const originalWidth = base[1], originalDepth = base[2];
  let maxWidth = Math.max(...plan.shape.stations.map(station=>station[1]));
  const maxDepth = Math.max(...plan.shape.stations.map(station=>station[2]));
  if (checks.widestSection) {
    const range = checks.widestSection;
    const middle = plan.shape.stations.filter(station=>station[0]>=range.min && station[0]<=range.max);
    if (!middle.length) return;
    maxWidth=Math.min(maxWidth,Math.max(...middle.map(station=>station[1])));
  }
  if (checks.roundEnds) maxWidth*=.8;
  const probe = (amount: number, center: boolean) => {
    const candidate = structuredClone(plan);
    if (candidate.shape.kind !== 'surface') return;
    const shape=candidate.shape;
    shape.stations[0][1] = originalWidth+Math.max(0,maxWidth-originalWidth)*amount;
    shape.stations[0][2] = originalDepth+Math.max(0,maxDepth-originalDepth)*amount;
    try {
      if (center) {
        const loft=surfaceLoft(candidate,shape);
        for (const limb of shape.limbs) {
          try { limbSizing(loft,limb,5); } catch { limb.center = .5; }
        }
      }
      checkBrief(candidate,checks);
      buildCloudSpec({version:1,proposal:candidate,locks:{},grounding:{observations:[],uncertainties:[]}},units,'prompt');
      return shape;
    } catch { return; }
  };
  const preserveCenters=Boolean(probe(1,false));
  if (!preserveCenters && !probe(1,true)) return;
  let lo = 0, hi = 1;
  if (!probe(0,!preserveCenters)) {
    for (let i=0;i<16;i++) {
      const mid = (lo+hi)/2;
      if (probe(mid,!preserveCenters)) hi=mid; else lo=mid;
    }
  } else hi=0;
  const repaired=probe(hi,!preserveCenters);
  if (!repaired) return;
  plan.shape=repaired;
  const added=Math.max(repaired.stations[0][1]/originalWidth-1,repaired.stations[0][2]/originalDepth-1);
  return added>0
    ? 'Widened the bottom section by up to '+Math.ceil(added*100)+'% to fit the attached pieces. Check the updated shape.'
    : 'Centered the affected limb attachment on its seam. Its length, cut width options and curve remain editable.';
}

/**
 * A first proposal may choose an undersized default. Preserve exact
 * measurements and the vertical silhouette while finding room for the roots.
 */
export function reconcileEstimatedAttachmentSize(plan:Proposal,checks:BriefChecks,locks:SavedDesign['locks'],units:UnitSystem) {
  if(plan.shape.kind!=='surface' || (locks.width!==undefined && locks.depth!==undefined))return;
  const scale=(amount:number)=>{
    const candidate=structuredClone(plan);
    for (const axis of ['width','depth'] as const) if(locks[axis]===undefined)
      candidate.dimensions[axis]=Math.min(1800,candidate.dimensions[axis]*(1+amount));
    try{
      checkBrief(candidate,checks,locks);
      buildCloudSpec({version:1,proposal:candidate,locks,grounding:{observations:[],uncertainties:[]}},units,'prompt');
      return candidate;
    }catch { return; }
  };
  let lo=0,hi=.22;
  if(!scale(hi))return;
  for(let i=0;i<13;i++){
    const middle=(lo+hi)/2;
    if(scale(middle))hi=middle;else lo=middle;
  }
  const fixed=scale(hi);
  if(!fixed)return;
  plan.dimensions=fixed.dimensions;
  return 'Adjusted the estimated shell footprint to make room for the attached pieces. Kept the confirmed measurements.';
}

/** Only unconfirmed winding directions on a first AI proposal can be changed.
 * An explicit directional request or saved design goes back to the designer. */
export function reconcileAppendageDirections(plan:Proposal, checks:BriefChecks, units:UnitSystem, request:string) {
  if(plan.shape.kind!=='surface' || !plan.shape.limbs.length ||
     /\b(?:clockwise|counterclockwise|anticlockwise|alternat\w*|handedness)\b|(?:curl|bend|turn|sweep)\w*[^.,;!?]{0,30}\b(?:left|right|opposite|same direction)\b|[+−-]\d+(?:\.\d+)?\s*(?:°|degrees)/i.test(request))return;
  const candidate=structuredClone(plan);
  if(candidate.shape.kind!=='surface')return;
  const shape=candidate.shape;
  const directions=packCurlDirections(surfaceLoft(candidate,shape),shape.limbs,5);
  if(!directions)return;
  const changed=shape.limbs.filter((limb,i)=>limb.curl!==directions[i]);
  if(!changed.length)return;
  shape.limbs.forEach((limb,i)=>{limb.curl=directions[i];});
  checkBrief(candidate,checks);
  buildCloudSpec({version:1,proposal:candidate,locks:{},grounding:{observations:[],uncertainties:[]}},units,'prompt');
  plan.shape=shape;
  return 'Mirrored the curl direction of '+changed.map(limb=>limb.name).join(', ')+
    ' to clear neighboring arms. Each arm retains its attachment, cut width, length and bend angle.';
}

/** Align an explicitly requested matched eye pair on the front of a shell. */
export function reconcileEyePair(plan: Proposal, checks: BriefChecks) {
  if (!checks.pairedEyes || plan.shape.kind !== 'surface') return;
  const shape = plan.shape;
  const eyes = (shape.embroidery ?? []).filter(detail=>/eye/i.test(detail.name));
  if (eyes.length !== 2) return;
  const loft=surfaceLoft(plan,shape);
  const original=eyes.map(eye=>{
    const anchor=placedMark(loft,eye);
    return {position:measureFacePosition(loft,anchor),width:anchor.widthMm??
      embroideryOnLoft(loft,anchor.sector,anchor.triangle,Math.max(.4,eye.size),eye.style,anchor.anchor).widthMm};
  });
  const requested=original.map(m=>m.position);
  const preferredHeight=requested.reduce((sum,m)=>sum+m.height,0)/2;
  const height=preferredHeight>=.35 && preferredHeight<=.8?preferredHeight:.58;
  const frontmost=requested.filter(p=>p.frontDepthMm>0 && Math.abs(p.lateral)>=.15 && Math.abs(p.lateral)<=.7)
    .sort((a,b)=>Math.abs(a.lateral)-Math.abs(b.lateral))[0];
  const desired=Math.abs(frontmost?.lateral??.38);
  const sign=requested[0].lateral<0?-1:1;
  // A real seam can run through the suggested spot. Search symmetrically for
  // a nearby location which fits both specified widths with 2 mm clearance.
  const offsets=[desired,...Array.from({length:24},(_,n)=>[desired-(n+1)*.015,desired+(n+1)*.015]).flat()];
  for (const spread of offsets.filter(n=>n>=.15 && n<=.7)) {
    const candidates=eyes.map((eye,i)=>{
      const frontPosition={lateral:spread*(i===0?sign:-sign),height};
      const placed=locateFrontPosition(loft,frontPosition);
      return {...eye,sector:placed.sector,triangle:placed.triangle,size:Math.max(.4,eye.size),style:'circle' as const,
        widthMm:original[i].width,frontPosition,anchor:placed.anchor};
    });
    try{
      for(const mark of candidates) embroideryOnLoft(loft,mark.sector,mark.triangle,mark.size,mark.style,mark.anchor,mark.widthMm);
    }catch{continue;}
    candidates.forEach(({anchor,...mark},i)=>Object.assign(eyes[i],mark));
    return 'Moved the eye marks to matching positions on the front of the body, '+Math.abs(measureFacePosition(loft,placedMark(loft,eyes[0])).lateralMm).toFixed(1)+' mm either side of center at '+(height*plan.dimensions.height).toFixed(1)+' mm height.';
  }
  // Leave the model proposal untouched when the measured widths cannot fit.
  return;
}

/** Restore user-confirmed dimensions when a proposal attempts to change them. */
export function restoreConfirmedDimensions(plan: Proposal, locks: SavedDesign['locks'], units: UnitSystem) {
  const adjustments: string[] = [];
  for (const axis of ['height','width','depth'] as const) {
    const measured = locks[axis];
    if (measured !== undefined && Math.abs(plan.dimensions[axis]-measured) > 1e-7) {
      plan.dimensions[axis] = measured;
      adjustments.push('Restored your confirmed '+axis+' of '+formatLength(measured,units)+'.');
    }
  }
  return adjustments;
}

/** Keep the existing body envelope during unrelated follow-ups. The user can
 * explicitly request body reshaping or a dimension change in the same turn. */
export function restoreUnrequestedBodyDimensions(plan: Proposal, prior: Proposal | undefined, request: string, units: UnitSystem) {
  if (!prior || prior.shape.kind !== plan.shape.kind) return [];
  const text = request.toLowerCase();
  const bodyReshape = /\b(body|head|shell|overall)\b/.test(text) &&
    (/\b(rounder|wider|widen|narrower|thinner|thicker|bigger|larger|smaller|reshape|proportions?)\b/.test(text) ||
     /\b(?:make|change|adjust)\s+(?:the\s+)?(?:body|head|shell)\s+(?:more\s+)?(?:round|narrow)\b/.test(text));
  const changes: string[] = [];
  for (const axis of ['height','width','depth'] as const) {
    const specified = new RegExp('\\b(?:'+axis+'|'+({height:'tall|taller|shorter',width:'wide',depth:'deep'}[axis])+')\\b').test(text);
    if (!specified && !bodyReshape && Math.abs(plan.dimensions[axis]-prior.dimensions[axis]) > 1e-7) {
      plan.dimensions[axis] = prior.dimensions[axis];
      changes.push('Kept the existing body '+axis+' of '+formatLength(prior.dimensions[axis],units)+'.');
    }
  }
  return changes;
}

/** Refuse a dramatic unquantified growth rather than guessing the intent. */
export function checkRevisionPlausibility(plan: Proposal, prior: Proposal | undefined, request: string) {
  if (!prior || prior.shape.kind !== 'surface' || plan.shape.kind !== 'surface' || /\d/.test(request)) return;
  const old = prior.shape.limbs;
  for (const limb of plan.shape.limbs) {
    const previous = old.find(item=>item.name.toLowerCase() === limb.name.toLowerCase());
    if (previous && limb.reach > previous.reach*2 + 1e-7)
      throw Error(limb.name+' grew to more than twice its previous length without a requested measurement. Use a moderate change or ask for the desired length.');
  }
}

export function reconcilePlushSilhouette(plan:Proposal, checks:BriefChecks,locks:SavedDesign['locks'],request:string) {
  if(plan.shape.kind!=='surface'||!(checks.broadRoundBody||checks.thickLimbs||checks.inwardLimbTips))return [];
  const candidate=structuredClone(plan);
  const changes=applySilhouette(candidate,checks,locks,surfaceLoft,true,request);
  if(changes.length){plan.shape=candidate.shape;plan.dimensions=candidate.dimensions;}
  return changes;
}

/** Apply explicit design choices and widen only an unconfirmed body width. */
export function reconcileExplicitChoices(plan: Proposal, checks: BriefChecks, locks: SavedDesign['locks'], units: UnitSystem) {
  const changes: string[] = [];
  if (plan.shape.kind !== 'surface') return changes;
  if (checks.contrastUnderside !== undefined && plan.shape.contrast !== checks.contrastUnderside) {
    plan.shape.contrast = checks.contrastUnderside;
    changes.push(checks.contrastUnderside ? 'Added the requested contrast underside.' : 'Changed the underside to the main fabric.');
  }
  if (!plan.shape.contrast && plan.shape.undersideColor) {
    if (checks.contrastUnderside === false || plan.shape.undersideColor.toLowerCase()===plan.color.toLowerCase()) {
      delete plan.shape.undersideColor;
    } else {
      plan.shape.contrast=true;
      changes.push('Applied the proposed underside swatch to a separate fabric group.');
    }
  }
  if (checks.minWidthToHeight !== undefined && locks.width === undefined &&
      plan.dimensions.width/plan.dimensions.height + 1e-9 < checks.minWidthToHeight) {
    const width = plan.dimensions.height*checks.minWidthToHeight;
    if (width <= 1800) {
      plan.dimensions.width = width;
      changes.push('Widened the proposed body to '+formatLength(width,units)+' for the requested proportions.');
    }
  }
  return changes;
}

/** Reduce redundant vertices only when the requested count can be reached
 * without crossing the outline or losing more than 15% of its area. */
export function reconcilePolygonCorners(plan: Proposal, checks: BriefChecks) {
  if (plan.shape.kind !== 'enclosure' || plan.shape.silhouette !== 'polygon' || !checks.corners ||
      plan.shape.contour.length <= checks.corners) return;
  const area = (vertices: [number,number][]) => Math.abs(vertices.reduce((sum,[x,y],index)=>{
    const [nx,ny] = vertices[(index+1)%vertices.length];
    return sum+x*ny-nx*y;
  },0))/2;
  let vertices = [...plan.shape.contour];
  if (hasCrossingBoundary(vertices.map(([x,y])=>pt(x,y)))) return;
  const originalArea = area(vertices);
  if (originalArea < .01) return;
  while (vertices.length > checks.corners) {
    const candidates = vertices.map((_,i)=>vertices.filter((_,index)=>index!==i))
      .filter(points=>area(points)>=originalArea*.85 && !hasCrossingBoundary(points.map(([x,y])=>pt(x,y))))
      .sort((a,b)=>Math.abs(area(b)-originalArea)-Math.abs(area(a)-originalArea));
    // Prefer the deletion that preserves the most area.
    const next = candidates.at(-1);
    if (!next) return;
    vertices = next;
  }
  const xs = vertices.map(point=>point[0]), ys = vertices.map(point=>point[1]);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  if (right-left < .1 || bottom-top < .1) return;
  const normalized: [number,number][] = vertices.map(([x,y])=>[(x-left)/(right-left),(y-top)/(bottom-top)]);
  if (Math.abs(area(normalized)-originalArea) > .15*originalArea) return;
  plan.shape.contour = normalized;
  return 'Simplified the face to '+checks.corners+' corners while keeping its overall dimensions. Review the outline.';
}
