import { svgPathProperties } from 'svg-path-properties';
import type { Point2D, UniversalPatternBundle } from '../types/pattern';
import { compareOutlines } from './libraryCompare.ts';
import { maxProjectBytes } from './libraryFormat.ts';

interface SampledPath {
  points: Point2D[];
  closed: boolean;
  lengthMm: number;
}

interface SvgPiece {
  key: string | null;
  name: string;
  path: SampledPath;
  quantity: number | null;
  onFold: boolean;
}
export interface SvgReference {
  title: string;
  pieces: SvgPiece[];
}

function physicalLength(value: string | null) {
  const match = /^([\d.]+)\s*(mm|cm|in)$/i.exec(value || '');
  return match ? Number(match[1]) * ({ mm: 1, cm: 10, in: 25.4 }[match[2].toLowerCase()] || 0) : NaN;
}

function samplePath(path: string, sx = 1, sy = 1): SampledPath {
  if (
    path.length > 100000 ||
    !/^[MmLlHhVvCcSsQqTtAaZzEe\d\s,.+\-]+$/.test(path) ||
    (path.match(/[Mm]/g) || []).length !== 1
  ) {
    throw new Error('The SVG needs one continuous base stitch path per piece.');
  }
  const shape = new svgPathProperties(path);
  const length = shape.getTotalLength();
  if (!Number.isFinite(length) || length <= 0 || length * Math.max(sx, sy) > 120000)
    throw new Error('The SVG has an invalid piece length.');
  const first = shape.getPointAtLength(0),
    last = shape.getPointAtLength(length);
  const closed = Math.hypot(first.x - last.x, first.y - last.y) < 0.001;
  const points = Array.from({ length: 240 }, (_, i) => {
    const pt = shape.getPointAtLength((length * i) / (closed ? 240 : 239));
    return { x: pt.x * sx, y: pt.y * sy };
  });
  const lengthMm =
    sx === sy
      ? length * sx
      : points.reduce((sum, p, i) => {
          const next = points[i + 1] || (closed ? points[0] : p);
          return sum + Math.hypot(next.x - p.x, next.y - p.y);
        }, 0);
  return { points, closed, lengthMm };
}

function comparePaths(a: SampledPath, b: SampledPath) {
  const pathLengthDeltaMm = Math.round((a.lengthMm - b.lengthMm) * 100) / 100;
  if (a.closed !== b.closed)
    return { pathLengthDeltaMm, maxOutlineDeviationMm: null, status: 'Open and closed path types differ' };
  if (a.closed)
    return {
      pathLengthDeltaMm,
      maxOutlineDeviationMm: compareOutlines(a.points, b.points).maxOutlineDeviationMm,
      status: 'Closed outlines',
    };
  const aligned = (other: Point2D[]) =>
    a.points.reduce(
      (max, p, i) =>
        Math.max(
          max,
          Math.hypot(
            p.x - a.points[0].x - (other[i].x - other[0].x),
            p.y - a.points[0].y - (other[i].y - other[0].y),
          ),
        ),
      0,
    );
  const deviation = Math.min(aligned(b.points), aligned([...b.points].reverse()));
  return {
    pathLengthDeltaMm,
    maxOutlineDeviationMm: Math.round(deviation * 100) / 100,
    status: 'Open stitch paths',
  };
}

export function readSvgReference(markup: string, filename: string): SvgReference {
  if (markup.length > maxProjectBytes || /<!\s*(?:doctype|entity)\b/i.test(markup))
    throw new Error('Choose an exported Pattern Engine SVG.');
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg')
    throw new Error('This file is not a vector drawing.');
  const box = (root.getAttribute('viewBox') || '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const sx = physicalLength(root.getAttribute('width')) / box[2],
    sy = physicalLength(root.getAttribute('height')) / box[3];
  if (![sx, sy].every((n) => Number.isFinite(n) && n > 0) || box.length !== 4)
    throw new Error('This SVG needs a physical width, height and viewBox to compare in millimetres.');
  const groups = Array.from(root.childNodes).filter(
    (n) => n.nodeType === 1 && (n as Element).localName === 'g',
  ) as Element[];
  if (groups.length > 260) throw new Error('This SVG contains too many piece groups.');
  const pieces: SvgPiece[] = [];
  for (const group of groups) {
    const transform = group.getAttribute('transform');
    if (transform && !/^translate\([\d\s.,e+\-]+\)$/i.test(transform)) continue;
    const seamPath = group.getAttribute('data-seam-path');
    if (group.getAttribute('data-pattern-piece') && seamPath) {
      const quantity = Number.parseInt(group.getAttribute('data-cut-qty') || '', 10);
      pieces.push({
        key: group.getAttribute('data-piece-key'),
        name: group.getAttribute('data-piece-name') || 'Unnamed piece',
        path: samplePath(seamPath, sx, sy),
        quantity: Number.isFinite(quantity) ? quantity : null,
        onFold: group.getAttribute('data-on-fold') === 'true',
      });
      continue;
    }
    // The original SVG exporter placed each named piece and its cut count in
    // one translated group. Its base contour is the only solid closed outline.
    const labels = Array.from(group.getElementsByTagName('text')).map((el) => (el.textContent || '').trim());
    const cut = labels.findIndex((label) => /^Cut \d+/i.test(label));
    if (cut < 1) continue;
    const paths = Array.from(group.childNodes).filter(
      (n) => n.nodeType === 1 && (n as Element).localName === 'path',
    ) as Element[];
    const solid = paths.filter(
      (p) =>
        /[zZ]\s*$/.test(p.getAttribute('d') || '') &&
        (!p.getAttribute('stroke-dasharray') || p.getAttribute('stroke-dasharray') === 'none') &&
        !p.hasAttribute('transform'),
    );
    if (solid.length !== 1)
      throw new Error('This SVG has ambiguous base outlines. Use the project JSON to compare its pieces.');
    pieces.push({
      key: null,
      name: labels[cut - 1],
      path: samplePath(solid[0].getAttribute('d')!, sx, sy),
      quantity: Number(/^Cut (\d+)/i.exec(labels[cut])![1]),
      onFold: /on fold/i.test(labels[cut]),
    });
  }
  if (!pieces.length)
    throw new Error('Choose a Pattern Engine SVG with labeled pieces, or compare a project JSON.');
  return { title: filename, pieces };
}

export function compareSvgReference(active: UniversalPatternBundle, reference: SvgReference) {
  const remaining = new Set(reference.pieces);
  const added: string[] = [];
  const matched = active.pieces.flatMap((piece) => {
    const keyed = reference.pieces.find((p) => p.key === piece.pieceKey && remaining.has(p));
    const names = Array.from(remaining).filter(
      (p) => !p.key && p.name.toLowerCase() === piece.name.toLowerCase(),
    );
    const match = keyed || (names.length === 1 ? names[0] : undefined);
    if (!match) {
      added.push(piece.name);
      return [];
    }
    remaining.delete(match);
    return [
      {
        name: piece.name,
        pieceKey: piece.pieceKey,
        ...comparePaths(samplePath(piece.pathD), match.path),
        cutCountDelta: match.quantity === null ? null : piece.cutQty - match.quantity,
        foldChanged: piece.cutOnFold !== match.onFold,
      },
    ];
  });
  return {
    format: 'pattern-engine-svg-comparison-v1',
    activeId: active.id,
    activeTitle: active.title,
    referenceTitle: reference.title,
    method:
      'Active minus reference. Base stitch paths are sampled at 240 points in physical millimetres. SVG files do not encode named seam pairs.',
    matched,
    added,
    removed: Array.from(remaining, (p) => p.name),
  };
}
