import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import svgpath from 'svgpath';
import { svgPathProperties } from 'svg-path-properties';
import { catalogAnnotationPath, sampleCatalogOutline } from './catalogDrawing';
import { declareJaegerCollar } from './catalogJaegerCollar';
import { declareJaegerPockets } from './catalogJaegerPockets';
import { surface, part } from './catalogSurface';
import { line, type EdgeRef } from './graphBuilder';
import { hasCrossingBoundary, offsetBoundaries } from './offsetBoundaries';
import { normalizeCatalogCut } from './catalogContours';
import type { GraphBuilder } from './graphBuilder';
import type { ConfirmedDraftSpec, PatternPiece, Point2D } from '../types/pattern';

const steps = {
  cut: 'Cut and mark the tailoring layers',
  darts: 'Shape the darts and canvas',
  shell: 'Join the body panels and vents',
  sleeve: 'Construct the two-piece sleeves',
  setting: 'Set the sleeves and support the shoulders',
  facing: 'Join the facings and lining',
  collar: 'Shape and set the two-part collar',
  patch: 'Build and attach the patch pockets',
  chest: 'Work the breast welt pocket',
  inside: 'Work the inside pockets',
  finish: 'Close the lining and finish the jacket',
};
const shell = ['Front', 'Side', 'Back'],
  lining = ['Front Lining', 'Side lining', 'Back lining'];
const arms = ['Topsleeve', 'Undersleeve', 'Topsleeve lining', 'Undersleeve lining'];
const canvas = ['Front canvas', 'Chest Piece', 'Under Collar canvas'];

export function jaegerGuide(pieces: PatternPiece[]) {
  const guide: Array<{ title: string; instruction: string; used: PatternPiece[] }> = [];
  const step = (title: string, instruction: string, ...names: string[]) =>
    guide.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  step(
    steps.cut,
    'Baste a test shell in a fabric of similar weight. Mark the waist, button stance, front dart, roll line, sleeve pitch and vents. Separate the shell, lining, hair canvas and collar felt. Follow the grain arrow on each template. Cut the canvas on the marked line without seam allowance.',
  );
  step(
    steps.darts,
    'Close the front darts from their widest point to each tip. Shape the chest over a tailor’s ham. Match the canvas to each front at the shoulder, armhole and roll line. Baste the chest piece to the front canvas and pad-stitch the lapel over the roll line. Support the shaping on a ham while pressing.',
    'Front',
    ...canvas.slice(0, 2),
  );
  step(
    steps.chest,
    'Work the single breast pocket on the wearer’s left front. Baste the two parallel pocket lines. Fold the welt, sew its long edges at the marked opening and secure the lining bag to the opposite lip. Slash between the seams and clip into the corners. Turn the welt, secure the end triangles and close the bag.',
    'Front',
    'Chest Pocket Welt',
    'Chest Pocket Bag',
  );
  step(
    steps.inside,
    'Make the inside pocket on the wearer’s left facing. Fold the two welts for a double-welt mouth and baste the pocket lining. Stitch the parallel lips, slash and clip to the ends, then turn the welts and secure the triangles. Fold the single bag at its marked line and stitch both sides.',
    'Front Facing',
    'Front Lining',
    'Inner Pocket Bag',
    'Inner Pocket Welt',
    'Front',
  );
  step(
    steps.shell,
    'Join the two backs to the marked vent stop and press open. Turn and press the vent extensions without sewing the opening closed. Join each side panel to its front and back. Match waist marks before joining the shoulders. Compare both sides over the fitting form.',
    ...shell,
    ...lining,
    'Front Facing',
  );
  step(
    steps.patch,
    'Match the patch pocket lining to its shell pocket below the facing turn. Leave a turning opening, stitch around the lower edge and turn. Close the opening and place the pocket on the joined front and side using the original marks. Topstitch the sides and bottom, and reinforce the two upper corners.',
    'Front',
    'Side',
    'Pocket',
    'Pocket Lining',
  );
  step(
    steps.facing,
    'Join the shaped front lining to the facing around the pocket extension, clipping the concave allowance at its marked turns. Assemble the lining back and side panels, leaving room to move. Baste the facing to the matching front edge, clipping into the collar notches before turning.',
    'Front Facing',
    'Front',
    ...lining,
  );
  step(
    steps.collar,
    'Join the stand to the upper collar and press the shaped seam. Pad-stitch the collar canvas to the felt, then fit the felt undercollar to the jacket neck. Match both lapel notches, the shoulder balance marks and centre back. Apply the upper collar to the facing neckline, shape it over the roll and fell the remaining edges.',
    'Collar Stand',
    'Collar',
    'Under Collar',
    'Under Collar canvas',
    'Front',
    'Front Facing',
    'Back',
    'Back lining',
  );
  step(
    steps.sleeve,
    'Join each upper sleeve to its matching undersleeve along the forearm and elbow seams. Keep sleeve vent extensions free below their stop, then fold and secure the cuff at its marked turn. Assemble the lining sleeves with the corresponding shell sleeve as the pitch reference.',
    ...arms,
  );
  step(
    steps.setting,
    'Baste the sleeve into the armhole using the front and back pitch marks. Distribute the declared cap ease above the pitch points, keeping the underarm smooth. Try on both sleeves before permanently stitching. Position shoulder pads and sleeve heads after checking shoulder balance.',
    ...shell,
    ...lining,
    'Front Facing',
    ...arms,
  );
  step(
    steps.finish,
    'Baste the jacket hem to its marked turn. Attach the body and sleeve lining with a movement fold, securing the vent corners separately. Close the lining access opening with a slipstitch. Sew buttonholes and buttons only after confirming fit and button stance on the wearer.',
    ...shell,
    ...lining,
    'Front Facing',
    ...arms,
  );
  return guide;
}

