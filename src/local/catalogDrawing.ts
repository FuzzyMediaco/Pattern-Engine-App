import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom';
import svgpath from 'svgpath';
import { svgPathProperties } from 'svg-path-properties';
import type { PatternPiece, Point2D } from '../types/pattern';

export interface EnginePiece {
  name: string;
  svg: string;
  width: number;
  height: number;
  cut: string;
  note: string;
}

const all = (root: Element, tag = '*') => Array.from(root.getElementsByTagName(tag));
const hasClass = (el: Element, name: string) =>
  (el.getAttribute('class') || '').split(/\s+/).includes(name);

function declarations(css: string) {
  return css
    .split(';')
    .map((pair) => pair.split(':').map((s) => s.trim()))
    .filter((pair) => pair.length === 2 && pair[0] && pair[1]);
}

function inlineStyles(root: Element) {
  // Both drawing engines emit simple tag, class and tag.class selectors scoped to the root SVG.
  const styles = all(root, 'style');
  const rules = styles
    .flatMap((style) => {
      const css = (style.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '');
      return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, values]) =>
        selectors.split(',').flatMap((selector) => {
          const m = /^(?:svg\.[\w-]+\s+)?([a-z]*)\.?([\w-]*)$/i.exec(selector.trim());
          return m
            ? [
                {
                  tag: m[1],
                  cls: m[2],
                  priority: Number(!!m[1]) + 10 * Number(!!m[2]),
                  attrs: declarations(values),
                },
              ]
            : [];
        }),
      );
    })
    .sort((a, b) => a.priority - b.priority);
  for (const style of styles) style.parentNode?.removeChild(style);
  for (const el of all(root)) {
    const inline = declarations(el.getAttribute('style') || '');
    for (const rule of rules) {
      if ((!rule.tag || rule.tag === el.tagName) && (!rule.cls || hasClass(el, rule.cls))) {
        for (const [key, value] of rule.attrs) el.setAttribute(key, value);
      }
    }
    for (const [key, value] of inline) el.setAttribute(key, value);
    el.removeAttribute('style');
  }
}

function worldPath(el: Element, d: string) {
  const transforms: string[] = [];
  for (
    let current: Element | null = el;
    current?.nodeType === 1;
    current = current.parentNode as Element
  ) {
    const transform = current.getAttribute('transform');
    if (transform) transforms.unshift(transform);
  }
  return svgpath(d).transform(transforms.join(' ')).abs().round(3).toString();
}

function pathPoints(path: string) {
  const source = new svgPathProperties(path);
  const length = source.getTotalLength();
  const samples = Math.min(240, Math.max(8, Math.ceil(length / 5)));
  const points: Point2D[] = [];
  for (let i = 0; i <= samples; i++) {
    const p = source.getPointAtLength((length * i) / samples);
    points.push({ x: +p.x.toFixed(3), y: +p.y.toFixed(3) });
  }
  return points;
}

function area(points: Point2D[]) {
  return Math.abs(
    points.reduce((sum, a, i) => {
      const b = points[(i + 1) % points.length];
      return sum + a.x * b.y - b.x * a.y;
    }, 0),
  );
}

// Join two single-contour curves in perimeter order. FreeSewing's shark teeth have
// a raw zigzag edge and a separate allowance on the edge sewn into the mouth.
function joinCutEdges(first: string, second: string) {
  const a = new svgPathProperties(first),
    b = new svgPathProperties(second);
  const end = a.getPointAtLength(a.getTotalLength()),
    start = b.getPointAtLength(0);
  const reversed = Math.hypot(end.x - start.x, end.y - start.y) > 0.1;
  const segments: string[] = [];
  svgpath(second)
    .abs()
    .unshort()
    .unarc()
    .iterate((s, _i, x, y) => {
      const kind = s[0];
      if (kind === 'M' || kind === 'Z' || kind === 'z') return;
      if (!reversed) {
        segments.push(s.join(' '));
        return;
      }
      if (kind === 'C') segments.unshift(`C${s[3]} ${s[4]} ${s[1]} ${s[2]} ${x} ${y}`);
      else if (kind === 'Q') segments.unshift(`Q${s[1]} ${s[2]} ${x} ${y}`);
      else segments.unshift(`L${x} ${y}`);
    });
  return first + ' ' + segments.join(' ') + ' Z';
}

function endpoints(el: Element | undefined) {
  if (!el) return;
  const d =
    el.getAttribute('d') ||
    `M ${el.getAttribute('x1')} ${el.getAttribute('y1')} L ${el.getAttribute('x2')} ${el.getAttribute('y2')}`;
  const line = new svgPathProperties(worldPath(el, d));
  return [line.getPointAtLength(0), line.getPointAtLength(line.getTotalLength())];
}

function scopeDrawing(root: Element, prefix: string) {
  const ids = new Map<string, string>();
  const elements = all(root);
  for (const el of elements) {
    const id = el.getAttribute('id');
    if (id && ids.has(id)) {
      // Inherited blocks can repeat an identical path with its inherited ID.
      el.removeAttribute('id');
    } else if (id) {
      ids.set(id, prefix + '-' + id);
      el.setAttribute('id', prefix + '-' + id);
    }
  }
  for (const el of elements) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith('data-')) {
        el.removeAttributeNode(attr);
        continue;
      }
      if (attr.localName === 'href' && attr.value.startsWith('#')) {
        attr.value = '#' + ids.get(attr.value.slice(1));
      } else if (attr.value.includes('url(#')) {
        attr.value = attr.value.replace(/url\(#([^)]+)\)/g, (ref, id) =>
          ids.has(id) ? `url(#${ids.get(id)})` : ref,
        );
      }
    }
  }
}

