import {materialShade} from '../engineering/materialShade';
import { assignActions } from '../stitch/operationBinding';
import {composeGarments,tailoringSpecs} from './tailoringParts';
import {draftWaistcoat} from './developable/waistcoat';
import {draftGoredSkirt} from './developable/goredSkirt';
import {draftTrousers} from '../stitch/trousers';
import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  GradedContour,
  PatternPiece,
  UniversalPatternBundle,
} from '../types/pattern.ts';
import {
  buildClosedPathD,
  buildCuttingLayoutSvg,
  buildPieceAccurateStepDiagramSvg,
  ensurePiece3DDefaults,
  finalizeAndValidatePatternPieces,
  normalizeVertices,
  offsetPolygonOutward,
  planCuttingLayout,
} from './geometryTools.ts';
import { stitchMarksPath } from '../utils/stitchMarks.ts';
import {
  applyGraphDrawings,
  checkConstruction,
  gradePieces,
  GraphBuilder,
} from './constructionGraph.ts';
import { declareNative } from './nativeGraph.ts';
import { declareCatalog } from './catalogQuality.ts';
import { buildExpanded, declareExpanded } from './expandedRecipes.ts';
import { instructionAtLevel } from './skillGuide.ts';
import { draftComponents } from './developable/draft';
import { componentSizesSchema, type Design } from './developable/design';
import { componentStepDiagram } from './developable/guide';
import { buildBag } from './bags.ts';
import { mm, numeric, pt, type Plan } from './blocks.ts';
import { draftCatalogPattern } from './catalog.ts';
import { draftTracksuit } from './tracksuit.ts';
import { buildCushion, buildRoll, buildSkirt } from './flatGoods.ts';
import { applyPanelJoins } from './panelJoins.ts';
import {
  getRecipeInfo,
  inferRecipeId,
  validateRecipeSpec,
  type RecipeId,
  type RecipeInfo,
} from './recipeInfo.ts';
import { buildOctopus, buildPlush } from './softToys.ts';

function makePlan(spec: ConfirmedDraftSpec, id: RecipeId): Plan {
  const { width, height, depth = 0 } = spec.scaleMm;
  const plan: Plan = { blocks: [], steps: [], notions: [], cutting: [] };
  if (buildExpanded(plan, spec, id)) return plan;
  switch (id) {
    case 'octopus':
      buildOctopus(plan, spec, width, height);
      break;
    case 'plush':
      buildPlush(plan, spec, width, height);
      break;
    case 'backpack':
    case 'pouch':
    case 'tote':
      buildBag(plan, spec, id, width, height, depth);
      break;
    case 'cushion':
      buildCushion(plan, spec, width, height);
      break;
    case 'skirt':
      buildSkirt(plan, spec, width, height);
      break;
    case 'roll':
      buildRoll(plan, spec, width, height);
      break;
  }
  return plan;
}

const sizeNames = ['XS', 'S', 'M', 'L', 'XL', '2XL'];
const lineStyles = [
  ['3 3', '#78516A'],
  ['7 3', '#AF698A'],
  ['none', '#432A38'],
  ['10 3 2 3', '#7C3F5B'],
  ['5 2 5 2', '#803E64'],
  ['12 4', '#714E55'],
];

function gradePlans(spec: ConfirmedDraftSpec, info: RecipeInfo, base: Plan) {
  const namedIndex = sizeNames.indexOf(spec.baseSize.toUpperCase());
  const sizes =
    spec.gradingStyle === 'single-size'
      ? [spec.baseSize]
      : namedIndex < 0
        ? ['Smaller', spec.baseSize, 'Larger']
        : sizeNames;
  const baseIndex = sizes.length === 1 ? 0 : namedIndex < 0 ? 1 : namedIndex;
  const grades = sizes.map((size, i) => {
    const offset = i - baseIndex;
    if (!offset) return { size, plan: base, spec };
    const dimensions = { ...spec.scaleMm };
    const measurements = { ...spec.measurements };
    if (info.id === 'skirt') {
      // Skirt grades are circumference increments. Finished hem length stays fixed.
      const waist = measurements.waist ?? dimensions.width * 1.5;
      const hip = measurements.hip ?? measurements.hips ?? dimensions.width * 2;
      measurements.waist = Math.max(180, waist + offset * 40);
      measurements.hip = Math.max(210, hip + offset * 40);
      dimensions.width = Math.max(90, dimensions.width + offset * 20);
    } else {
      // Rebuild from a dimension schedule in millimetres. Hardware and seam widths
      // stay fixed while each independent finished dimension follows its own increment.
      dimensions.width = Math.max(25, dimensions.width + offset * Math.min(20, dimensions.width * 0.1));
      dimensions.height = Math.max(
        25,
        dimensions.height + offset * Math.min(10, dimensions.height * 0.07),
      );
      if (info.id === 'triangle-ball')
        dimensions.height = (spec.scaleMm.height / spec.scaleMm.width) * dimensions.width;
      if (dimensions.depth) dimensions.depth = Math.max(0, dimensions.depth + offset * 5);
      if (measurements.head) measurements.head += offset * 5;
      if (measurements.headCircumference) measurements.headCircumference += offset * 5;
    }
    const sized = { ...spec, baseSize: size, scaleMm: dimensions, measurements };
    return { size, plan: makePlan(sized, info.id), spec: sized };
  });
  return { grades, baseIndex };
}