const close = (d: string) => (/z\s*$/i.test(d) ? d : d + ' Z');
type Segment = { start: Point2D; end: Point2D; cmd: string };
function parts(d: string): Segment[] {
  const result: Segment[] = [];
  svgpath(d)
    .abs()
    .unshort()
    .unarc()
    .iterate((s, _i, x, y) => {
      if (s[0] === 'M' || s[0].toUpperCase() === 'Z') return;
      const end =
        s[0] === 'H'
          ? { x: s[1], y }
          : s[0] === 'V'
            ? { x, y: s[1] }
            : { x: Number(s.at(-2)), y: Number(s.at(-1)) };
      result.push({
        start: { x, y },
        end,
        cmd: s[0] === 'H' || s[0] === 'V' ? `L ${end.x} ${end.y}` : s.join(' '),
      });
    });
  return result;
}
function joinPaths(groups: Segment[][]) {
  const segments = groups.flat();
  if (!segments.length) throw Error('No undercollar cut segments.');
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i].end,
      b = segments[(i + 1) % segments.length].start;
    if (Math.hypot(a.x - b.x, a.y - b.y) > 0.1)
      throw Error('The undercollar allowance does not meet its raw-cut edge.');
  }
  const p = segments[0].start;
  return `M ${p.x} ${p.y} ` + segments.map((s) => s.cmd).join(' ') + ' Z';
}

