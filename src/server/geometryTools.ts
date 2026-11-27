import type {
  AssemblyStep,
  ConfirmedDraftSpec,
  DartDef,
  GradedContour,
  NotchMark,
  PatternPiece,
  Piece3DAssemblySpec,
  Piece3DFormType,
  Piece3DMaterialFinish,
  Point2D,
  SeamEdgeDef,
  SeamParityCheck,
  ValidationReport,
} from '../types/pattern.ts';

export interface RawPieceInput {
  pieceKey: string;
  name: string;
  cutQty: number;
  cutOnFold: boolean;
  mirror: boolean;
  fabricZone: 'Main' | 'Lining' | 'Interfacing' | 'Contrast';
  verticesMm: Point2D[];
  grainlineStart: Point2D;
  grainlineEnd: Point2D;
  foldEdgeStart?: Point2D;
  foldEdgeEnd?: Point2D;
  notches: NotchMark[];
  darts: DartDef[];
  seamEdges: SeamEdgeDef[];
  sewingNotes: string;
  assembly3D?: Piece3DAssemblySpec;
}

const GRADE_STYLES = [
  { label: 'XS', scaleDelta: -0.1, dashArray: '3 3', strokeColor: '#8B7280' },
  { label: 'S', scaleDelta: -0.05, dashArray: '7 3', strokeColor: '#B07D95' },
  { label: 'M', scaleDelta: 0, dashArray: 'none', strokeColor: '#9D5C7A' },
  { label: 'L', scaleDelta: 0.055, dashArray: '10 3 2 3', strokeColor: '#7C3F5B' },
  { label: 'XL', scaleDelta: 0.11, dashArray: '5 2 5 2', strokeColor: '#5B2B42' },
  { label: '2XL', scaleDelta: 0.165, dashArray: '12 4', strokeColor: '#A1627E' },
];

export function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normalizeVertices(rawPoints: Point2D[]): {
  points: Point2D[];
  widthMm: number;
  heightMm: number;
  centroid: Point2D;
} {
  if (!rawPoints || rawPoints.length < 3) {
    const fallback: Point2D[] = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 160 },
      { x: 0, y: 160 },
    ];
    return {
      points: fallback,
      widthMm: 120,
      heightMm: 160,
      centroid: { x: 60, y: 80 },
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of rawPoints) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const shifted = rawPoints.map((pt) => ({
    x: Number((pt.x - minX).toFixed(2)),
    y: Number((pt.y - minY).toFixed(2)),
  }));

  const widthMm = Math.max(10, Number((maxX - minX).toFixed(2)));
  const heightMm = Math.max(10, Number((maxY - minY).toFixed(2)));

  let cx = 0;
  let cy = 0;
  for (const pt of shifted) {
    cx += pt.x;
    cy += pt.y;
  }
  const centroid = {
    x: Number((cx / shifted.length).toFixed(2)),
    y: Number((cy / shifted.length).toFixed(2)),
  };

  return { points: shifted, widthMm, heightMm, centroid };
}

/** The same corner fillets drive the SVG outline and seam-length measurement. */
function cornerFillet(points: Point2D[], i: number) {
  const n = points.length;
  const prev = points[(i-1+n)%n], curr = points[i], next = points[(i+1)%n];
  const incoming = distance(prev,curr), outgoing = distance(curr,next);
  if (incoming < 8 || outgoing < 8) return { start: curr, mid: curr, end: curr };
  const ix = (curr.x-prev.x)/incoming, iy = (curr.y-prev.y)/incoming;
  const ox = (next.x-curr.x)/outgoing, oy = (next.y-curr.y)/outgoing;
  if (ix*ox + iy*oy < Math.cos(42 * Math.PI / 180)) return { start: curr, mid: curr, end: curr };
  const before = Math.min(incoming * 0.25,14), after = Math.min(outgoing * 0.25,14);
  const start = {x:curr.x-ix*before,y:curr.y-iy*before}, end = {x:curr.x+ox*after,y:curr.y+oy*after};
  return { start, mid: curr, end };
}

// Five-point Gauss–Legendre integration of the quadratic Bézier sewing line.
const integrationPoints = [
  [0,0.5688888889],[-0.5384693101,0.4786286705],[0.5384693101,0.4786286705],
  [-0.9061798459,0.2369268851],[0.9061798459,0.2369268851],
];
function cornerLength({start,mid,end}: ReturnType<typeof cornerFillet>, a:number, b:number) {
  if (start === end) return 0;
  return (b-a)/2 * integrationPoints.reduce((sum,[root,weight]) => {
    const t = (a+b)/2 + (b-a)/2 * root;
    const dx = (1-t)*(mid.x-start.x)+t*(end.x-mid.x);
    const dy = (1-t)*(mid.y-start.y)+t*(end.y-mid.y);
    return sum + weight*2*Math.hypot(dx,dy);
  },0);
}

export function buildClosedPathD(points: Point2D[]): string {
  if (points.length < 3) return '';
  const xy = (p: Point2D) => p.x.toFixed(2)+' '+p.y.toFixed(2);
  const path = points.map((_,i) => {
    const {start,mid,end} = cornerFillet(points,i);
    return (i ? 'L ' : 'M ') + xy(start) + (start === end ? '' : ' Q '+xy(mid)+' '+xy(end));
  });
  return path.join(' ') + ' Z';
}

export function computePolygonAreaSigned(points: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return area / 2;
}

