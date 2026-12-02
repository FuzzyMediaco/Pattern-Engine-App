import { pt, type Edge, type Geometry } from './geometry';
import { loftRing, type Loft, type Point3 } from './loft';

export interface Appendage {
  kind: 'swept-appendage';
  reach: number;
  mouth: number;
  curlDegrees: number;
  tipWidth: number;
}

export const flankStations = 24;

export function appendageAnchor(target: Loft, sector: number, center: number) {
  const base = loftRing(target,0);
  const a = base[sector], b = base[(sector+1)%base.length];
  const bank = Math.hypot(b[0]-a[0],b[2]-a[2]);
  const across: Point3 = [(b[0]-a[0])/bank,0,(b[2]-a[2])/bank];
  const outward: Point3 = [across[2],0,-across[0]];
  const origin: Point3 = [a[0]+(b[0]-a[0])*center,a[1],a[2]+(b[2]-a[2])*center];
  return {bank,across,outward,origin};
}

export function appendageStation(form: Appendage, t: number) {
  const total = form.curlDegrees * Math.PI / 180;
  const angle = total * t;
  const curvature = total / form.reach;
  const center = curvature
    ? pt(Math.sin(angle) / curvature, (1 - Math.cos(angle)) / curvature)
    : pt(form.reach * t, 0);
  const normal = pt(-Math.sin(angle), Math.cos(angle));
  const halfWidth = (form.tipWidth + (form.mouth - form.tipWidth) * (1 - t) ** .82) / 2;
  const point = (side: number) => pt(center.x + side * halfWidth * normal.x, center.y + side * halfWidth * normal.y);
  return { center, normal, halfWidth, point };
}

/** The two mirrored cloth halves use the same taper and meridian. Only the
 * stitching at the rounded tip is curved separately from the two flanks. */
export function developAppendage(form: Appendage) {
  const turn = Math.abs(form.curlDegrees * Math.PI / 180);
  if (form.tipWidth >= form.mouth || (turn && form.reach / turn <= form.mouth / 2 + 3))
    throw Error('Increase the limb length or reduce its curl so the tapered edges can be sewn.');
  const stations = Array.from({ length: flankStations + 1 }, (_, i) => appendageStation(form, i / flankStations));
  const start = stations[0].point(1);
  const tip = stations.at(-1)!;
  const edges: Edge[] = [
    { id: 'root', kind: 'line', to: stations[0].point(-1) },
    ...stations.slice(1).map(({point}, i): Edge => ({ id: 'sideA' + i, kind: 'line', to: point(-1) })),
    { id: 'tip', kind: 'arc', to: tip.point(1), center: tip.center, radians: Math.PI },
    ...stations.slice(0, -1).reverse().map(({point}, i): Edge => ({ id: 'sideB' + i, kind: 'line', to: point(1) })),
  ];
  const geometry: Geometry = { version: 1, start, edges };
  return {
    geometry,
    groups: [['root', 0, 1], ['sideA', 1, 1 + flankStations],
      ['tip', 1 + flankStations, 2 + flankStations], ['sideB', 2 + flankStations, edges.length]] as const,
    note: 'This is one skin of a tapered limb. Cut with the printed template facing up on the right side of its fabric. Use the mirror-shaped partner to sew the flanks and rounded tip, leaving the root open.',
  };
}
