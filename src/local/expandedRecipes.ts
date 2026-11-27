import type { ConfirmedDraftSpec, Point2D } from '../types/pattern';
import { computeEdgeArcLength } from './geometryTools';
import { block, ellipse, mate, mm, pt, rect, step, type Block, type Plan } from './blocks';
import { line, rim, type GraphBuilder } from './graphBuilder';
import { isExpanded, type ExpandedId } from './expandedInfo';

type Side = { piece: Block; copy: number; start: number; end: number };
const side = (piece: Block, start: number, end: number, copy = 0): Side => ({
  piece,
  copy,
  start,
  end,
});
const edgeRef = (s: Side) => rim(s.piece.pieceKey, s.copy, s.start, s.end);
type Replay = (graph: GraphBuilder) => void;
type Material = Block['fabricZone'];

// Each recipe records sewing operations once. The same operation supplies the
// template pair, the actual guide step and the verification graph for every size.
class Operations {
  readonly plan: Plan = { blocks: [], steps: [], notions: [], cutting: [] };
  readonly verify: Replay[] = [];
  private number = 0;
  constructor(readonly spec: ConfirmedDraftSpec) {}
  cut(key: string, name: string, points: Point2D[], qty = 1, material: Material = 'Main') {
    const piece = block(key, name, points, qty, material);
    this.plan.blocks.push(piece);
    return piece;
  }
  sew(title: string, text: string, pieces: Block[]) {
    step(this.plan, title, text, [...new Set(pieces.map((p) => p.pieceKey))]);
    return title;
  }
  join(title: string, label: string, a: Side, b: Side, orientation: 'same' | 'opposite' = 'opposite') {
    const n = ++this.number;
    // The public seam index uses vertex indices without a copy dimension. Keep
    // labels distinct when two physical copies share a template.
    mate(
      a.piece,
      label + ' ' + n + ' A',
      a.start % a.piece.verticesMm.length,
      a.end % a.piece.verticesMm.length,
      b.piece,
      label + ' ' + n + ' B',
      b.start % b.piece.verticesMm.length,
      b.end % b.piece.verticesMm.length,
    );
    this.verify.push((g) => g.join(label, edgeRef(a), edgeRef(b), title, { orientation }));
  }
  opening(title: string, label: string, s: Side, min: number) {
    this.verify.push((g) => g.opening(label, [edgeRef(s)], min, title));
  }
  finish(
    title: string,
    label: string,
    s: Side,
    kind: 'opening' | 'hem' | 'finish' | 'fold',
    allowance?: number,
  ) {
    this.verify.push((g) => g.finish(edgeRef(s), kind, label, title, allowance));
  }
  span(label: string, target: number, s: Side) {
    this.verify.push((g) => g.dimension(label, target, [{ ref: edgeRef(s) }]));
  }
  chord(label: string, target: number, s: Block, a: number, b: number) {
    // Use points measured on the emitted piece. Cubic/fillet contours may differ
    // from the construction polygon, so only use marked extremities for calipers.
    this.verify.push((g) => {
      const p = g.p(s.pieceKey);
      g.dimension(label, target, [{ ref: line(s.pieceKey, 0, [p.verticesMm[a], p.verticesMm[b]]) }]);
    });
  }
  notion(item: string, spec: string, quantity = '1') {
    this.plan.notions.push({ item, spec, quantity });
  }
}

function gapWidth(length: number, minimum = 50) {
  if (length < minimum + 18)
    throw new Error('This seam is too short for the turning opening. Increase the project size.');
  return Math.min(length - 18, Math.max(minimum, Math.min(190, length * 0.42)));
}

