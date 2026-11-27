import svgpath from 'svgpath';
import { svgPathProperties } from 'svg-path-properties';
import type { ConfirmedDraftSpec, PatternPiece, Point2D } from '../types/pattern';
import { GraphBuilder, line, type EdgeRef } from './graphBuilder';
import { sampleCatalogOutline } from './catalogDrawing';
import { part, surface, walkBand } from './catalogSurface';
import { absoluteCatalogSegments, replaceCatalogCut, normalizeCatalogCut } from './catalogContours';
const cut = 'Cut and mark the hoodie',
  pockets = 'Face and place the kangaroo pocket',
  raglan = 'Join the raglan seams',
  side = 'Close the sleeves and sides',
  hood = 'Construct the lined hood',
  neck = 'Attach and bind the hood',
  ribs = 'Set the ribbing rings';
export function hugoSteps(pieces: PatternPiece[]) {
  const steps: Array<{ title: string; instruction: string; used: PatternPiece[] }> = [];
  const add = (title: string, instruction: string, ...names: string[]) =>
    steps.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  add(
    cut,
    'Cut front, back and kangaroo pocket on their printed folds. Cut one outer and one lining set for the three-part hood, matching the fabric pile direction. Transfer front, back, pocket and hood matching marks.',
  );
  add(
    pockets,
    'Sew the pocket facings to the curved hand openings. Understitch, turn inward and finish their free edges. Turn in the top and lower side returns and topstitch the pocket to the front on the printed placement lines. Baste the bottom to the body hem.',
    'Front',
    'Pocket',
    'Pocket Facing',
  );
  add(
    raglan,
    'Match each sleeve to its front and back raglan marks, keeping the shorter front curve toward the pocket. Sew from the neckline to the underarm at each of the four raglan seams.',
    'Front',
    'Back',
    'Sleeve',
  );
  add(
    side,
    'Place the right sides together, align each underarm and continue from wrist to body hem in one seam. Finish the allowances.',
    'Front',
    'Back',
    'Sleeve',
  );
  add(
    hood,
    'Sew one long edge of the centre strip to each hood side, matching crown and nape. Repeat for the lining. Join hood and lining right sides together around the face opening, including the short centre strip edge at the forehead. Turn, press and baste neck edges together.',
    'Hood Side',
    'Hood Center',
  );
  add(
    neck,
    'Set the hood at the neckline, matching both front corners at centre front and the centre panel at the back. Sew neck layers together. Close the neck binding into a ring, attach one long edge over the seam and wrap the other over the exposed allowance. Topstitch to enclose and check the relaxed opening clears the head.',
    'Hood Side',
    'Hood Center',
    'Front',
    'Back',
    'Sleeve',
    'Neck Binding',
  );
  add(
    ribs,
    'Sew the ends of each rib trim into a ring. Fold along the long centre, matching raw edges. Match each cuff and waistband to its marked wrist or body hem and distribute the trim stretch equally between marks. Stitch and finish the raw seam.',
    'Front',
    'Back',
    'Sleeve',
    'Waistband',
    'Cuff',
  );
  return steps;
}
type Seg = (number | string)[];
const cmd = absoluteCatalogSegments;
const textPath = (s: Seg[]) => s.map((s) => s.join(' ')).join(' ');
const parts = (d: string) => new svgPathProperties(d).getParts().filter((p) => p.length > 0.002);
const length = (d: string, a: number, b: number) =>
  parts(d)
    .slice(a, b)
    .reduce((n, p) => n + p.length, 0);
const mapSeg = (s: Seg, fn: (p: Point2D) => Point2D): Seg => {
  const out = [...s];
  for (let j = 1; j < out.length; j += 2) {
    const p = fn({ x: Number(out[j]), y: Number(out[j + 1]) });
    out[j] = +p.x.toFixed(4);
    out[j + 1] = +p.y.toFixed(4);
  }
  return out;
};
const scaleAt = (a: Point2D, k: number) => (p: Point2D) => ({
  x: a.x + (p.x - a.x) * k,
  y: a.y + (p.y - a.y) * k,
});
const rect = (w: number, h: number) =>
  `M 25 25 L 25 ${25 + h} L ${25 + w} ${25 + h} L ${25 + w} 25 Z`;