export function offsetPolygonOutward(
  points: Point2D[],
  offsetMm: number,
  cutOnFold = false,
  foldEdgeStart?: Point2D,
  foldEdgeEnd?: Point2D
): Point2D[] {
  if (offsetMm <= 0 || points.length < 3) return points.map((p) => ({ ...p }));
  const ccw = computePolygonAreaSigned(points) >= 0;
  const n = points.length;
  const result: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    if (cutOnFold && foldEdgeStart && foldEdgeEnd) {
      const distStart = distance(curr, foldEdgeStart);
      const distEnd = distance(curr, foldEdgeEnd);
      const segLen = distance(foldEdgeStart, foldEdgeEnd);
      if (segLen > 1 && Math.abs(distStart + distEnd - segLen) < 2) {
        result.push({ x: curr.x, y: curr.y });
        continue;
      }
    }

    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const len1 = Math.hypot(e1x, e1y) || 1;
    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const len2 = Math.hypot(e2x, e2y) || 1;

    const n1 = ccw ? { x: e1y / len1, y: -e1x / len1 } : { x: -e1y / len1, y: e1x / len1 };
    const n2 = ccw ? { x: e2y / len2, y: -e2x / len2 } : { x: -e2y / len2, y: e2x / len2 };

    let avgNx = n1.x + n2.x;
    let avgNy = n1.y + n2.y;
    const avgLen = Math.hypot(avgNx, avgNy);
    if (avgLen < 0.05) {
      avgNx = n1.x;
      avgNy = n1.y;
    } else {
      avgNx /= avgLen;
      avgNy /= avgLen;
    }

    const dot = Math.max(0.45, n1.x * avgNx + n1.y * avgNy);
    const miter = Math.min(offsetMm * 1.8, offsetMm / dot);

    result.push({
      x: Number((curr.x + avgNx * miter).toFixed(2)),
      y: Number((curr.y + avgNy * miter).toFixed(2)),
    });
  }

  return result;
}

export function computeEdgeArcLength(points: Point2D[], startIdx: number, endIdx: number): number {
  const n = points.length;
  if (n < 2 || ![startIdx, endIdx].every(index => Number.isInteger(index) && index >= 0 && index < n)) return 0;
  const s = startIdx;
  const e = endIdx;
  if (s === e) return 0;

  // Seam endpoints follow the declared winding order. The return edge of a curved
  // piece can be much shorter than the sewing span joining the same two marks.
  let length = 0;
  let prior = cornerFillet(points,s);
  for (let i=s; i !== e;) {
    i = (i+1)%n;
    const next = cornerFillet(points,i);
    length += cornerLength(prior, 0.5, 1) + distance(prior.end,next.start) + cornerLength(next, 0, 0.5);
    prior = next;
  }
  return Number(length.toFixed(2));
}

export function generateGradedContours(
  points: Point2D[],
  centroid: Point2D,
  cutOnFold: boolean,
  foldEdgeStart?: Point2D,
  foldEdgeEnd?: Point2D,
  baseSize = 'M',
  singleSize = false
): GradedContour[] {
  const anchor =
    cutOnFold && foldEdgeStart && foldEdgeEnd
      ? {
          x: (foldEdgeStart.x + foldEdgeEnd.x) / 2,
          y: (foldEdgeStart.y + foldEdgeEnd.y) / 2,
        }
      : centroid;

  const baseGrade = GRADE_STYLES.find(grade => grade.label === baseSize.toUpperCase());
  const grades = singleSize || !baseGrade
    ? [{ label: baseSize, scaleDelta: 0, strokeColor: '#9D5C7A', dashArray: 'none' }]
    : GRADE_STYLES;
  return grades.map((grade) => {
    const factor = singleSize ? 1 : (1 + grade.scaleDelta) / (1 + (baseGrade?.scaleDelta ?? 0));
    const scaled = points.map((pt) => {
      if (cutOnFold && foldEdgeStart && foldEdgeEnd) {
        const segLen = distance(foldEdgeStart, foldEdgeEnd);
        if (segLen > 1 && Math.abs(distance(pt, foldEdgeStart) + distance(pt, foldEdgeEnd) - segLen) < 2) {
          return {
            x: pt.x,
            y: Number((anchor.y + (pt.y - anchor.y) * factor).toFixed(2)),
          };
        }
      }
      return {
        x: Number((anchor.x + (pt.x - anchor.x) * factor).toFixed(2)),
        y: Number((anchor.y + (pt.y - anchor.y) * factor).toFixed(2)),
      };
    });

    return {
      sizeLabel: grade.label,
      dashArray: grade.dashArray,
      strokeColor: grade.strokeColor,
      points: scaled,
      pathD: buildClosedPathD(scaled),
    };
  });
}

