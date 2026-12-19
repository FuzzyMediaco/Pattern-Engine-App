import { developStrip } from './panelStrip';
import { curves, curveLength } from '../../engineering/curves';
import type { DartDef } from '../../types/pattern';
import { developAppendage } from './appendage';
import { fittedPanel } from './fit';
import { loftCap, unfoldLoft, type Loft } from './loft';
import type { ComponentForm, ComponentPanel } from './design.ts';
import { type Edge, type Geometry, type Point, distance, polar, pt, sampleGeometry } from './geometry.ts';

const line = (id: string, to: Point): Edge => ({ kind: 'line', id, to });
const arc = (id: string, center: Point, to: Point, radians: number): Edge =>
  ({ kind: 'arc', id, center, to, radians });
const closed = (start: Point, edges: Edge[]): Geometry => ({ version: 1, start, edges });
const h = Math.PI / 2;

function panel(width: number, height: number, r: number) {
  if (!r) return closed(pt(0, 0), [
    line('top', pt(width, 0)), line('right', pt(width, height)),
    line('bottom', pt(0, height)), line('left', pt(0, 0)),
  ]);
  if (r >= Math.min(width, height) / 2)
    throw new Error('Corner radius must be less than half the shorter panel side.');
  return closed(pt(r, 0), [
    line('top', pt(width-r, 0)), arc('topRight', pt(width-r, r), pt(width, r), h),
    line('right', pt(width, height-r)), arc('bottomRight', pt(width-r, height-r), pt(width-r, height), h),
    line('bottom', pt(r, height)), arc('bottomLeft', pt(r, height-r), pt(0, height-r), h),
    line('left', pt(0, r)), arc('topLeft', pt(r, r), pt(r, 0), h),
  ]);
}

function ellipse(width: number, height: number) {
  const x = width / 2, y = height / 2, k = 4 / 3 * Math.tan(Math.PI / 8);
  const center = pt(x, y), start = pt(x, 0);
  return closed(start, width === height ? [
    arc('firstHalf', center, pt(x, height), Math.PI),
    arc('secondHalf', center, start, Math.PI),
  ] : [
    { kind: 'cubic', id: 'northEast', control1: pt(x+k*x, 0), control2: pt(width, y-k*y), to: pt(width, y) },
    { kind: 'cubic', id: 'southEast', control1: pt(width, y+k*y), control2: pt(x+k*x, height), to: pt(x, height) },
    { kind: 'cubic', id: 'southWest', control1: pt(x-k*x, height), control2: pt(0, y+k*y), to: pt(0, y) },
    { kind: 'cubic', id: 'northWest', control1: pt(0, y-k*y), control2: pt(x-k*x, 0), to: start },
  ]);
}

export function developTube(largeDiameter: number, smallDiameter: number, axialLength: number) {
  const big = largeDiameter / 2, small = smallDiameter / 2;
  if (small > big) throw new Error('Enter the larger opening first, then the smaller opening.');
  if (big - small < 0.0001 && big !== small)
    throw new Error('Use equal diameters for a cylinder, or a measurable taper.');
  if (small === big) {
    const c = Math.PI * largeDiameter;
    return closed(pt(0, 0), [
      line('largeRimA', pt(c/2, 0)), line('largeRimB', pt(c, 0)), line('seamEnd', pt(c, axialLength)),
      line('smallRimA', pt(c/2, axialLength)), line('smallRimB', pt(0, axialLength)), line('seamStart', pt(0, 0)),
    ]);
  }
  // The two arc lengths are the two target circumferences and the radial
  // difference is the slant length. No in-plane strain is required.
  const slant = Math.hypot(axialLength, big - small);
  const halfAngle = Math.PI * (big - small) / slant;
  const outer = big * slant / (big - small), inner = outer - slant;
  const c = pt(0, outer), a = -Math.PI / 2 - halfAngle, mid = -Math.PI / 2, b = mid + halfAngle;
  const start = polar(c, outer, a);
  const largeRim = [
    arc('largeRimA', c, polar(c, outer, mid), halfAngle), arc('largeRimB', c, polar(c, outer, b), halfAngle),
  ];
  if (small === 0) return closed(start, [...largeRim, line('seamEnd', c), line('seamStart', start)]);
  if (small < 10) throw new Error('The smaller opening must be at least 10 mm in diameter, or zero for a pointed cone.');
  return closed(start, [
    ...largeRim, line('seamEnd', polar(c, inner, b)),
    arc('smallRimA', c, polar(c, inner, mid), -halfAngle), arc('smallRimB', c, polar(c, inner, a), -halfAngle),
    line('seamStart', start),
  ]);
}

