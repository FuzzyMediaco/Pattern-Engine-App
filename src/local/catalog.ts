import { selectTamikoGrain } from './tamikoOutline';
import { BY_ID, optionsFor } from '../../archive/pattern-engine/studio/catalog.mjs';
import { draft, validate } from '../../archive/pattern-engine/studio/draft.mjs';
import {
  buildCuttingLayoutSvg,
  planCuttingLayout,
  buildPieceAccurateStepDiagramSvg,
  ensurePiece3DDefaults,
} from './geometryTools';
import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  PatternPiece,
  UniversalPatternBundle,
} from '../types/pattern';
import { studioPiece, type EnginePiece } from './catalogDrawing';
import { getCatalogDesign, neckbandOptions, type CatalogOption } from './catalogInfo';
import { catalogSteps } from './catalogSteps';
import { catalogGuideOperations } from './catalogOperations';
import { prepareJaegerPieces } from './catalogJaeger';
import { prepareHugo } from './catalogHugo';
import { prepareSimonPieces } from './simonPieces';
import { prepareOctoplushy } from './catalogOctoplushy';
import { hasCrossingBoundary } from './offsetBoundaries';
import { replaceCatalogCut, normalizeCatalogCut } from './catalogContours';
import { prepareTrims, prepareTee } from './catalogTrim';

type Panel = NonNullable<ConfirmedDraftSpec['customPieces']>[number];

function validatePanel(panel: Panel) {
  if (!panel?.name?.trim()) throw new Error('Name each custom piece before drafting.');
  if (panel.shape === 'ellipse' && panel.fold)
    throw new Error(`An ellipse has no straight fold edge. Clear Cut on fold for ${panel.name}.`);
  if (panel.shape !== 'polygon') return;
  const points = panel.points || [];
  if (
    points.length < 3 ||
    points.length > 100 ||
    points.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some((n) => !Number.isFinite(n) || n < 0 || n > 10000),
    )
  ) {
    throw new Error(`Enter 3–100 coordinate pairs between 0 and 10,000 mm for ${panel.name}.`);
  }
  const cross = (a: number[], b: number[], c: number[]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const onSegment = (a: number[], b: number[], p: number[]) =>
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1]);
  const next = (i: number) => (i + 1) % points.length;
  const minX = Math.min(...points.map((p) => p[0]));
  if (panel.fold && !points.some((p, i) => p[0] === minX && points[next(i)][0] === minX)) {
    throw new Error(`The fold for ${panel.name} must follow a straight left-hand edge.`);
  }
  if (new Set(points.map((p) => p.join(','))).size !== points.length)
    throw new Error(
      `Enter distinct corners for ${panel.name}. The last edge closes automatically.`,
    );
  const twiceArea = points.reduce(
    (area, a, i) => area + a[0] * points[next(i)][1] - points[next(i)][0] * a[1],
    0,
  );
  if (Math.abs(twiceArea) < 0.001)
    throw new Error(`The polygon for ${panel.name} must enclose an area.`);
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      if (next(i) === j || next(j) === i) continue;
      const a = points[i],
        b = points[next(i)],
        c = points[j],
        d = points[next(j)];
      const abC = cross(a, b, c),
        abD = cross(a, b, d),
        cdA = cross(c, d, a),
        cdB = cross(c, d, b);
      if (
        (abC * abD < 0 && cdA * cdB < 0) ||
        (abC === 0 && onSegment(a, b, c)) ||
        (abD === 0 && onSegment(a, b, d)) ||
        (cdA === 0 && onSegment(c, d, a)) ||
        (cdB === 0 && onSegment(c, d, b))
      )
        throw new Error(`Edges cross in ${panel.name}. Enter corners in perimeter order.`);
    }
}

function requestFor(spec: ConfirmedDraftSpec) {
  const custom = spec.customPieces;
  if (spec.constructionId === 'panel') {
    if (!Array.isArray(custom) || !custom.length || custom.length > 40)
      throw new Error('Define between 1 and 40 custom pieces.');
    custom.forEach(validatePanel);
  }
  const body = { ...spec.measurements };
  // A pull-on casing must clear the seat before the elastic contracts to the waist.
  if (spec.constructionId === 'paco' && Number.isFinite(body.seat)) body.seat += 30;
  return {
    design: spec.constructionId,
    title: spec.objectName,
    measurements: body,
    options: spec.options || {},
    sa: spec.seamAllowanceMm,
    level: spec.proficiencyLevel,
    units: spec.unitSystem === 'in' ? 'in' : 'cm',
    custom,
  };
}