export function finalizeAndValidatePatternPieces(
  rawPieces: RawPieceInput[],
  seamAllowanceMm: number,
  options: { baseSize?: string; singleSize?: boolean } = {}
): { pieces: PatternPiece[]; validation: ValidationReport } {
  const issues: string[] = [];
  const uniqueKeys = new Set<string>();
  const normalizedList = rawPieces.map((raw) => {
    if (!raw.pieceKey || uniqueKeys.has(raw.pieceKey)) issues.push(`Duplicate or missing piece key: ${raw.pieceKey}.`);
    uniqueKeys.add(raw.pieceKey);
    if (!raw.verticesMm || raw.verticesMm.length < 3 || raw.verticesMm.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)) || Math.abs(computePolygonAreaSigned(raw.verticesMm)) < 1) {
      issues.push(`${raw.name} has an invalid sewing outline.`);
    }
    const norm = normalizeVertices(raw.verticesMm);
    const minRawX = raw.verticesMm?.length ? Math.min(...raw.verticesMm.map((p) => p.x)) : 0;
    const minRawY = raw.verticesMm?.length ? Math.min(...raw.verticesMm.map((p) => p.y)) : 0;

    const shiftPt = (p?: Point2D): Point2D | undefined =>
      p
        ? {
            x: Number((p.x - minRawX).toFixed(2)),
            y: Number((p.y - minRawY).toFixed(2)),
          }
        : undefined;

    const grainStart = shiftPt(raw.grainlineStart) ?? {
      x: Number((norm.widthMm * 0.5).toFixed(2)),
      y: Number((norm.heightMm * 0.2).toFixed(2)),
    };
    const grainEnd = shiftPt(raw.grainlineEnd) ?? {
      x: Number((norm.widthMm * 0.5).toFixed(2)),
      y: Number((norm.heightMm * 0.8).toFixed(2)),
    };

    const foldStart = shiftPt(raw.foldEdgeStart);
    const foldEnd = shiftPt(raw.foldEdgeEnd);

    const notches = (raw.notches || []).map((n) => ({
      ...n,
      x: Number((n.x - minRawX).toFixed(2)),
      y: Number((n.y - minRawY).toFixed(2)),
    }));

    const darts = (raw.darts || []).map((d) => ({
      tip: shiftPt(d.tip) ?? { x: norm.centroid.x, y: norm.centroid.y },
      leg1: shiftPt(d.leg1) ?? { x: norm.centroid.x - 10, y: norm.heightMm },
      leg2: shiftPt(d.leg2) ?? { x: norm.centroid.x + 10, y: norm.heightMm },
    }));

    const seamEdges = (raw.seamEdges || []).map((edge) => ({
      ...edge,
      computedLengthMm: computeEdgeArcLength(norm.points, edge.startVertexIdx, edge.endVertexIdx),
    }));

    const saPoints = offsetPolygonOutward(norm.points, seamAllowanceMm, raw.cutOnFold, foldStart, foldEnd);
    const gradedContours = generateGradedContours(norm.points, norm.centroid, raw.cutOnFold, foldStart, foldEnd, options.baseSize, options.singleSize);

    return {
      pieceKey: raw.pieceKey,
      name: raw.name,
      cutQty: Math.max(1, raw.cutQty || 1),
      cutOnFold: Boolean(raw.cutOnFold),
      mirror: Boolean(raw.mirror),
      fabricZone: raw.fabricZone || 'Main',
      widthMm: norm.widthMm,
      heightMm: norm.heightMm,
      verticesMm: norm.points,
      seamAllowanceVerticesMm: saPoints,
      pathD: buildClosedPathD(norm.points),
      seamAllowancePathD: buildClosedPathD(saPoints),
      gradedContours,
      grainlineStart: grainStart,
      grainlineEnd: grainEnd,
      foldEdgeStart: foldStart,
      foldEdgeEnd: foldEnd,
      notches,
      darts,
      seamEdges,
      sewingNotes: raw.sewingNotes || '',
      assembly3D: raw.assembly3D,
    } satisfies PatternPiece;
  });

  const pieceMap = new Map<string, PatternPiece>();
  for (const p of normalizedList) pieceMap.set(p.pieceKey, p);

  const checks: SeamParityCheck[] = [];
  const seenPairs = new Set<string>();
  let maxDeltaMm = 0;

  for (const pieceA of normalizedList) {
    for (const edgeA of pieceA.seamEdges) {
      const validIndices = [edgeA.startVertexIdx, edgeA.endVertexIdx].every(i => Number.isInteger(i) && i >= 0 && i < pieceA.verticesMm.length);
      if (!validIndices || !edgeA.computedLengthMm) {
        issues.push(`${pieceA.name} / ${edgeA.edgeName} has an invalid seam span.`);
        continue;
      }
      const pieceB = pieceMap.get(edgeA.matingPieceKey || '');
      const edgeB = pieceB?.seamEdges.find((e) => e.edgeName === edgeA.matingEdgeName);
      if (!pieceB || !edgeB || (pieceA === pieceB && edgeA === edgeB && pieceA.cutQty < 2) || edgeB.matingPieceKey !== pieceA.pieceKey || edgeB.matingEdgeName !== edgeA.edgeName) {
        issues.push(`${pieceA.name} / ${edgeA.edgeName} has no reciprocal matching seam.`);
        continue;
      }

      const pairId = [
        `${pieceA.pieceKey}:${edgeA.edgeName}`,
        `${pieceB.pieceKey}:${edgeB.edgeName}`,
      ]
        .sort()
        .join('<>');

      if (seenPairs.has(pairId)) continue;
      seenPairs.add(pairId);

      const lenA = edgeA.computedLengthMm ?? 0;
      const lenB = edgeB.computedLengthMm ?? 0;
      const delta = Number(Math.abs(lenA - lenB).toFixed(2));
      if (delta > maxDeltaMm) maxDeltaMm = delta;

      checks.push({
        pieceA: pieceA.name,
        edgeA: edgeA.edgeName,
        lengthAMm: lenA,
        pieceB: pieceB.name,
        edgeB: edgeB.edgeName,
        lengthBMm: lenB,
        deltaMm: delta,
        status: delta <= 4 ? 'pass' : 'warn',
      });
    }
  }

  let symbolPoints = 0;
  const maxSymbolPoints = Math.max(1, normalizedList.length * 3);
  for (const p of normalizedList) {
    if (p.grainlineStart && p.grainlineEnd) symbolPoints++;
    if (p.notches.length > 0 || p.cutOnFold) symbolPoints++;
    if (p.seamAllowancePathD.length > 0) symbolPoints++;
  }
  const symbolCompletenessScore = Math.round((symbolPoints / maxSymbolPoints) * 100);

  const summaryNotes: string[] = [
    `Validated ${normalizedList.length} closed pattern pieces with ${seamAllowanceMm}mm seam allowance offsets.`,
    checks.length > 0
      ? `Verified ${checks.length} mating seam pairs (max edge variance ${maxDeltaMm.toFixed(1)}mm).`
      : 'No paired construction seams could be measured.',
    ...issues,
    `Pattern markings coverage: ${symbolCompletenessScore}% (grainlines, cut counts, notches, seam allowances).`,
  ];

  return {
    pieces: normalizedList,
    validation: {
      passed: maxDeltaMm <= 4 && checks.length > 0 && issues.length === 0,
      maxDeltaMm,
      symbolCompletenessScore,
      seamParityChecks: checks,
      summaryNotes,
    },
  };
}

