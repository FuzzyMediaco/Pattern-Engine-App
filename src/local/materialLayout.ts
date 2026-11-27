import type { PatternPiece, Point2D } from '../types/pattern';

export type LayoutMatrix = [number, number, number, number, number, number];
export function transformPoint(p: Point2D, [a, b, c, d, e, f]: LayoutMatrix) {
  return { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f };
}
function combine(m: LayoutMatrix, n: LayoutMatrix): LayoutMatrix {
  const [a, b, c, d, e, f] = m,
    [u, v, w, x, y, z] = n;
  return [
    a * u + c * v,
    b * u + d * v,
    a * w + c * x,
    b * w + d * x,
    a * y + c * z + e,
    b * y + d * z + f,
  ];
}
function reflection(from: Point2D, to: Point2D): LayoutMatrix {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    len = Math.hypot(dx, dy) || 1,
    u = dx / len,
    v = dy / len;
  const a = 2 * u * u - 1,
    b = 2 * u * v,
    d = 2 * v * v - 1;
  return [a, b, b, d, from.x - a * from.x - b * from.y, from.y - b * from.x - d * from.y];
}
const bounds = (points: Point2D[]) => ({
  left: Math.min(...points.map((p) => p.x)),
  right: Math.max(...points.map((p) => p.x)),
  top: Math.min(...points.map((p) => p.y)),
  bottom: Math.max(...points.map((p) => p.y)),
});
export interface LayoutPlacement {
  piece: PatternPiece;
  copy: number;
  x: number;
  y: number;
  transform: LayoutMatrix;
  unfolded?: LayoutMatrix;
  bounds: ReturnType<typeof bounds>;
}

/** Pack the cut shapes on opened cloth with the lengthwise grain parallel to
 * the selvedge. Reserve the reflected second half of every on-fold template. */
export const materialGroup = (piece: PatternPiece) => piece.materialGroup || piece.fabricZone;
export function planCuttingLayout(pieces: PatternPiece[], fabricWidthMm = 1400) {
  const gap = 8;
  return [...new Set(pieces.map(materialGroup))].map((zone) => {
    let x = 0,
      y = 0,
      rowHeight = 0;
    const placements: LayoutPlacement[] = [];
    for (const p of pieces.filter((p) => materialGroup(p) === zone)) {
      const points = p.seamAllowanceVerticesMm?.length ? p.seamAllowanceVerticesMm : p.verticesMm;
      const dx = p.grainlineEnd.x - p.grainlineStart.x,
        dy = p.grainlineEnd.y - p.grainlineStart.y;
      const length = Math.hypot(dx, dy),
        u = length ? dx / length : 0,
        v = length ? dy / length : 1;
      for (let copy = 0; copy < p.cutQty; copy++) {
        const sign = p.mirror && copy % 2 ? -1 : 1;
        const orientation: LayoutMatrix = [sign * v, u, -sign * u, v, 0, 0];
        const fold =
          p.cutOnFold && p.foldEdgeStart && p.foldEdgeEnd
            ? combine(orientation, reflection(p.foldEdgeStart, p.foldEdgeEnd))
            : undefined;
        const orig = points.map((q) => transformPoint(q, orientation));
        const box = bounds(fold ? [...orig, ...points.map((q) => transformPoint(q, fold))] : orig);
        const width = box.right - box.left,
          height = box.bottom - box.top;
        if (x > 0 && x + width > fabricWidthMm + 1e-6) {
          x = 0;
          y += rowHeight + gap;
          rowHeight = 0;
        }
        const tx = x - box.left,
          ty = y - box.top;
        orientation[4] += tx;
        orientation[5] += ty;
        if (fold) {
          fold[4] += tx;
          fold[5] += ty;
        }
        placements.push({
          piece: p,
          copy,
          x: tx,
          y: ty,
          transform: orientation,
          unfolded: fold,
          bounds: { left: x, right: x + width, top: y, bottom: y + height },
        });
        x += width + gap;
        rowHeight = Math.max(rowHeight, height);
      }
    }
    return { zone, placements, lengthMm: Math.ceil(y + rowHeight) };
  });
}