export function studioPiece(
  piece: EnginePiece,
  index: number,
  designId: string,
): PatternPiece | undefined {
  // The archived FreeSewing renderer's head starts a group that is closed only in full-sheet mode.
  const svg = piece.svg.replace('<g id="fs-container"><style>', '<style>');
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement!;
  const group = all(root, 'g').find((g) => g.getAttribute('id')?.startsWith('fs-stack-'));
  const paths = all(group || root, 'path');
  if (!paths.length) return; // Optional garment parts can legitimately be hidden by the selected construction.
  const custom = !group;
  if (custom) paths[0].setAttribute('class', 'sa');
  const seams = custom
    ? paths.filter((p) => hasClass(p, 'seam'))
    : paths.filter(
        (p) =>
          !(p.getAttribute('class') || '').trim() ||
          /^(?:fabric|lining|various|canvas|interfacing)$/.test(
            (p.getAttribute('class') || '').trim(),
          ),
      );
  const outlines = seams
    .map((p) => {
      const d = worldPath(p, p.getAttribute('d')!);
      const points: Point2D[] = [];
      if (custom)
        svgpath(d)
          .abs()
          .iterate((segment) => {
            if (segment[0] === 'M' || segment[0] === 'L')
              points.push({ x: segment[1], y: segment[2] });
          });
      else points.push(...pathPoints(d));
      return { d, points, area: area(points) };
    })
    .sort((a, b) => b.area - a.area);
  if (!outlines.length)
    throw new Error(`The ${piece.name} piece did not produce a stitching outline.`);
  let seam = outlines[0];
  // Individual annotation edges can enclose more signed area against a chord
  // than the whole crescent-shaped mouth. Its native closed path is definitive.
  if (designId === 'hi' && piece.name === 'Mouth')
    seam = outlines.find((p) => /z$/i.test(p.d)) || seam;
  const allowances = paths.filter((p) => hasClass(p, 'sa'));
  let cutPath = allowances.map((p) => worldPath(p, p.getAttribute('d')!)).join(' ') || seam.d;
  if (designId === 'hi' && /^(Upper|Lower) Teeth$/.test(piece.name)) {
    const [sewn, rawTips] = seams.map((p) => worldPath(p, p.getAttribute('d')!));
    // Only the smooth edge is stitched. The tooth tips are cut directly on the marked zigzag.
    const shape = joinCutEdges(sewn, rawTips);
    seam = { ...seam, d: sewn, points: pathPoints(shape) };
    cutPath = joinCutEdges(cutPath, rawTips);
  }
  const grain = endpoints(
    [...paths, ...all(root, 'line')].find(
      (p) => hasClass(p, 'grain') || p.getAttribute('data-text')?.includes('grainline'),
    ),
  );
  const fold = endpoints(
    [...paths, ...all(root, 'line')].find(
      (p) => hasClass(p, 'fold') || p.getAttribute('data-text')?.includes('cutOnFold'),
    ),
  );
  const notches = all(group || root, 'use')
    .filter((p) => /notch$/i.test(p.getAttribute('xlink:href') || ''))
    .map((p) => {
      const point = new svgPathProperties(
        worldPath(p, `M ${p.getAttribute('x')} ${p.getAttribute('y')} l 1 0`),
      ).getPointAtLength(0);
      return { ...point, angleDeg: 0, type: 'single' as const };
    });
  const key = designId + '-' + (index + 1);
  inlineStyles(root);
  // FreeSewing serializes its definition registry with auxiliary text nodes between the symbols.
  const defs = all(root, 'defs')[0];
  if (defs)
    for (const child of Array.from(defs.childNodes))
      if (child.nodeType !== 1) defs.removeChild(child);
  scopeDrawing(root, key);
  const drawing = new XMLSerializer().serializeToString(root);
  const material = /from (fabric|lining|interfacing|canvas|contrast)/i
    .exec(piece.cut)?.[1]
    ?.toLowerCase();
  const qty = Number(/\bCut (\d+)/i.exec(piece.cut)?.[1] || 1);
  const fallback = seam.points[0];
  return {
    pieceKey: key,
    name: piece.name,
    cutQty: qty,
    mirror: /mirrored/i.test(piece.cut),
    cutOnFold: /on (the )?fold/i.test(piece.cut),
    fabricZone:
      material === 'lining'
        ? 'Lining'
        : material === 'interfacing'
          ? 'Interfacing'
          : material === 'contrast'
            ? 'Contrast'
            : 'Main',
    widthMm: piece.width,
    heightMm: piece.height,
    verticesMm: seam.points,
    pathD: seam.d,
    seamAllowancePathD: cutPath,
    seamAllowanceVerticesMm: pathPoints(cutPath),
    gradedContours: [],
    grainlineStart: grain?.[0] || fallback,
    grainlineEnd: grain?.[1] || fallback,
    ...(fold ? { foldEdgeStart: fold[0], foldEdgeEnd: fold[1] } : {}),
    notches,
    darts: [],
    seamEdges: [],
    sewingNotes: [piece.cut, piece.note].filter(Boolean).join('. '),
    catalogDrawing: { svg: drawing, cutInstructions: piece.cut },
  };
}
