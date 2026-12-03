import ClipperLib from 'clipper-lib';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import svgpath from 'svgpath';
import type { PatternPiece, Point2D } from '../types/pattern';
import { svgPathProperties } from 'svg-path-properties';
import { sampleCatalogOutline } from './catalogDrawing';

export function absoluteCatalogSegments(d: string) {
  const parts: Array<Array<string | number>> = [];
  svgpath(d)
    .abs()
    .unshort()
    .unarc()
    .iterate((s) => {
      parts.push([...s]);
    });
  return parts;
}
const pathOf = (points: Point2D[]) =>
  points.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ') + ' Z';
/** An external parallel allowance, unioned at intersecting concave corner offsets. */
export function catalogOutsideAllowance(points:Point2D[], name:string, sa:number, foldX?:number) {
  const source = points.map((p) => ({
    X: Math.round(p.x * 1000),
    Y: Math.round(p.y * 1000),
  }));
  const off = new ClipperLib.ClipperOffset(2, 0.05 * 1000),
    solution: Array<{ X: number; Y: number }[]> = [];
  off.AddPath(source, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  off.Execute(solution, sa * 1000);
  if (solution.length !== 1)
    throw Error('Unable to form a single outside cut contour on ' + name);
  if (foldX !== undefined) {
    // The allowance stops at the folded selvedge. Clip the true outside offset against that line.
    const scale = 1000,
      x = foldX * scale,
      right = points.reduce((sum, p) => sum + p.x, 0) / points.length > foldX;
    const domain = [
      { X: right ? x : -1e8, Y: -1e8 },
      { X: right ? 1e8 : x, Y: -1e8 },
      { X: right ? 1e8 : x, Y: 1e8 },
      { X: right ? x : -1e8, Y: 1e8 },
    ];
    const solver = new ClipperLib.Clipper();
    solver.AddPath(solution[0], ClipperLib.PolyType.ptSubject, true);
    solver.AddPath(domain, ClipperLib.PolyType.ptClip, true);
    solution.length = 0;
    solver.Execute(
      ClipperLib.ClipType.ctIntersection,
      solution,
      ClipperLib.PolyFillType.pftNonZero,
      ClipperLib.PolyFillType.pftNonZero,
    );
    if (solution.length !== 1) throw Error('The folded shape splits into distinct cut surfaces.');
  }
  return solution[0].map((p) => ({ x: p.X / 1000, y: p.Y / 1000 }));
}
export function replaceCatalogCut(piece: PatternPiece, sa: number, foldX?: number) {
  setCatalogCut(piece,catalogOutsideAllowance(piece.verticesMm,piece.name,sa,foldX));
}
export function setCatalogCut(piece: PatternPiece, cut: Point2D[]) {
  const root = new DOMParser().parseFromString(
    piece.catalogDrawing!.svg,
    'image/svg+xml',
  ).documentElement!;
  for (const p of Array.from(root.getElementsByTagName('path')))
    if ((p.getAttribute('class') || '').split(/\s+/).includes('sa')) p.parentNode?.removeChild(p);
  const d = pathOf(cut),
    outline = root.ownerDocument!.createElement('path');
  for (const [k, v] of Object.entries({
    d,
    fill: 'none',
    stroke: '#2a2430',
    'stroke-width': '0.65',
    class: 'sa',
  }))
    outline.setAttribute(k, v);
  root.appendChild(outline);
  piece.seamAllowancePathD = d;
  piece.seamAllowanceVerticesMm = sampleCatalogOutline(d).points;
  piece.catalogDrawing!.svg = new XMLSerializer().serializeToString(root);
}
/** Native offset paths sometimes return across themselves by fractions of a millimetre
 * where two curves meet. Union their winding and retain the one outer silhouette. */
export function normalizeCatalogCut(p: PatternPiece) {
  const input = p.seamAllowanceVerticesMm!.map((q) => ({
    X: Math.round(q.x * 1000),
    Y: Math.round(q.y * 1000),
  }));
  const shapes: Array<{ X: number; Y: number }[]> = ClipperLib.Clipper.SimplifyPolygon(
    input,
    ClipperLib.PolyFillType.pftNonZero,
  );
  const contours = shapes.filter((c) => ClipperLib.Clipper.Area(c) > 10000);
  if (contours.length === 1)
    setCatalogCut(
      p,
      contours[0].map((q) => ({ x: q.X / 1000, y: q.Y / 1000 })),
    );
}
/** Develop a raglan or set-in sleeve cap to mating panel lengths. Only its control
 * points and interior cap junctions move. The underarm endpoints, wrist and sleeve
 * length along the underarm stay fixed, including mirrored and shortened sleeves. */
export function developCap(p: PatternPiece, start: number, end: number, length: number) {
  const src = absoluteCatalogSegments(p.pathD);
  const parts = new svgPathProperties(p.pathD).getParts().filter((p) => p.length > 0.002);
  const y1 = parts[start].start.y,
    y2 = parts[end - 1].end.y,
    x1 = parts[start].start.x,
    x2 = parts[end - 1].end.x;
  const baseline = (x: number) =>
    Math.abs(x2 - x1) > 0.01 ? y1 + ((y2 - y1) * (x - x1)) / (x2 - x1) : y1;
  const develop = (factor: number) => {
    const segs = src.map((a) => [...a]);
    for (let i = start + 1; i <= end; i++) {
      const op = segs[i];
      for (let j = 1; j < op.length - 1; j += 2) {
        const x = Number(op[j]),
          y = Number(op[j + 1]);
        op[j + 1] = +(baseline(x) + (y - baseline(x)) * factor).toFixed(4);
      }
    }
    return segs.map((s) => s.join(' ')).join(' ');
  };
  let lo = 0.2,
    hi = 2;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const measured = new svgPathProperties(develop(mid))
      .getParts()
      .filter((p) => p.length > 0.002)
      .slice(start, end)
      .reduce((n, p) => n + p.length, 0);
    if (measured < length) lo = mid;
    else hi = mid;
  }
  const d = develop((lo + hi) / 2);
  if (Math.abs(parts.slice(start, end).reduce((n, p) => n + p.length, 0) - length) < 0.08) return;
  p.pathD = d;
  p.verticesMm = sampleCatalogOutline(d).points;
  const root = new DOMParser().parseFromString(
    p.catalogDrawing!.svg,
    'image/svg+xml',
  ).documentElement!;
  for (const path of Array.from(root.getElementsByTagName('path')))
    if ((path.getAttribute('class') || '').trim() === 'fabric') path.parentNode?.removeChild(path);
  for (const el of Array.from(root.getElementsByTagName('use')))
    if (/notch$/i.test(el.getAttribute('xlink:href') || '')) el.parentNode?.removeChild(el);
  p.notches = [];
  const outline = root.ownerDocument!.createElement('path');
  for (const [k, v] of Object.entries({
    d,
    fill: 'none',
    stroke: '#484054',
    'stroke-dasharray': '2 2',
    'stroke-width': '.45',
    class: 'fabric',
  }))
    outline.setAttribute(k, v);
  root.appendChild(outline);
  p.catalogDrawing!.svg = new XMLSerializer().serializeToString(root);
}
export function scaleCatalogLength(p: PatternPiece, factor: number, sa: number) {
  const root = new DOMParser().parseFromString(
    p.catalogDrawing!.svg,
    'image/svg+xml',
  ).documentElement!;
  const group = root.ownerDocument!.createElement('g');
  group.setAttribute('transform', 'scale(1 ' + factor + ')');
  for (const child of Array.from(root.childNodes))
    if (child.nodeName !== 'defs') group.appendChild(child);
  root.appendChild(group);
  p.heightMm = Math.ceil(p.heightMm * factor + sa);
  root.setAttribute('viewBox', `0 0 ${p.widthMm} ${p.heightMm}`);
  root.setAttribute('height', p.heightMm + 'mm');
  p.catalogDrawing!.svg = new XMLSerializer().serializeToString(root);
  p.pathD = svgpath(p.pathD).scale(1, factor).round(4).toString();
  p.verticesMm = sampleCatalogOutline(p.pathD).points;
  p.grainlineStart = { x: p.grainlineStart.x, y: p.grainlineStart.y * factor };
  p.grainlineEnd = { x: p.grainlineEnd.x, y: p.grainlineEnd.y * factor };
  p.notches = p.notches.map((n) => ({ ...n, y: n.y * factor }));
  replaceCatalogCut(p, sa);
}
