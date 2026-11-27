import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom';
import svgpath from 'svgpath';
import { svgPathProperties } from 'svg-path-properties';
import type { ConfirmedDraftSpec, PatternPiece, Point2D } from '../types/pattern';
import { sampleCatalogOutline } from './catalogDrawing';
import { replaceCatalogCut } from './catalogContours';
import { hasCrossingBoundary, offsetBoundaries } from './offsetBoundaries';

const dist = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);
const xy = (p: Point2D) => p.x + ' ' + p.y;
const polygon = (pts: Point2D[]) => 'M' + pts.map(xy).join('L') + 'Z';
const props = (d: string) => new svgPathProperties(d).getParts().filter((s) => s.length > 0.002);
const num = (v: number) => Number(v.toFixed(4));

/** Native trim, dart and alternate stitching lines retain the drawing's transforms. */
function nativePath(p: PatternPiece, classes: string, select: (d: string) => boolean) {
  const root = new DOMParser().parseFromString(p.catalogDrawing!.svg, 'image/svg+xml').documentElement!;
  for (const el of Array.from(root.getElementsByTagName('path'))) {
    const d = el.getAttribute('d') || '';
    if (el.getAttribute('class')?.trim() !== classes || !select(d)) continue;
    const transforms: string[] = [];
    for (let at: Element | null = el; at?.nodeType === 1; at = at.parentNode as Element) {
      const transform = at.getAttribute('transform');
      if (transform) transforms.unshift(transform);
    }
    return svgpath(d).transform(transforms.join(' ')).abs().round(4).toString();
  }
}
function commands(d: string) {
  const result: string[] = [];
  svgpath(d)
    .abs()
    .unshort()
    .unarc()
    .iterate((segment) => {
      result.push(segment[0] + segment.slice(1).join(' '));
    });
  return result;
}
function sampleOpen(d: string) {
  const segments = props(d);
  if (!segments.length) return [];
  return [...sampleCatalogOutline(d).points, segments.at(-1)!.end];
}

/** FreeSewing draws allowances and the short corner connectors as independent strokes.
 * Order those strokes by shared endpoints. A raw fold/placket edge may close the
 * chain only when it is also present on the native stitching template. */
function reconstruct(p: PatternPiece) {
  if (!/z\s*$/i.test(p.pathD) && dist(props(p.pathD)[0].start, props(p.pathD).at(-1)!.end) < 0.06)
    p.pathD += 'Z';
  const cut = p.seamAllowancePathD;
  if (!cut || !/m/i.test(cut)) return;
  if (/z\s*$/i.test(cut) && cut.match(/m/gi)?.length === 1) return;
  let strokes = cut
    .split(/(?=M)/)
    .filter(Boolean)
    .map(sampleOpen)
    .filter((ps) => ps.length > 1);
  // Sleeve plackets only carry allowance at the edge caught in the cuff. Their
  // remaining outer contour is cut directly on the printed folding template.
  if (p.name.startsWith('Sleeve Placket')) {
    const borders = props(p.pathD);
    const raw = borders.slice(0, -1);
    strokes.push([raw[0].start, ...raw.map((segment) => segment.end)]);
  }
  const chain = [...strokes.shift()!];
  while (strokes.length) {
    const at = chain.at(-1)!;
    const i = strokes.findIndex((s) => dist(s[0], at) < 0.06 || dist(s.at(-1)!, at) < 0.06);
    if (i < 0) {
      const head = chain[0];
      if (strokes.some((s) => dist(s[0], head) < 0.06 || dist(s.at(-1)!, head) < 0.06)) {
        chain.reverse();
        continue;
      }
      return;
    }
    const [stroke] = strokes.splice(i, 1);
    if (dist(stroke[0], at) >= 0.06) stroke.reverse();
    chain.push(...stroke.slice(1));
  }
  const a = chain[0],
    b = chain.at(-1)!;
  if (dist(a, b) < 0.06) chain.pop();
  else if (
    !props(p.pathD).some(
      (s) =>
        ((dist(s.start, a) < 0.06 && dist(s.end, b) < 0.06) ||
          (dist(s.end, a) < 0.06 && dist(s.start, b) < 0.06)) &&
        Math.abs(s.length - dist(a, b)) < 0.01,
    )
  )
    return;
  p.seamAllowanceVerticesMm = chain;
  p.seamAllowancePathD = polygon(chain);
}

