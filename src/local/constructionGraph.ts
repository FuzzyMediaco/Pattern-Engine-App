import { applyKernelCut, declareKernel, lowerCadProgram } from './developable/cadKernel';
import { offsetCadCut } from './developable/cadOffset';
import { componentContour } from './developable/draft';
import { geometryMatches, geometryPath, polygonPath, sampleGeometry } from './developable/geometry';
import { materialGroup } from './materialLayout';
import { containsPlacement } from './surfaceContainment';
import type {
  AssemblyStep,
  ConstructionGraph,
  ConstructionMark,
  ConstructionRef,
  ConstructionSize,
  PatternPiece,
  Point2D,
  SeamParityCheck,
  UniversalPatternBundle,
} from '../types/pattern.ts';
import {
  buildClosedPathD,
  computePolygonAreaSigned,
  distance,
  planCuttingLayout,
} from './geometryTools.ts';
import { hasCrossingBoundary, offsetBoundaries } from './offsetBoundaries.ts';
import { GraphBuilder, locateRef, measureRef, rangeEnd } from './graphBuilder.ts';
export * from './graphBuilder.ts';

export type QualityCategory =
  | 'topology'
  | 'geometry'
  | 'seams'
  | 'markings'
  | 'dimensions'
  | 'openings'
  | 'grading'
  | 'layout'
  | 'instructions';
export interface ConstructionCheck {
  size: string;
  category: QualityCategory;
  name: string;
  passed: boolean;
  actual?: number;
  expected?: number;
  unit?: string;
}
export interface ConstructionResult {
  passed: boolean;
  blockers: string[];
  notes: string[];
  seamParityChecks: SeamParityCheck[];
  checks: ConstructionCheck[];
}
const round = (n: number) => Math.round(n * 100) / 100;
const finite = (p: Point2D) => Number.isFinite(p.x) && Number.isFinite(p.y);
const normalized = (points: Point2D[], dx: number, dy: number) =>
  points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