function addGrades(
  piece: PatternPiece,
  grades: ReturnType<typeof gradePlans>,
  allowance: number,
): PatternPiece {
  const contours: GradedContour[] = grades.grades.map(({ size, plan }, i) => {
    const raw = plan.blocks.find((block) => block.pieceKey === piece.pieceKey);
    if (!raw) throw new Error(`Missing piece "${piece.name}" in size ${size}.`);
    const normalized = normalizeVertices(raw.verticesMm);
    const dx = (piece.widthMm - normalized.widthMm) / 2,
      dy = (piece.heightMm - normalized.heightMm) / 2;
    const base = i === grades.baseIndex;
    const points = base ? piece.verticesMm : normalized.points.map((p) => pt(p.x + dx, p.y + dy));
    const originX = Math.min(...raw.verticesMm.map((p) => p.x));
    const originY = Math.min(...raw.verticesMm.map((p) => p.y));
    const place = (p: { x: number; y: number }) => pt(p.x - originX + dx, p.y - originY + dy);
    const cutPoints =
      base && piece.seamAllowanceVerticesMm
        ? piece.seamAllowanceVerticesMm
        : offsetPolygonOutward(
            points,
            allowance,
            raw.cutOnFold,
            raw.foldEdgeStart && place(raw.foldEdgeStart),
            raw.foldEdgeEnd && place(raw.foldEdgeEnd),
          );
    const [dash, color] = lineStyles[i % lineStyles.length];
    return {
      sizeLabel: size,
      grainlineStart: place(raw.grainlineStart),
      grainlineEnd: place(raw.grainlineEnd),
      foldEdgeStart: raw.foldEdgeStart && place(raw.foldEdgeStart),
      foldEdgeEnd: raw.foldEdgeEnd && place(raw.foldEdgeEnd),
      points,
      pathD: base ? piece.pathD : buildClosedPathD(points),
      cutPoints,
      cutPathD: base ? piece.seamAllowancePathD : buildClosedPathD(cutPoints),
      marksPathD: stitchMarksPath(raw.notches || [], raw.darts || [], place),
      dashArray: base ? 'none' : dash === 'none' ? '8 2' : dash,
      strokeColor: base ? '#432A38' : color,
    };
  });
  return { ...piece, gradedContours: contours };
}

function guideSteps(steps: AssemblyStep[], pieces: PatternPiece[], level: number, joins?: NonNullable<UniversalPatternBundle['constructionGraph']>['sizes'][number]['joins']): AssemblyStep[] {
  return steps.map((step) => {
    const base = step.sourceInstruction || step.instruction.split('\n\nWorkshop note: ')[0];
    const instruction = instructionAtLevel(base, step.title, level);
    // Imported designs can provide original, fully annotated assembly illustrations.
    const illustrated = { ...step, sourceInstruction: base, instruction };
    const native = !pieces.some((p) => p.catalogDrawing);
    return {
      ...illustrated,
      diagramSvg:
        (joins ? componentStepDiagram(step, pieces, joins) : undefined) || (native || !step.diagramSvg
          ? buildPieceAccurateStepDiagramSvg(illustrated, pieces, level)
          : step.diagramSvg),
    };
  });
}

export function updateLocalGuide(
  pattern: UniversalPatternBundle,
  level: number,
): UniversalPatternBundle {
  const proficiencyLevel = Math.round(numeric(level, 4, 1, 10));
  return {
    ...pattern,
    proficiencyLevel,
    ...(pattern.draftSpec ? { draftSpec: { ...pattern.draftSpec, proficiencyLevel } } : {}),
    techPack: {
      ...pattern.techPack,
      assemblySteps: guideSteps(pattern.techPack.assemblySteps, pattern.pieces, proficiencyLevel,
        pattern.draftSpec?.componentDesign
          ? pattern.constructionGraph?.sizes.find((size) => size.size === pattern.baseSize)?.joins
          : undefined),
    },
  };
}

