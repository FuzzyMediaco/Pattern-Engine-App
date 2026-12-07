import { z } from 'zod';
import { type Edge, type Geometry, type Point, distance, pt } from './geometry';
import type { CadTool, Scalar } from './cadProgramSchema';

const mm = z.number().min(20).max(1800);
export const loftSchema = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/),
  sides: z.number().int().min(6).max(12),
  stations: z.array(z.object({
    height: z.number().min(0).max(5000),
    width: mm,
    depth: mm,
    across: z.number().min(-900).max(900),
    forward: z.number().min(-900).max(900),
  }).strict()).min(2).max(9),
}).strict();
export type Loft = z.infer<typeof loftSchema>;
export type CadLoft = Extract<CadTool,{op:'loft'}>;
export function resolveCadLoft(command:CadLoft, mm:(scalar:Scalar)=>number) {
  return loftSchema.parse({id:'target',sides:command.outputs.length,stations:command.stations.map(station=>({
    height:mm(station.height),width:mm(station.width),depth:mm(station.depth),
    across:mm(station.offsetX??0),forward:mm(station.offsetZ??0),
  }))});
}
export type Point3 = [x: number, y: number, z: number];
const length3 = (a: Point3, b: Point3) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const line = (id: string, to: Point): Edge => ({ kind: 'line', id, to });
const outline = (start: Point, edges: Edge[]): Geometry => ({ version: 1, start, edges });

export function loftRing(loft: Loft, index: number): Point3[] {
  const s = loft.stations[index];
  if (!s) throw Error('Choose an existing cross-section for this cap.');
  return Array.from({ length: loft.sides }, (_, i) => {
    const angle = i * Math.PI * 2 / loft.sides;
    return [s.across + s.width / 2 * Math.cos(angle), s.height, s.forward + s.depth / 2 * Math.sin(angle)];
  });
}

function check(loft: Loft) {
  for (let i = 1; i < loft.stations.length; i++)
    if (loft.stations[i].height - loft.stations[i-1].height < 15)
      throw Error('Cross-sections need to rise in order with at least 15 mm between them.');
}

export function third(a: Point, b: Point, ra: number, rb: number, side: 1 | -1) {
  const d = distance(a, b);
  if (d < 0.1) throw Error('Two development vertices coincide.');
  const along = (ra*ra - rb*rb + d*d) / (2*d);
  const height2 = ra*ra - along*along;
  if (height2 < 0.01) throw Error('A surface triangle is too thin to develop.');
  const rise = side * Math.sqrt(height2), dx = (b.x-a.x)/d, dy = (b.y-a.y)/d;
  return pt(a.x + dx*along - dy*rise, a.y + dy*along + dx*rise);
}

/** Piecewise-developable strips. Every flat edge and the internal diagonal have
 * exactly the target triangle's length. The smooth target is approximated by
 * a separately reported circumference difference, never stretched to fit. */
export function unfoldLoft(loft: Loft, sector: number) {
  check(loft);
  if (!Number.isInteger(sector) || sector < 0 || sector >= loft.sides)
    throw Error('Choose a sector within the target cross-section.');
  const rings = loft.stations.map((_, i) => loftRing(loft, i));
  const next = (sector + 1) % loft.sides;
  const left = [pt(0,0)], right = [pt(length3(rings[0][sector], rings[0][next]), 0)];
  const vertices: Point3[] = [];
  const triangles: number[] = [];
  for (const [i, ring] of rings.entries()) {
    if (i) {
      const a = rings[i-1][sector], b = rings[i-1][next], c = ring[sector], d = ring[next];
      const l = third(left[i-1], right[i-1], length3(a,c), length3(b,c), 1);
      left.push(l);
      right.push(third(right[i-1], l, length3(b,d), length3(c,d), -1));
      const j = (i-1)*2;
      triangles.push(j, j+1, j+2, j+1, j+3, j+2);
    }
    vertices.push(ring[sector], ring[next]);
  }
  const count = rings.length;
  const edges: Edge[] = [line('bottom', right[0])];
  for (let i = 1; i < count; i++) edges.push(line('right'+i, right[i]));
  edges.push(line('top', left[count-1]));
  for (let i = count-2; i >= 0; i--) edges.push(line('left'+(i+1), left[i]));
  return {
    geometry: outline(left[0], edges),
    edgeGroups: new Map([
      ['bottom', { start: 0, end: 1 }],
      ['right', { start: 1, end: count }],
      ['top', { start: count, end: count+1 }],
      ['left', { start: count+1, end: count*2 }],
    ]),
    flat: left.flatMap((p,i) => [p,right[i]]), vertices, triangles,
    note: 'The cross-sections set this panel’s size. Match the named side and cap seams. Transfer every station mark before clipping curves or easing the allowance.',
  };
}

export function loftCap(loft: Loft, end: 'top' | 'bottom') {
  check(loft);
  const ring = loftRing(loft, end === 'top' ? loft.stations.length - 1 : 0);
  const ordered = end === 'bottom' ? [...ring].reverse() : ring;
  const flat = ordered.map(p => pt(p[0], p[2]));
  const first = flat[0];
  return {
    geometry: outline(first, flat.map((_, i) => line('sector'+(end === 'bottom' ? (ring.length-2-i+ring.length)%ring.length : i), flat[(i+1)%ring.length]))),
    vertices: ordered,
  };
}

/** Compare the actual ring perimeter with the smooth target ellipse by an
 * independent midpoint integral. This measures shape discretization, not fabric strain. */
export function loftCircumferenceLoss(loft: Loft) {
  return loft.stations.map(({ width, depth }, i) => {
    const ring = loftRing(loft, i);
    const chord = ring.reduce((sum,p,j) => sum+length3(p,ring[(j+1)%ring.length]),0);
    const n=2048, delta=2*Math.PI/n;
    let smooth=0;
    for(let t=0;t<n;t++){
      const a=(t+0.5)*delta;
      smooth+=Math.hypot(width/2*Math.sin(a),depth/2*Math.cos(a))*delta;
    }
    return { measuredMm: chord, smoothMm: smooth, differencePercent: 100*(smooth-chord)/smooth };
  });
}

export function exampleLoft(id = 'body'): Loft {
  return { id, sides: 8, stations: [
    { height: 0, width: 330, depth: 250, across: 0, forward: 0 },
    { height: 170, width: 310, depth: 230, across: 0, forward: 7 },
    { height: 300, width: 245, depth: 190, across: 12, forward: 22 },
  ] };
}
