import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  PatternPiece,
  Point2D,
  SeamParityCheck,
  UniversalPatternBundle,
} from '../types/pattern';
import { buildPieceAccurateStepDiagramSvg } from '../server/geometryTools.ts';

type Panel = NonNullable<ConfirmedDraftSpec['customPieces']>[number];
type Join = NonNullable<ConfirmedDraftSpec['panelJoins']>[number];
type Edge = { name: string; start: number; end: number; mm: number; onFold: boolean };

const distance = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);
const mm = (v: number) => Math.round(v * 10) / 10;

function contour(panel: Panel): Point2D[] {
  if (panel.shape === 'ellipse') {
    return Array.from({ length: 96 }, (_, i) => {
      const angle = (2 * Math.PI * i) / 96;
      return {
        x: (panel.width * (1 + Math.cos(angle))) / 2,
        y: (panel.height * (1 + Math.sin(angle))) / 2,
      };
    });
  }
  if (panel.shape === 'polygon') {
    const points = panel.points || [];
    if (points.length < 3) return [];
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const left = Math.min(...xs),
      top = Math.min(...ys);
    const width = Math.max(...xs) - left,
      height = Math.max(...ys) - top;
    if (!width || !height) return [];
    return points.map(([x, y]) => ({
      x: ((x - left) * panel.width) / width,
      y: ((y - top) * panel.height) / height,
    }));
  }
  return [
    { x: 0, y: 0 },
    { x: panel.width, y: 0 },
    { x: panel.width, y: panel.height },
    { x: 0, y: panel.height },
  ];
}

export function panelEdges(panel: Panel): Edge[] {
  const points = contour(panel);
  const span = panel.shape === 'ellipse' ? 24 : 1;
  const names =
    panel.shape === 'ellipse'
      ? ['Right to bottom', 'Bottom to left', 'Left to top', 'Top to right']
      : panel.shape === 'rectangle'
        ? ['Top', 'Right', 'Bottom', 'Left']
        : [];
  const edges: Edge[] = [];
  for (let i = 0; i < points.length; i += span) {
    let length = 0;
    for (let j = i; j < i + span; j++)
      length += distance(points[j], points[(j + 1) % points.length]);
    const end = (i + span) % points.length;
    edges.push({
      name: names[edges.length] || 'Edge ' + (edges.length + 1),
      start: i,
      end,
      mm: length,
      onFold: !!panel.fold && span === 1 && points[i].x === 0 && points[end].x === 0,
    });
  }
  return edges;
}

export function panelJoinsAfterRemoval(joins: Join[] = [], index: number) {
  return joins
    .filter((j) => j.a !== index && j.b !== index)
    .map((j) => ({ ...j, a: j.a > index ? j.a - 1 : j.a, b: j.b > index ? j.b - 1 : j.b }));
}

export function joinError(panels: Panel[], joins: Join[], join: Join): string | undefined {
  const { a, edgeA, b, edgeB } = join;
  if (!panels[a] || !panels[b] || a === b) return 'Select two different panels.';
  const left = panelEdges(panels[a])[edgeA],
    right = panelEdges(panels[b])[edgeB];
  if (!left || !right) return 'Choose a stitch edge on both panels.';
  if (left.onFold || right.onFold) return 'A folded edge cannot also be a sewn join.';
  if (panels[a].count !== panels[b].count)
    return 'Use equal cut quantities for a repeatable pair of panels.';
  if (!Number.isFinite(left.mm + right.mm) || Math.min(left.mm, right.mm) <= 0)
    return 'Enter positive panel dimensions first.';
  const used = new Set(joins.flatMap((j) => [j.a + '/' + j.edgeA, j.b + '/' + j.edgeB]));
  if (used.has(a + '/' + edgeA) || used.has(b + '/' + edgeB))
    return 'This stitch edge already belongs to another join.';
  if (Math.abs(left.mm - right.mm) > 1)
    return (
      'Stitch lengths differ by ' +
      mm(Math.abs(left.mm - right.mm)) +
      ' mm. Resize a panel or select matching edges.'
    );
}