const physicalCopies = (p: PatternPiece) => p.cutQty * (p.cutOnFold ? 2 : 1);
const keyOf = (r: Pick<ConstructionRef, 'piece' | 'copy'>) => r.piece + '@' + r.copy;
const directionKey = (kind: string) => (kind === 'nap' ? 'Pile runs this way' : 'Greatest stretch');
const nap = /minky|velour|velvet|corduroy|fleece|flannel|pile|suede|fur/i;
const stretch = /stretch|jersey|knit|ribbing|spandex|elastane|sweatshirt/i;
const bounds = (pts: Point2D[]) => {
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
};
function sizePiece(piece: PatternPiece, label: string, base: string): PatternPiece {
  if (label === base) return piece;
  const grade = piece.gradedContours.find((g) => g.sizeLabel === label);
  if (!grade) throw Error('Missing graded outline for ' + piece.name + ' in ' + label);
  const { l, r, t, b } = bounds(grade.points);
  const shift = (p: Point2D | undefined) => p && { x: p.x - l, y: p.y - t };
  return {
    ...piece,
    geometry: grade.geometry,
    darts: grade.darts?.map(dart=>({tip:shift(dart.tip)!,leg1:shift(dart.leg1)!,leg2:shift(dart.leg2)!})) ?? piece.darts,
    verticesMm: normalized(grade.points, -l, -t),
    widthMm: r - l,
    heightMm: b - t,
    grainlineStart: shift(grade.grainlineStart) || piece.grainlineStart,
    grainlineEnd: shift(grade.grainlineEnd) || piece.grainlineEnd,
    foldEdgeStart: shift(grade.foldEdgeStart),
    foldEdgeEnd: shift(grade.foldEdgeEnd),
    seamAllowanceVerticesMm: normalized(grade.cutPoints || [], -l, -t),
    pathD: grade.pathD,
    seamAllowancePathD: grade.cutPathD || '',
    constructionMarks: grade.constructionMarks?.map((m) => ({
      ...m,
      points: normalized(m.points, -l, -t),
    })),
  };
}
export function gradePieces(bundle: UniversalPatternBundle, label: string) {
  return bundle.pieces.map((p) => sizePiece(p, label, bundle.baseSize));
}
export function drawingMarks(graph: ConstructionSize, pieces: PatternPiece[]) {
  const byKey = new Map(pieces.map((p) => [p.pieceKey, p])),
    result = new Map(pieces.map((p) => [p.pieceKey, [] as ConstructionMark[]]));
  function mark(ref: ConstructionRef, kind: ConstructionMark['kind'], label: string, t: number) {
    const p = byKey.get(ref.piece);
    if (!p) return;
    const q = locateRef(ref, p, t).point;
    const prior = locateRef(ref, p, Math.max(0, t - 0.001)).point,
      next = locateRef(ref, p, Math.min(1, t + 0.001)).point;
    const length = distance(prior, next) || 1;
    const dir = { x: -(next.y - prior.y) / length, y: (next.x - prior.x) / length };
    result
      .get(ref.piece)!
      .push({
        kind,
        label,
        copy: ref.copy,
        points: [q, { x: q.x + 3.5 * dir.x, y: q.y + 3.5 * dir.y }],
      });
  }
  for (const guide of graph.guideMarks ?? []) {
    result.get(guide.ref.piece)?.push({ kind: guide.kind, label: guide.label, copy: guide.ref.copy, points: guide.ref.points });
  }
  for (const measurement of graph.measures) {
    if (!measurement.markLabel) continue;
    for (const {ref} of measurement.terms) {
      if (ref.kind==='line') result.get(ref.piece)?.push({
        kind:'placement',label:measurement.markLabel,copy:ref.copy,points:ref.points,
      });
    }
  }
  graph.joins.forEach((join) => {
    if (
      Math.max(
        measureRef(join.a, byKey.get(join.a.piece)!),
        measureRef(join.b, byKey.get(join.b.piece)!),
      ) > 100 || join.mechanics
    ) {
      if (join.correspondence?.length) {
        join.correspondence.forEach((station, i) => {
          mark(join.a, 'notch', join.id + ' ' + (i + 1), station.a);
          mark(join.b, 'notch', join.id + ' ' + (i + 1), station.b);
        });
      } else {
        mark(join.a, 'notch', join.id, 0.5);
        mark(join.b, 'notch', join.id, 0.5);
      }
    }
    for (const ref of [join.a, join.b]) {
      if (ref.kind === 'line')
        result
          .get(ref.piece)!
          .push({ kind: 'placement', label: join.id, copy: ref.copy, points: ref.points });
    }
    if (join.registerEnds) {
      mark(join.a,'placement',join.id+' A',0);
      mark(join.a,'placement',join.id+' B',1);
      mark(join.b,'placement',join.id+' A',join.orientation==='same'?0:1);
      mark(join.b,'placement',join.id+' B',join.orientation==='same'?1:0);
    } else if (join.insertion && join.b.kind === 'rim') {
      mark(join.b, 'placement', join.id + ' start', 0);
      mark(join.b, 'placement', join.id + ' end', 1);
    }
  });
  for (const opening of graph.openings)
    for (const ref of opening.refs) {
      mark(ref, 'opening', opening.label + ' start', 0);
      mark(ref, 'opening', opening.label + ' end', 1);
    }
  for (const p of pieces) {
    const material = p.materialSpec ?? (p.fabricZone === 'Interfacing' ? '' : graph.brief.fabric);
    const a = p.grainlineStart,
      b = p.grainlineEnd;
    const length = distance(a, b);
    if (!(length > 0)) continue;
    // Locate directions at the grain anchor, which can be off-centre on shaped garment pieces.
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    const span = Math.max(1, Math.min(p.widthMm * 0.15, p.heightMm * 0.15, 24));
    for (const kind of ['nap', 'stretch'] as const)
      if ((kind === 'nap' ? p.directionalNap ?? nap.test(material) : stretch.test(material))) {
        const along = kind === 'nap' ? { x: dx, y: dy } : { x: dy, y: -dx };
        result.get(p.pieceKey)!.push({
          kind,
          label: directionKey(kind),
          points: [
            { x: center.x - along.x * span, y: center.y - along.y * span },
            { x: center.x + along.x * span, y: center.y + along.y * span },
          ],
        });
      }
  }
  return result;
}
export function cutForSurface(p: PatternPiece, graph: ConstructionSize) {
  const n = p.verticesMm.length,
    allowances = Array<number>(n).fill(graph.brief.seamAllowanceMm),
    mirrored = new Set<number>();
  const custom = new Map<number, number>();
  for (const allowance of graph.allowances ?? []) {
    const r = allowance.ref;
    if (r.piece !== p.pieceKey || r.kind !== 'rim') continue;
    const end = rangeEnd(r.start, r.end, n);
    if (!Number.isInteger(r.start) || !Number.isInteger(end))
      throw Error('Split the contour at the named allowance transition on ' + p.name + '.');
    for (let i = r.start; i < end; i++) {
      const segment = i % n;
      const prior = custom.get(segment);
      if (prior !== undefined && prior !== allowance.mm) throw Error('Conflicting allowances on ' + p.name + '.');
      custom.set(segment, allowance.mm);
      allowances[segment] = allowance.mm;
    }
  }
  for (const finish of graph.finishes) {
    const r = finish.ref;
    if (r.piece !== p.pieceKey || r.kind !== 'rim') continue;
    const end = rangeEnd(r.start, r.end, n),
      allowance = finish.allowanceMm ?? (finish.kind === 'fold' ? 0 : graph.brief.componentDesign?.kernel ? undefined : graph.brief.seamAllowanceMm);
    if (allowance === undefined) continue;
    for (let i = Math.floor(r.start); i < end; i++) {
      if (allowance !== allowances[i % n] && (r.start > i + 1e-6 || end < i + 1 - 1e-6))
        throw Error('Split the contour where its allowance changes on ' + p.name + '.');
      allowances[i % n] = allowance;
      if (
        finish.kind === 'hem' &&
        Number.isInteger(r.start) &&
        Number.isInteger(end) &&
        Math.abs(end - r.start - 1) < 1e-6
      )
        mirrored.add(i % n);
    }
  }
  const offset = graph.brief.componentDesign?.kernel ? offsetCadCut : offsetBoundaries;
  return offset(p.verticesMm, allowances, mirrored);
}
export function applyGraphDrawings(bundle: UniversalPatternBundle, graph: ConstructionSize) {
  const pieces = gradePieces(bundle, graph.size);
  let marks: Map<string, ConstructionMark[]>;
  try {
    marks = drawingMarks(graph, pieces);
  } catch (error) {
    graph.blockers.push('Construction marks: ' + String(error));
    marks = new Map();
  }
  for (const p of pieces) {
    const target = bundle.pieces.find((q) => q.pieceKey === p.pieceKey)!;
    const grade = target.gradedContours.find((c) => c.sizeLabel === graph.size);
    let cut: Point2D[] | undefined;
    if (!p.catalogDrawing)
      try {
        cut = cutForSurface(p, graph);
      } catch (error) {
        graph.blockers.push(p.name + ': ' + (error as Error).message);
      }
    const drawing = marks.get(p.pieceKey) || [];
    if (graph.size === bundle.baseSize) {
      target.constructionMarks = drawing;
      if (cut) {
        target.seamAllowanceVerticesMm = cut;
        target.seamAllowancePathD = p.geometry ? polygonPath(cut) : buildClosedPathD(cut);
      }
    }
    if (grade) {
      const b = bounds(grade.points);
      grade.constructionMarks = drawing.map((m) => ({ ...m, points: normalized(m.points, b.l, b.t) }));
      if (cut) {
        grade.cutPoints = normalized(cut, b.l, b.t);
        grade.cutPathD = grade.geometry ? polygonPath(grade.cutPoints) : buildClosedPathD(grade.cutPoints);
      }
    }
  }
}