function relabel(p: PatternPiece, cut: string) {
  p.sewingNotes = cut;
  p.catalogDrawing = { ...p.catalogDrawing!, cutInstructions: cut };
}

/** Use a single-purpose physical template for fabric layers that have separate
 * geometry or material, without copying the original multi-material cut legend. */
function simpleDrawing(p: PatternPiece, extras = '') {
  const a = p.grainlineStart,
    b = p.grainlineEnd;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    p.widthMm +
    ' ' +
    p.heightMm +
    '"><path d="' +
    p.pathD +
    '" fill="none" stroke="#222" stroke-width=".45" stroke-dasharray="2 1"/><path d="M' +
    xy(a) +
    'L' +
    xy(b) +
    '" stroke="#334f5a" stroke-width=".5"/><text x="' +
    a.x +
    '" y="' +
    (a.y - 1.5) +
    '" font-size="3">Grain</text>' +
    extras +
    '</svg>';
  p.catalogDrawing = { svg, cutInstructions: p.sewingNotes };
}
function outline(p: PatternPiece, path: string, sa: number) {
  p.pathD = path;
  p.verticesMm = sampleCatalogOutline(path).points;
  const cut = offsetBoundaries(
    p.verticesMm,
    p.verticesMm.map(() => sa),
  );
  p.seamAllowanceVerticesMm = cut;
  p.seamAllowancePathD = polygon(cut);
}
function longGrain(p: PatternPiece) {
  const x = p.verticesMm.map((q) => q.x),
    y = p.verticesMm.map((q) => q.y);
  const x0 = Math.min(...x),
    w = Math.max(...x) - x0,
    mid = (Math.min(...y) + Math.max(...y)) / 2;
  p.grainlineStart = { x: x0 + w * 0.12, y: mid };
  p.grainlineEnd = { x: x0 + w * 0.6, y: mid };
}

/** The native cap solver stops within 2 mm. Correct the small residual against the
 * actual assembled armhole, preserving the crown height, underarm endpoints,
 * wrist geometry and sleeve length. Shift only intermediate cap control-point
 * coordinates. Refuse major corrections or an unbracketed solution. */