export function draftLocalPattern(input: ConfirmedDraftSpec): UniversalPatternBundle {
  if(input.constructionId==='tailoring'){
    const items=tailoringSpecs(input).map(({id,label,spec})=>({id,label,bundle:id==='waistcoat'?draftWaistcoat(spec):draftLocalPattern(spec)}));
    const combined=composeGarments(input,items);
    applyGraphDrawings(combined,combined.constructionGraph!.sizes[0]);
    return updateLocalGuide(finalizeCertification(combined),input.proficiencyLevel??6);
  }
  if(input.constructionId==='measured-skirt')return draftGoredSkirt(input);
  if(input.constructionId==='stitch-trousers')return draftTrousers(input);
  const id = input.constructionId;
  if (id === 'components') return draftComponentSizes(input);
  if (id === 'tracksuit') {
    const combined = draftTracksuit(input, draftLocalPattern);
    return updateLocalGuide(finalizeCertification(combined), input.proficiencyLevel ?? 4);
  }
  const info = getRecipeInfo(id);
  if (!info) {
    const catalog = draftCatalogPattern(input);
    if (catalog) {
      const joined = id === 'panel' ? applyPanelJoins(catalog, input) : catalog;
      return updateLocalGuide(
        certify(joined, [{ size: joined.baseSize, spec: input }], true),
        input.proficiencyLevel ?? 4,
      );
    }
    throw new Error('Choose a supported construction or define custom panels and their seam joins.');
  }
  validateRecipeSpec(input, info);
  const spec: ConfirmedDraftSpec = {
    ...input,
    constructionId: info.id,
    baseSize: input.baseSize || 'Custom',
    proficiencyLevel: Math.round(numeric(input.proficiencyLevel, 4, 1, 10)),
    options: {
      ...Object.fromEntries(info.options.map((option) => [option.key, option.value])),
      ...input.options,
    },
    seamAllowanceMm: input.seamAllowanceMm,
    scaleMm: {
      height: input.scaleMm.height,
      width: input.scaleMm.width,
      ...(info.dimensions.includes('depth')
        ? {
            depth:
              input.scaleMm.depth ??
              Math.min(
                info.defaultScaleMm.depth ?? 0,
                input.scaleMm.width * 0.8,
                input.scaleMm.height * 0.8,
              ),
          }
        : {}),
    },
  };
  const plan = makePlan(spec, info.id);
  const checked = finalizeAndValidatePatternPieces(plan.blocks, spec.seamAllowanceMm, {
    baseSize: spec.baseSize,
    singleSize: true,
  });
  const grades = gradePlans(spec, info, plan);
  const pieces = ensurePiece3DDefaults(
    checked.pieces.map((p) => addGrades(p, grades, spec.seamAllowanceMm)),
    spec,
  );
  const byKey = new Map(pieces.map((p) => [p.pieceKey, p]));
  const steps = plan.steps.map(
    ({ keys, ...step }, i): AssemblyStep => ({
      ...step,
      stepNumber: i + 1,
      pieceKeysUsed: keys,
      piecesUsed: keys.map((k) => {
        const p = byKey.get(k);
        if (!p) throw new Error(`Assembly references missing piece ${k}.`);
        return p.name;
      }),
      diagramSvg: '',
    }),
  );
  const width = numeric(spec.options?.fabricWidthMm, 1400, 250, 3500);
  const lengths = planCuttingLayout(pieces, width);
  const fabric = spec.fabricType || 'Medium-weight woven fabric';
  const materials = lengths.map(({ zone, lengthMm }) => ({
    item: zone === 'Main' ? 'Main fabric' : zone + ' fabric',
    spec:
      zone === 'Main'
        ? fabric
        : zone === 'Lining'
          ? 'Lightweight lining'
          : zone === 'Interfacing'
            ? 'Sew-in or fusible reinforcement'
            : 'Compatible contrasting fabric',
    quantity: `${(Math.ceil(lengthMm / 50) * 0.05).toFixed(2)} m × ${mm(width)} wide`,
  }));
  const preparation = [
    `Print at 100% actual size and measure the 100 mm and 4 inch calibration squares before joining sheets. These pieces include ${mm(spec.seamAllowanceMm)} seam allowance. With seam allowance enabled, trace the cutting outline for your size and transfer its marks. Switch off seam allowance to see the stitching lines.`,
    ...plan.cutting,
    ...pieces.map(
      (p) =>
        `${p.name}: cut ${p.cutQty} from ${p.fabricZone.toLowerCase()} fabric. Keep the grainline parallel to the selvedge.`,
    ),
  ];
  const oversized = pieces.filter((p) => p.widthMm + 2 * spec.seamAllowanceMm > width);
  if (oversized.length)
    preparation.push(
      `Wider fabric or a piecing plan is required for ${oversized.map((p) => p.name).join(', ')}; the length estimate assumes their full width fits.`,
    );
  const bundle: UniversalPatternBundle = {
    id: 'pat_' + crypto.randomUUID(),
    title: spec.objectName || info.name,
    category: spec.category,
    subSilhouette: spec.subSilhouette || info.name,
    unitSystem: spec.unitSystem,
    primaryColor: spec.primaryColor,
    sourceType: spec.sourceType,
    baseSize: spec.baseSize,
    proficiencyLevel: spec.proficiencyLevel!,
    draftSpec: spec,
    seamAllowanceMm: spec.seamAllowanceMm,
    availableSizes: grades.grades.map((g) => g.size),
    driveReferencesUsed: [],
    searchCitations: [],
    pieces,
    validation: checked.validation,
    createdAt: new Date().toISOString(),
    techPack: {
      fabricSummary: fabric,
      estimatedYardage: materials.map((m) => m.item + ' ' + m.quantity.split(' ×')[0]).join(' · '),
      materials,
      notions: [
        { item: 'Thread', spec: 'Compatible with the fabric and needle', quantity: '1 spool' },
        ...plan.notions,
      ],
      cuttingInstructions: preparation,
      cuttingLayoutSvg: buildCuttingLayoutSvg(pieces, width),
      assemblySteps: steps,
    },
  };
  return updateLocalGuide(certify(bundle, grades.grades, false), spec.proficiencyLevel!);
}

