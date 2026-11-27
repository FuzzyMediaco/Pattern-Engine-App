import type { Point2D } from '../types/pattern';

const cross = (ax: number, ay: number, bx: number, by: number) =>
  ax * by - ay * bx;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function onFabric(p: Point2D, outline: Point2D[], toleranceMm: number) {
  let inside = false;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * dx) / dy)
      inside = !inside;
    if (
      p.x < Math.min(a.x, b.x) - toleranceMm ||
      p.x > Math.max(a.x, b.x) + toleranceMm ||
      p.y < Math.min(a.y, b.y) - toleranceMm ||
      p.y > Math.max(a.y, b.y) + toleranceMm
    )
      continue;
    const t = clamp(
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    );
    if (
      (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2 <=
      toleranceMm * toleranceMm
    )
      return true;
  }
  return inside;
}

/** Check each span between boundary crossings. Endpoints alone miss a line bridging a concavity. */
export function containsPlacement(
  outline: Point2D[],
  line: Point2D[],
  toleranceMm = 1.5,
): boolean {
  if (
    outline.length < 3 ||
    line.length < 2 ||
    !line.every(
      (p) =>
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        onFabric(p, outline, toleranceMm),
    )
  )
    return false;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const cuts = [0, 1];
    for (let j = 0; j < outline.length; j++) {
      const c = outline[j],
        d = outline[(j + 1) % outline.length];
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.min(a.y, b.y) > Math.max(c.y, d.y)
      )
        continue;
      const ex = d.x - c.x,
        ey = d.y - c.y,
        den = cross(dx, dy, ex, ey);
      if (Math.abs(den) < 1e-10) continue;
      const ux = c.x - a.x,
        uy = c.y - a.y;
      const t = cross(ux, uy, ex, ey) / den,
        u = cross(ux, uy, dx, dy) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 1; k < cuts.length; k++) {
      const t = (cuts[k - 1] + cuts[k]) / 2;
      if (!onFabric({ x: a.x + t * dx, y: a.y + t * dy }, outline, toleranceMm))
        return false;
    }
  }
  return true;
}