function markJoin(
  piece: PatternPiece,
  edge: Edge,
  mate: PatternPiece,
  mateEdge: Edge,
  label: string,
) {
  const points = piece.verticesMm;
  let span = 0,
    i = edge.start;
  if (!points[i] || !points[edge.end])
    throw new Error('The stitch edge could not be located on ' + piece.name);
  // Locate the mark halfway along the actual stitching line (including a curved quarter).
  let mark = points[i];
  while (i !== edge.end) {
    const next = (i + 1) % points.length,
      len = distance(points[i], points[next]);
    if (span + len >= edge.mm / 2 && len > 0) {
      const t = (edge.mm / 2 - span) / len;
      mark = {
        x: points[i].x + (points[next].x - points[i].x) * t,
        y: points[i].y + (points[next].y - points[i].y) * t,
      };
      break;
    }
    span += len;
    i = next;
  }
  piece.seamEdges.push({
    edgeName: edge.name,
    startVertexIdx: edge.start,
    endVertexIdx: edge.end,
    computedLengthMm: mm(edge.mm),
    matingPieceKey: mate.pieceKey,
    matingEdgeName: mateEdge.name,
  });
  const x = mm(mark.x),
    y = mm(mark.y);
  if (piece.catalogDrawing) {
    const indicator =
      '<g><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="1.6" fill="white" stroke="#7C3F5B" stroke-width=".5"/><text x="' +
      (x + 2) +
      '" y="' +
      (y - 2) +
      '" font-size="4" fill="#53253F">' +
      label +
      '</text></g>';
    piece.catalogDrawing = {
      ...piece.catalogDrawing,
      svg: piece.catalogDrawing.svg.replace(/<\/svg>\s*$/, indicator + '</svg>'),
    };
  }
}

export function applyPanelJoins(
  bundle: UniversalPatternBundle,
  spec: ConfirmedDraftSpec,
): UniversalPatternBundle {
  const joins = spec.panelJoins || [],
    panels = spec.customPieces || [];
  if (spec.constructionId !== 'panel' || !joins.length) return bundle;
  const seen: Join[] = [],
    checks: SeamParityCheck[] = [],
    steps: AssemblyStep[] = [];
  const pieces = bundle.pieces.map((p) => ({ ...p, seamEdges: [...p.seamEdges] }));
  for (const join of joins) {
    const label = 'J' + (seen.length + 1);
    const problem = joinError(panels, seen, join);
    if (problem) throw new Error(label + ' · ' + problem);
    const a = pieces[join.a],
      b = pieces[join.b];
    if (!a || !b) throw new Error(label + ' is missing a panel.');
    const l = panelEdges(panels[join.a])[join.edgeA],
      r = panelEdges(panels[join.b])[join.edgeB];
    markJoin(a, l, b, r, label);
    markJoin(b, r, a, l, label);
    checks.push({
      pieceA: a.name,
      edgeA: l.name,
      lengthAMm: mm(l.mm),
      pieceB: b.name,
      edgeB: r.name,
      lengthBMm: mm(r.mm),
      deltaMm: mm(Math.abs(l.mm - r.mm)),
      status: 'pass',
    });
    const step: AssemblyStep = {
      stepNumber: bundle.techPack.assemblySteps.length + steps.length + 1,
      title: 'Sew join ' + label,
      instruction:
        'Place ' +
        a.name +
        ' (' +
        l.name +
        ') against ' +
        b.name +
        ' (' +
        r.name +
        ') with the right sides facing. Match the ' +
        label +
        ' marks and both endpoints. Sew between the endpoints along the ' +
        mm(l.mm) +
        ' mm stitch line using a ' +
        spec.seamAllowanceMm +
        ' mm allowance.' +
        (a.cutQty > 1 ? ' Repeat for each pair.' : ''),
      piecesUsed: [a.name, b.name],
      pieceKeysUsed: [a.pieceKey, b.pieceKey],
      actionCaption: 'Match ' + label,
      diagramSvg: '',
    };
    step.diagramSvg = buildPieceAccurateStepDiagramSvg(step, pieces, bundle.proficiencyLevel);
    steps.push(step);
    seen.push(join);
  }
  return {
    ...bundle,
    pieces,
    techPack: { ...bundle.techPack, assemblySteps: [...bundle.techPack.assemblySteps, ...steps] },
    validation: {
      ...bundle.validation,
      passed: true,
      seamParityChecks: checks,
      maxDeltaMm: Math.max(...checks.map((c) => c.deltaMm)),
      summaryNotes: [
        checks.length +
          ' maker-defined seam pairs checked against their stitch lengths. Unassigned edges have no declared partner.',
      ],
    },
  };
}