function neckbandPiece(spec: ConfirmedDraftSpec): EnginePiece | undefined {
  const id = spec.constructionId;
  if (id !== 'teagan' && id !== 'sven') return;
  const design = BY_ID[id];
  // These designs draft the opening but leave the rib band to the sewist.
  // Read the same native curves used for the body, with the same selected fit options.
  const raw = validate(requestFor(spec));
  const values = raw.options as Record<string, number | string | boolean>;
  const options = Object.fromEntries(
    (optionsFor(design) as CatalogOption[]).map((option) => [
      option.key,
      option.unit === '%' ? Number(values[option.key]) / 100 : values[option.key],
    ]),
  );
  const solver = new design.D({ measurements: raw.measurements, options, sa: raw.sa }).draft();
  const front = solver.parts[0][id + '.front'].shorthand();
  const back = solver.parts[0][id + '.back'].shorthand();
  const p = back.points;
  const opening =
    id === 'sven'
      ? 2 * (front.paths.frontCollar.length() + back.paths.backCollar.length())
      : front.store.get('lengthFrontNeckOpening') +
        2 * new back.Path().move(p.neck).curve(p.neckCp2, p.cbNeckCp1, p.cbNeck).length();
  const [ratio, width] = neckbandOptions.map((option) => {
    const value = spec.options?.[option.key] ?? option.value;
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < option.min! ||
      value > option.max!
    ) {
      throw new Error(
        option.label +
          ' must be between ' +
          option.min +
          ' and ' +
          option.max +
          ' ' +
          option.unit +
          '.',
      );
    }
    return value;
  });
  const note = `Cut ribbing with greatest stretch along the long edge. Stitching length is ${ratio}% of the ${Math.round(opening)} mm neck opening. Test recovery and head clearance before final stitching. Fold to a ${width} mm finished width.`;
  const result = draft({
    design: 'panel',
    sa: raw.sa,
    custom: [
      {
        shape: 'rectangle',
        name: 'Neckband',
        width: (opening * ratio) / 100,
        height: 2 * width,
        count: 1,
        note,
      },
    ],
  });
  return { ...result.pieces[0], cut: 'Cut 1 from ribbing' };
}

export function validateCatalogSpec(spec: ConfirmedDraftSpec) {
  if (getCatalogDesign(spec.constructionId)) validate(requestFor(spec));
}

const stepsFor = (id: string) =>
  id === 'tracksuit'
    ? [
        ...catalogSteps.hugo.map((s) => 'Hoodie: ' + s),
        ...catalogSteps.paco.map((s) => 'Joggers: ' + s),
      ]
    : catalogSteps[id];

function guideSteps(
  id: string,
  pieces: PatternPiece[],
  level: number,
  spec: ConfirmedDraftSpec,
): AssemblyStep[] {
  const operations = catalogGuideOperations(id, pieces, spec);
  if (operations)
    return operations.map(({ title, instruction, used }, i) => {
      const item = {
        stepNumber: i + 1,
        title,
        instruction,
        piecesUsed: used.map((p) => p.name),
        pieceKeysUsed: used.map((p) => p.pieceKey),
      };
      return { ...item, diagramSvg: buildPieceAccurateStepDiagramSvg(item, pieces, level) };
    });
  return stepsFor(id).map((text, index) => {
    const words = text.toLowerCase();
    const used = pieces
      .filter((p) =>
        p.name
          .toLowerCase()
          .split(/[^a-z]+/)
          .some((w) => w.length > 2 && words.includes(w)),
      )
      .slice(0, 3);
    const step = {
      stepNumber: index + 1,
      title: text.split(/[.;]/)[0],
      instruction: text,
      piecesUsed: used.map((p) => p.name),
      pieceKeysUsed: used.map((p) => p.pieceKey),
    };
    return {
      ...step,
      diagramSvg: used.length ? buildPieceAccurateStepDiagramSvg(step, pieces, level) : '',
    };
  });
}

