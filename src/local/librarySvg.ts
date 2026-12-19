import { DOMImplementation, DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom';

// Rebuild a drawing using SVG geometry and presentation attributes only. Incoming
// project files can include drawings made by older versions of Pattern Engine.
const svgNamespace = 'http://www.w3.org/2000/svg';
const elements = new Set([
  'svg',
  'g',
  'defs',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textPath',
  'title',
  'desc',
  'pattern',
  'clipPath',
  'symbol',
  'use',
  'linearGradient',
  'radialGradient',
  'stop',
  'marker',
]);
const attributes = new Set([
  'id',
  'class',
  'viewBox',
  'preserveAspectRatio',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'fx',
  'fy',
  'width',
  'height',
  'd',
  'points',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linejoin',
  'stroke-linecap',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'letter-spacing',
  'textLength',
  'lengthAdjust',
  'startOffset',
  'clip-path',
  'clip-rule',
  'clipPathUnits',
  'patternUnits',
  'patternContentUnits',
  'patternTransform',
  'gradientUnits',
  'gradientTransform',
  'offset',
  'stop-color',
  'stop-opacity',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerWidth',
  'markerHeight',
  'markerUnits',
  'refX',
  'refY',
  'orient',
  'vector-effect',
  'display',
  'visibility',
  'href',
]);
const paintAttributes = new Set(['fill', 'stroke', 'stop-color']);
const referenceAttributes = new Set(['clip-path', 'marker-start', 'marker-mid', 'marker-end']);
const localId = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const paint = /^(?:#[\da-f]{3,8}|[a-z]{1,24}|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i;
const maxDrawingLength = 5 * 1024 * 1024;

export function sanitizeDiagramSvg(markup: string): string {
  if (!markup || markup.length > maxDrawingLength || /<!\s*(?:doctype|entity)\b/i.test(markup)) return '';
  // Use the same parser and serializer in the worker, browser and project
  // importer. The sanitized SVG is also the artwork used for issue identity.
  let source: Element | null;
  try {
    source = new DOMParser({onError(){throw Error('Invalid drawing.');}}).parseFromString(markup, 'image/svg+xml').documentElement;
  } catch { return ''; }
  if (source?.localName !== 'svg' || source.namespaceURI !== svgNamespace) return '';
  const doc = new DOMImplementation().createDocument(svgNamespace, 'svg', null);
  const root = doc.documentElement!;
  const ids = new Set<string>();
  const localLinks: Array<[Element, string, string]> = [];
  let count = 0;

  const copyAttribute = (target: Element, key: string, raw: string) => {
    if (!attributes.has(key)) return;
    const value = raw.trim();
    if (key === 'class') {
      if (value.split(/\s+/).includes('sa')) target.setAttribute('class', 'sa');
      return;
    }
    if (key === 'id') {
      if (localId.test(value)) {
        ids.add(value);
        target.setAttribute('id', value);
      }
      return;
    }
    if (key === 'href') {
      if (
        (target.localName === 'use' || target.localName === 'textPath') &&
        value[0] === '#' &&
        localId.test(value.slice(1))
      ) {
        localLinks.push([target, key, value.slice(1)]);
      }
      return;
    }
    if (paintAttributes.has(key) || referenceAttributes.has(key)) {
      const fragment = /^url\(#([\w.:-]+)\)$/i.exec(value);
      if (fragment) localLinks.push([target, key, fragment[1]]);
      else if (paintAttributes.has(key) && paint.test(value)) target.setAttribute(key, value);
      return;
    }
    if (key === 'd') {
      if (!/^[MmLlHhVvCcSsQqTtAaZzEe\d\s,.+\-]+$/.test(value)) return;
    } else if (!/^[A-Za-z0-9 _.,()+%\-]+$/.test(value) || /url\s*\(/i.test(value)) return;
    target.setAttribute(key, value);
  };

  const copy = (from: Element, to: Element, depth: number) => {
    if (depth > 60 || ++count > 20000) throw new RangeError('Drawing is too complex.');
    for (const attr of Array.from(from.attributes)) {
      if (attr.name === 'style') {
        for (const declaration of attr.value.split(';')) {
          const colon = declaration.indexOf(':');
          if (colon > 0) copyAttribute(to, declaration.slice(0, colon).trim(), declaration.slice(colon + 1));
        }
      } else if (attr.name === 'xlink:href' || !attr.namespaceURI) {
        if (attr.localName) copyAttribute(to, attr.localName, attr.value);
      }
    }
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        to.appendChild(doc.createTextNode(child.textContent || ''));
      } else if (child.nodeType === 1) {
        const element = child as Element;
        if (!element.localName || element.namespaceURI !== svgNamespace || !elements.has(element.localName)) continue;
        const next = doc.createElementNS(svgNamespace, element.localName);
        to.appendChild(next);
        copy(element, next, depth + 1);
      }
    }
  };
  try {
    copy(source, root, 0);
  } catch {
    return '';
  }
  for (const [target, key, id] of localLinks) {
    if (ids.has(id)) target.setAttribute(key, key === 'href' ? '#' + id : 'url(#' + id + ')');
  }
  return new XMLSerializer().serializeToString(root);
}

export function safePreviewUrl(value?: string): string | undefined {
  if (!value || value.length > 10 * 1024 * 1024) return undefined;
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z\d+/=\s]+$/.test(value)) return value;
  const prefix = /^data:image\/svg\+xml(?:;charset=utf-8)?(;base64)?,/i.exec(value);
  if (!prefix) return undefined;
  try {
    const content = value.slice(prefix[0].length);
    const svg = prefix[1]
      ? new TextDecoder().decode(Uint8Array.from(atob(content), (c) => c.charCodeAt(0)))
      : decodeURIComponent(content);
    const safe = sanitizeDiagramSvg(svg);
    return safe ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(safe) : undefined;
  } catch {
    return undefined;
  }
}