function componentTopology(design: Design) {
  return JSON.stringify({
    panels: design.panels.map(p => [p.id, p.label, p.quantity, p.mirror, p.material, p.form.kind]),
    joins: design.joins.map(j => [j.a, j.b, j.orientation, j.mode, !!j.turningGapMm, !!j.overlay, !!j.zipperMm]),
    finishes: design.finishes.map(f => [f.edge, f.treatment]),
  });
}

function draftComponentSizes(input: ConfirmedDraftSpec) {
  const base = draftComponents(input);
  const parsed = componentSizesSchema.safeParse(input.componentSizes ?? []);
  if (!parsed.success) throw new Error('Check the alternate component size labels and measurements.');
  if (input.componentSizes) base.spec.componentSizes = parsed.data;
  const other = input.gradingStyle === 'multi-size' ? parsed.data : [];
  const labels = [base.spec.baseSize, ...other.map(s => s.label)];
  if (new Set(labels.map(s => s.toLowerCase())).size !== labels.length)
    throw new Error('Use a distinct name for each component size.');
  const signatures = new Set<string>([JSON.stringify(base.bundle.pieces.map(p => p.pathD))]);
  const topology = componentTopology(base.spec.componentDesign);
  const sizes = new Map([[base.spec.baseSize, base]]);
  for (const [i, item] of other.entries()) {
    if (componentTopology(item.design) !== topology)
      throw new Error(item.label + ' must keep the same components, copy counts, seams and finishes as the base size.');
    const next = draftComponents({ ...input, componentDesign: item.design, baseSize: item.label });
    const signature = JSON.stringify(next.bundle.pieces.map(p => p.pathD));
    if (signatures.has(signature)) throw new Error('Enter distinct component dimensions for size ' + item.label + '.');
    signatures.add(signature);
    sizes.set(item.label, next);
    const [dash, color] = lineStyles[i % lineStyles.length];
    for (const [n, piece] of base.bundle.pieces.entries()) {
      piece.gradedContours.push({
        ...next.bundle.pieces[n].gradedContours[0],
        strokeColor: color, dashArray: dash === 'none' ? '8 2' : dash,
      });
    }
  }
  base.bundle.availableSizes = labels;
  return updateLocalGuide(
    certify(base.bundle, [...sizes].map(([size, { spec }]) => ({ size, spec })), false,
      graph => sizes.get(graph.data.size)!.declare(graph)),
    base.spec.proficiencyLevel ?? 4,
  );
}