export function checkConstruction(bundle: UniversalPatternBundle): ConstructionResult {
  const graph = bundle.constructionGraph;
  const checks: ConstructionCheck[] = [],
    seamParityChecks: SeamParityCheck[] = [],
    notes: string[] = [],
    blockers: string[] = [];
  if (graph?.version !== 1 || !Array.isArray(graph.sizes) || !graph.sizes.length)
    return {
      passed: false,
      notes,
      blockers: [
        'The construction has no verified surface and seam graph. Re-draft or resolve its boundaries before printing.',
      ],
      seamParityChecks,
      checks,
    };
  let size = bundle.baseSize;
  const check = (
    category: QualityCategory,
    name: string,
    passed: boolean,
    actual?: number,
    expected?: number,
    unit?: string,
  ) => {
    checks.push({ size, category, name, passed, actual, expected, unit });
    if (!passed)
      blockers.push(
        `${size} · ${name}${Number.isFinite(actual) && Number.isFinite(expected) ? ` (${round(actual!)} vs ${round(expected!)} ${unit || ''})` : ''}`,
      );
  };
  try {
    check(
      'grading',
      'One verified graph per requested size',
      bundle.availableSizes.length === graph.sizes.length &&
        new Set(bundle.availableSizes).size === bundle.availableSizes.length &&
        bundle.availableSizes.every((s) => graph.sizes.some((g) => g.size === s)) &&
        bundle.availableSizes.includes(bundle.baseSize),
    );
    const saved = bundle.draftSpec;
    if (saved?.gradingStyle === 'multi-size')
      check('grading', 'A nested-size request needs independently drafted sizes. Choose single size to print one measured pattern.', graph.sizes.length > 1);
    const baseBrief = graph.sizes.find((g) => g.size === bundle.baseSize)?.brief;
    const entries = (r: Record<string, unknown> | undefined) =>
      Object.entries(r || {})
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b));
    const sameRecord = (
      a: Record<string, unknown> | undefined,
      b: Record<string, unknown> | undefined,
    ) => JSON.stringify(entries(a)) === JSON.stringify(entries(b));
    check(
      'dimensions',
      'Editable brief matches the verified measurements, features and material',
      !!saved &&
        !!baseBrief &&
        saved.constructionId === baseBrief.constructionId &&
        JSON.stringify(saved.componentDesign ?? null) === JSON.stringify(baseBrief.componentDesign ?? null) &&
        sameRecord(saved.scaleMm, baseBrief.dimensions) &&
        sameRecord(saved.measurements, baseBrief.measurements) &&
        sameRecord(saved.options, baseBrief.options) &&
        JSON.stringify(saved.features || []) === JSON.stringify(baseBrief.features) &&
        JSON.stringify(saved.closures || []) === JSON.stringify(baseBrief.closures) &&
        saved.fabricType === baseBrief.fabric &&
        saved.seamAllowanceMm === baseBrief.seamAllowanceMm &&
        Number(saved.options?.fabricWidthMm ?? 1400) === baseBrief.fabricWidthMm,
    );
    for (const p of bundle.pieces) {
      if (saved?.componentDesign)
        check('geometry', 'One authoritative stitch outline: ' + p.name,
          !!p.geometry && !p.catalogDrawing && p.gradedContours.every(grade => !!grade.geometry));
      if (!p.catalogDrawing) {
        const grades = p.gradedContours;
        check(
          'grading',
          'Exactly one set of contours for every size: ' + p.name,
          grades.length === bundle.availableSizes.length &&
            bundle.availableSizes.every(
              (size) => grades.filter((g) => g.sizeLabel === size).length === 1,
            ),
        );
        for (const grade of grades) {
          check(
            'geometry',
            'Printable contour matches the measured vertices: ' + p.name + ' ' + grade.sizeLabel,
            (grade.geometry ? geometryMatches(grade.geometry, grade.points, grade.pathD) : grade.pathD === buildClosedPathD(grade.points)) &&
              !!grade.cutPoints &&
              grade.cutPathD === (grade.geometry ? polygonPath(grade.cutPoints) : buildClosedPathD(grade.cutPoints)),
          );
        }
        check(
          'geometry',
          'Base printable outlines match construction: ' + p.name,
          (p.geometry ? geometryMatches(p.geometry, p.verticesMm, p.pathD) : p.pathD === buildClosedPathD(p.verticesMm)) &&
            !!p.seamAllowanceVerticesMm &&
            p.seamAllowancePathD === (p.geometry ? polygonPath(p.seamAllowanceVerticesMm) : buildClosedPathD(p.seamAllowanceVerticesMm)),
        );
      }
    }
    const stepByTitle = new Map(bundle.techPack.assemblySteps.map((step) => [step.title, step]));
    const piecesKeys = new Set(bundle.pieces.map((p) => p.pieceKey));
    check(
      'instructions',
      'Ordered instructions use actual pieces',
      bundle.techPack.assemblySteps.length > 0 &&
        stepByTitle.size === bundle.techPack.assemblySteps.length &&
        bundle.techPack.assemblySteps.every(
          (s, i) =>
            s.stepNumber === i + 1 &&
            s.instruction.trim().length > 0 &&
            (s.pieceKeysUsed || []).every((k) => piecesKeys.has(k)),
        ) &&
        [...piecesKeys].every((k) =>
          bundle.techPack.assemblySteps.some((s) => s.pieceKeysUsed?.includes(k)),
        ),
    );
    for (const sg of graph.sizes) {
      size = sg.size;
      if (saved?.componentDesign && size !== bundle.baseSize)
        check('grading', 'Editable component measurements match size ' + size,
          JSON.stringify(saved.componentSizes?.find(item => item.label === size)?.design ?? null) ===
            JSON.stringify(sg.brief.componentDesign ?? null));
      const local = gradePieces(bundle, size),
        byKey = new Map(local.map((p) => [p.pieceKey, p]));
      for (const reason of sg.blockers) check('topology', reason, false);
      check('geometry', 'Distinct nonempty surfaces', local.length > 0 && byKey.size === local.length);
      const design = sg.brief.componentDesign;
      if (design?.kernel && saved) {
        const kernel = lowerCadProgram(design.kernel);
        const rebuilt = new GraphBuilder(local, bundle.techPack.assemblySteps, { ...saved, componentDesign:kernel.design }, size);
        declareKernel(kernel, rebuilt);
        const tables = ['allowances','guideMarks','finishedItems','joins','finishes','measures','openings'] as const;
        const canonical = (value: unknown) => JSON.stringify(value, (_key, item: unknown) =>
          item && typeof item==='object' && !Array.isArray(item)
            ? Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))) : item);
        for (const table of tables)
          check('topology', 'Registered ' + table + ' match the saved CAD program', canonical(sg[table]) === canonical(rebuilt.data[table]));
        for (const reason of rebuilt.data.blockers) check('topology', reason, false);
        for (const piece of local) {
          const expected = { ...piece, gradedContours: [], stockWidthMm:undefined };
          applyKernelCut(kernel, expected);
          check('geometry','Material and fold register: ' + piece.name,
            piece.materialSpec===expected.materialSpec && piece.materialGroup===expected.materialGroup &&
            piece.stockWidthMm===expected.stockWidthMm && piece.directionalNap===expected.directionalNap && piece.materialColor===expected.materialColor &&
            (!kernel.state.piece(piece.pieceKey).definition.foldEdge ? !piece.cutOnFold :
              piece.cutOnFold && !!piece.foldEdgeStart && !!piece.foldEdgeEnd && distance(piece.foldEdgeStart,expected.foldEdgeStart!)<.05 &&
              distance(piece.foldEdgeEnd,expected.foldEdgeEnd!)<.05));
        }
      }
      if (design) {
        check('topology', 'All components have a matching template', design.panels.length === local.length);
        for (const panel of design.panels) {
          const stored = byKey.get(panel.id);
          const contour = componentContour(panel, design.panels, design.lofts);
          check('geometry', panel.label + ' matches its component specification',
            !!stored?.geometry && stored.cutQty === panel.quantity && stored.fabricZone === panel.material &&
            stored.mirror === !!panel.mirror && geometryPath(contour.geometry) === stored.pathD);
        }
      }
      const coverage = new Map<string, [number, number][]>();
      const inserted = new Map<string, [number, number][]>();
      const record = (ref: ConstructionRef, map = coverage, lane = '') => {
        if (ref.kind !== 'rim') return;
        const n = byKey.get(ref.piece)!.verticesMm.length,
          end = rangeEnd(ref.start, ref.end, n);
        const key = keyOf(ref) + lane;
        const list = map.get(key) || [];
        list.push([ref.start, Math.min(end, n)]);
        if (end > n + 1e-8) list.push([0, end - n]);
        map.set(key, list);
      };
      const validRef = (r: ConstructionRef) => {
        const p = byKey.get(r.piece);
        if (!p || !Number.isInteger(r.copy) || r.copy < 0 || r.copy >= physicalCopies(p)) return false;
        return r.kind === 'rim'
          ? measureRef(r, p) > 0
          : containsPlacement(p.verticesMm, r.points) && measureRef(r, p) > 0;
      };
      const measure = (r: ConstructionRef) => measureRef(r, byKey.get(r.piece)!);
      const neighbors = new Map<string, Set<string>>();
      function connect(a: string, b: string) {
        if (!neighbors.has(a)) neighbors.set(a, new Set());
        if (!neighbors.has(b)) neighbors.set(b, new Set());
        neighbors.get(a)!.add(b);
        neighbors.get(b)!.add(a);
      }
      for (const p of local)
        for (let copy = 0; copy < physicalCopies(p); copy++) {
          const key = p.pieceKey + '@' + copy;
          connect(key, key);
          if (p.cutOnFold && copy % 2) connect(key, p.pieceKey + '@' + (copy - 1));
        }
      const idSet = new Set<string>();
      for (const join of sg.joins) {
        const { a, b, id } = join;
        const usable =
          validRef(a) &&
          validRef(b) &&
          !idSet.has(id) &&
          id.length > 0 &&
          ['same', 'opposite'].includes(join.orientation) &&
          join.easeRatio > 0 &&
          Number.isFinite(join.easeRatio);
        idSet.add(id);
        check('topology', 'Join endpoints and orientation: ' + id, usable);
        if (!usable) continue;
        connect(keyOf(a), keyOf(b));
        const l = measure(a),
          r = measure(b),
          delta = Math.abs(l - r * join.easeRatio);
        const tolerance = join.toleranceMm ?? 1.5;
        const stations = join.correspondence ?? [];
        let prevA = 0, prevB = 0;
        const hasCorrespondence = stations.every(({ a, b }) => {
          const orientedB = join.orientation === 'opposite' ? 1 - b : b;
          const valid = a > prevA && a < 1 && orientedB > prevB && orientedB < 1 &&
            Math.abs(l * (a - prevA) - r * join.easeRatio * (orientedB - prevB)) <= tolerance + 1e-7;
          prevA = a;
          prevB = orientedB;
          return valid;
        }) && Math.abs(l * (1 - prevA) - r * join.easeRatio * (1 - prevB)) <= tolerance + 1e-7;
        const easeKnown = (join.easeRatio === 1 || Boolean(join.insertion?.trim())) &&
          (!join.mechanics || (join.mechanics === 'match') === (join.easeRatio === 1));
        const passes = tolerance > 0 && tolerance <= 1.5 && delta <= tolerance + 1e-7 && easeKnown && hasCorrespondence;
        check('seams', id, passes, delta, tolerance, 'mm maximum discrepancy');
        if (size === bundle.baseSize)
          seamParityChecks.push({
            pieceA: byKey.get(a.piece)!.name,
            edgeA: id,
            lengthAMm: round(l),
            pieceB: byKey.get(b.piece)!.name,
            edgeB: id,
            lengthBMm: round(r),
            deltaMm: round(delta),
            status: passes ? 'pass' : 'warn',
          });
        if (join.overlay !== 'both') record(a);
        if (!join.overlay) record(b);
        if (join.lane) record(b, inserted, join.lane);
        const matches = bundle.techPack.assemblySteps.filter((s) => s.joinIds?.includes(id));
        check(
          'instructions',
          'Construction step for ' + id,
          matches.length === 1 &&
            matches[0]?.title === join.step &&
            matches[0]?.pieceKeysUsed?.includes(a.piece) === true &&
            matches[0]?.pieceKeysUsed?.includes(b.piece) === true,
        );
      }
      for (const f of sg.finishes) {
        const ok =
          validRef(f.ref) &&
          f.ref.kind === 'rim' &&
          ['fold', 'hem', 'finish', 'opening'].includes(f.kind) &&
          stepByTitle.has(f.step);
        check('topology', f.label + ' · ' + f.ref.piece, ok);
        if (ok) record(f.ref);
      }
      const components = new Map<string, number>();
      let count = 0;
      for (const key of neighbors.keys())
        if (!components.has(key)) {
          count++;
          const pending = [key];
          while (pending.length) {
            const v = pending.pop()!;
            if (components.has(v)) continue;
            components.set(v, count);
            pending.push(...neighbors.get(v)!);
          }
        }
      const main = local[0];
      const representatives = [
        ...(main ? [main.pieceKey + '@0'] : []),
        ...(sg.separateItems || []).map((r) => r.piece + '@' + r.copy),
      ];
      const finished = new Set(representatives.map((k) => components.get(k)));
      const groups = sg.finishedItems;
      if (groups) {
        const owners = new Set<string>();
        const roots = new Set<number>();
        const matching = groups.every(group => {
          const members = group.map(keyOf);
          const component = components.get(members[0] ?? '');
          if (component === undefined || roots.has(component)) return false;
          roots.add(component);
          return members.every(key => {
            if (owners.has(key) || components.get(key) !== component) return false;
            owners.add(key);
            return true;
          });
        });
        check('topology', 'Physical cut instances match each finished configuration', matching && owners.size === components.size && roots.size === count,
          count, groups.length, 'assemblies');
      } else check(
        'topology',
        'Physical cut instances form the declared finished item(s)',
        !finished.has(undefined) && finished.size === representatives.length && count === finished.size,
        count, representatives.length, 'assemblies',
      );
      for (const {kind,label,ref} of sg.guideMarks ?? []) {
        const p=byKey.get(ref.piece);
        const valid=kind==='hem-fold' ? !!p && Number.isInteger(ref.copy) && ref.copy>=0 && ref.copy<physicalCopies(p) &&
          containsPlacement(p.seamAllowanceVerticesMm??[],ref.points,.1) && measureRef(ref,p)>0 : validRef(ref);
        check('markings',label,valid);
      }
      for (const [key, segments] of inserted) {
        segments.sort((a, b) => a[0] - b[0]);
        check(
          'topology',
          'Separated attachment intervals: ' + key,
          segments.every((s, i) => i === 0 || s[0] >= segments[i - 1][1] - 0.00001),
        );
      }
      let allMarks: Map<string, ConstructionMark[]> | undefined;
      try {
        allMarks = drawingMarks(sg, local);
      } catch (error) {
        check('markings', String(error), false);
      }
      for (const p of local) {
        const n = p.verticesMm.length,
          cut = p.seamAllowanceVerticesMm || [];
        const valid = (points: Point2D[]) =>
          points.length >= 3 &&
          points.every(finite) &&
          Math.abs(computePolygonAreaSigned(points)) > 0.01 &&
          !hasCrossingBoundary(points);
        check(
          'geometry',
          'Closed, finite stitch and cut outlines: ' + p.name,
          valid(p.verticesMm) &&
            valid(cut) &&
            /z\s*$/i.test(p.pathD.trim()) &&
            /z\s*$/i.test(p.seamAllowancePathD.trim()),
        );
        if (!p.catalogDrawing) {
          try {
            const expected = cutForSurface(p, sg);
            check(
              'geometry',
              'Cut allowance and hem development: ' + p.name,
              expected.length === cut.length && expected.every((v, i) => distance(v, cut[i]) < 0.06),
            );
          } catch (error) {
            check('geometry', p.name + ' · ' + (error as Error).message, false);
          }
        }
        check(
          'geometry',
          'Positive cut count, grainline and folds: ' + p.name,
          Number.isInteger(p.cutQty) &&
            p.cutQty > 0 &&
            p.cutQty <= 128 &&
            (!p.mirror || p.cutQty % 2 === 0) &&
            finite(p.grainlineStart) &&
            finite(p.grainlineEnd) &&
            distance(p.grainlineStart, p.grainlineEnd) > 0.5 &&
            (!p.cutOnFold ||
              !!(p.foldEdgeStart && p.foldEdgeEnd && distance(p.foldEdgeStart, p.foldEdgeEnd) > 0.5)),
        );
        check(
          'geometry',
          'Equal dart legs: ' + p.name,
          (p.darts || []).every(
            (d) => Math.abs(distance(d.leg1, d.tip) - distance(d.leg2, d.tip)) <= 1.5,
          ),
        );
        for (let c = 0; c < physicalCopies(p); c++) {
          const intervals = (coverage.get(p.pieceKey + '@' + c) || []).sort((a, b) => a[0] - b[0]);
          let end = 0;
          let conflict: { start:number; stop:number; overlap:boolean } | undefined;
          for (const [start, stop] of intervals) {
            if (Math.abs(start - end) >= .00005) {
              conflict = { start:Math.min(start,end), stop:Math.max(start,end), overlap:start<end };
              break;
            }
            end=stop;
          }
          if (!conflict && Math.abs(end-n) >= .00005) conflict = { start:end, stop:n, overlap:false };
          let title = `All boundaries assigned once: ${p.name} #${c + 1}`;
          if (conflict && design?.kernel && p.geometry) {
            const {start,stop,overlap}=conflict;
            const names=[...sampleGeometry(p.geometry).ranges].filter(([,range])=>range.end>start && range.start<stop)
              .slice(0,5).map(([id])=>id);
            const walked=measureRef({kind:'rim',piece:p.pieceKey,copy:c,start,end:stop},p);
            title=p.name+' copy '+(c+1)+' '+(overlap?'assigns the same rail twice':'has an unassigned rail')+
              ' on '+names.join(', ')+' for '+round(walked)+' mm.';
          }
          check('topology',title,!conflict);
        }
        if (allMarks) {
          const wanted = allMarks.get(p.pieceKey) || [],
            marks = p.constructionMarks || [];
          check(
            'markings',
            'Registered notches, material directions and openings: ' + p.name,
            wanted.every((m) =>
              marks.some(
                (a) =>
                  a.kind === m.kind &&
                  a.label === m.label &&
                  a.copy === m.copy &&
                  a.points.length === m.points.length &&
                  a.points.every((v, i) => distance(v, m.points[i]) < 0.1),
              ),
            ),
          );
        }
      }
      check('dimensions', 'Finished measurements declared', sg.measures.length > 0);
      for (const d of sg.measures) {
        const span=d.span ?? d.cutSpan;
        const p = span && byKey.get(span.piece),
          points = d.cutSpan ? p?.seamAllowanceVerticesMm : p?.verticesMm,
          box = points?.length ? bounds(points) : undefined;
        const actual =
          span && box
            ? span.axis === 'width'
              ? box.r - box.l
              : box.b - box.t
            : d.terms.reduce((s, t) => s + measure(t.ref) * (t.factor ?? 1), 0) - (d.takeUpMm ?? 0);
        check(
          'dimensions',
          d.label,
          (!d.markLabel || (d.terms.length>0 && d.terms.every(({ref})=>ref.kind==='line' && validRef(ref)))) &&
            Number.isFinite(d.targetMm) &&
            Number.isFinite(actual) &&
            (d.comparison === 'minimum'
              ? actual >= d.targetMm - 0.01
              : Math.abs(actual - d.targetMm) <= (d.toleranceMm ?? 1)),
          actual,
          d.targetMm,
          'mm',
        );
      }
      if (
        !design?.kernel && /plush|octopus|stuffed|cushion|bolster|snake|ball|bear|penguin|shark/i.test(
          (bundle.draftSpec?.constructionId || '') + ' ' + bundle.category,
        )
      )
        check(
          'openings',
          'Turning or removable insertion opening declared',
          sg.openings.some((o) => o.minimumMm >= 50),
        );
      for (const o of sg.openings) {
        const actual = o.refs.reduce((sum, r) => sum + measure(r), 0);
        check(
          'openings',
          o.label,
          o.refs.every(validRef) && stepByTitle.has(o.step) && actual >= o.minimumMm - 0.01,
          actual,
          o.minimumMm,
          'mm minimum',
        );
      }
      const rows = planCuttingLayout(local, sg.brief.fabricWidthMm);
      for (const row of rows) {
        const enough = row.placements.every(
          ({ bounds: b }) =>
            b.left >= -0.01 &&
            b.right <= row.widthMm + 0.01 &&
            b.top >= -0.01 &&
            b.bottom <= row.lengthMm + 0.01,
        );
        check('layout', 'Material fits usable width: ' + row.zone, enough);
        const placements = row.placements;
        const separate = placements.every(({ bounds: b }, i) =>
          placements
            .slice(i + 1)
            .every(
              ({ bounds: c }) =>
                b.right <= c.left + 0.01 ||
                c.right <= b.left + 0.01 ||
                b.bottom <= c.top + 0.01 ||
                c.bottom <= b.top + 0.01,
            ),
        );
        const counts = local
          .filter((p) => materialGroup(p) === row.zone)
          .every(
            (p) =>
              placements.filter((c) => c.piece.pieceKey === p.pieceKey && (!p.cutOnFold || c.unfolded))
                .length === p.cutQty,
          );
        check(
          'layout',
          'Cut quantities, folds and non-overlapping placements: ' + row.zone,
          counts && separate,
        );
        if (size === bundle.baseSize) {
          const item = bundle.techPack.materials.find(
            (m) => m.item === (row.zone === 'Main' ? 'Main fabric' : row.zone + ' fabric'),
          );
          const length = /^(\d+(?:\.\d+)?) m × (\d+(?:\.\d+)?) mm wide$/.exec(item?.quantity || '');
          const expected = Math.ceil(row.lengthMm / 50) * 50;
          check(
            'layout',
            'Purchase length covers the base-size layout: ' + row.zone,
            !!length &&
              Math.abs(Number(length[1]) * 1000 - expected) < 0.01 &&
              Number(length[2]) === row.widthMm,
            Number(length?.[1] || 0) * 1000,
            expected,
            'mm',
          );
        }
      }
    }
  } catch (error) {
    check('geometry', 'Unable to measure construction: ' + (error as Error).message, false);
  }
  const unique = [...new Set(blockers)];
  if (!unique.length)
    notes.push(
      'All declared cut instances and sizes passed the numeric construction checks. Test fabric fit and drape with a sewn sample.',
    );
  return { passed: !unique.length, blockers: unique, notes, seamParityChecks, checks };
}