const COLOR_NAME_MAP: Record<string, string> = {
  mauve: '#B48299',
  blush: '#E6BDCB',
  rose: '#C97A94',
  pink: '#E49EB3',
  red: '#B83A4B',
  crimson: '#9E2A3B',
  burgundy: '#6E2638',
  wine: '#6A2438',
  coral: '#D96B62',
  terracotta: '#B95E4A',
  orange: '#D97736',
  mustard: '#C49A3A',
  yellow: '#DFBE4F',
  gold: '#C9A449',
  cream: '#EFE7DC',
  ivory: '#F3EEE7',
  white: '#F5F2F4',
  sage: '#8FA38E',
  olive: '#6F7B52',
  emerald: '#2E6F5E',
  green: '#4C7A61',
  teal: '#387A80',
  mint: '#9CC4B5',
  navy: '#273752',
  denim: '#4A678C',
  blue: '#4D7298',
  sky: '#88AACB',
  lavender: '#A690BA',
  purple: '#76588E',
  plum: '#5D3752',
  brown: '#7A5442',
  tan: '#C3A284',
  camel: '#B8926A',
  beige: '#D9CBB9',
  charcoal: '#3E363C',
  gray: '#8D868C',
  grey: '#8D868C',
  black: '#2A2328',
};

export function resolvePrimaryColorHex(colorText?: string): string {
  if (!colorText) return '#B8849C';
  const trimmed = colorText.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  for (const [key, hex] of Object.entries(COLOR_NAME_MAP)) {
    if (lower.includes(key)) return hex;
  }
  return '#B8849C';
}

function inferMaterialFinish(fabricType: string, fabricZone: PatternPiece['fabricZone']): Piece3DMaterialFinish {
  const f = (fabricType || '').toLowerCase();
  if (fabricZone === 'Lining') return 'satin-silk';
  if (fabricZone === 'Interfacing') return 'felt-matte';
  if (f.includes('minky') || f.includes('plush') || f.includes('fleece') || f.includes('fur') || f.includes('velvet')) {
    return 'minky-plush';
  }
  if (f.includes('denim') || f.includes('twill') || f.includes('gabardine')) {
    return 'denim-twill';
  }
  if (f.includes('silk') || f.includes('satin') || f.includes('charmeuse') || f.includes('organza')) {
    return 'satin-silk';
  }
  if (f.includes('canvas') || f.includes('duck') || f.includes('cordura') || f.includes('linen')) {
    return 'canvas-waxed';
  }
  if (f.includes('knit') || f.includes('jersey') || f.includes('rib') || f.includes('spandex') || f.includes('ponte')) {
    return 'rib-knit';
  }
  if (f.includes('felt') || f.includes('wool') || f.includes('flannel')) {
    return 'felt-matte';
  }
  if (f.includes('leather') || f.includes('vinyl') || f.includes('suede')) {
    return 'leather-trim';
  }
  return 'woven-cotton';
}