function pieceForLayer(
  p: PatternPiece,
  name: string,
  key: string,
  material: string,
  count: number,
  bias: boolean,
): PatternPiece {
  let stitch = close(p.pathD),
    cut = close(p.seamAllowancePathD);
  if (material === 'canvas') cut = stitch;
  else if (p.name === 'Under Collar') {
    const outlines = p.seamAllowancePathD.match(/M[^M]+/g) || [],
      seam = parts(stitch);
    if (outlines.length !== 2 || seam.length !== 8)
      throw Error('The undercollar cutting contours changed.');
    cut = joinPaths([seam.slice(0, 2), parts(outlines[0]), seam.slice(4, 6), parts(outlines[1])]);
  }
  const zone =
    material === 'canvas'
      ? 'Interfacing'
      : material === 'specialty'
        ? 'Contrast'
        : material === 'lining'
          ? 'Lining'
          : 'Main';
  const label =
    material === 'canvas'
      ? 'hair canvas'
      : material === 'specialty'
        ? 'collar felt'
        : material === 'fabric'
          ? 'shell'
          : material;
  const instructions = `Cut ${count}${count > 1 ? ' mirrored' : ''} from ${label}${bias ? ' on the bias' : ''}${material === 'canvas' ? ', without seam allowance' : ''}`;
  const markup = p.catalogDrawing!.svg.replaceAll(p.pieceKey + '-', key + '-');
  const dom = new DOMParser().parseFromString(markup, 'image/svg+xml'),
    root = dom.documentElement!;
  const ns = 'http://www.w3.org/2000/svg';
  const texts = Array.from(root.getElementsByTagName('text'));
  for (const el of texts) {
    if (/^\s*Cut \d+/i.test(el.textContent || '')) el.textContent = instructions;
    else if (bias && el.textContent?.trim().toLowerCase() === 'grainline') {
      const label = el.getElementsByTagName('tspan')[0];
      if (label) label.textContent = 'Body bias (45° to straight grain)';
    } else if (el.textContent?.trim().toLowerCase() === p.name.toLowerCase()) el.textContent = name;
  }
  let w = p.widthMm,
    h = p.heightMm,
    grainStart = p.grainlineStart,
    grainEnd = p.grainlineEnd,
    notches = p.notches;
  // Place bias canvas diagonally in the real cutting layout, with the warp still vertical.
  if (bias) {
    const angle = -Math.PI / 4,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    const dx = 6,
      dy = w * -sin + 6;
    const rotate = (pt: Point2D) => ({
      x: cos * pt.x - sin * pt.y + dx,
      y: sin * pt.x + cos * pt.y + dy,
    });
    const group = dom.createElementNS(ns, 'g');
    group.setAttribute('transform', `translate(${dx} ${dy}) rotate(-45)`);
    for (const node of Array.from(root.childNodes)) group.appendChild(node);
    root.appendChild(group);
    const transform = (d: string) =>
      svgpath(d).rotate(-45).translate(dx, dy).abs().round(4).toString();
    stitch = transform(stitch);
    cut = transform(cut);
    const center = rotate({
      x: (grainStart.x + grainEnd.x) / 2,
      y: (grainStart.y + grainEnd.y) / 2,
    });
    grainStart = { x: center.x, y: center.y + 20 };
    grainEnd = { x: center.x, y: center.y - 20 };
    notches = p.notches.map((n) => ({ ...n, ...rotate(n), angleDeg: n.angleDeg - 45 }));
    const span = (w + h) * cos + 12;
    w = h = span;
    root.setAttribute('width', String(w));
    root.setAttribute('height', String(h));
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  if (Math.hypot(grainStart.x - grainEnd.x, grainStart.y - grainEnd.y) < 1) {
    const s = parts(stitch);
    if (p.name === 'Side') {
      // Both waist endpoints are original body landmarks. Run the warp up through
      // their midpoint so the side panel hangs lengthwise with the front and back.
      const waist = { x: (s[2].start.x + s[6].start.x) / 2, y: (s[2].start.y + s[6].start.y) / 2 };
      grainStart = { x: waist.x, y: waist.y + 30 };
      grainEnd = { x: waist.x, y: waist.y - 30 };
    } else if (p.name === 'Under Collar') {
      const centre = s[1].start; // The two symmetric back neckline halves meet here.
      grainStart = { x: centre.x, y: centre.y + 6 };
      grainEnd = { x: centre.x, y: centre.y + 24 };
    } else if (p.name === 'Inner Pocket Welt') {
      const x = (s[1].start.x + s[1].end.x) / 2,
        y = (s[0].start.y + s[0].end.y) / 2;
      grainStart = { x: x - 12, y };
      grainEnd = { x: x + 12, y };
    } else throw Error('The tailoring piece needs a declared grain direction: ' + p.name);
  }
  if (
    bias ||
    Math.hypot(p.grainlineStart.x - p.grainlineEnd.x, p.grainlineStart.y - p.grainlineEnd.y) < 1
  ) {
    const path = dom.createElementNS(ns, 'path');
    path.setAttribute('d', `M ${grainStart.x} ${grainStart.y} L ${grainEnd.x} ${grainEnd.y}`);
    path.setAttribute('stroke', '#3C5360');
    path.setAttribute('stroke-width', '0.6');
    root.appendChild(path);
    const text = dom.createElementNS(ns, 'text');
    text.setAttribute('x', String(grainEnd.x + 2));
    text.setAttribute('y', String(grainEnd.y));
    text.setAttribute('font-size', '3');
    text.textContent = 'Straight grain';
    root.appendChild(text);
  }
  return {
    ...p,
    name,
    pieceKey: key,
    fabricZone: zone,
    widthMm: w,
    heightMm: h,
    cutQty: count,
    mirror: count > 1,
    cutOnFold: false,
    pathD: stitch,
    verticesMm: sampleCatalogOutline(stitch).points,
    seamAllowancePathD: cut,
    seamAllowanceVerticesMm: sampleCatalogOutline(cut).points,
    notches,
    grainlineStart: grainStart,
    grainlineEnd: grainEnd,
    sewingNotes: instructions,
    catalogDrawing: {
      svg: new XMLSerializer().serializeToString(dom),
      cutInstructions: instructions,
    },
  };
}

function matchLiningToFacing(lining: PatternPiece, facing: PatternPiece, allowance: number) {
  // The original facing has a pocket extension, while the supplied lining has a straight edge there.
  // Transfer the actual facing curve in reverse so a sewist can join the two with a normal seam.
  const seam = parts(lining.pathD),
    edge = parts(facing.pathD),
    a = seam[9].start,
    b = edge[0].start;
  const dx = a.x - b.x,
    dy = a.y - b.y;
  const facingReverse = svgpath(facing.pathD).translate(dx, dy).abs().unshort().unarc();
  const backwards: Segment[] = [];
  let i = 0;
  facingReverse.iterate((c, _k, x, y) => {
    if (c[0] === 'M' || c[0].toUpperCase() === 'Z') return;
    if (i++ < 8) return;
    const start =
      c[0] === 'H'
        ? { x: c[1], y }
        : c[0] === 'V'
          ? { x, y: c[1] }
          : { x: Number(c.at(-2)), y: Number(c.at(-1)) };
    const cmd =
      c[0] === 'C'
        ? `C ${c[3]} ${c[4]} ${c[1]} ${c[2]} ${x} ${y}`
        : c[0] === 'Q'
          ? `Q ${c[1]} ${c[2]} ${x} ${y}`
          : `L ${x} ${y}`;
    backwards.unshift({ start, end: { x, y }, cmd });
  });
  const stitch = joinPaths([seam.slice(0, 9), backwards]);
  const vertices = sampleCatalogOutline(stitch).points;
  const offset = offsetBoundaries(
    vertices,
    vertices.map(() => allowance),
    new Set(),
  );
  const cut =
    offset.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(3) + ' ' + p.y.toFixed(3)).join(' ') + ' Z';
  const dom = new DOMParser().parseFromString(lining.catalogDrawing!.svg, 'image/svg+xml'),
    root = dom.documentElement!;
  for (const p of Array.from(root.getElementsByTagName('path'))) {
    const cls = (p.getAttribute('class') || '').split(/\s+/);
    if (cls.includes('sa') || (cls.length === 1 && cls[0] === 'lining'))
      p.parentNode?.removeChild(p);
  }
  for (const [d, cls] of [
    [stitch, 'lining'],
    [cut, 'sa'],
  ]) {
    const p = dom.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('class', cls);
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', '#212121');
    p.setAttribute('stroke-width', '.4');
    if (cls === 'lining') p.setAttribute('stroke-dasharray', '3 2');
    root.appendChild(p);
  }
  return {
    ...lining,
    pathD: stitch,
    verticesMm: vertices,
    seamAllowancePathD: cut,
    seamAllowanceVerticesMm: sampleCatalogOutline(cut).points,
    catalogDrawing: { ...lining.catalogDrawing!, svg: new XMLSerializer().serializeToString(dom) },
  };
}

