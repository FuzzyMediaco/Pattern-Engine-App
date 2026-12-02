import type { Loft, Point3 } from './loft';

/** Filled pose of one developed panel, parameterized across its cut width and
 * between station lines. At a station the circular arc has exactly the same
 * length as the flat chord; the two polygonal cap seams stay straight. This is
 * a cross-sectional stuffing approximation, not a prediction of fabric strain. */
export function stuffedLoftPoint(loft: Loft, sector: number, u: number, level: number): Point3 {
  const last = loft.stations.length - 1;
  const layer = Math.min(Math.floor(level), last - 1);
  const t = level - layer;
  const a = loft.stations[layer], b = loft.stations[layer+1];
  const lerp = (x: number, y: number) => x + (y-x)*t;
  const cx = lerp(a.across,b.across), cz = lerp(a.forward,b.forward);
  const width = lerp(a.width,b.width), depth = lerp(a.depth,b.depth);
  const height = lerp(a.height,b.height);
  const step = 2*Math.PI/loft.sides;
  const x0 = width/2*Math.cos(sector*step), z0 = depth/2*Math.sin(sector*step);
  const x1 = width/2*Math.cos((sector+1)*step), z1 = depth/2*Math.sin((sector+1)*step);
  const dx = x1-x0, dz = z1-z0;
  const transition = Math.min(1,level,last-level);
  const angle = step/2*transition;
  if (angle < 1e-7) return [cx+x0+u*dx,height,cz+z0+u*dz];
  const scale = Math.sin(angle)/angle;
  const phase = angle*(2*u-1);
  const across = Math.sin(phase)/(2*angle);
  const bulge = (Math.cos(phase)-Math.cos(angle))/(2*angle);
  return [cx+(x0+x1)/2*scale+dx*across+dz*bulge,height,
    cz+(z0+z1)/2*scale+dz*across-dx*bulge];
}