function inferDefaultFormAndPose(
  piece: PatternPiece,
  idx: number,
  total: number,
  spec: ConfirmedDraftSpec
): Piece3DAssemblySpec {
  const nameLower = `${piece.name} ${piece.pieceKey}`.toLowerCase();
  const catLower = `${spec.category} ${spec.subSilhouette} ${spec.objectName}`.toLowerCase();
  const isPlush = /plush|toy|stuffed|bear|octopus|doll|creature|amigurumi|pillow|cushion/.test(catLower);
  const isBag = /bag|tote|backpack|pouch|purse|satchel|duffel/.test(catLower);
  const isHat = /hat|beanie|cap|beret|hood/.test(catLower);

  const baseHex = resolvePrimaryColorHex(spec.primaryColor);
  const colorHex =
    piece.fabricZone === 'Contrast'
      ? '#EFE5EA'
      : piece.fabricZone === 'Lining'
        ? '#E3CFD9'
        : piece.fabricZone === 'Interfacing'
          ? '#D8CCD2'
          : baseHex;

  const materialFinish = inferMaterialFinish(spec.fabricType, piece.fabricZone);

  let formType: Piece3DFormType = 'curved-panel';
  let position = { x: 0, y: 0.72, z: 0 };
  let rotationDeg = { x: 0, y: 0, z: 0 };
  let bendAngleDeg = 45;
  let thicknessMm = isPlush ? 28 : 4;
  let mirrorDuplicate = false;
  let radialInstances = 1;
  let radialRadius = 0;
  let radialTiltDeg = 0;
  let explodeOffset = { x: 0, y: 0.15, z: 0.35 };

  if (nameLower.includes('eye') || nameLower.includes('badge') || nameLower.includes('patch') || nameLower.includes('pocket') || nameLower.includes('nose')) {
    formType = 'applique-badge';
    position = { x: nameLower.includes('eye') ? 0.16 : 0, y: 0.85, z: 0.36 };
    bendAngleDeg = 18;
    thicknessMm = 6;
    mirrorDuplicate = nameLower.includes('eye') || nameLower.includes('ear');
    explodeOffset = { x: 0.25, y: 0.1, z: 0.5 };
  } else if (nameLower.includes('tentacle') || nameLower.includes('arm') || nameLower.includes('leg') || nameLower.includes('tail') || nameLower.includes('ear') || nameLower.includes('limb')) {
    formType = 'tapered-limb';
    if (nameLower.includes('tentacle')) {
      radialInstances = Math.max(1, Math.min(12, Math.round(piece.cutQty / 2)));
      radialRadius = 0.28;
      radialTiltDeg = 68;
      position = { x: 0, y: 0.26, z: 0 };
      rotationDeg = { x: 70, y: 0, z: 0 };
      bendAngleDeg = 95;
      thicknessMm = 34;
      explodeOffset = { x: 0, y: -0.25, z: 0.45 };
    } else {
      mirrorDuplicate = piece.cutQty >= 2 || piece.mirror;
      position = { x: nameLower.includes('leg') ? 0.2 : 0.34, y: nameLower.includes('leg') ? 0.24 : 0.72, z: 0.04 };
      rotationDeg = { x: 0, y: 0, z: nameLower.includes('arm') ? 28 : 0 };
      bendAngleDeg = 140;
      thicknessMm = isPlush ? 36 : 8;
      explodeOffset = { x: 0.55, y: 0, z: 0.15 };
    }
  } else if (nameLower.includes('gore') || nameLower.includes('crown') || nameLower.includes('mantle') || nameLower.includes('head') || nameLower.includes('dome')) {
    formType = 'dome-gore';
    if (piece.cutQty >= 4 && (isHat || isPlush)) {
      radialInstances = Math.min(12, piece.cutQty);
      radialRadius = 0.18;
      radialTiltDeg = 22;
      bendAngleDeg = 85;
    } else {
      bendAngleDeg = 120;
    }
    position = { x: 0, y: isPlush ? 0.88 : 0.95, z: 0 };
    thicknessMm = isPlush ? 38 : 4;
    explodeOffset = { x: 0, y: 0.48, z: 0.2 };
  } else if (nameLower.includes('skirt') || nameLower.includes('peplum') || nameLower.includes('ruffle') || nameLower.includes('flounce')) {
    formType = 'pleated-skirt-panel';
    const isBack = nameLower.includes('back');
    position = { x: 0, y: 0.58, z: isBack ? -0.14 : 0.14 };
    rotationDeg = { x: 0, y: isBack ? 180 : 0, z: 0 };
    bendAngleDeg = 145;
    thicknessMm = 4;
    explodeOffset = { x: 0, y: 0, z: isBack ? -0.5 : 0.5 };
  } else if (nameLower.includes('waistband') || nameLower.includes('collar') || nameLower.includes('cuff') || nameLower.includes('yoke')) {
    formType = nameLower.includes('collar') ? 'folded-collar' : 'cylinder-tube';
    position = { x: 0, y: 1.06, z: 0 };
    bendAngleDeg = 320;
    thicknessMm = 5;
    explodeOffset = { x: 0, y: 0.55, z: 0 };
  } else if (nameLower.includes('strap') || nameLower.includes('handle') || nameLower.includes('belt') || nameLower.includes('tie') || nameLower.includes('binding')) {
    formType = 'strap-band';
    mirrorDuplicate = piece.cutQty >= 2;
    position = { x: mirrorDuplicate ? 0.18 : 0, y: isBag ? 1.12 : 0.78, z: 0.12 };
    rotationDeg = { x: 0, y: 0, z: 90 };
    bendAngleDeg = 155;
    thicknessMm = 5;
    explodeOffset = { x: 0, y: 0.58, z: 0.25 };
  } else if (nameLower.includes('gusset') || nameLower.includes('base') || nameLower.includes('bottom') || nameLower.includes('oral') || nameLower.includes('side')) {
    formType = 'gusset-strip';
    if (nameLower.includes('base') || nameLower.includes('bottom') || nameLower.includes('oral')) {
      position = { x: 0, y: 0.28, z: 0 };
      rotationDeg = { x: 90, y: 0, z: 0 };
      bendAngleDeg = 10;
      explodeOffset = { x: 0, y: -0.45, z: 0 };
    } else {
      mirrorDuplicate = piece.cutQty >= 2;
      position = { x: mirrorDuplicate ? 0.34 : 0, y: 0.68, z: 0 };
      rotationDeg = { x: 0, y: 90, z: 0 };
      bendAngleDeg = 90;
      explodeOffset = { x: 0.52, y: 0, z: 0 };
    }
    thicknessMm = isPlush ? 22 : 4;
  } else if (nameLower.includes('sleeve')) {
    formType = 'cylinder-tube';
    mirrorDuplicate = true;
    position = { x: 0.42, y: 0.88, z: 0 };
    rotationDeg = { x: 0, y: 0, z: -26 };
    bendAngleDeg = 280;
    thicknessMm = 4;
    explodeOffset = { x: 0.58, y: 0.1, z: 0 };
  } else if (nameLower.includes('front') || nameLower.includes('back') || nameLower.includes('bodice') || nameLower.includes('panel')) {
    const isBack = nameLower.includes('back');
    formType = isPlush ? 'stuffed-cushion' : 'curved-panel';
    position = { x: 0, y: 0.72, z: isBack ? -0.15 : 0.15 };
    rotationDeg = { x: 0, y: isBack ? 180 : 0, z: 0 };
    bendAngleDeg = isPlush ? 85 : 155;
    thicknessMm = isPlush ? 42 : 4;
    explodeOffset = { x: 0, y: 0.08, z: isBack ? -0.52 : 0.52 };
  } else {
    const angle = (idx / Math.max(1, total)) * Math.PI * 2;
    formType = isPlush ? 'stuffed-cushion' : 'curved-panel';
    position = {
      x: Number((Math.sin(angle) * 0.16).toFixed(3)),
      y: 0.72,
      z: Number((Math.cos(angle) * 0.16).toFixed(3)),
    };
    rotationDeg = { x: 0, y: Math.round((angle * 180) / Math.PI), z: 0 };
    bendAngleDeg = 75;
    thicknessMm = isPlush ? 32 : 4;
    explodeOffset = {
      x: Number((Math.sin(angle) * 0.45).toFixed(3)),
      y: 0.15,
      z: Number((Math.cos(angle) * 0.45).toFixed(3)),
    };
  }

  return {
    formType,
    position,
    rotationDeg,
    scale: { x: 1, y: 1, z: 1 },
    bendAngleDeg,
    thicknessMm,
    mirrorDuplicate,
    radialInstances,
    radialRadius,
    radialTiltDeg,
    colorHex,
    materialFinish,
    explodeOffset,
    partSummary: `${piece.name} (${piece.fabricZone})`,
  };
}