export function prepareJaegerPieces(pieces: PatternPiece[], spec: ConfirmedDraftSpec) {
  const layers = pieces.flatMap((p) => {
    const cuts = p.catalogDrawing!.cutInstructions.split(/;\s*/);
    return cuts.map((clause, i) => {
      const match = /^Cut (\d+)(.*?) from (fabric|lining|canvas|specialty)$/i.exec(clause.trim());
      if (!match) throw Error('Unrecognized tailoring cut instruction for ' + p.name);
      const material = match[3].toLowerCase(),
        key = p.pieceKey + (i ? '-' + material : '');
      // One folded pocket bag belongs to the single left breast welt.
      const qty = ['Chest Pocket Bag', 'Inner Pocket Bag'].includes(p.name) ? 1 : Number(match[1]);
      return pieceForLayer(
        p,
        i ? p.name + ' ' + material : p.name,
        key,
        material,
        qty,
        /bias/i.test(clause),
      );
    });
  });
  const facing = layers.find((p) => p.name === 'Front Facing')!;
  return layers.map((p) => {
    const item =
      p.name === 'Front Lining' ? matchLiningToFacing(p, facing, spec.seamAllowanceMm) : p;
    // Union the native allowance only where parallel curves cross. This retains the
    // shoulder notch, vent extensions and triple-width hem of the drafted cutting line.
    if (hasCrossingBoundary(item.seamAllowanceVerticesMm!)) normalizeCatalogCut(item);
    return item;
  });
}