// A reversible shell with an opening cut into a straight run. The split points
// are real printed construction vertices and referenced by the opening mark.
function turned(
  m: Operations,
  outline: Point2D[],
  start: number,
  label: string,
  second: string,
  fill = false,
) {
  const a = outline[start],
    b = outline[(start + 1) % outline.length];
  const length = Math.hypot(b.x - a.x, b.y - a.y),
    gap = gapWidth(length);
  const t = (1 - gap / length) / 2;
  const at = (u: number) => pt(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
  const firstMark = at(t);
  const lastMark = pt(firstMark.x + gap * (b.x-a.x)/length, firstMark.y + gap * (b.y-a.y)/length);
  const pts = [...outline.slice(0, start + 1), firstMark, lastMark, ...outline.slice(start + 1)];
  const face = m.cut('face', label, pts),
    lining = m.cut('reverse', second, pts, 1, fill ? 'Main' : 'Lining');
  const turnSide = side(face, start + 1, start + 2),
    outlineEnd = pts.length;
  const prep = m.sew(
    'Mark the turning opening',
    `Transfer both ends of the ${mm(gap)} opening to both pieces. Put the right sides (the sides to show) together and line up all matching edges.`,
    [face, lining],
  );
  m.opening(prep, 'Turning gap', turnSide, 50);
  const seam = m.sew(
    'Sew the shell',
    'Starting at one opening mark, stitch around the joined edges to the other mark. Backstitch at the marks. Trim corners or clip curved seam allowances without cutting the thread.',
    [face, lining],
  );
  // Do not repeat the whole seam as independent straight-edge joins.
  m.join(
    seam,
    'Shell perimeter outside the opening',
    side(face, start + 2, start + 1 + outlineEnd),
    side(lining, start + 2, start + 1 + outlineEnd),
    'same',
  );
  m.sew(
    fill ? 'Turn and fill' : 'Turn and press',
    fill
      ? 'Turn the shell through the gap. Feed small amounts of washable filling into the far end first and distribute it evenly. Keep the seam allowances at the gap free of filling.'
      : 'Turn the shell through the gap. Gently work out the ends with a blunt tool. Press the opening allowances inward so the two edges meet.',
    [face, lining],
  );
  const close = m.sew(
    'Close the turning gap',
    fill
      ? 'Fold both allowances inward. Ladder-stitch the edges by hand, taking small alternating bites in the folds. Check the closure and all seam junctions.'
      : 'Close the gap by ladder-stitching the turned-in edges. Topstitch around the finished piece, keeping the spacing even.',
    [face, lining],
  );
  m.join(close, 'Closed turning gap', turnSide, side(lining, start + 1, start + 2), 'same');
  if (fill)
    m.notion(
      'Washable toy filling',
      'Add in small portions until the shape is evenly supported.',
      'As needed',
    );
  return { face, lining, pts };
}

function flatArticle(m: Operations, id: 'placemat' | 'cozy' | 'headband' | 'wrap-belt' | 'snake') {
  const { width: w, height: h } = m.spec.scaleMm;
  if (id === 'placemat' || id === 'cozy') {
    const { face, lining } = turned(
      m,
      rect(w, h),
      2,
      id === 'cozy' ? 'Outer wrap' : 'Upper face',
      'Reverse face',
    );
    m.span('Finished width', w, side(face, 0, 1));
    m.span('Finished height', h, side(face, 1, 2));
    if (id === 'cozy') {
      const overlap = Math.min(45, w * 0.16);
      const fastenerWidth = Math.min(25, overlap - 5);
      m.notion(
        'Sew-on hook-and-loop tape',
        `One mating pair ${mm(fastenerWidth)} wide × ${mm(h * 0.55)} long`,
      );
      m.sew(
        'Fit the wrap fastening',
        `Place the wrap around the cool press with its ends meeting beside the handle. Allow ${mm(overlap)} overlap. Stitch one tape to the outside of one end and its mate to the lining of the other. Check the handle, spout and lid are clear before use.`,
        [face, lining],
      );
    }
    return;
  }
  if (w < h * 2.2)
    throw new Error('The finished length must exceed 2.2 times the widest panel dimension.');
  if (id === 'snake') {
    // Points are clockwise from the nose. Between vertices 3 and 4 the
    // longitudinal belly seam stays straight for the filling opening.
    const snake = [
      pt(h * 0.5, 0),
      pt(h * 0.83, w * 0.035),
      pt(h, w * 0.09),
      pt(h * 0.91, w * 0.165),
      pt(h * 0.82, w * 0.53),
      pt(h * 0.71, w * 0.75),
      pt(h * 0.55, w * 0.96),
      pt(h * 0.5, w),
      pt(h * 0.43, w * 0.96),
      pt(h * 0.29, w * 0.75),
      pt(h * 0.18, w * 0.53),
      pt(h * 0.09, w * 0.165),
      pt(0, w * 0.09),
      pt(h * 0.17, w * 0.035),
    ];
    const { face } = turned(m, snake, 3, 'Snake upper body', 'Snake belly', true);
    // These are laid-flat shell measures; filling changes the final cross-section.
    m.chord('Laid-flat shell length', w, face, 0, 9);
    m.chord('Laid-flat head width', h, face, 2, 14);
    m.plan.cutting.push(
      'The long dimension is the laid-flat nose-to-tail length. Embroider the eyes on the upper piece before closing the shell. Filling changes its girth and length.',
    );
    return;
  }
  const half = h / 2,
    tie = Math.min(w * 0.19, Math.max(2 * h, w * 0.115));
  const outline = [
    pt(half, 0),
    pt(h * 0.69, tie * 0.35),
    pt(h, tie),
    pt(h, w - tie),
    pt(h * 0.69, w - tie * 0.35),
    pt(half, w),
    pt(h * 0.31, w - tie * 0.35),
    pt(0, w - tie),
    pt(0, tie),
    pt(h * 0.31, tie * 0.35),
  ];
  const { face, lining } = turned(
    m,
    outline,
    2,
    id === 'headband' ? 'Headband face' : 'Belt face',
    'Reverse band',
  );
  m.chord('Finished end-to-end length', w, face, 0, 7);
  m.chord('Finished band width', h, face, 2, 10);
  m.sew(
    'Tie and check the band',
    id === 'headband'
      ? 'Place the centre of the band against the head and tie the tapered ends. Check that the knot holds without pressure.'
      : 'Wrap the belt around the waist and cross the tapered ends. Tie a comfortable knot. Check the tails remain long enough for the chosen wrap.',
    [face, lining],
  );
}

function rodPocket(m: Operations) {
  const { width: w, height: h } = m.spec.scaleMm;
  const channel = Math.min(50, h * 0.16);
  const gap = gapWidth(w);
  const xa = (w - gap) / 2,
    xb = (w + gap) / 2;
  const shape = [
    pt(0, 0),
    pt(w, 0),
    pt(w, channel),
    pt(w, h),
    pt(xb, h),
    pt(xa, h),
    pt(0, h),
    pt(0, channel),
  ];
  const f = m.cut('face', 'Curtain outer panel', shape),
    l = m.cut('lining', 'Curtain lining', shape, 1, 'Lining');
  const prep = m.sew(
    'Finish the rod openings',
    `Mark a ${mm(channel)} rod channel at the top of each side. On both panels, finish the side allowances within the marked openings, fold them to the wrong side and edge-stitch. This leaves a rod entry at each side.`,
    [f, l],
  );
  for (const p of [f, l]) {
    m.finish(prep, 'Right rod entry', side(p, 1, 2), 'opening');
    m.finish(prep, 'Left rod entry', side(p, 7, 8), 'opening');
  }
  const sew = m.sew(
    'Stitch the lined panel',
    `With right sides together sew the top and the side and bottom edges, skipping the two rod openings and the ${mm(gap)} turning gap between the marks at the bottom.`,
    [f, l],
  );
  m.join(sew, 'Curtain top seam', side(f, 0, 1), side(l, 0, 1), 'same');
  m.join(sew, 'Right side and bottom corner', side(f, 2, 4), side(l, 2, 4), 'same');
  m.join(sew, 'Left side and bottom corner', side(f, 5, 7), side(l, 5, 7), 'same');
  m.opening(sew, 'Bottom turning gap', side(f, 4, 5), 50);
  const close = m.sew(
    'Turn and close the hem',
    'Trim the corners, turn the panel through the lower gap, press the edges and ladder-stitch the bottom gap closed.',
    [f, l],
  );
  m.join(close, 'Bottom turning gap closure', side(f, 4, 5), side(l, 4, 5), 'same');
  const stitch = m.sew(
    'Sew the rod channel',
    `Stitch a horizontal line through both layers between the lower ends of the side openings, ${mm(channel)} below the top edge. Pass the rod through the channel. Verify the openings slide freely.`,
    [f, l],
  );
  m.verify.push((g) =>
    g.join(
      'Lower rod-channel stitching',
      line('face', 0, [g.p('face').verticesMm[7], g.p('face').verticesMm[2]]),
      line('lining', 0, [g.p('lining').verticesMm[7], g.p('lining').verticesMm[2]]),
      stitch,
      { orientation: 'same' },
    ),
  );
  m.span('Finished curtain width', w, side(f, 0, 1));
  m.span('Finished curtain drop', h, side(f, 1, 3));
}

function tube(m: Operations) {
  const { width: length, height: diameter } = m.spec.scaleMm,
    circle = ellipse(diameter, diameter, 96);
  const cap = m.cut('cap', 'Round end cap', circle, 2);
  const quarter = computeEdgeArcLength(circle, 0, 24),
    circumference = quarter * 4;
  const gap = gapWidth(length),
    low = (length - gap) / 2,
    high = (length + gap) / 2;
  const pts = [
    ...Array.from({ length: 5 }, (_, i) => pt(i * quarter, 0)),
    pt(circumference, low),
    pt(circumference, high),
    ...Array.from({ length: 5 }, (_, i) => pt((4 - i) * quarter, length)),
    pt(0, high),
    pt(0, low),
  ];
  const wall = m.cut('wall', 'Cylindrical shell', pts);
  const t = m.sew(
    'Sew the cylinder wall',
    `Fold the wall right sides together along its length. Sew the long edges from each end up to the turning marks. Leave ${mm(gap)} open between the marks.`,
    [wall],
  );
  m.join(t, 'Cylinder side above gap', side(wall, 4, 5), side(wall, 13, 14));
  m.join(t, 'Cylinder side below gap', side(wall, 6, 7), side(wall, 11, 12));
  m.opening(t, 'Body turning gap', side(wall, 5, 6), 50);
  const caps = m.sew(
    'Set the round caps',
    'Match the four quarter marks of each cap to the four marks around a wall end. Sew each cap into its ring without stretching either edge. Clip the curved allowances, keeping the stitching intact.',
    [wall, cap],
  );
  for (let i = 0; i < 4; i++) {
    m.join(
      caps,
      'Near cap quarter ' + (i + 1),
      side(wall, i, i + 1),
      side(cap, 24 * i, 24 * (i + 1), 0),
    );
    m.join(
      caps,
      'Far cap quarter ' + (i + 1),
      side(wall, 7 + i, 8 + i),
      side(cap, 24 * i, 24 * (i + 1), 1),
    );
  }
  m.notion('Cushion filling', 'Washable loose filling, added through the marked gap', 'As needed');
  const finish = m.sew(
    'Turn, fill and close',
    'Turn through the marked opening and smooth the circular seams. Fill both ends first, distributing filling evenly. Fold in the marked allowances and ladder-stitch the side opening closed.',
    [wall, cap],
  );
  m.join(finish, 'Closed cylinder turning gap', side(wall, 5, 6), side(wall, 12, 13));
  m.span('Finished axial length', length, side(wall, 4, 7));
  m.chord('Cap diameter', diameter, cap, 0, 48);
}

function boxCover(m: Operations) {
  const { width: w, height: h, depth: d } = m.spec.scaleMm;
  if (!d || d < 20) throw new Error('Enter a finished cushion thickness of at least 20 mm.');
  const a = m.spec.seamAllowanceMm,
    margin = Math.max(2 * a, Math.min(w * 0.11, 35));
  const top = m.cut('top', 'Upper cushion panel', [
    pt(0, 0),
    pt(margin, 0),
    pt(w - margin, 0),
    pt(w, 0),
    pt(w, h),
    pt(0, h),
  ]);
  const base = m.cut('bottom', 'Lower cushion panel', rect(w, h));
  const far = m.cut('rear-wall', 'Zipper edge band', [
    pt(0, 0),
    pt(margin, 0),
    pt(w - margin, 0),
    pt(w, 0),
    pt(w, d),
    pt(0, d),
  ]);
  const near = m.cut('front-wall', 'Front edge band', rect(w, d));
  const ends = m.cut('side-wall', 'Side edge band', rect(h, d), 2);
  const width = w - 2 * margin;
  if (width < 50) throw new Error('The back edge needs a zipper opening of at least 50 mm.');
  m.notion('Closed-end coil zipper', `Teeth length ${mm(width)} between the two opening marks`);
  const zipper = m.sew(
    'Fit the cushion zipper',
    `Baste the top panel to the rear band between the zipper marks. Sew the short sections beyond the marks normally, press the seam open, centre the ${mm(width)} zipper behind it and stitch both tapes. Remove the basting and leave the zipper open.`,
    [top, far],
  );
  for (let i = 0; i < 3; i++)
    m.join(
      zipper,
      ['Rear corner before zipper', 'Zipper tape line', 'Rear corner after zipper'][i],
      side(top, i, i + 1),
      side(far, i, i + 1),
      'same',
    );
  m.opening(zipper, 'Opening for turning and inserting the pad', side(top, 1, 2), 50);
  const walls = m.sew(
    'Build the four-sided band',
    'Arrange rear, right, front and left bands in that order. Join their short ends into a ring. Stop precisely on the marked stitch lines at the corners and press allowances apart.',
    [far, near, ends],
  );
  const strips = [far, ends, near, ends],
    copies = [0, 0, 0, 1];
  const rightIdx = (p: Block) => (p === far ? 3 : 1),
    bottomIdx = (p: Block) => (p === far ? 4 : 2);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      p = strips[i],
      q = strips[j];
    m.join(
      walls,
      'Band corner ' + (i + 1),
      side(p, rightIdx(p), rightIdx(p) + 1, copies[i]),
      side(q, q.verticesMm.length - 1, q.verticesMm.length, copies[j]),
    );
  }
  const attach = m.sew(
    'Set the cushion panels',
    'Match each band seam to a corner mark. Sew the other three upper edges, pivoting with the needle down at each corner. Sew all four lower edges to the base. Keep the zipper open for turning.',
    [top, base, far, near, ends],
  );
  for (let i = 0; i < 4; i++) {
    const strip = strips[i],
      k = bottomIdx(strip),
      cp = copies[i];
    m.join(attach, 'Bottom to band ' + (i + 1), side(base, i, i + 1), side(strip, k, k + 1, cp));
    if (i > 0) m.join(attach, 'Top to band ' + (i + 1), side(top, i + 2, i + 3), side(strip, 0, 1, cp));
  }
  m.sew(
    'Turn and fit the cushion',
    'Clip excess fabric beside the corners, turn the cover through the open zipper and ease out the corners. Fold the pad gently to insert it, then smooth the band and close the zipper.',
    [top, base, far],
  );
  m.span('Finished cushion width', w, side(base, 0, 1));
  m.span('Finished cushion length', h, side(base, 1, 2));
  m.span('Finished cushion depth', d, side(near, 1, 2));
  m.notion('Cushion pad', `Finished size ${mm(w)} × ${mm(h)} × ${mm(d)}`);
}