function trueSleeve(pieces: PatternPiece[], s: ConfirmedDraftSpec) {
  const sleeve = pieces.find((p) => p.name === 'Sleeve'),
    front = pieces.find((p) => p.name === 'Front Right'),
    back = pieces.find((p) => p.name === 'Back'),
    yoke = pieces.find((p) => p.name === 'Yoke');
  if (!sleeve || !front || !back || !yoke || (s.options?.sleeveStyle ?? 'long') !== 'long') return;
  const segments = props(sleeve.pathD);
  if (
    segments.length !== 13 ||
    props(front.pathD).length !== 12 ||
    props(back.pathD).length !== 9 ||
    props(yoke.pathD).length !== 8
  )
    return;
  const arm = [
    ...props(front.pathD).slice(4, 7),
    ...props(back.pathD).slice(4, 7),
    props(yoke.pathD)[1],
  ].reduce((sum, v) => sum + v.length, 0);
  const target = arm * (1 + Number(s.options?.sleevecapEase ?? 0) / 100);
  const underLeft = segments[5].end,
    underRight = segments[1].start,
    w = underRight.x - underLeft.x;
  const centre = (underLeft.x + underRight.x) / 2;
  function movePoint(x: number, y: number, k: number) {
    const t = (x - underLeft.x) / w,
      side = Math.min(t, 1 - t);
    // Localize the edit to the two wings, leaving all crown controls fixed.
    if (side <= 0 || side >= 0.3) return { x, y };
    const strength = k * Math.sin((Math.PI * side) / 0.3) ** 2;
    const dx = x - centre,
      dy = y - underLeft.y,
      r = Math.hypot(dx, dy);
    return { x: x + (strength * dx) / r, y: y + (strength * dy) / r };
  }
  const original = sleeve.pathD;
  function move(k: number) {
    return svgpath(original)
      .abs()
      .unshort()
      .unarc()
      .iterate((seg, index) => {
        if (index >= 2 && index <= 6 && seg[0] === 'C') {
          for (const j of [1, 3, 5] as const) {
            const pt = movePoint(seg[j], seg[j + 1] as number, k);
            seg[j] = pt.x;
            seg[j + 1] = pt.y;
          }
        }
      })
      .round(4)
      .toString();
  }
  const cap = (k: number) =>
    props(move(k))
      .slice(1, 6)
      .reduce((sum, v) => sum + v.length, 0);
  if (Math.abs(cap(0) - target) > 4) return;
  let lo = -Math.min(10, w * 0.04),
    hi = -lo;
  const rising = cap(hi) > cap(lo);
  if ((cap(lo) - target) * (cap(hi) - target) > 0) return;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (cap(mid) < target === rising) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2,
    d = move(k);
  const slit = nativePath(sleeve, 'fabric', (path) => props(path).length === 1);
  const pleats = nativePath(sleeve, 'dotted', (path) => (path.match(/m/gi)?.length ?? 0) > 1);
  const { points, nodes } = sampleCatalogOutline(d);
  const ff = Number(s.options?.ffsa ?? 150) / 100;
  const localAllowances = points.map((_, index) => s.seamAllowanceMm * (index < nodes[6] ? ff : 1));
  const cut = offsetBoundaries(points, localAllowances);
  sleeve.pathD = d;
  sleeve.verticesMm = points;
  sleeve.seamAllowanceVerticesMm = cut;
  sleeve.seamAllowancePathD = polygon(cut);
  sleeve.notches = sleeve.notches.map((n) =>
    n.y <= underLeft.y ? { ...n, ...movePoint(n.x, n.y, k) } : n,
  );
  const marks =
    (slit ? '<path d="' + slit + '" stroke="#222" stroke-width=".45" fill="none"/>' : '') +
    (pleats
      ? '<path d="' + pleats + '" stroke="#333" stroke-width=".4" stroke-dasharray="1 1" fill="none"/>'
      : '') +
    sleeve.notches
      .map(
        (n) =>
          '<path d="M' +
          num(n.x - 1.4) +
          ' ' +
          num(n.y + 2.5) +
          'l1.4 -2.5 1.4 2.5" stroke="#444" stroke-width=".4" fill="none"/>',
      )
      .join('');
  simpleDrawing(sleeve, marks);
}

