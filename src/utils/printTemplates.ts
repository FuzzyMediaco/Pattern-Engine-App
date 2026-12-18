import type { ConstructionMark, PatternPiece, Point2D } from '../types/pattern';

// These pairs are a PDF presentation only. Never replace the physical pattern,
// fabric layout, graph, editable SVG or guide with these shortened paper pieces.
type Label = { x: number; y: number; width: number };

// A curved pattern can have its bounding-box centre completely off the cut.
// Find clearance along horizontal bands of the stitch contour, excluding
// grain, transferred marks and every edge crossing the chosen label band.
export function labelRuns(p: PatternPiece, y: number, half: number, gap: number) {
  const outline = p.verticesMm;
  const intersections: number[] = [];
  const obstacles: [number, number][] = [];
  const runs: [number, number][] = [];
  function exclude(a: Point2D, b: Point2D) {
    if (Math.min(a.y, b.y) > y + half || Math.max(a.y, b.y) < y - half) return;
    const at = (h: number) => a.x + (b.x - a.x) * Math.max(0, Math.min(1, (h - a.y) / (b.y - a.y)));
    const [x0, x1] = a.y === b.y ? [a.x, b.x] : [at(y - half), at(y + half)];
    obstacles.push([Math.min(x0, x1) - gap, Math.max(x0, x1) + gap]);
  }
  outline.forEach((a, j) => {
    const b = outline[(j + 1) % outline.length];
    if (a.y > y !== b.y > y) intersections.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    exclude(a, b);
  });
  exclude(p.grainlineStart, p.grainlineEnd);
  for (const mark of p.constructionMarks ?? [])
    mark.points.slice(1).forEach((b, j) => exclude(mark.points[j], b));
  obstacles.sort((a, b) => a[0] - b[0]);
  intersections.sort((a, b) => a - b);
  for (let j = 1; j < intersections.length; j += 2) {
    let left = intersections[j - 1];
    const right = intersections[j];
    for (const [start, end] of obstacles) {
      if (start >= right) break;
      if (start > left) runs.push([left, start]);
      left = Math.max(left, end);
    }
    if (right > left) runs.push([left, right]);
  }
  return runs;
}

function labelPosition(p: PatternPiece): Label | undefined {
  let best: Label | undefined;
  for (let i = 1; i < 25; i++) {
    const y = (p.heightMm * i) / 25;
    for (const [left, right] of labelRuns(p, y, 10, 3)) {
      const width = right - left;
      if (width > (best?.width ?? 46)) best = { width, x: (right + left) / 2, y: y - 3 };
    }
  }
  return best;
}

const shared = Symbol('sharedPaperTemplate');
type PaperPiece = PatternPiece & {
  [shared]?: { pair: readonly [PatternPiece, PatternPiece]; label: Label };
};

export function paperPair(piece: PaperPiece) {
  return piece[shared]?.pair;
}

export function paperLabel(piece: PaperPiece) {
  if (piece[shared]) return piece[shared].label;
  if (
    !piece.geometry ||
    piece.verticesMm.length > 160 ||
    !piece.verticesMm.length ||
    piece.darts.length ||
    piece.notches.length ||
    (piece.constructionMarks?.length ?? 0) > 32
  )
    return;
  const cx = piece.widthMm / 2;
  if (labelRuns(piece, piece.heightMm / 2, 1, 0).some(([x1, x2]) => cx >= x1 && cx <= x2)) return;
  return labelPosition(piece);
}

function seamLabel(mark: ConstructionMark) {
  return (mark.kind === 'notch' || mark.kind === 'placement') && /^S\d+[ab]?( [AB])?$/.test(mark.label);
}

function geometryKey(piece: PatternPiece) {
  if (
    !piece.geometry ||
    piece.catalogDrawing ||
    !piece.seamAllowancePathD ||
    piece.mirror ||
    piece.cutOnFold ||
    piece.cutQty !== 1 ||
    piece.darts.length ||
    piece.notches.length ||
    piece.gradedContours.length > 1 ||
    piece.widthMm < 84 ||
    (piece.name.length + piece.pieceKey.length + 16) * 2.1 > piece.widthMm
  )
    return;
  const { name, pieceKey, assembly3D, ...printed } = piece;
  // Exact printed stitch/cut paths. Allow numerical noise in calculated points
  // (< one millionth of a millimetre) only. Compare every grainline, notch,
  // material, sewing note, edge, grade and mark direction. The only variable
  // printed text allowed is a pair of short, explicitly mapped seam IDs.
  return JSON.stringify(printed, function (key, value) {
    if (key === 'label' && seamLabel(this)) return value.replace(/^S\d+[ab]?/, 'S');
    return typeof value === 'number' ? Number(value.toFixed(6)) : value;
  });
}

export function reusablePaperTemplates(pieces: PatternPiece[]): PatternPiece[] {
  const templates: PaperPiece[] = [];
  const available = new Map<string, number>();
  for (const piece of pieces) {
    const key = geometryKey(piece);
    const at = key === undefined ? undefined : available.get(key);
    if (key === undefined || at === undefined) {
      if (key) available.set(key, templates.length);
      templates.push(piece);
      continue;
    }
    available.delete(key);
    const label = labelPosition(piece);
    if (!label) {
      templates.push(piece);
      continue;
    }
    const first = templates[at];
    const title = 'Shared ' + (at + 1);
    templates[at] = {
      ...first,
      [shared]: { pair: [first, piece], label },
      name: title,
      cutQty: 2,
      constructionMarks: first.constructionMarks?.map((mark, i) => {
        const second = piece.constructionMarks![i];
        const label = mark.label === second.label ? mark.label : mark.label + '/' + second.label;
        return { ...mark, copy: undefined, label };
      }),
    };
  }
  return templates;
}