function eased(
  g: GraphBuilder,
  label: string,
  a: EdgeRef,
  b: EdgeRef,
  step: string,
  limit: number,
  method: string,
  orientation: 'same' | 'opposite',
) {
  const al = g.length(a),
    bl = g.length(b);
  if (Math.abs(al - bl) <= 1.5) {
    g.join(label, a, b, step, { orientation });
    return;
  }
  const ratio = al / bl;
  if (Math.abs(ratio - 1) > limit) {
    g.block(
      `${label} exceeds the ${Math.round(limit * 100)}% pressing/easing limit for this seam.`,
    );
    return;
  }
  g.join(label, a, b, step, {
    orientation,
    easeRatio: ratio,
    insertion: `${method} ${Math.abs(al - bl).toFixed(1)} mm along the longer panel between these matching points.`,
  });
}

interface Run {
  ref: EdgeRef;
  reverse?: boolean;
  ratio?: number;
}
function setSleeve(g: GraphBuilder, sleeve: Run[], armhole: Run[], label: string) {
  const cap = sleeve.reduce((sum, r) => sum + g.length(r.ref), 0),
    hole = armhole.reduce((sum, r) => sum + g.length(r.ref), 0);
  const excess = cap - hole;
  if (excess < -1.5 || excess > hole * 0.06) {
    g.block(
      label +
        ' requires a different sleeve cap. Its length must match the armhole with at most 6% tailored cap ease.',
    );
    return;
  }
  const top = g.length(sleeve[0].ref) + g.length(sleeve[2].ref);
  const ratio = excess > 1.5 ? top / (top - excess) : 1;
  sleeve[0].ratio = sleeve[2].ratio = ratio;
  let i = 0,
    j = 0,
    sa = 0,
    sb = 0,
    count = 0;
  const interval = (r: Run, lo: number, hi: number) =>
    r.reverse ? part(g, r.ref, 1 - hi, 1 - lo) : part(g, r.ref, lo, hi);
  while (i < sleeve.length && j < armhole.length) {
    const a = sleeve[i],
      b = armhole[j],
      scale = a.ratio ?? 1;
    const la = g.length(a.ref) / scale,
      lb = g.length(b.ref);
    const l = Math.min(la - sa, lb - sb);
    // The terminal segment reaches both true physical endpoints, even for slight residual solver error.
    const last = i === sleeve.length - 1 && j === armhole.length - 1;
    const a1 = last ? 1 : Math.min(1, (sa + l) / la),
      b1 = last ? 1 : Math.min(1, (sb + l) / lb);
    g.join(
      label + ' ' + ++count,
      interval(a, sa / la, a1),
      interval(b, sb / lb, b1),
      steps.setting,
      {
        orientation: a.reverse === b.reverse ? 'same' : 'opposite',
        easeRatio: scale,
        ...(scale !== 1
          ? {
              insertion: `Ease the upper cap at ${(100 * (scale - 1)).toFixed(1)}% above the pitch notches. Keep the undersleeve smooth.`,
            }
          : {}),
      },
    );
    sa += l;
    sb += l;
    if (a1 >= 1 - 1e-7) {
      i++;
      sa = 0;
    }
    if (b1 >= 1 - 1e-7) {
      j++;
      sb = 0;
    }
  }
}
export function buildJaeger(g: GraphBuilder, spec: ConfirmedDraftSpec) {
  const front = surface(g, 'Front'),
    facing = surface(g, 'Front Facing'),
    lining = surface(g, 'Front Lining');
  const fc = surface(g, 'Front canvas'),
    chest = surface(g, 'Chest Piece');
  const sk = surface(g, 'Side'),
    bk = surface(g, 'Back'),
    sl = surface(g, 'Side lining'),
    bl = surface(g, 'Back lining');
  if (
    Number(spec.options?.backVent ?? 1) !== 1 ||
    bk.n < 14 ||
    bk.n > 17 ||
    sk.n !== 9 ||
    front.n !== 15 ||
    facing.n !== 16 ||
    lining.n !== 17
  ) {
    g.block(
      'This tailored jacket uses a single centre-back vent. Double or unvented jackets require a separately checked vent and lining construction.',
    );
    return;
  }
  // Direction refers to the order of the two stored paths. Mirroring a fabric copy does not reverse its path indices.
  const sameDirection = { orientation: 'same' as const };
  declareJaegerCollar(g);
  declareJaegerPockets(g);
  for (const copy of [0, 1]) {
    const side = copy === 0 ? 'left' : 'right';
    for (const layer of [front, fc]) {
      // The fish-eye shaping runs up one curved leg and back down the other.
      const dart = new svgPathProperties(catalogAnnotationPath(layer.p, ['fabric'], 5))
        .getParts()
        .filter((x) => x.length > 0.01);
      if (dart.length !== 4) {
        g.block('The jacket front dart has no two matched pairs of curved legs.');
        continue;
      }
      const leg = (i: number) => {
        const s = dart[i],
          n = Math.ceil(s.length / 3);
        return line(
          layer.p.pieceKey,
          copy,
          Array.from({ length: n + 1 }, (_, k) => s.getPointAtLength((s.length * k) / n)),
        );
      };
      g.join(side + ' ' + layer.p.name + ' lower dart', leg(0), leg(3), steps.darts, {
        overlay: 'both',
      });
      g.join(side + ' ' + layer.p.name + ' upper dart', leg(1), leg(2), steps.darts, {
        overlay: 'both',
      });
    }
    // Pad-stitch canvas along the shoulder, leaving the raw canvas perimeter flat inside the shell.
    g.join(
      side + ' front canvas shoulder basting',
      fc.edge(copy, 6),
      front.edge(copy, 6),
      steps.darts,
      {
        overlay: 'both',
        orientation: 'same',
        insertion: 'Baste the canvas shoulder inside the matching shell before joining shoulders.',
      },
    );
    g.join(
      side + ' chest shield shoulder basting',
      chest.edge(copy, 3),
      fc.edge(copy, 6),
      steps.darts,
      {
        overlay: 'both',
        orientation: 'same',
        insertion:
          'Catch the chest shield to the canvas at the shoulder, then pad-stitch over a ham.',
      },
    );
    for (const c of [fc, chest])
      g.finish(
        c.edge(copy, 0, c.n),
        'finish',
        'Trim the canvas on the raw stitching contour',
        steps.darts,
        0,
      );
    for (const [label, fore, s, b, top, under] of [
      ['shell', front, sk, bk, surface(g, 'Topsleeve'), surface(g, 'Undersleeve')],
      ['lining', lining, sl, bl, surface(g, 'Topsleeve lining'), surface(g, 'Undersleeve lining')],
    ] as const) {
      const prefix = side + ' ' + label + ' ',
        f = label === 'shell' ? 0 : 2;
      g.join(
        prefix + 'lower front side panel',
        fore.edge(copy, f, f + 2),
        s.edge(copy, 6, 8),
        steps.shell,
      );
      eased(
        g,
        prefix + 'front side-panel chest curve',
        fore.edge(copy, f + 2),
        s.edge(copy, 5),
        steps.shell,
        0.035,
        'Shrink or ease',
        'opposite',
      );
      g.join(
        prefix + 'lower back side panel',
        b.edge(copy, 0, 2),
        s.edge(copy, 0, 2),
        steps.shell,
        sameDirection,
      );
      eased(
        g,
        prefix + 'back side-panel chest curve',
        b.edge(copy, 2),
        s.edge(copy, 2),
        steps.shell,
        0.035,
        'Shrink or ease',
        'same',
      );
      if (!copy)
        g.join(
          label + ' centre-back seam above vent',
          b.edge(0, 7, 10),
          b.edge(1, 7, 10),
          steps.shell,
          sameDirection,
        );
      if (label === 'shell')
        g.join(
          prefix + 'shoulder',
          fore.edge(copy, 6),
          b.edge(copy, 5),
          steps.shell,
          sameDirection,
        );
      else {
        const sh = b.edge(copy, 5),
          ln = lining.edge(copy, 8),
          split = g.length(ln) / g.length(sh);
        if (split <= 0 || split >= 1)
          g.block('The shoulder facing does not fit the measured back shoulder.');
        else {
          g.join(
            prefix + 'shoulder to armhole',
            ln,
            part(g, sh, 0, split),
            steps.shell,
            sameDirection,
          );
          g.join(
            prefix + 'shoulder to facing',
            facing.edge(copy, 0),
            part(g, sh, split, 1),
            steps.shell,
            sameDirection,
          );
        }
      }
      eased(
        g,
        prefix + 'sleeve elbow seam',
        top.edge(copy, 2, 5),
        under.edge(copy, 2, 5),
        steps.sleeve,
        0.015,
        'Ease the elbow',
        'same',
      );
      eased(
        g,
        prefix + 'sleeve forearm seam',
        top.edge(copy, 8, 10),
        under.edge(copy, 7, 9),
        steps.sleeve,
        0.015,
        'Ease the longer sleeve side',
        'same',
      );
      setSleeve(
        g,
        [
          { ref: top.edge(copy, 5), reverse: true },
          { ref: under.edge(copy, 5, 7) },
          { ref: top.edge(copy, 6, 8), reverse: true },
        ],
        [
          { ref: b.edge(copy, 3, 5), reverse: true },
          { ref: s.edge(copy, 3, 5) },
          { ref: fore.edge(copy, 3 + f, 6 + f) },
        ],
        prefix + 'armhole',
      );
    }
    g.join(
      side + ' facing and lining pocket extension',
      facing.edge(copy, 8, 16),
      lining.edge(copy, 9, 17),
      steps.facing,
    );
    g.join(
      side + ' front lapel to facing',
      front.edge(copy, 9, 13),
      facing.edge(copy, 3, 7),
      steps.facing,
      sameDirection,
    );
    const rounded = front.edge(copy, 13),
      faced = facing.edge(copy, 7),
      cut = g.length(faced) / g.length(rounded);
    if (cut > 0 && cut < 1) {
      g.join(
        side + ' rounded lower front facing',
        part(g, rounded, 0, cut),
        faced,
        steps.facing,
        sameDirection,
      );
      g.join(
        side + ' rounded front lining hem',
        part(g, rounded, cut, 1),
        lining.edge(copy, 0),
        steps.finish,
        sameDirection,
      );
    } else g.block('The lower facing exceeds the rounded front hem.');
    g.join(
      side + ' front hem return',
      front.edge(copy, 14),
      lining.edge(copy, 1),
      steps.finish,
      sameDirection,
    );
    g.join(
      side + ' side hem return',
      sk.edge(copy, 8),
      sl.edge(copy, 8),
      steps.finish,
      sameDirection,
    );
    g.join(
      side + ' centre-back vent facing',
      bk.edge(copy, 10, bk.n - 1),
      bl.edge(copy, 10, bl.n - 1),
      steps.finish,
      sameDirection,
    );
    g.join(
      side + ' back hem return',
      bk.edge(copy, bk.n - 1),
      bl.edge(copy, bl.n - 1),
      steps.finish,
      sameDirection,
    );
    for (const [name, wrist] of [
      ['Topsleeve', 10],
      ['Undersleeve', 9],
    ] as const) {
      const upper = surface(g, name),
        lower = surface(g, name + ' lining');
      g.join(
        side + ' ' + name + ' vent facing',
        upper.edge(copy, 0, 2),
        lower.edge(copy, 0, 2),
        steps.finish,
        sameDirection,
      );
      g.join(
        side + ' ' + name + ' cuff return',
        upper.edge(copy, wrist, upper.n),
        lower.edge(copy, wrist, lower.n),
        steps.finish,
        sameDirection,
      );
    }
  }
  const neck = g.point(bk.edge(0, 6), 0),
    waist = g.point(bk.edge(0, 9), 0);
  g.dimension('High shoulder to back waist', spec.measurements!.hpsToWaistBack, [
    { ref: line(bk.p.pieceKey, 0, [neck, { x: neck.x, y: waist.y }]) },
  ]);
}