export function certify(
  bundle: UniversalPatternBundle,
  sizes: { size: string; spec: ConfirmedDraftSpec }[],
  catalog: boolean,
  declare?: (graph: GraphBuilder) => void,
) {
  bundle.constructionGraph = { version: 1, sizes: [] };
  for (const { size, spec } of sizes) {
    const graph = new GraphBuilder(
      gradePieces(bundle, size),
      bundle.techPack.assemblySteps,
      spec,
      size,
    );
    try {
      if (declare) declare(graph);
      else if (catalog) declareCatalog(graph, spec);
      else if (!declareExpanded(graph, spec)) declareNative(graph, spec);
    } catch (error) {
      graph.block('Unresolved construction: ' + (error as Error).message);
    }
    bundle.constructionGraph.sizes.push(graph.data);
    if (size === bundle.baseSize) {
      for (const step of bundle.techPack.assemblySteps) {
        const joins = graph.data.joins.filter((j) => j.step === step.title);
        step.joinIds = joins.map((j) => j.id);
        const keys = new Set([
          ...(step.pieceKeysUsed || []),
          ...joins.flatMap((j) => [j.a.piece, j.b.piece]),
        ]);
        for (const finish of graph.data.finishes)
          if (finish.step === step.title) keys.add(finish.ref.piece);
        step.pieceKeysUsed = [...keys];
        step.piecesUsed = step.pieceKeysUsed.map((key) => graph.p(key).name);
      }
    }
    applyGraphDrawings(bundle, graph.data);
  }
  return finalizeCertification(bundle);
}

function finalizeCertification(bundle: UniversalPatternBundle) {
  assignActions(bundle);
  const options=bundle.draftSpec?.options;
  if(options?.atelierKind==='program'&&options.fabricWidthBasis==='estimate'&&options.fabricWidthMm===undefined&&
      bundle.constructionGraph?.sizes.length===1){
    // The default roll is a shopping assumption. Include the actual
    // turned edges and on-fold stock before choosing a wider estimate.
    // Never rotate the grain, resize a cut or overwrite a supplied width.
    const span=Math.max(...planCuttingLayout(bundle.pieces,1400).flatMap(row=>
      row.placements.map(({bounds:b})=>b.right-b.left)));
    const width=[1500,1800,2200,2400,2800,3000].find(w=>w>=span);
    if(width&&span>1400.001){
      bundle.draftSpec!.options={...options,fabricWidthMm:width};
      const brief=bundle.constructionGraph.sizes[0].brief;
      brief.fabricWidthMm=width;
      brief.options={...bundle.draftSpec!.options};
    }
  }
  const fabricWidth = Number(bundle.draftSpec?.options?.fabricWidthMm ?? 1400);
  bundle.techPack.cuttingLayoutSvg = buildCuttingLayoutSvg(bundle.pieces, fabricWidth);
  const materialDetails = bundle.techPack.materials;
  bundle.techPack.materials = planCuttingLayout(bundle.pieces, fabricWidth).map((row) => {
    const dye=materialShade(bundle.draftSpec,row.zone);
    const title = row.zone === 'Main' ? 'Main fabric' : row.zone + ' fabric';
    const spec =
      row.placements[0].piece.materialSpec ||
      (row.placements[0].piece.materialGroup && bundle.draftSpec?.fabricType + ', '+row.zone.toLowerCase()) ||
      materialDetails.find((m) => m.item.toLowerCase() === title.toLowerCase())?.spec ||
      (row.zone === 'Main' ? bundle.techPack.fabricSummary : row.zone);
    return {
      item: title,
      spec: dye?spec+' · '+dye.name:spec,
      quantity: `${(Math.ceil(row.lengthMm / 50) * 0.05).toFixed(2)} m × ${mm(fabricWidth)} wide`,
    };
  });
  bundle.techPack.estimatedYardage = bundle.techPack.materials
    .map((m) => m.item + ' ' + m.quantity.split(' ×')[0])
    .join(' · ');
  const verdict = checkConstruction(bundle);
  const delta = Math.max(0, ...verdict.seamParityChecks.map((c) => c.deltaMm));
  bundle.validation = {
    ...bundle.validation,
    passed: verdict.passed,
    seamParityChecks: verdict.seamParityChecks,
    maxDeltaMm: delta,
    blockers: verdict.blockers,
    summaryNotes: [...verdict.notes, ...verdict.blockers.slice(0, 8)],
  };
  return bundle;
}