const esc = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function redraw(p: PatternPiece, d: string, sa: number, fold = false) {
  const initial = sampleCatalogOutline(d).points;
  const l = Math.min(...initial.map((q) => q.x)),
    t = Math.min(...initial.map((q) => q.y));
  const dx = Math.max(0, sa + 6 - l),
    dy = Math.max(0, sa + 6 - t);
  p.pathD = svgpath(d).translate(dx, dy).round(4).toString();
  const { points, nodes } = sampleCatalogOutline(p.pathD);
  p.verticesMm = points;
  const shift = (q: Point2D) => ({ x: q.x + dx, y: q.y + dy });
  p.grainlineStart = shift(p.grainlineStart);
  p.grainlineEnd = shift(p.grainlineEnd);
  p.notches = [];
  const bb = {
    l: Math.min(...points.map((q) => q.x)),
    r: Math.max(...points.map((q) => q.x)),
    t: Math.min(...points.map((q) => q.y)),
    b: Math.max(...points.map((q) => q.y)),
  };
  p.widthMm = Math.ceil(bb.r + sa + 12);
  p.heightMm = Math.ceil(bb.b + sa + 12);
  if (fold) {
    p.foldEdgeStart = points[nodes.at(-2)!];
    p.foldEdgeEnd = points[0];
  }
  const x = (bb.l + bb.r) / 2,
    y = (bb.t + bb.b) / 2,
    caption = esc(p.name),
    qty = esc(p.catalogDrawing!.cutInstructions);
  const labelSize = Math.max(
    0.9,
    Math.min(4, (bb.r - bb.l) / (qty.length * 0.65), (bb.b - bb.t) / 8),
  );
  const grain = p.grainlineStart,
    end = p.grainlineEnd;
  p.catalogDrawing!.svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${p.widthMm}mm" height="${p.heightMm}mm" viewBox="0 0 ${p.widthMm} ${p.heightMm}"><path d="${p.pathD}" class="fabric" stroke="#45414c" stroke-dasharray="3 2" stroke-width=".5" fill="none"/><line x1="${grain.x}" y1="${grain.y}" x2="${end.x}" y2="${end.y}" stroke="#72516b" stroke-width=".55"/><g text-anchor="middle" font-size="${labelSize}" fill="#29232b"><text x="${x}" y="${y}">${caption}</text><text x="${x}" y="${y + 1.4 * labelSize}">${qty}</text><text x="${x}" y="${y + 2.8 * labelSize}">${fold ? 'Place centre on fold · ' : ''}${sa} mm seam allowance</text></g></svg>`;
  replaceCatalogCut(p, sa, fold ? p.foldEdgeStart!.x : undefined);
}
function solveOffset(
  build: (v: number) => string,
  start: number,
  end: number,
  goal: number,
  minimum = 0,
) {
  let lo = minimum,
    hi = 400;
  for (let i = 0; i < 22; i++) {
    const v = (lo + hi) / 2;
    if (length(build(v), start, end) < goal) lo = v;
    else hi = v;
  }
  return build((lo + hi) / 2);
}
export function prepareHugo(pieces: PatternPiece[], s: ConfirmedDraftSpec) {
  const p = (name: string) => pieces.find((p) => p.name === name)!;
  const f = p('Front'),
    b = p('Back'),
    sl = p('Sleeve'),
    hs = p('Hood Side'),
    hc = p('Hood Center'),
    nb = p('Neck Binding'),
    wa = p('Waistband'),
    sa = s.seamAllowanceMm;
  if (![f, b, sl, hs, hc, nb, wa].every(Boolean)) return;
  const ss = cmd(sl.pathD),
    seg = parts(sl.pathD),
    fn = scaleAt(seg[3].end, length(f.pathD, 2, 4) / length(sl.pathD, 2, 4)),
    bn = scaleAt(seg[7].start, length(b.pathD, 2, 4) / length(sl.pathD, 7, 9));
  // Walk each sloping raglan from its fixed underarm, then bridge the new neck endpoints.
  const left = seg[1].end,
    right = seg[0].start,
    left2 = fn(left),
    right2 = bn(right);
  function bridge(q: Point2D) {
    const t = Math.min(1, Math.max(0, (q.x - left.x) / (right.x - left.x)));
    return {
      x: q.x + (left2.x - left.x) * (1 - t) + (right2.x - right.x) * t,
      y: q.y + (left2.y - left.y) * (1 - t) + (right2.y - right.y) * t,
    };
  }
  ss[0] = mapSeg(ss[0], bn);
  ss[1] = mapSeg(ss[1], bridge);
  ss[2] = mapSeg(ss[2], bridge);
  for (const n of [3, 4]) ss[n] = mapSeg(ss[n], fn);
  for (const n of [8, 9]) ss[n] = mapSeg(ss[n], bn);
  redraw(sl, textPath(ss), sa);
  const neckA = length(b.pathD, 4, 5) + length(sl.pathD, 0, 2),
    head = s.measurements!.head;
  const relaxed = Math.max(head + 30, 2 * (neckA + length(f.pathD, 4, 5)));
  const fc = cmd(f.pathD);
  const lower = (v: number) => {
    const dst = fc.map((seg) => [...seg]),
      c = dst[5];
    c[4] = Number(c[4]) + v;
    c[6] = Number(c[6]) + v;
    return textPath(dst);
  };
  redraw(f, solveOffset(lower, 4, 5, relaxed / 2 - neckA), sa, true);
  normalizeCatalogCut(b);
  const chestHem = 2 * (length(f.pathD, 0, 1) + length(b.pathD, 0, 1)),
    ratio = 1 - Number(s.options?.ribbingStretch ?? 5) / 100;
  const bandW = length(wa.pathD, 1, 2);
  redraw(wa, rect(bandW, chestHem * ratio), sa);
  const hcWidth = length(hc.pathD, 0, 1),
    hs0 = cmd(hs.pathD),
    nativeBase = length(hs.pathD, 4, 5);
  function extend(v: number) {
    const dst = hs0.map((seg) => [...seg]);
    dst[0][1] = Number(dst[0][1]) + v;
    dst[1][1] = Number(dst[1][1]) + v;
    dst[5][3] = Number(dst[5][3]) + v;
    dst[5][5] = Number(dst[5][5]) + v;
    return textPath(dst);
  }
  redraw(hs, solveOffset(extend, 4, 5, (relaxed - hcWidth) / 2, -nativeBase * 0.25), sa);
  redraw(nb, rect(relaxed, length(nb.pathD, 0, 1)), sa);
  const pk = p('Pocket'),
    facing = p('Pocket Facing');
  normalizeCatalogCut(pk);
  replaceCatalogCut(facing, sa);
}
function walkChains(
  g: GraphBuilder,
  one: EdgeRef[],
  two: EdgeRef[],
  label: string,
  step: string,
  reverseOne: readonly number[],
  reverseTwo: readonly number[],
  overlay?: 'b',
) {
  function interval(ref: EdgeRef, from: number, to: number, reverse: boolean) {
    return reverse ? part(g, ref, 1 - to, 1 - from) : part(g, ref, from, to);
  }
  let a = 0,
    b = 0,
    da = 0,
    db = 0,
    n = 0;
  while (a < one.length && b < two.length) {
    const x = g.length(one[a]),
      y = g.length(two[b]),
      remainingA = x - da,
      remainingB = y - db,
      common = Math.min(remainingA, remainingB);
    const last = a === one.length - 1 && b === two.length - 1;
    const nextA = last ? x : da + common,
      nextB = last ? y : db + common;
    if (common > 0.001)
      g.join(
        label + ' ' + ++n,
        interval(one[a], da / x, nextA / x, reverseOne.includes(a)),
        interval(two[b], db / y, nextB / y, reverseTwo.includes(b)),
        step,
        {
          overlay,
          orientation: reverseOne.includes(a) === reverseTwo.includes(b) ? 'same' : 'opposite',
        },
      );
    da = nextA;
    db = nextB;
    if (x - da < 0.001) {
      a++;
      da = 0;
    }
    if (y - db < 0.001) {
      b++;
      db = 0;
    }
  }
}
export function declareHugo(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const sf = (name: string) => surface(g, name);
  const f = sf('Front'),
    b = sf('Back'),
    sl = sf('Sleeve'),
    hs = sf('Hood Side'),
    hc = sf('Hood Center'),
    bind = sf('Neck Binding'),
    wa = sf('Waistband'),
    cuff = sf('Cuff'),
    pk = sf('Pocket'),
    fc = sf('Pocket Facing');
  const necks = [
      f.edge(0, 4),
      sl.edge(0, 0, 2),
      b.edge(0, 4),
      b.edge(1, 4),
      sl.edge(1, 0, 2),
      f.edge(1, 4),
    ],
    hems: EdgeRef[] = [];
  const ratio = 1 - Number(s.options?.ribbingStretch ?? 5) / 100;
  for (let i = 0; i < 2; i++) {
    g.finish(f.edge(i, 5), 'fold', 'Centre-front fold', cut, 0);
    g.finish(b.edge(i, 5), 'fold', 'Centre-back fold', cut, 0);
    g.join('Front raglan ' + i, f.edge(i, 2, 4), sl.edge(i, 2, 4), raglan);
    g.join('Back raglan ' + i, b.edge(i, 2, 4), sl.edge(i, 7, 9), raglan);
    g.join('Side seam ' + i, f.edge(i, 1), b.edge(i, 1), side);
    g.join('Underarm ' + i, sl.edge(i, 4), sl.edge(i, 6), side);
    hems.push(f.edge(i, 0), b.edge(i, 0));
    g.join('Cuff ring ' + i, cuff.edge(i, 0), cuff.edge(i, 2), ribs);
    g.join('Cuff to wrist ' + i, cuff.edge(i, 1), sl.edge(i, 5), ribs, {
      easeRatio: ratio,
      insertion: 'Stretch the cuff evenly between wrist marks.',
    });
    g.finish(cuff.edge(i, 3), 'finish', 'Enclose cuff return', ribs);
    g.finish(pk.edge(i, 3), 'fold', 'Centre of kangaroo pocket on fold', cut, 0);
    g.join('Pocket facing ' + i, pk.edge(i, 1), fc.edge(i, 3), pockets);
    for (const k of [0, 1, 2, 4])
      g.finish(fc.edge(i, k), 'finish', 'Finish inside pocket facing', pockets);
    const a = g.point(pk.edge(i, 4), 0),
      base = g.point(f.edge(i, 0), 0);
    for (const k of [0, 2, 4]) {
      const e = pk.edge(i, k);
      const trg = [g.point(e, 0), g.point(e, 1)].map((q) => ({
        x: q.x - a.x + base.x,
        y: q.y - a.y + base.y,
      }));
      g.join('Position pocket ' + i + ' ' + k, e, line(f.p.pieceKey, i, trg), pockets);
    }
    g.join('Hood centre to left side ' + i, hs.edge(i * 2, 2, 4), hc.edge(i, 1), hood);
    g.join('Hood centre to right side ' + i, hs.edge(i * 2 + 1, 2, 4), hc.edge(i, 3), hood);
  }
  for (let i = 0; i < 2; i++)
    g.join('Hood around face ' + i, hs.edge(i, 0, 2), hs.edge(i + 2, 0, 2), hood);
  g.join('Hood forehead facing', hc.edge(0, 0), hc.edge(1, 0), hood);
  const outer = [hs.edge(0, 4), hc.edge(0, 2), hs.edge(1, 4)],
    lining = [hs.edge(2, 4), hc.edge(1, 2), hs.edge(3, 4)];
  // Walk continuously from one centre front corner, around the nape, and back to the other corner.
  const reverseBodice = [0, 1, 3],
    reverseHood = [0];
  walkChains(g, outer, necks, 'Hood neckline', neck, reverseHood, reverseBodice);
  walkChains(g, lining, outer, 'Line neckline', neck, reverseHood, reverseHood, 'b');
  walkChains(g, [bind.edge(0, 1)], necks, 'Cover neck seam', neck, [], reverseBodice, 'b');
  g.join('Binding ends', bind.edge(0, 0), bind.edge(0, 2), neck);
  g.finish(bind.edge(0, 3), 'finish', 'Wrap and topstitch neck binding', neck);
  walkBand(g, hems, wa.edge(0, 0), 'Waist ribbing', ribs, ratio);
  g.join('Waist ribbing ring', wa.edge(0, 1), wa.edge(0, 3), ribs);
  g.finish(wa.edge(0, 2), 'finish', 'Waistband return', ribs);
  g.dimension(
    'Lower torso seam before ribbing',
    s.measurements!.hips * 1.12,
    hems.map((ref) => ({ ref })),
  );
  g.opening('Relaxed hooded neckline', necks, s.measurements!.head + 25, neck);
  g.dimension(
    'Chest including selected wearing ease',
    s.measurements!.chest * (1 + Number(s.options?.chestEase ?? 8) / 100),
    [f, b].map((p) => {
      const a = g.point(p.edge(0, 2), 0),
        cf = g.point(p.edge(0, 5), 0);
      return { ref: line(p.p.pieceKey, 0, [{ x: cf.x, y: a.y }, a]), factor: 2 };
    }),
  );
}
