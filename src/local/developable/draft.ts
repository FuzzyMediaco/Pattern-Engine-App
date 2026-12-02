import type { AssemblyStep, ConfirmedDraftSpec, PatternPiece, UniversalPatternBundle } from '../../types/pattern';
import { computePolygonAreaSigned } from '../geometryTools';
import { GraphBuilder, measureRef, rim } from '../graphBuilder';
import { hasCrossingBoundary } from '../offsetBoundaries';
import { componentDesignSchema, type ComponentPanel, type Design, type Endpoint } from './design';
import { buildForm } from './forms';
import { type Point, geometryPath, pt, sampleGeometry, translateGeometry } from './geometry';

function bounds(points: Point[]) {
  return {
    left: Math.min(...points.map((p) => p.x)),
    top: Math.min(...points.map((p) => p.y)),
    right: Math.max(...points.map((p) => p.x)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
}

function grain(points: Point[], across: boolean): [Point, Point] {
  // Use a real interior chord. The centre of the bounding box can lie
  // outside a custom concave outline or inside the hole of a turned sector.
  const align = (p: Point) => across ? pt(p.y, p.x) : p;
  const aligned = points.map(align);
  const width = Math.max(...aligned.map(p => p.x));
  let longest = 0;
  let result: [Point, Point] | undefined;
  for (let i = 1; i < 24; i++) {
    const x = width * i / 24;
    const crossings: number[] = [];
    for (let j = 0; j < points.length; j++) {
      const a = aligned[j], b = aligned[(j + 1) % aligned.length];
      if ((a.x > x) !== (b.x > x))
        crossings.push(a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
    }
    crossings.sort((a, b) => a - b);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      const length = crossings[j + 1] - crossings[j];
      if (length <= longest) continue;
      longest = length;
      result = [pt(x, crossings[j] + length * 0.2), pt(x, crossings[j] + length * 0.8)];
    }
  }
  if (!result || longest < 5) throw new Error('There is no usable grainline inside the outline.');
  return [align(result[0]), align(result[1])];
}

function getDesign(spec: ConfirmedDraftSpec) {
  const parsed = componentDesignSchema.safeParse(spec.componentDesign);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error('Check the component design at ' + (issue.path.join('.') || 'the design') + '. ' + issue.message);
  }
  const result = parsed.data;
  if (new Set(result.panels.map((p) => p.id)).size !== result.panels.length)
    throw new Error('Use a distinct identifier for each component.');
  if (result.panels.reduce((total, p) => total + p.quantity, 0) > 96)
    throw new Error('Split this design into sections of at most 96 physical pieces.');
  return result;
}

export function componentContour(p: ComponentPanel, panels: ComponentPanel[]) {
  const form = buildForm(p.form, panels), initial = sampleGeometry(form.geometry);
  const raw = bounds(initial.points);
  const geometry = translateGeometry(form.geometry, -raw.left, -raw.top);
  const { points, ranges } = sampleGeometry(geometry);
  if (Math.abs(computePolygonAreaSigned(points)) < 10 || hasCrossingBoundary(points))
    throw new Error('The stitch boundary crosses itself or encloses too little material.');
  return { geometry, points, ranges: form.edgeGroups ?? ranges, width: raw.right - raw.left, height: raw.bottom - raw.top, note: form.note };
}

function makeSurface(p: ComponentPanel, size: string, panels: ComponentPanel[]) {
  if (p.mirror && p.quantity % 2) throw new Error('A mirrored cut needs an even number of copies.');
  if (p.form.kind === 'gore' && p.quantity !== p.form.panels)
    throw new Error('Set the cut quantity to the same number as the gore count.');
  const { geometry, points, ranges, width, height, note } = componentContour(p, panels);
  const [grainlineStart, grainlineEnd] = grain(points, p.form.kind === 'band' && width > height);
  const pathD = geometryPath(geometry);
  const piece: PatternPiece = {
    pieceKey: p.id, name: p.label, geometry, pathD, verticesMm: points,
    widthMm: width, heightMm: height, seamAllowancePathD: '',
    cutQty: p.quantity, mirror: !!p.mirror, cutOnFold: false,
    fabricZone: p.material, grainlineStart, grainlineEnd, notches: [], darts: [],
    seamEdges: [], sewingNotes: note || 'Transfer the seam identifiers and directional marks before cutting.',
    gradedContours: [{ sizeLabel: size, dashArray: 'none', strokeColor: '#432A38', points, pathD, geometry }],
  };
  return { piece, ranges };
}

type Surface = ReturnType<typeof makeSurface>;
function locate(e: Endpoint, surfaces: Map<string, Surface>) {
  const surface = surfaces.get(e.panel);
  const range = surface?.ranges.get(e.edge);
  if (!surface || !range || e.copy >= surface.piece.cutQty)
    throw new Error('No such edge or physical copy: ' + [e.panel, e.copy + 1, e.edge].join(' / ') + '.');
  return { ref: rim(e.panel, e.copy, range.start, range.end), piece: surface.piece };
}
function cutLabel(e: Endpoint, p: PatternPiece) {
  return `${p.name}, copy ${e.copy + 1}, ${e.edge}`;
}

function instructions(design: Design, surfaces: Map<string, Surface>, allowance: number) {
  const stuff = design.panels.some((p) => p.form.kind === 'gore');
  const steps: AssemblyStep[] = [];
  function step(title: string, instruction: string, keys: string[]) {
    steps.push({
      title, instruction, stepNumber: steps.length + 1, pieceKeysUsed: [...new Set(keys)],
      piecesUsed: [...new Set(keys)].map((key) => surfaces.get(key)!.piece.name), diagramSvg: '',
    });
  }
  step('Cut and transfer marks', 'Cut the listed copies on grain. Transfer the seam labels, both ends of each seam and any marked turning gap.', [...surfaces.keys()]);
  // Prepare finished edges while the work is still flat.
  for (const [i, f] of design.finishes.entries()) {
    const { piece } = locate(f.edge, surfaces);
    const treatment = f.treatment === 'hem' ? 'Turn and press the allowance to the inside, then stitch the hem.'
      : f.treatment === 'open' ? 'Finish the cut edge and leave it unjoined for access.'
        : 'Secure the cut edge with a finish suitable for the fabric.';
    step('Finish edge ' + (i + 1), cutLabel(f.edge, piece) + '. ' + treatment, [f.edge.panel]);
  }
  for (const [i, j] of design.joins.entries()) {
    const a = locate(j.a, surfaces), b = locate(j.b, surfaces);
    const reference = j.turningGapMm ? ` Leave the marked ${j.turningGapMm} mm turning gap unsewn.` : '';
    if (j.overlay) {
      step('Sew seam S' + (i + 1), `Lay ${cutLabel(j.a, a.piece)} against the wrong side of ${cutLabel(j.b, b.piece)}. Align the matching markings. Baste the backing edge within the seam allowance to hold both layers in place.`, [j.a.panel, j.b.panel]);
      continue;
    }
    const ends = j.orientation === 'opposite'
      ? 'Match the start of the first edge to the end of the second edge.'
      : 'Match the starts to each other and the ends to each other.';
    const distribute = j.mode === 'match' ? ''
      : ` ${j.mode === 'gather' ? 'Gather' : j.mode === 'stretch' ? 'Stretch' : 'Ease'} the appropriate edge evenly between marks. The first seam measures ${measureRef(a.ref, a.piece).toFixed(1)} mm and the second ${measureRef(b.ref, b.piece).toFixed(1)} mm.`;
    step('Sew seam S' + (i + 1), `Place ${cutLabel(j.a, a.piece)} against ${cutLabel(j.b, b.piece)} with right sides together. ${ends}${distribute} Stitch the marked seam using the ${allowance} mm allowance.${reference}`, [j.a.panel, j.b.panel]);
  }
  for (const [i, j] of design.joins.entries()) {
    if (!j.turningGapMm) continue;
    step('Turn and close S' + (i + 1), 'Turn through the marked opening. ' +
      (stuff ? 'Push out the ends and add filling a little at a time. Distribute it evenly and check that the seams are smooth. ' : '') +
      'Fold the allowance inward and close the gap with small alternating hand stitches between the folded edges.', [j.a.panel, j.b.panel]);
  }
  return steps;
}

export function draftComponents(input: ConfirmedDraftSpec) {
  const design = getDesign(input);
  const spec = { ...input, baseSize: input.baseSize || 'Custom', componentDesign: design };
  if (!spec.objectName.trim()) throw new Error('Name this project before drafting.');
  if (!Number.isFinite(spec.seamAllowanceMm) || spec.seamAllowanceMm < 0 || spec.seamAllowanceMm > 35)
    throw new Error('Enter a seam allowance from 0 to 35 mm.');
  const width = Number(spec.options?.fabricWidthMm ?? 1400);
  if (!Number.isFinite(width) || width < 250 || width > 3500)
    throw new Error('Enter a usable fabric width from 250 to 3500 mm.');
  const surfaces = new Map(design.panels.map((p) => {
    try { return [p.id, makeSurface(p, spec.baseSize, design.panels)]; }
    catch (error) { throw new Error(p.label + ': ' + (error instanceof Error ? error.message : String(error))); }
  }));
  const fabric = spec.fabricType || 'Medium-weight woven fabric';
  const pieces = [...surfaces.values()].map((surface) => surface.piece);
  const steps = instructions(design, surfaces, spec.seamAllowanceMm);
  const stuffed = design.panels.some(p => p.form.kind === 'gore');
  const bundle: UniversalPatternBundle = {
    id: 'pat_' + crypto.randomUUID(), title: spec.objectName, category: spec.category,
    subSilhouette: spec.subSilhouette, primaryColor: spec.primaryColor, sourceType: spec.sourceType,
    unitSystem: spec.unitSystem, proficiencyLevel: spec.proficiencyLevel ?? 4, baseSize: spec.baseSize,
    draftSpec: spec, seamAllowanceMm: spec.seamAllowanceMm, availableSizes: [spec.baseSize],
    driveReferencesUsed: [], searchCitations: [], pieces, createdAt: new Date().toISOString(),
    validation: { passed: false, maxDeltaMm: 0, symbolCompletenessScore: 0, seamParityChecks: [], summaryNotes: [] },
    techPack: {
      fabricSummary: fabric, estimatedYardage: '', materials: [],
      notions: [
        { item: 'Thread', spec: 'Compatible with the fabric and needle', quantity: '1 spool' },
        ...(stuffed ? [{ item: 'Stuffing', spec: 'Washable fiber filling', quantity: 'Enough to fill without straining the seams' }] : []),
      ],
      cuttingInstructions: ['Print at actual size and measure both calibration marks.',
        ...pieces.map((p) => `${p.name} (${p.pieceKey}): cut ${p.cutQty}${p.mirror ? ' in mirrored pairs' : ''} from ${p.fabricZone.toLowerCase()} fabric.`)],
      cuttingLayoutSvg: '', assemblySteps: steps,
    },
  };
  const declare = (g: GraphBuilder) => {
    if (stuffed && !design.joins.some(j => j.turningGapMm))
      g.block('A stuffed shell needs a seam with a turning gap of at least 50 mm.');
    for (const [i, f] of design.finishes.entries()) {
      const { ref } = locate(f.edge, surfaces);
      g.finish(ref, f.treatment === 'open' ? 'opening' : f.treatment, 'Edge ' + f.edge.edge, 'Finish edge ' + (i + 1), f.allowanceMm);
    }
    const assembled = new Set<string>();
    for (const [i, j] of design.joins.entries()) {
      const a = locate(j.a, surfaces).ref, b = locate(j.b, surfaces).ref;
      const id = 'S' + (i + 1), step = 'Sew seam ' + id;
      const ratio = j.ratio ?? 1;
      if (j.overlay && (j.a.panel === j.b.panel || j.turningGapMm || j.mode !== 'match' || j.orientation !== 'same')) {
        g.block(id + ' needs a separate matching backing layer with starts aligned and no turning gap.');
        continue;
      }
      if (j.overlay && assembled.has(j.b.panel + '@' + j.b.copy))
        g.block(id + ' must secure the backing before the host panel is sewn to another piece.');
      if (!j.overlay) {
        assembled.add(j.a.panel + '@' + j.a.copy);
        assembled.add(j.b.panel + '@' + j.b.copy);
      }
      if ((j.mode === 'match') !== (ratio === 1)) {
        g.block(id + ' needs an explicit length ratio for its selected seam type.');
        continue;
      }
      if (j.mode === 'stretch' && !/knit|stretch|jersey|ribbing|elastane|spandex/i.test(fabric)) {
        g.block(id + ' calls for a stretch seam. Choose a compatible stretch fabric.');
      }
      if (j.mode === 'stretch') {
        const required = 100 * (Math.max(ratio, 1/ratio) - 1);
        if (design.measuredStretchPercent === undefined || design.measuredStretchPercent + 0.01 < required)
          g.block(id + ' needs at least ' + required.toFixed(1) + '% measured stretch along the stitch edge.');
      }
      const options = {
        orientation: j.orientation, easeRatio: ratio, toleranceMm: j.toleranceMm,
        mechanics: j.mode,
        overlay: j.overlay ? 'b' as const : undefined,
        insertion: j.mode === 'match' ? undefined : j.mode + ' the longer or shorter edge to the marked intervals.',
      };
      if (!j.turningGapMm) {
        g.join(id, a, b, step, options);
        continue;
      }
      const length = g.length(a);
      if (j.mode !== 'match' || j.turningGapMm >= Math.min(length, g.length(b)) - 10) {
        g.block(id + ' needs an equal-length seam with room for the turning opening and secure stitches at both ends.');
        continue;
      }
      const lo = 0.5 - j.turningGapMm / (2 * length), hi = 1 - lo;
      function slice(ref: typeof a, from: number, to: number) {
        return rim(ref.piece, ref.copy, from === 0 ? ref.start : g.index(ref, from), to === 1 ? ref.end : g.index(ref, to));
      }
      const paired = (from: number, to: number) =>
        j.orientation === 'same' ? slice(b, from, to) : slice(b, 1 - to, 1 - from);
      g.join(id + 'a', slice(a, 0, lo), paired(0, lo), step, options);
      g.join(id + 'b', slice(a, hi, 1), paired(hi, 1), step, options);
      const final = 'Turn and close ' + id, gap = slice(a, lo, hi);
      g.join(id + ' gap', gap, paired(lo, hi), final, options);
      g.opening('Turning opening ' + id, [gap], j.turningGapMm, final);
    }
    for (const panel of design.panels) {
      const p = surfaces.get(panel.id)!.piece;
      const form = panel.form;
      if (form.kind === 'panel' || form.kind === 'ellipse' || form.kind === 'circle') {
        g.span(p.name + ' stitch width', p.pieceKey, 'width', form.kind === 'circle' ? form.diameter : form.width);
        g.span(p.name + ' stitch height', p.pieceKey, 'height', form.kind === 'circle' ? form.diameter : form.height);
      } else if (form.kind === 'frustum') {
        for (const [key, diameter] of [['large', form.largeDiameter], ['small', form.smallDiameter]] as const) {
          if (diameter === 0) continue;
          const refs = (['A', 'B'] as const).map((suffix) => ({
            ref: locate({ panel: panel.id, copy: 0, edge: key + 'Rim' + suffix }, surfaces).ref,
          }));
          g.dimension(p.name + ' ' + key + ' circumference', Math.PI * diameter, refs);
        }
        g.dimension(p.name + ' slant seam', Math.hypot(form.axialLength, (form.largeDiameter - form.smallDiameter) / 2), [
          { ref: locate({ panel: panel.id, copy: 0, edge: 'seamStart' }, surfaces).ref },
        ]);
      } else if (form.kind === 'band') {
        g.span(p.name + ' finished depth', p.pieceKey, 'height', form.depth);
      } else if (form.kind === 'gore') {
        g.span(p.name + ' equatorial width per gore', p.pieceKey, 'width', Math.PI * form.diameter / form.panels);
      } else {
        const raw = bounds(sampleGeometry(form.geometry).points);
        g.span(p.name + ' authored width', p.pieceKey, 'width', raw.right - raw.left);
        g.span(p.name + ' authored height', p.pieceKey, 'height', raw.bottom - raw.top);
      }
    }
  };
  return { bundle, spec, declare };
}
