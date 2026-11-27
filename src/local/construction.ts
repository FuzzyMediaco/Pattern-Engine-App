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
} from '../server/geometryTools.ts';
import { stitchMarksPath } from '../utils/stitchMarks.ts';
import { buildBag } from './bags.ts';
import { mm, numeric, pt, type Plan } from './blocks.ts';
import { draftCatalogPattern } from './catalog.ts';
import { buildCushion, buildRoll, buildSkirt } from './flatGoods.ts';
import { applyPanelJoins } from './panelJoins.ts';
import { getRecipeInfo, inferRecipeId, validateRecipeSpec, type RecipeId, type RecipeInfo } from './recipeInfo.ts';
import { buildOctopus, buildPlush } from './softToys.ts';

function makePlan(spec: ConfirmedDraftSpec, id: RecipeId): Plan {
  const { width, height, depth = 0 } = spec.scaleMm;
  const plan: Plan = { blocks: [], steps: [], notions: [], cutting: [] };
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
        ? ['90%', spec.baseSize, '110%']
        : sizeNames;
  const baseIndex = sizes.length === 1 ? 0 : namedIndex < 0 ? 1 : namedIndex;
  const grades = sizes.map((size, i) => {
    const offset = i - baseIndex;
    if (!offset) return { size, plan: base };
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
      const factor = Math.max(0.5, 1 + offset * (namedIndex < 0 ? 0.1 : 0.075));
      dimensions.width *= factor;
      dimensions.height *= factor;
      if (dimensions.depth != null) dimensions.depth *= factor;
    }
    return { size, plan: makePlan({ ...spec, scaleMm: dimensions, measurements }, info.id) };
  });
  return { grades, baseIndex };
}

function addGrades(piece: PatternPiece, grades: ReturnType<typeof gradePlans>, allowance: number): PatternPiece {
  const contours: GradedContour[] = grades.grades.map(({ size, plan }, i) => {
    const raw = plan.blocks.find((block) => block.pieceKey === piece.pieceKey);
    if (!raw) throw new Error(`Missing piece "${piece.name}" in size ${size}.`);
    const normalized = normalizeVertices(raw.verticesMm);
    const dx = (piece.widthMm - normalized.widthMm) / 2,
      dy = (piece.heightMm - normalized.heightMm) / 2;
    const base = i === grades.baseIndex;
    const points = base ? piece.verticesMm : normalized.points.map((p) => pt(p.x + dx, p.y + dy));
    const originX = Math.min(...raw.verticesMm.map(p => p.x));
    const originY = Math.min(...raw.verticesMm.map(p => p.y));
    const place = (p: {x: number; y: number}) => pt(p.x - originX + dx, p.y - originY + dy);
    const cutPoints = base && piece.seamAllowanceVerticesMm ? piece.seamAllowanceVerticesMm
      : offsetPolygonOutward(points, allowance, raw.cutOnFold,
          raw.foldEdgeStart && place(raw.foldEdgeStart), raw.foldEdgeEnd && place(raw.foldEdgeEnd));
    const [dash, color] = lineStyles[i % lineStyles.length];
    return {
      sizeLabel: size,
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

const skillHints: Array<[RegExp, string, string]> = [
  [
    /zipper/i,
    'A zipper foot lets the needle sew close to the teeth. Check that the slider travels freely before moving on.',
    'Test slider travel after topstitching.',
  ],
  [
    /elastic|waist/i,
    'Pin the loose end of the elastic so it cannot disappear into the casing.',
    'Keep the elastic untwisted.',
  ],
  [
    /fill|stuff|pad|turn and fit/i,
    'A blunt turning tool protects the stitches while you smooth the corners or spread the filling.',
    'Check the seam junctions under gentle tension.',
  ],
  [
    /strap|handle|tie|cord/i,
    'Pin in place and check that the length is comfortable and untwisted before stitching permanently.',
    'Check orientation before securing stress points.',
  ],
  [
    /pocket|slot/i,
    'Use a removable fabric marker to mark placement while the panel is flat.',
    'Secure both ends of each pocket opening.',
  ],
  [
    /ear|gore|tentacle|dome|curv/i,
    'Start by matching the ends and centre marks, then add pins between them. Sew curves slowly with the needle down when you pause.',
    'Match registration marks before easing curved seams.',
  ],
  [
    /hem|finish|press|settle/i,
    'Test your iron on a scrap first. Press by lifting and setting the iron down instead of stretching the fabric.',
    'Press using a temperature suited to the fabric.',
  ],
  [
    /sew|join|close|anchor/i,
    'Right sides together means the attractive faces touch. Sew along the marked seam line and secure the stitching at each end.',
    'Verify alignment at each seam junction.',
  ],
  [/./, 'Practise the operation on a scrap if it is new to you.', 'Check placement before stitching.'],
];
const guideBreak = '\n\nWorkshop note: ';
function guideSteps(steps: AssemblyStep[], pieces: PatternPiece[], level: number): AssemblyStep[] {
  return steps.map((step) => {
    const base = step.instruction.split(guideBreak)[0];
    const hints = skillHints.find(([match]) => match.test(step.title))!;
    const instruction =
      level <= 3 ? base + guideBreak + hints[1] : level <= 6 ? base + guideBreak + hints[2] : base;
    // Imported designs can provide original, fully annotated assembly illustrations.
    const illustrated = { ...step, instruction };
    const native = !pieces.some((p) => p.catalogDrawing);
    return {
      ...illustrated,
      diagramSvg:
        native || !step.diagramSvg
          ? buildPieceAccurateStepDiagramSvg(illustrated, pieces, level)
          : step.diagramSvg,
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
      assemblySteps: guideSteps(pattern.techPack.assemblySteps, pattern.pieces, proficiencyLevel),
    },
  };
}

export function draftLocalPattern(input: ConfirmedDraftSpec): UniversalPatternBundle {
  const id =
    input.constructionId || inferRecipeId(input.objectName) || inferRecipeId(input.subSilhouette);
  const info = getRecipeInfo(id);
  if (!info) {
    const catalog = draftCatalogPattern(input);
    if (catalog) {
      const joined = id === 'panel' ? applyPanelJoins(catalog, input) : catalog;
      return updateLocalGuide(joined, input.proficiencyLevel ?? 4);
    }
    throw new Error('Choose a supported construction or define custom panels and their seam joins.');
  }
  validateRecipeSpec(input, info);
  const spec: ConfirmedDraftSpec = {
    ...input,
    constructionId: info.id,
    baseSize: input.baseSize || 'Custom',
    proficiencyLevel: Math.round(numeric(input.proficiencyLevel, 4, 1, 10)),
    options: { ...Object.fromEntries(info.options.map(option => [option.key, option.value])), ...input.options },
    seamAllowanceMm: input.seamAllowanceMm,
    scaleMm: {
      height: input.scaleMm.height,
      width: input.scaleMm.width,
      ...(info.dimensions.includes('depth')
        ? { depth: input.scaleMm.depth ?? Math.min(info.defaultScaleMm.depth ?? 0, input.scaleMm.width * 0.8, input.scaleMm.height * 0.8) }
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
    `Print at 100% actual size and measure the 50 mm calibration square before joining sheets. These pieces include ${mm(spec.seamAllowanceMm)} seam allowance. With seam allowance enabled, trace the cutting outline for your size and transfer its marks. Switch off seam allowance to see the stitching lines.`,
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
  return updateLocalGuide(bundle, spec.proficiencyLevel!);
}