export function draftCatalogPattern(spec: ConfirmedDraftSpec): UniversalPatternBundle | undefined {
  const design = getCatalogDesign(spec.constructionId);
  if (!design) return;
  const result = draft(requestFor(spec));
  const enginePieces: EnginePiece[] = [...result.pieces];
  prepareTrims(enginePieces, spec, neckbandPiece(spec));
  let rawPieces = enginePieces.flatMap((rawPiece, index) => {
    const piece =
      design.id === 'panel' && spec.customPieces?.[index]?.fold
        ? { ...rawPiece, cut: rawPiece.cut + ' on the fold' }
        : rawPiece;
    const item = studioPiece(piece, index, design.id);
    return item ? [item] : [];
  });
  if (design.id === 'hi')
    for (const p of rawPieces)
      // Offsetting two adjoining curves can create a loop in the native
      // allowance. Resolve its exterior before certifying any shark surface.
      if (hasCrossingBoundary(p.seamAllowanceVerticesMm!))
        normalizeCatalogCut(p);
  if (design.id === 'hugo') prepareHugo(rawPieces, spec);
  rawPieces = prepareSimonPieces(rawPieces, spec);
  if (design.id === 'jaeger') rawPieces = prepareJaegerPieces(rawPieces, spec);
  if (design.id === 'teagan' || design.id === 'sven') prepareTee(rawPieces, spec);
  if (design.id === 'octoplushy') prepareOctoplushy(rawPieces, spec);
  if (design.id === 'paco')
    for (const p of rawPieces)
      if (['Front', 'Back'].includes(p.name)) {
        if (spec.options?.elasticatedCuff ?? true) replaceCatalogCut(p, spec.seamAllowanceMm);
        else normalizeCatalogCut(p);
      }else if(p.name==='Front Pocket Bag'){
        // The archived pocket drawing separates the offset and the fold. Develop the
        // curved bag bowl to the true outside allowance, stopping it at the vertical fold.
        replaceCatalogCut(p,spec.seamAllowanceMm,p.foldEdgeStart!.x);
      }
  if (design.id === 'tamiko') for (const p of rawPieces) selectTamikoGrain(p, spec);
  const pieces = ensurePiece3DDefaults(rawPieces, spec);
  if (!pieces.length) throw new Error('These settings did not produce any cuttable pieces.');
  const level = spec.proficiencyLevel || 4;
  const instructions = pieces.map((p) => p.name + ' — ' + p.sewingNotes);
  const proof = [
    `${pieces.length} cuttable templates checked for finite geometry in millimetres. No independent seam-pair measurements were made.`,
    `Single measured size. ${spec.seamAllowanceMm} mm seam allowance; follow the individual fold and material markings.`,
    'Check the printed calibration square, fabric behaviour and sewn fit on a test piece.',
  ];
  const fabricWidthMm = Number(spec.options?.fabricWidthMm ?? 1400);
  const materials = planCuttingLayout(pieces, fabricWidthMm).map((row) => ({
    item: row.zone === 'Main' ? 'Main fabric' : row.zone + ' fabric',
    spec:
      row.zone === 'Main'
        ? spec.fabricType
        : design.id === 'jaeger' && row.zone === 'Interfacing'
          ? 'Tailoring hair canvas'
          : design.id === 'jaeger' && row.zone === 'Contrast'
            ? 'Undercollar melton or collar felt'
            : 'Follow the printed cutting labels.',
    quantity: `${(Math.ceil(row.lengthMm / 50) / 20).toFixed(2)} m × ${fabricWidthMm} mm wide`,
  }));
  const notions: Record<string, string> = {
    jaeger: 'Buttons, shoulder pads and sleeve heads',
    simon: 'Shirt buttons and fusible interfacing',
    paco: 'Waist elastic',
    tracksuit: 'Waist elastic and ribbing',
    sandy: 'Waistband interfacing and skirt closure',
    hi: 'Toy filling and embroidery thread',
    octoplushy: 'Toy filling and embroidery thread',
    hugo: 'Cuff and hem ribbing',
    sven: 'Cuff and hem ribbing',
    teagan: 'Neck ribbing',
  };
  const guide = guideSteps(design.id, pieces, level, spec);
  return {
    id: crypto.randomUUID(),
    title: spec.objectName,
    category: spec.category,
    subSilhouette: spec.subSilhouette,
    primaryColor: spec.primaryColor,
    sourceType: spec.sourceType,
    unitSystem: spec.unitSystem,
    proficiencyLevel: level,
    draftSpec: structuredClone(spec),
    baseSize: spec.baseSize || 'Made to measure',
    availableSizes: [spec.baseSize || 'Made to measure'],
    seamAllowanceMm: spec.seamAllowanceMm,
    driveReferencesUsed: [],
    searchCitations: design.source
      ? [{ title: `FreeSewing · ${design.name}`, uri: design.source }]
      : [],
    createdAt: new Date().toISOString(),
    pieces,
    validation: {
      passed: false,
      maxDeltaMm: 0,
      symbolCompletenessScore: Math.round(
        (100 *
          pieces.filter(
            (p) =>
              p.catalogDrawing &&
              (p.notches.length ||
                p.cutOnFold ||
                p.grainlineStart.x !== p.grainlineEnd.x ||
                p.grainlineStart.y !== p.grainlineEnd.y),
          ).length) /
          pieces.length,
      ),
      seamParityChecks: [],
      summaryNotes: [...proof, ...result.warnings],
    },
    techPack: {
      fabricSummary: [spec.fabricType, design.fabric]
        .filter((v, i, a) => v && a.indexOf(v) === i)
        .join('. '),
      estimatedYardage: materials.map((m) => m.item + ' ' + m.quantity).join(' · '),
      materials,
      notions: [
        { item: 'Thread', spec: 'Compatible with the fabric and needle', quantity: 'As needed' },
        ...(pieces.some((p) => p.name === 'Back opening binding')
          ? [
              {
                item: 'Back-neck button and thread loop',
                spec: 'A small flat button and strong thread for a loop',
                quantity: '1 set',
              },
            ]
          : []),
        ...(notions[design.id]
          ? [
              {
                item: notions[design.id],
                spec: 'Match to the finished project',
                quantity: 'According to the selected construction',
              },
            ]
          : []),
      ],
      cuttingInstructions: [
        ...instructions,
        'Mark every notch, grainline, fold and internal construction line before lifting the paper.',
      ],
      cuttingLayoutSvg: buildCuttingLayoutSvg(pieces, fabricWidthMm),
      assemblySteps: guide,
    },
  };
}
