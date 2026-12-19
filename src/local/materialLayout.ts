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
export type PrintRepeat = { across: number; along: number };
export function planCuttingLayout(pieces: PatternPiece[], fabricWidthMm = 1400, repeat?: PrintRepeat) {
  const gap = 8;
  // Snap the open-cloth bounding corners to repeat boundaries. Keep the marked
  // grain direction even when mirroring. This reserves the same motif phase at
  // each corner. The maker must still register specific motifs at curved seams.
  const align = (n: number, pitch?: number) => pitch ? Math.ceil(n / pitch) * pitch : n;
  return [...new Set(pieces.map(materialGroup))].map((zone) => {
    const stock = pieces.filter(piece => materialGroup(piece) === zone);
    const copies = stock.flatMap(piece => {
      const points = piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : piece.verticesMm;
      const dx = piece.grainlineEnd.x - piece.grainlineStart.x, dy = piece.grainlineEnd.y - piece.grainlineStart.y;
      const length = Math.hypot(dx, dy), u = length ? dx / length : 0, v = length ? dy / length : 1;
      return Array.from({length:piece.cutQty},(_,copy) => {
        const flipped = Boolean(piece.flipForLayout) !== Boolean(piece.mirror && copy % 2);
        const sign = flipped ? -1 : 1;
        const orientation:LayoutMatrix = [sign * v, u, -sign * u, v, 0, 0];
        const fold = piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd
          ? combine(orientation, reflection(piece.foldEdgeStart,piece.foldEdgeEnd)) : undefined;
        const original = points.map(p => transformPoint(p,orientation));
        const box = bounds(fold ? [...original,...points.map(p=>transformPoint(p,fold))] : original);
        return {piece,copy,orientation,fold,box,width:box.right-box.left,height:box.bottom-box.top};
      });
    });
    function place(list:typeof copies, reuse:boolean) {
      const rows:{y:number;used:number;height:number}[]=[];
      const placements:LayoutPlacement[]=[];
      for(const item of list){
        const {piece,copy,orientation,fold,box,width,height}=item;
        const fits=(row:typeof rows[number])=>row.used+width<=fabricWidthMm+1e-6;
        let row=reuse?rows.find(r=>fits(r)&&height<=r.height+1e-7):rows.at(-1);
        if(!row || !fits(row)){
          const last=rows.at(-1);
          row={y:last?align(last.y+last.height+gap,repeat?.along):0,used:0,height:0};
          rows.push(row);
        }
        const x=row.used,y=row.y;
        const tx=x-box.left,ty=y-box.top;
        // Preserve the translation in a reflection about an off-origin fold.
        const translate=(m:LayoutMatrix):LayoutMatrix=>[m[0],m[1],m[2],m[3],m[4]+tx,m[5]+ty];
        placements.push({piece,copy,x:tx,y:ty,transform:translate(orientation),
          unfolded:fold&&translate(fold),bounds:{left:x,right:x+width,top:y,bottom:y+height}});
        row.used=align(row.used+width+gap,repeat?.across);
        row.height=Math.max(row.height,height);
      }
      const last=rows.at(-1);
      return {zone,placements,lengthMm:last?Math.ceil(last.y+last.height):0};
    }
    const current=place(copies,false);
    if(!stock.every(p=>p.geometry))return current;
    // The alternate plan reuses shelves without changing grain, nap,
    // mirror, cut count or spacing. Keep the shorter verified plan.
    const sorted=[...copies].sort((a,b)=>b.height-a.height||b.width-a.width);
    const compact=place(sorted,true);
    return compact.lengthMm<current.lengthMm?compact:current;
  });
}