export function ensurePiece3DDefaults(pieces: PatternPiece[], spec: ConfirmedDraftSpec): PatternPiece[] {
  const fallbackHex = resolvePrimaryColorHex(spec.primaryColor);
  const defaultFinish = inferMaterialFinish(spec.fabricType, 'Main');

  return pieces.map((piece, idx) => {
    const base = inferDefaultFormAndPose(piece, idx, pieces.length, spec);
    const ai = piece.assembly3D;
    if (!ai) {
      return { ...piece, assembly3D: base };
    }

    return {
      ...piece,
      assembly3D: {
        formType: ai.formType || base.formType,
        position: {
          x: Number.isFinite(ai.position?.x) ? ai.position.x : base.position.x,
          y: Number.isFinite(ai.position?.y) ? ai.position.y : base.position.y,
          z: Number.isFinite(ai.position?.z) ? ai.position.z : base.position.z,
        },
        rotationDeg: {
          x: Number.isFinite(ai.rotationDeg?.x) ? ai.rotationDeg.x : base.rotationDeg.x,
          y: Number.isFinite(ai.rotationDeg?.y) ? ai.rotationDeg.y : base.rotationDeg.y,
          z: Number.isFinite(ai.rotationDeg?.z) ? ai.rotationDeg.z : base.rotationDeg.z,
        },
        scale: {
          x: Math.max(0.2, Math.min(2.5, Number.isFinite(ai.scale?.x) ? ai.scale.x : 1)),
          y: Math.max(0.2, Math.min(2.5, Number.isFinite(ai.scale?.y) ? ai.scale.y : 1)),
          z: Math.max(0.2, Math.min(2.5, Number.isFinite(ai.scale?.z) ? ai.scale.z : 1)),
        },
        bendAngleDeg: Number.isFinite(ai.bendAngleDeg) ? Math.max(-360, Math.min(360, ai.bendAngleDeg)) : base.bendAngleDeg,
        thicknessMm: Number.isFinite(ai.thicknessMm) ? Math.max(1, Math.min(120, ai.thicknessMm)) : base.thicknessMm,
        mirrorDuplicate: typeof ai.mirrorDuplicate === 'boolean' ? ai.mirrorDuplicate : base.mirrorDuplicate,
        radialInstances: Number.isFinite(ai.radialInstances)
          ? Math.max(1, Math.min(12, Math.round(ai.radialInstances as number)))
          : base.radialInstances,
        radialRadius: Number.isFinite(ai.radialRadius) ? ai.radialRadius : base.radialRadius,
        radialTiltDeg: Number.isFinite(ai.radialTiltDeg) ? ai.radialTiltDeg : base.radialTiltDeg,
        colorHex: ai.colorHex && /^#[0-9a-fA-F]{6}$/.test(ai.colorHex) ? ai.colorHex : fallbackHex,
        materialFinish: ai.materialFinish || (piece.fabricZone === 'Main' ? defaultFinish : base.materialFinish),
        explodeOffset: {
          x: Number.isFinite(ai.explodeOffset?.x) ? ai.explodeOffset!.x : base.explodeOffset!.x,
          y: Number.isFinite(ai.explodeOffset?.y) ? ai.explodeOffset!.y : base.explodeOffset!.y,
          z: Number.isFinite(ai.explodeOffset?.z) ? ai.explodeOffset!.z : base.explodeOffset!.z,
        },
        partSummary: ai.partSummary || base.partSummary,
      },
    };
  });
}

function matchPiecesForStep(step: Omit<AssemblyStep, 'diagramSvg'>, allPieces: PatternPiece[]): PatternPiece[] {
  if (allPieces.length === 0) return [];
  const matched: PatternPiece[] = [];
  const seen = new Set<string>();

  for (const key of step.pieceKeysUsed || []) {
    const found = allPieces.find((p) => p.pieceKey.toLowerCase() === key.toLowerCase());
    if (found && !seen.has(found.pieceKey)) {
      seen.add(found.pieceKey);
      matched.push(found);
    }
  }

  for (const label of step.piecesUsed || []) {
    const clean = label.toLowerCase().trim();
    const found = allPieces.find(
      (p) =>
        p.name.toLowerCase() === clean ||
        p.pieceKey.toLowerCase() === clean ||
        p.name.toLowerCase().includes(clean) ||
        clean.includes(p.name.toLowerCase())
    );
    if (found && !seen.has(found.pieceKey)) {
      seen.add(found.pieceKey);
      matched.push(found);
    }
  }

  if (matched.length === 0) {
    matched.push(allPieces[Math.min(Math.max(0, step.stepNumber - 1), allPieces.length - 1)]);
  }

  return matched.slice(0, 3);
}

/**
 * Generates an accurate inline vector illustration for a Tech Pack assembly step
 * using the actual drafted PatternPiece geometry (pathD, seamAllowancePathD, grainline, darts, notches),
 * plus seam stitch dashed overlays and pins matching the proficiency level.
 */
