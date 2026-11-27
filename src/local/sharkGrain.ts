import type { Point2D } from '../types/pattern';

/** Fit an arrow parallel to the intended lengthwise axis inside a shaped part.
 * Paired fin roots use the same anterior direction on the upper/lower layers. */
export function sharkGrain(points: Point2D[], name: string, nodes: number[]): [Point2D, Point2D] {
  let x = 1,
    y = 0;
  const root =
    name === 'Top Of Fin'
      ? [1, 0]
      : name === 'Bottom Of Fin'
        ? [2, 0]
        : name === 'Tail'
          ? [0, 4]
          : undefined;
  if (root) {
    const a = points[nodes[root[0]]],
      b = points[nodes[root[1]]],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    x = (b.x - a.x) / length;
    y = (b.y - a.y) / length;
  }
  const local = points.map((p) => ({ u: p.x * x + p.y * y, v: -p.x * y + p.y * x })),
    vs = local.map((p) => p.v);
  const min = Math.min(...vs),
    max = Math.max(...vs);
  let a = 0,
    b = 0,
    v = 0;
  for (let i = 1; i < 40; i++) {
    const scan = min + ((max - min) * i) / 40,
      crossings: number[] = [];
    for (let j = 0; j < local.length; j++) {
      const p = local[j],
        q = local[(j + 1) % local.length];
      if (p.v > scan !== q.v > scan) crossings.push(p.u + ((q.u - p.u) * (scan - p.v)) / (q.v - p.v));
    }
    crossings.sort((a, b) => a - b);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      if (crossings[j + 1] - crossings[j] > b - a) {
        a = crossings[j];
        b = crossings[j + 1];
        v = scan;
      }
    }
  }
  const world = (u: number) => ({ x: u * x - v * y, y: u * y + v * x });
  return [world(a + (b - a) * 0.25), world(a + (b - a) * 0.75)];
}