function gore(diameter: number, height: number, count: number) {
  // Walk an ellipse's meridian in equal angular increments. At each station
  // the flat width equals its share of that latitude's circumference.
  const r = diameter / 2, ry = height / 2;
  const samples = 32;
  const right: Point[] = [pt(0, 0)];
  let length = 0;
  for (let i = 1; i <= samples; i++) {
    const t = Math.PI * i / samples, mid = (i - 0.5) * Math.PI / samples;
    length += Math.hypot(r * Math.cos(mid), ry * Math.sin(mid)) * Math.PI / samples;
    right.push(pt(i === samples ? 0 : Math.PI * r * Math.sin(t) / count, length));
  }
  // Straight segments form a fully specified stitch boundary. The two sides
  // use the very same stations, which ensures mirrored seams match.
  const north = right[0];
  const edges: Edge[] = [];
  for (let i = 1; i <= samples; i++) edges.push(line('right' + i, right[i]));
  for (let i = samples - 1; i >= 0; i--) edges.push(line('left' + (samples-i), pt(-right[i].x, right[i].y)));
  const seamLength = right.slice(1).reduce((sum, p, i) => sum + distance(right[i], p), 0);
  const addedLength = (seamLength / length - 1) * 100;
  return { geometry: closed(north, edges),
    edgeGroups: new Map([['right', { start: 0, end: samples }], ['left', { start: samples, end: 2*samples }]]),
    note: `Gore widths follow the target circumference at each latitude. The flat side seam is ${addedLength.toFixed(1)}% longer than the target meridian. This estimates distortion from flattening. Fabric and filling change the sewn shape.` };
}


function perimeterBand(form: Extract<ComponentForm, { kind: 'band' }>, panels: ComponentPanel[]) {
  const profile = panels.find(p => p.id === form.profile);
  if (!profile || !['panel','circle','ellipse','outline'].includes(profile.form.kind))
    throw new Error('Select a flat panel, circle, ellipse or custom outline as the wall profile.');
  const base = buildForm(profile.form).geometry;
  const { points, ranges } = sampleGeometry(base);
  // Older component files were cut against the sampled polygon. Keep that
  // exact replay while new programs walk each native seam at full precision.
  const sections = form.integrated ? curves(base).map(c=>({id:c.edge.id,length:curveLength(c)}))
    : [...ranges].map(([id, { start, end }]) => {
    let length = 0;
    for (let i = start; i < end; i++) length += distance(points[i], points[(i+1) % points.length]);
    return { id, length };
  });
  if (sections.length > 59) throw new Error('Simplify the profile to 59 named edges or fewer before developing its band.');
  const outer: Edge[] = [], inner: Edge[] = [];
  let width = 0;
  for (const section of [...sections].reverse()) {
    const x = width;
    width += section.length;
    outer.push(line('near-' + section.id, pt(width, 0)));
    inner.unshift(line('far-' + section.id, pt(x, form.depth)));
  }
  return closed(pt(0, 0), [...outer, line('seamEnd', pt(width, form.depth)), ...inner, line('seamStart', pt(0, 0))]);
}

export function buildForm(form: ComponentForm, panels: ComponentPanel[] = [], lofts: Loft[] = []): {
  geometry: Geometry;
  edgeGroups?: Map<string, { start: number; end: number }>;
  note?: string;
  dart?: DartDef;
} {
  switch (form.kind) {
    case 'developed-strip': {
      const strip=developStrip(form.rows);
      const groups=sampleGeometry(strip.geometry).ranges;
      for (const group of form.groups ?? []) {
        if (group.end>strip.boundary.length || group.start>=group.end || groups.has(group.id))
          throw Error('Invalid seam interval on developed garment panel.');
        groups.set(group.id,{start:group.start,end:group.end});
      }
      return {...strip,edgeGroups:groups};
    }
    case 'panel': return { geometry: panel(form.width, form.height, form.corner) };
    case 'circle': return { geometry: ellipse(form.diameter, form.diameter) };
    case 'ellipse': return { geometry: ellipse(form.width, form.height) };
    case 'frustum': return { geometry: developTube(form.largeDiameter, form.smallDiameter, form.axialLength) };
    case 'gore': return gore(form.diameter, form.height, form.panels);
    case 'fitted-panel': return fittedPanel(form);
    case 'outline': return { geometry: form.geometry };
    case 'swept-appendage': {
      const { geometry, groups, note } = developAppendage(form);
      const { ranges } = sampleGeometry(geometry);
      const all = [...ranges.values()];
      return { geometry, note, edgeGroups: new Map(groups.map(([id, start, end]) =>
        [id, { start: all[start].start, end: all[end - 1].end }])) };
    }
    case 'band': return { geometry: perimeterBand(form, panels) };
    case 'loft-sheet':
    case 'loft-cap': {
      const target = lofts.find(item => item.id === form.target);
      if (!target) throw Error('Choose a developed surface target for this piece.');
      return form.kind === 'loft-sheet' ? unfoldLoft(target, form.sector) : loftCap(target, form.end);
    }
  }
}

export function formRanges(form: ComponentForm, panels: ComponentPanel[] = [], lofts: Loft[] = []) {
  const result = buildForm(form, panels, lofts);
  return result.edgeGroups ?? sampleGeometry(result.geometry).ranges;
}