export function prepareSimonPieces(pieces: PatternPiece[], spec: ConfirmedDraftSpec): PatternPiece[] {
  if (spec.constructionId !== 'simon') return pieces;
  const additions: PatternPiece[] = [];
  for (const p of pieces) reconstruct(p);
  trueSleeve(pieces, spec);
  for (const p of pieces.filter((p) => p.name === 'Collar' || p.name === 'Collar Stand')) {
    // Native offsets can cross at a stand's tight button-end curve. Union the
    // parallel allowance when it intersects, before duplicating the fusible ply.
    if (hasCrossingBoundary(p.seamAllowanceVerticesMm || [])) replaceCatalogCut(p, spec.seamAllowanceMm);
  }
  const collar = pieces.find((p) => p.name === 'Collar');
  if (collar) {
    const underPath = nativePath(collar, 'fabric dashed', (d) => props(d).length === 3);
    const original = commands(collar.pathD);
    if (underPath && original.length >= 9) {
      const u = structuredClone(collar);
      u.name = 'Undercollar';
      u.pieceKey = collar.pieceKey + '-under';
      const under = commands(underPath);
      const ends = [...original.slice(0, 3), ...under.slice(1), ...original.slice(7)];
      const path = ends.join('');
      outline(u, path, spec.seamAllowanceMm);
      u.notches = [];
      relabel(u, 'Cut 1 from fabric');
      simpleDrawing(u);
      additions.push(u);
      relabel(collar, 'Cut 1 from fabric');
      simpleDrawing(collar);
    }
  }
  const back = pieces.find((p) => p.name === 'Back');
  if (back) {
    const d = nativePath(back, 'fabric', (d) => props(d).length === 4 && /z\s*$/i.test(d));
    if (d) {
      const [a, b, c] = props(d);
      back.darts = [
        { tip: a.start, leg1: a.end, leg2: c.end },
        { tip: b.end, leg1: a.end, leg2: c.end },
      ];
    }
  }
  const cuff = pieces.find((p) => p.name === 'Cuff'),
    sl = pieces.find((p) => p.name === 'Sleeve');
  if (sl && cuff && (spec.options?.cuffStyle ?? 'angledBarrelCuff') === 'angledBarrelCuff') {
    const segments = props(sl.pathD),
      native = props(cuff.pathD);
    if (segments.length === 13 && native.length === 6) {
      // The original barrel-cuff and sleeve formulas treat overlap additively and
      // multiplicatively. Walk the sewn sleeve after removing both marked pleats.
      const width = [7, 8, 10, 12].reduce((n, i) => n + segments[i].length, 0);
      const height =
        Math.max(...cuff.verticesMm.map((q) => q.y)) - Math.min(...cuff.verticesMm.map((q) => q.y));
      const left = native[1].start.x,
        low = native[1].start.y,
        top = low - height,
        right = left + width,
        corner = height / 3;
      const points = [
        { x: left, y: top + corner },
        { x: left, y: low },
        { x: right, y: low },
        { x: right, y: top + corner },
        { x: right - corner, y: top },
        { x: left + corner, y: top },
      ];
      outline(cuff, polygon(points), spec.seamAllowanceMm);
      longGrain(cuff);
      const wrist = spec.measurements!.wrist,
        closed = wrist * (1 + Number(spec.options?.cuffEase ?? 20) / 100);
      const overlap = width - closed;
      const buttonX = right - overlap / 2,
        holeX = left + overlap / 2;
      const buttonRows = Number(spec.options?.cuffButtonRows ?? 1);
      let extras =
        '<path class="simon-wrist-fit" d="M' +
        num(holeX) +
        ' ' +
        num(low - height * 0.18) +
        'L' +
        num(buttonX) +
        ' ' +
        num(low - height * 0.18) +
        '" fill="none" stroke="#777" stroke-width=".25" stroke-dasharray="2 2"/>';
      for (let j = 0; j < buttonRows; j++) {
        const y = top + (height * (j + 1)) / (buttonRows + 1);
        const button = (x: number) =>
          '<circle cx="' +
          num(x) +
          '" cy="' +
          num(y) +
          '" r="2" fill="none" stroke="#333" stroke-width=".45"/>';
        extras +=
          button(buttonX) +
          '<path d="M' +
          num(holeX - 4) +
          ' ' +
          num(y) +
          'h8" fill="none" stroke="#333" stroke-width=".5"/>';
        if (spec.options?.barrelCuffNarrowButton !== false) extras += button(buttonX - wrist * 0.15);
      }
      relabel(cuff, 'Cut 4 mirrored from fabric');
      simpleDrawing(cuff, extras);
    }
  }
  for (const p of pieces.filter((p) => p.name.startsWith('Sleeve Placket'))) {
    longGrain(p);
    const root = new DOMParser().parseFromString(
      p.catalogDrawing!.svg,
      'image/svg+xml',
    ).documentElement!;
    const path = root.ownerDocument!.createElement('path');
    for (const [name, value] of Object.entries({
      class: 'grain',
      d: 'M' + xy(p.grainlineStart) + 'L' + xy(p.grainlineEnd),
      stroke: '#334f5a',
      'stroke-width': '.45',
    }))
      path.setAttribute(name, value);
    const label = root.ownerDocument!.createElement('text');
    label.setAttribute('x', String(p.grainlineStart.x));
    label.setAttribute('y', String(p.grainlineStart.y - 2));
    label.setAttribute('font-size', '3');
    label.textContent = 'Grain';
    root.appendChild(path);
    root.appendChild(label);
    p.catalogDrawing!.svg = new XMLSerializer().serializeToString(root);
  }
  for (const p of [...pieces, ...additions]) {
    if (!['Cuff', 'Collar Stand', 'Collar', 'Undercollar'].includes(p.name)) continue;
    if (p.name === 'Collar Stand') relabel(p, 'Cut 2 mirrored from fabric');
    const q = structuredClone(p);
    q.pieceKey += '-fusible';
    q.name = p.name + ' interfacing';
    q.fabricZone = 'Interfacing';
    q.cutQty = p.name === 'Cuff' ? 2 : p.cutQty;
    relabel(q, 'Cut ' + q.cutQty + (q.mirror ? ' mirrored' : '') + ' from interfacing');
    simpleDrawing(q);
    additions.push(q);
  }
  return [...pieces, ...additions];
}
