import { draft } from '../../archive/pattern-engine/studio/draft.mjs';
import type { ConfirmedDraftSpec, PatternPiece } from '../types/pattern';
import { offsetBoundaries } from './offsetBoundaries';
import {
  developCap,
  normalizeCatalogCut,
  replaceCatalogCut,
  setCatalogCut,
} from './catalogContours';
import { svgPathProperties } from 'svg-path-properties';
import { sampleCatalogOutline, studioPiece, type EnginePiece } from './catalogDrawing';

function rectangle(
  name: string,
  width: number,
  height: number,
  sa: number,
  note: string,
): EnginePiece {
  const p = draft({
    design: 'panel',
    sa,
    custom: [{ name, shape: 'rectangle', width, height, count: 1, note }],
  }).pieces[0];
  return { ...p, cut: 'Cut 1 from fabric', note };
}
function edgeLengths(p: EnginePiece, id: string) {
  const item = studioPiece(p, 0, id)!;
  const [a, b, c] = item.verticesMm;
  return [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
}
export function prepareTrims(
  enginePieces: EnginePiece[],
  spec: ConfirmedDraftSpec,
  neckband?: EnginePiece,
) {
  const id = spec.constructionId!;
  if (id === 'kimono') {
    // A long collar or sash runs parallel to the selvedge, rather than across a narrow roll.
    for (const [i, p] of enginePieces.entries()) {
      if (!['Tie belt', 'Front and neck band'].includes(p.name)) continue;
      const [length, width] = edgeLengths(p, id);
      enginePieces[i] = rectangle(p.name, width, length, spec.seamAllowanceMm, p.note);
    }
  }
  if (id === 'paco' || id === 'hugo') {
    // Both native drawings specify a fold which their stored cutting quantity omits.
    const name = id === 'paco' ? 'Front Pocket Bag' : 'Pocket';
    const p = enginePieces.find((p) => p.name === name);
    if (p)
      p.cut = id === 'paco' ? 'Cut 2 on the fold from lining' : 'Cut 1 on the fold from fabric';
  }
  if (id === 'sven') {
    const i = enginePieces.findIndex((p) => p.name === 'Waistband');
    if (i >= 0) {
      // The native rectangle spans the whole hip circumference, less ribbing reduction.
      const [length, width] = edgeLengths(enginePieces[i], id);
      const band = rectangle(
        'Waistband',
        length,
        width,
        spec.seamAllowanceMm,
        'Cut one full-length waistband with stretch along its length.',
      );
      enginePieces[i] = { ...band, cut: 'Cut 1 from ribbing' };
    }
  }
  if (!neckband) return;
  enginePieces.push(neckband);
  const head = spec.measurements?.head;
  if (!(typeof head === 'number' && head >= 250 && head <= 850)) return;
  const [relaxed] = edgeLengths(neckband, id);
  if (relaxed >= head + 25) return;
  const depth = Math.max(50, Math.ceil((head + 25 - relaxed) / 2 + 5));
  enginePieces.push(
    rectangle(
      'Back opening binding',
      depth * 2,
      12,
      spec.seamAllowanceMm,
      `Cut with stretch along the long edge. Bind a ${depth} mm centre-back slash; close the top using a button and thread loop. Cut the slit only after staystitching the opened-out back.`,
    ),
  );
}

export function prepareTee(pieces: PatternPiece[], spec: ConfirmedDraftSpec) {
  const sweat = spec.constructionId === 'sven',
    sl = pieces.find((p) => p.name === 'Sleeve')!;
  const armhole = pieces
    .filter((p) => ['Front', 'Back'].includes(p.name))
    .reduce((sum, p) => {
      const segments = new svgPathProperties(p.pathD).getParts().filter((p) => p.length > 0.002);
      return sum + segments.slice(2, sweat ? 5 : 4).reduce((n, b) => n + b.length, 0);
    }, 0);
  developCap(sl, sweat ? 1 : 2, sweat ? 6 : 7, armhole);
  if (sweat) replaceCatalogCut(sl, spec.seamAllowanceMm);
  else {
    const { points, nodes } = sampleCatalogOutline(sl.pathD);
    const a = points.map((_, i) =>
      i < nodes[1] ? 3 * spec.seamAllowanceMm : spec.seamAllowanceMm,
    );
    setCatalogCut(sl, offsetBoundaries(points, a, new Set([0])));
  }
  for (const p of pieces.filter((p) => ['Front', 'Back'].includes(p.name))) normalizeCatalogCut(p);
}