export function buildPieceAccurateStepDiagramSvg(
  step: Omit<AssemblyStep, 'diagramSvg'>,
  allPieces: PatternPiece[],
  proficiencyLevel = 4
): string {
  const width = 360;
  const height = 220;
  const used = matchPiecesForStep(step, allPieces);
  const count = used.length;
  const slotWidth = count === 1 ? 185 : count === 2 ? 124 : 90;
  const maxPieceH = 118;
  const topOffset = 46;

  const pieceGroups: string[] = [];
  const slotCenters: Array<{ x: number; y: number; scaleW: number; scaleH: number }> = [];

  used.forEach((piece, idx) => {
    const totalContentW = count * slotWidth + (count - 1) * 26;
    const startX = (width - totalContentW) / 2;
    const boxX = startX + idx * (slotWidth + 26);

    const scale = Math.min(slotWidth / Math.max(20, piece.widthMm), maxPieceH / Math.max(20, piece.heightMm));
    const drawW = piece.widthMm * scale;
    const drawH = piece.heightMm * scale;
    const offsetX = boxX + (slotWidth - drawW) / 2;
    const offsetY = topOffset + (maxPieceH - drawH) / 2;

    slotCenters.push({
      x: offsetX + drawW / 2,
      y: offsetY + drawH / 2,
      scaleW: drawW,
      scaleH: drawH,
    });

    const strokeW = (1.6 / Math.max(0.05, scale)).toFixed(2);
    const dashScale = (4 / Math.max(0.05, scale)).toFixed(2);
    const fillTint =
      piece.fabricZone === 'Contrast'
        ? '#F3E5EC'
        : piece.fabricZone === 'Lining'
          ? '#FAF3F6'
          : piece.fabricZone === 'Interfacing'
            ? '#F4EFF2'
            : '#F8EEF3';

    const dartLines = (piece.darts || [])
      .map(
        (d) =>
          `<path d="M ${d.leg1.x} ${d.leg1.y} L ${d.tip.x} ${d.tip.y} L ${d.leg2.x} ${d.leg2.y}" fill="none" stroke="#9D5C7A" stroke-width="${strokeW}" stroke-dasharray="${dashScale} ${dashScale}" />`
      )
      .join('');

    const notchMarks = (piece.notches || [])
      .slice(0, 8)
      .map((n) => `<circle cx="${n.x}" cy="${n.y}" r="${(2.6 / Math.max(0.05, scale)).toFixed(2)}" fill="#7C3F5B" />`)
      .join('');

    const foldLine =
      piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd
        ? `<line x1="${piece.foldEdgeStart.x}" y1="${piece.foldEdgeStart.y}" x2="${piece.foldEdgeEnd.x}" y2="${piece.foldEdgeEnd.y}" stroke="#7C3F5B" stroke-width="${(2 / Math.max(0.05, scale)).toFixed(2)}" />`
        : '';

    pieceGroups.push(`
      <g>
        <g transform="translate(${offsetX.toFixed(1)}, ${offsetY.toFixed(1)}) scale(${scale.toFixed(4)})">
          <path d="${piece.seamAllowancePathD || piece.pathD}" fill="${fillTint}" stroke="#9D5C7A" stroke-width="${strokeW}" stroke-dasharray="${dashScale} ${dashScale}" />
          <path d="${piece.pathD}" fill="none" stroke="#271C24" stroke-width="${strokeW}" />
          <line x1="${piece.grainlineStart.x}" y1="${piece.grainlineStart.y}" x2="${piece.grainlineEnd.x}" y2="${piece.grainlineEnd.y}" stroke="#B07D95" stroke-width="${(1.1 / Math.max(0.05, scale)).toFixed(2)}" opacity="0.85" />
          ${foldLine}
          ${dartLines}
          ${notchMarks}
        </g>
        <text x="${(offsetX + drawW / 2).toFixed(1)}" y="${(offsetY + drawH + 15).toFixed(1)}" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="600" fill="#271C24" text-anchor="middle">${escapeXml(piece.name.slice(0, 24))}</text>
      </g>`);
  });

  // Render stitch/join connector lines between adjacent pieces or highlight seam edge on a single piece
  const stitchOverlays: string[] = [];
  if (count >= 2) {
    for (let i = 0; i < count - 1; i++) {
      const a = slotCenters[i];
      const b = slotCenters[i + 1];
      const x1 = a.x + a.scaleW * 0.48;
      const x2 = b.x - b.scaleW * 0.48;
      const midX = (x1 + x2) / 2;
      const yTop = Math.min(a.y - a.scaleH * 0.35, b.y - b.scaleH * 0.35);
      const yBot = Math.max(a.y + a.scaleH * 0.35, b.y + b.scaleH * 0.35);
      const midY = (yTop + yBot) / 2;

      stitchOverlays.push(`
        <g>
          <line x1="${midX.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${midX.toFixed(1)}" y2="${yBot.toFixed(1)}" stroke="#9D5C7A" stroke-width="2" stroke-dasharray="5 3" />
          <path d="M ${x1.toFixed(1)} ${(midY - 10).toFixed(1)} L ${(midX - 4).toFixed(1)} ${(midY - 10).toFixed(1)} M ${x2.toFixed(1)} ${(midY + 10).toFixed(1)} L ${(midX + 4).toFixed(1)} ${(midY + 10).toFixed(1)}" stroke="#7C3F5B" stroke-width="1.5" />
          <circle cx="${midX.toFixed(1)}" cy="${(yTop + 8).toFixed(1)}" r="3.2" fill="#9D5C7A" stroke="#FFFFFF" stroke-width="1.2" />
          <circle cx="${midX.toFixed(1)}" cy="${(yBot - 8).toFixed(1)}" r="3.2" fill="#9D5C7A" stroke="#FFFFFF" stroke-width="1.2" />
        </g>
      `);
    }
  } else if (slotCenters[0]) {
    const c = slotCenters[0];
    const hint = step.stitchEdgeHint || 'perimeter';
    if (hint === 'top') {
      const y = c.y - c.scaleH / 2 + 6;
      stitchOverlays.push(
        `<line x1="${(c.x - c.scaleW * 0.45).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(c.x + c.scaleW * 0.45).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#9D5C7A" stroke-width="2.2" stroke-dasharray="5 3" />`
      );
    } else if (hint === 'bottom') {
      const y = c.y + c.scaleH / 2 - 6;
      stitchOverlays.push(
        `<line x1="${(c.x - c.scaleW * 0.45).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(c.x + c.scaleW * 0.45).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#9D5C7A" stroke-width="2.2" stroke-dasharray="5 3" />`
      );
    } else {
      stitchOverlays.push(
        `<circle cx="${(c.x - c.scaleW * 0.35).toFixed(1)}" cy="${(c.y - c.scaleH * 0.2).toFixed(1)}" r="3.2" fill="#9D5C7A" stroke="#FFFFFF" stroke-width="1.2" />
         <circle cx="${(c.x + c.scaleW * 0.35).toFixed(1)}" cy="${(c.y + c.scaleH * 0.2).toFixed(1)}" r="3.2" fill="#9D5C7A" stroke="#FFFFFF" stroke-width="1.2" />`
      );
    }
  }

  const caption =
    step.actionCaption ||
    (proficiencyLevel <= 3
      ? 'Match notches & pin pretty sides together before stitching'
      : `Step ${step.stepNumber} · Seam alignment schematic`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%">
  <defs>
    <pattern id="stepGrid_${step.stepNumber}" width="18" height="18" patternUnits="userSpaceOnUse">
      <path d="M 18 0 L 0 0 0 18" fill="none" stroke="#F1E8ED" stroke-width="0.7" />
    </pattern>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#FDFBFC" stroke="#EADFE6" stroke-width="1.2" />
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="9" fill="url(#stepGrid_${step.stepNumber})" />
  <text x="14" y="21" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="600" fill="#7C3F5B">STEP ${String(step.stepNumber).padStart(2, '0')} · ${escapeXml(step.title.slice(0, 34).toUpperCase())}</text>
  <line x1="14" y1="29" x2="${width - 14}" y2="29" stroke="#EADFE6" stroke-width="1" />
  ${pieceGroups.join('\n')}
  ${stitchOverlays.join('\n')}
  <text x="${width / 2}" y="${height - 12}" font-family="Plus Jakarta Sans, sans-serif" font-size="9" font-weight="500" fill="#6E5A67" text-anchor="middle">${escapeXml(caption.slice(0, 64))}</text>
</svg>`;
}

/** A conservative, grain-aligned cutting layout. Each material gets its own length of fabric. */
export function planCuttingLayout(pieces: PatternPiece[], fabricWidthMm = 1400) {
  const gap = 8;
  return [...new Set(pieces.map(piece => piece.fabricZone))].map(zone => {
    let x = gap, y = gap, rowHeight = 0;
    const placements: Array<{ piece: PatternPiece; x: number; y: number }> = [];
    for (const piece of pieces.filter(p => p.fabricZone === zone)) {
      const points = piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : piece.verticesMm;
      const left = Math.min(0, ...points.map(p => p.x));
      const top = Math.min(0, ...points.map(p => p.y));
      const width = Math.max(piece.widthMm, ...points.map(p => p.x)) - left;
      const height = Math.max(piece.heightMm, ...points.map(p => p.y)) - top;
      for (let copy = 0; copy < piece.cutQty; copy++) {
        if (x > gap && x + width + gap > fabricWidthMm) {
          x = gap;
          y += rowHeight + gap;
          rowHeight = 0;
        }
        placements.push({ piece, x: x-left, y: y-top });
        x += width + gap;
        rowHeight = Math.max(rowHeight, height);
      }
    }
    return { zone, placements, lengthMm: Math.ceil(y + rowHeight + gap) };
  });
}

export function buildCuttingLayoutSvg(pieces: PatternPiece[], fabricWidthMm = 1400): string {
  const rows = planCuttingLayout(pieces, fabricWidthMm);
  const layers: string[] = [];
  let y = 0;
  for (const row of rows) {
    const titleHeight = 42;
    layers.push(`<g transform="translate(0 ${y})"><text x="8" y="25" font-family="sans-serif" font-size="18" fill="#62394F">${escapeXml(row.zone)} · ${fabricWidthMm} mm fabric width · ${row.lengthMm} mm layout</text><g transform="translate(0 ${titleHeight})"><rect width="${fabricWidthMm}" height="${row.lengthMm}" fill="#FDFBFC" stroke="#C9B6C3" stroke-width="2"/>`);
    for (const {piece, x, y: pieceY} of row.placements) {
      layers.push(`<g transform="translate(${x.toFixed(2)} ${pieceY.toFixed(2)})"><path d="${piece.seamAllowancePathD || piece.pathD}" fill="#FAF1F5" stroke="#9D5C7A" stroke-width="1.4"/><path d="${piece.pathD}" fill="none" stroke="#271C24" stroke-dasharray="5 4"/><line x1="${piece.grainlineStart.x}" y1="${piece.grainlineStart.y}" x2="${piece.grainlineEnd.x}" y2="${piece.grainlineEnd.y}" stroke="#7C3F5B" stroke-width="1.5"/><text x="${piece.widthMm/2}" y="${piece.heightMm/2}" text-anchor="middle" font-size="${Math.min(13, Math.max(3, piece.widthMm / (piece.name.length * 0.55)))}" fill="#271C24">${escapeXml(piece.name)}</text></g>`);
    }
    layers.push('</g></g>');
    y += titleHeight + row.lengthMm + 20;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fabricWidthMm} ${Math.max(1,y)}" width="100%" height="100%">${layers.join('')}</svg>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
