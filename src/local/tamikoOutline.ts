import { svgPathProperties } from 'svg-path-properties';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { planCuttingLayout } from './materialLayout';
import type { Point2D, PatternPiece, ConfirmedDraftSpec } from '../types/pattern';

/** The original drawing contains a perimeter followed by three pen-up stitching lines.
 * Its allowance covers the scooped armhole only and extends beyond the fabric fold.
 * Trim that curve against the fold and retain the two flat intervals on either side. */
export function tamikoOutline(d: string, allowance: string) {
  const perimeter = d.match(/^[\s\S]*?z/i)?.[0];
  if (!perimeter) throw Error('Tamiko needs a closed rectangular panel and armhole.');
  const segments = new svgPathProperties(perimeter).getParts().filter((s) => s.length > 0.002);
  if (segments.length !== 7) throw Error('Unrecognized Tamiko armhole and fold geometry.');
  if (allowance === d) return { perimeter, cut: perimeter };
  const curve = new svgPathProperties(allowance);
  const y = segments[1].end.y;
  if (Math.abs(segments[4].start.y - y) > 0.05) throw Error('Tamiko needs a straight fabric fold.');
  const length = curve.getTotalLength(),
    points: Point2D[] = [];
  let previous = curve.getPointAtLength(0);
  for (let i = 1; i <= Math.ceil(length); i++) {
    const p = curve.getPointAtLength((i * length) / Math.ceil(length));
    if (previous.y > y !== p.y > y) {
      const fraction = (y - previous.y) / (p.y - previous.y);
      points.push({ x: previous.x + (p.x - previous.x) * fraction, y });
    }
    if (p.y <= y) points.push(p);
    previous = p;
  }
  if (points.length < 3 || Math.abs(points[0].y - y) > 0.02 || Math.abs(points.at(-1)!.y - y) > 0.02)
    throw Error('The Tamiko armhole allowance is too wide to lie inside the fabric fold.');
  const outline = [segments[0].start, segments[0].end, ...points, segments[4].end, segments[5].end];
  return {
    perimeter,
    cut:
      outline.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(3) + ' ' + p.y.toFixed(3)).join(' ') + ' Z',
  };
}

/** This unstructured rectangle can take a crosswise fold in plain, stable cloth.
 * Show the alternate warp on the printed piece when the preferred lengthwise
 * fold would be wider than the cloth. Directional fabrics retain their grain. */
export function selectTamikoGrain(piece: PatternPiece, spec: ConfirmedDraftSpec) {
  const fabric = spec.fabricType,
    width = Number(spec.options?.fabricWidthMm ?? 1400);
  if (
    !/linen|muslin|calico|plain weave|broadcloth|poplin|lawn/i.test(fabric) ||
    /stripe|check|plaid|directional|print|nap|pile|velvet|corduroy|denim|twill|stretch|jersey|knit/i.test(
      fabric,
    )
  )
    return;
  const source = planCuttingLayout([piece], width)[0].placements[0];
  if (source.bounds.right <= width) return;
  const points = piece.verticesMm,
    xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const min = Math.min(...ys),
    max = Math.max(...ys),
    x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const a = { x, y: min + (max - min) * 0.25 },
    b = { x, y: min + (max - min) * 0.65 };
  const alternate = { ...piece, grainlineStart: a, grainlineEnd: b };
  if (planCuttingLayout([alternate], width)[0].placements[0].bounds.right > width) return;
  piece.grainlineStart = a;
  piece.grainlineEnd = b;
  const note =
    'Use the crosswise fabric fold shown for this plain woven cloth. The separate grain arrow runs parallel to the selvedges. Compare warp and weft behaviour on a swatch before cutting.';
  piece.sewingNotes += ' ' + note;
  const root = new DOMParser().parseFromString(
    piece.catalogDrawing!.svg,
    'image/svg+xml',
  ).documentElement!;
  for (const t of Array.from(root.getElementsByTagName('textPath')))
    if (/cut on fold.*grainline/i.test(t.textContent || '')) t.textContent = 'Crosswise fold';
  const axis = root.ownerDocument!.createElement('path');
  for (const [k, v] of Object.entries({
    d: `M${a.x} ${a.y} L${b.x} ${b.y} m-2 -5 l2 5 2 -5`,
    fill: 'none',
    stroke: '#34323a',
    'stroke-width': 0.7,
  }))
    axis.setAttribute(k, String(v));
  root.appendChild(axis);
  const label = root.ownerDocument!.createElement('text');
  label.setAttribute('x', String(a.x + 3));
  label.setAttribute('y', String(a.y));
  label.setAttribute('font-size', '4');
  label.textContent = 'Lengthwise grain';
  root.appendChild(label);
  piece.catalogDrawing!.svg = new XMLSerializer().serializeToString(root);
}