function tetrahedron(m: Operations) {
  const { width: a, height: h } = m.spec.scaleMm;
  const apothem = (a * Math.sqrt(3)) / 6,
    slant = Math.hypot(h, apothem);
  const base = m.cut('base', 'Equilateral base', [
    pt(a / 2, 0),
    pt(a, (a * Math.sqrt(3)) / 2),
    pt(0, (a * Math.sqrt(3)) / 2),
  ]);
  const lateral = Math.hypot(slant, a / 2),
    opening = Math.min(lateral * 0.58, 130);
  if (opening < 50)
    throw new Error('Increase the base or height to allow at least 50 mm for turning and filling.');
  const top = pt(a / 2, 0),
    right = pt(a, slant),
    left = pt(0, slant);
  const low = (1 - opening / lateral) / 2,
    high = 1 - low;
  const between = (from: Point2D, to: Point2D, t: number) =>
    pt(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
  const sidePanel = m.cut(
    'face',
    'Triangular side face',
    [
      top,
      between(top, right, low),
      between(top, right, high),
      right,
      left,
      between(left, top, low),
      between(left, top, high),
    ],
    3,
  );
  const sew = m.sew(
    'Join the three side faces',
    'Join the long side edges with right sides together. Meet precisely at the apex and base stitch marks. On the last join, leave the marked turning gap open. Secure the stitches at both ends of the opening.',
    [sidePanel],
  );
  for (let i = 0; i < 2; i++)
    m.join(sew, 'Side ridge ' + (i + 1), side(sidePanel, 0, 3, i), side(sidePanel, 4, 7, (i + 1) % 3));
  m.join(sew, 'Last ridge above opening', side(sidePanel, 0, 1, 2), side(sidePanel, 6, 7, 0));
  m.join(sew, 'Last ridge below opening', side(sidePanel, 2, 3, 2), side(sidePanel, 4, 5, 0));
  m.opening(sew, 'Stuffing opening on last ridge', side(sidePanel, 1, 2, 2), 50);
  const close = m.sew(
    'Set the triangular base',
    'Place the base against the lower opening. Match each base corner to a ridge, and sew the three base edges separately from stitch mark to stitch mark. Clip bulk outside the corner stitches.',
    [base, sidePanel],
  );
  for (let i = 0; i < 3; i++)
    m.join(close, 'Base edge ' + (i + 1), side(base, i, i + 1), side(sidePanel, 3, 4, i));
  const finish = m.sew(
    'Fill and close the ball',
    'Turn through the ridge opening and work out the corners with a blunt tool. Add small portions of filling, first into each corner and then the centre. Fold both allowances inward and ladder-stitch the turning gap closed.',
    [base, sidePanel],
  );
  m.join(finish, 'Ladder-stitched closing seam', side(sidePanel, 1, 2, 2), side(sidePanel, 5, 6, 0));
  m.notion('Washable fibre filling', 'Break into small tufts before filling.', 'As needed');
  m.span('Finished base edge', a, side(base, 1, 2));
  m.verify.push((g) => {
    // Triangular side-face altitude and base apothem determine the height of
    // a right tetrahedron; this assumes straight faces before stuffing.
    const side = g.p('face'),
      base = g.p('base');
    const sideHeight = side.verticesMm[3].y - side.verticesMm[0].y;
    const baseAltitude = base.verticesMm[1].y - base.verticesMm[0].y;
    const ratio = Math.sqrt(Math.max(0, sideHeight ** 2 - (baseAltitude / 3) ** 2)) / sideHeight;
    g.dimension('Geometric standing height before filling', h, [
      {
        ref: line('face', 0, [side.verticesMm[0], pt(side.verticesMm[0].x, side.verticesMm[3].y)]),
        factor: ratio,
      },
    ]);
  });
}

// A half-annulus avoids unsupported holes in a pattern piece. Two copies
// develop the full brim. Inner and outer arcs remain distinct measured seams.
const arcN = 48;
function halfRing(innerRadius: number, outerRadius: number) {
  const pointAt = (r: number, i: number) =>
    pt(outerRadius + r * Math.cos((i * Math.PI) / arcN), r * Math.sin((i * Math.PI) / arcN));
  return [
    ...Array.from({ length: arcN + 1 }, (_, i) => pointAt(outerRadius, i)),
    ...Array.from({ length: arcN + 1 }, (_, i) => pointAt(innerRadius, arcN - i)),
  ];
}
function hat(m: Operations, beret: boolean) {
  const head = m.spec.measurements?.head;
  if (!head) throw new Error('Enter the measured head circumference for this hat.');
  const { width: diameter, height } = m.spec.scaleMm;
  const inside = head + 8,
    r = inside / (2 * Math.PI),
    R = diameter / 2;
  if (R <= r)
    throw new Error(
      'The brim must extend beyond the fitted head opening.',
    );
  const ringShape = halfRing(r, R);
  const brim = m.cut('rim', beret ? 'Lower crown half-ring' : 'Upper brim half-ring', ringShape, 2);
  const crown = m.cut(
    'crown',
    'Round crown',
    ellipse(beret ? diameter : 2 * r, beret ? diameter : 2 * r, 2 * arcN),
  );
  const innerLen = computeEdgeArcLength(ringShape, arcN + 1, 2 * arcN + 1);
  const c = innerLen * 2;
  const facing = beret ? undefined : m.cut('facing', 'Lower brim half-ring', ringShape, 2, 'Lining');
  const band = m.cut('band', beret ? 'Headband' : 'Crown sidewall', [
    pt(0, 0),
    pt(c / 2, 0),
    pt(c, 0),
    pt(c, beret ? 2 * height : height),
    pt(c / 2, beret ? 2 * height : height),
    pt(0, beret ? 2 * height : height),
  ]);
  const bands = m.sew(
    beret ? 'Make the band and lower crown' : 'Make the crown band and brim rings',
    'Join both half-ring pieces at their straight ends, right sides together. Sew the short ends of the band together and press its seam open.' +
      (facing ? ' Join the two facing halves at their straight ends in the same way.' : ''),
    [brim, band, ...(facing ? [facing] : [])],
  );
  for (const piece of [brim, ...(facing ? [facing] : [])]) {
    for (let i = 0; i < 2; i++)
      m.join(
        bands,
        piece.name + ' radial seam ' + (i + 1),
        side(piece, arcN, arcN + 1, i),
        side(piece, 2 * arcN + 1, 2 * arcN + 2, 1 - i),
      );
  }
  m.join(bands, 'Band back seam', side(band, 2, 3), side(band, 5, 6));
  const top = m.sew(
    'Sew the round crown',
    beret
      ? 'Pin the disk to the outside edge of the lower crown, right sides together. Match the centre and half-circle marks on each side. Stitch and finish the allowances. Turn through the open head ring.'
      : 'Pin the top of the crown band to the round crown, right sides together. Match the marked halves, stitch around and clip the curved allowance. Finish the raw edge.',
    [crown, beret ? brim : band],
  );
  for (let i = 0; i < 2; i++)
    m.join(
      top,
      'Crown half ' + (i + 1),
      side(crown, i * arcN, (i + 1) * arcN),
      beret ? side(brim, 0, arcN, i) : side(band, i, i + 1),
    );
  if (beret) {
    const attach = m.sew(
      'Attach the fitted headband',
      'With right sides together, match the back seam and half marks and join one long edge of the band to the inside ring. Fold the band in half lengthwise to the inside. Turn under the free allowance, cover the first seam and slip-stitch it down.',
      [brim, band],
    );
    for (let i = 0; i < 2; i++) {
      m.join(
        attach,
        'Headband to lower crown half ' + (i + 1),
        side(brim, arcN + 1, 2 * arcN + 1, i),
        side(band, i, i + 1),
      );
      m.verify.push((g) =>
        g.join(
          'Inside band fold closure ' + (i + 1),
          edgeRef(side(band, 3 + i, 4 + i)),
          edgeRef(side(brim, arcN + 1, 2 * arcN + 1, i)),
          attach,
          { overlay: 'b', lane: 'inner headband' },
        ),
      );
    }
    m.verify.push((g) =>
      g.dimension('Finished folded band height', height, [{ ref: rim('band', 0, 2, 3), factor: 0.5 }]),
    );
  } else {
    const sew = m.sew(
      'Face the brim',
      'Place the brim and facing rings right sides together. Match both radial seams and stitch around the outer edge. Clip and grade the allowance, turn the brim out through its centre, press and topstitch.',
      [brim, facing!],
    );
    for (let i = 0; i < 2; i++)
      m.join(
        sew,
        'Brim outer half ' + (i + 1),
        side(brim, 0, arcN, i),
        side(facing!, 0, arcN, i),
        'same',
      );
    const attach = m.sew(
      'Attach and finish the brim',
      'Pin the upper brim to the lower edge of the crown band with right sides together and sew around the head opening. Turn the facing allowance under over that seam and stitch it down from the inside. Press and inspect the completed opening.',
      [band, brim, facing!],
    );
    for (let i = 0; i < 2; i++) {
      m.join(
        attach,
        'Brim to crown half ' + (i + 1),
        side(brim, arcN + 1, 2 * arcN + 1, i),
        side(band, 3 + i, 4 + i),
      );
      m.verify.push((g) =>
        g.join(
          'Covered inner brim seam ' + (i + 1),
          edgeRef(side(facing!, arcN + 1, 2 * arcN + 1, i)),
          edgeRef(side(band, 3 + i, 4 + i)),
          attach,
          { overlay: 'b', lane: 'brim facing' },
        ),
      );
    }
    m.span('Crown sidewall height', height, side(band, 2, 3));
  }
  m.sew(
    'Measure the finished opening',
    `Measure around the stitched head opening. The target is ${mm(inside)}, including 8 mm of wearing ease over the ${mm(head)} head measurement. Try the hat in the chosen fabric before final pressing.`,
    [band, brim],
  );
  m.verify.push((g) =>
    g.dimension('Head circumference plus 8 mm wearing ease', inside, [{ ref: rim('band', 0, 0, 2) }]),
  );
  m.chord('Finished outer diameter', diameter, brim, 0, arcN);
}
function operations(spec: ConfirmedDraftSpec, id: ExpandedId) {
  const m = new Operations(spec);
  switch (id) {
    case 'bolster':
      tube(m);
      break;
    case 'boxed-cushion':
      boxCover(m);
      break;
    case 'curtain':
      rodPocket(m);
      break;
    case 'triangle-ball':
      tetrahedron(m);
      break;
    case 'bucket-hat':
    case 'beret':
      hat(m, id === 'beret');
      break;
    default:
      flatArticle(m, id);
  }
  return m;
}

export function buildExpanded(plan: Plan, spec: ConfirmedDraftSpec, id: string): boolean {
  if (!isExpanded(id)) return false;
  const result = operations(spec, id).plan;
  plan.blocks.push(...result.blocks);
  plan.steps.push(...result.steps);
  plan.cutting.push(...result.cutting);
  plan.notions.push(...result.notions);
  return true;
}
export function declareExpanded(g: GraphBuilder, spec: ConfirmedDraftSpec): boolean {
  if (!isExpanded(spec.constructionId)) return false;
  const m = operations(spec, spec.constructionId);
  m.verify.forEach((replay) => replay(g));
  return true;
}
