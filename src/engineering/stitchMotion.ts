import type { Point2D as Point } from '../types/pattern';

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => clamp01(x) ** 2 * (3 - 2 * clamp01(x));
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const tangent = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function upperBound(xs: number[], target: number) {
  let lo = 0,
    hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (xs[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// All distances are millimetres along the source polyline. Preserve each
// sharp vertex, even when a short side is shorter than the stitch setting.
export function measurePath(source: Point[]) {
  const points: Point[] = [],
    distances: number[] = [];
  let total = 0;
  for (const p of source) {
    if (!Number.isFinite(p.x + p.y)) throw Error('A tool path has a non-finite coordinate.');
    if (points.length) {
      const step = length(p, points.at(-1)!);
      if (step < 1e-6) continue;
      total += step;
    }
    points.push(p);
    distances.push(total);
  }
  function at(distance: number) {
    const i = Math.min(points.length - 2, Math.max(0, upperBound(distances, distance) - 1));
    if (i < 0) return { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0, angle: 0 };
    const a = points[i],
      b = points[i + 1],
      t = clamp01((distance - distances[i]) / (distances[i + 1] - distances[i]));
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: tangent(a, b) };
  }
  return { points, distances, total, at };
}
export type ToolPath = ReturnType<typeof measurePath>;

export function planStitches(line: Point[], stitchMm = 2.5) {
  const path = measurePath(line);
  if (!(stitchMm >= 0.5 && stitchMm <= 12) || !(path.total > 0) || path.total / stitchMm > 50000)
    throw Error('Choose a usable stitch length and check the seam.');
  const corners: number[] = [];
  for (let i = 1; i < path.points.length - 1; i++) {
    const p = path.points;
    const angle = wrap(tangent(p[i], p[i + 1]) - tangent(p[i - 1], p[i]));
    if (Math.abs(angle) > Math.PI * 0.23) corners.push(path.distances[i]);
  }
  const marks = [0],
    pivots = new Set<number>();
  for (const to of [...corners, path.total]) {
    const from = marks.at(-1)!;
    const count = Math.max(1, Math.ceil((to - from) / stitchMm - 1e-8));
    for (let i = 1; i <= count; i++) marks.push(i === count ? to : lerp(from, to, i / count));
    if (to < path.total) pivots.add(marks.length - 1);
  }
  // One cycle per penetration. Lift the foot only while parked at
  // bottom dead centre. Hold long enough to read the pivot instruction.
  const cycle = Math.max(0.085, Math.min(0.3, 4.4 / marks.length));
  const starts: number[] = [];
  let duration = 0;
  const hold = 1.75;
  for (let i = 0; i < marks.length; i++) {
    starts.push(duration);
    duration += cycle + (pivots.has(i) ? hold : 0);
  }
  return { path, marks, pivots, starts, cycle, hold, duration, stitchMm };
}
export type StitchPlan = ReturnType<typeof planStitches>;

export function stitchMotion(plan: StitchPlan, seconds: number) {
  const { path, marks, starts, cycle, pivots } = plan;
  const index = Math.max(0, Math.min(marks.length - 1, upperBound(starts, seconds) - 1));
  const local = Math.max(0, seconds - starts[index]),
    hold = pivots.has(index) ? plan.hold : 0;
  const pivot = !!hold && local >= cycle * 0.4 && local < cycle * 0.4 + hold;
  const rotation = hold ? smooth(((local - cycle * 0.4) / hold - 0.15) / 0.7) : 1;
  const phase = clamp01((local - Math.min(hold, Math.max(0, local - cycle * 0.4))) / cycle);
  const progress = smooth((phase - 0.74) / 0.22);
  const a = marks[index],
    b = marks[index + 1] ?? a;
  const distance = lerp(a, b, progress),
    point = path.at(distance);
  const incoming = path.at(a - 0.001).angle;
  // At the end of the feed the incoming tangent still governs the
  // orientation. The operator only rotates after the next penetration.
  const approach = pivots.has(index + 1) && b - distance < 1e-6;
  const heading = approach ? path.at(b - 0.001).angle : point.angle;
  const angle = hold ? incoming + wrap(heading - incoming) * rotation : heading;
  // 12 mm above the plate to 9 mm below. Hook tip passes the rising
  // needle as the upper thread makes a loop. Take-up draws it tight
  // before the raised dogs move cloth for the next penetration.
  const needle = 1.5 + 10.5 * Math.cos(Math.PI * Math.min(1, phase / 0.4));
  const height = phase <= 0.4 ? needle : 1.5 - 10.5 * Math.cos(Math.PI * clamp01((phase - 0.4) / 0.4));
  // The swept loop follows the hook around the bobbin before take-up.
  // Match angular position and velocity at the cycle boundary.
  const hook = phase <= .48
    ? -.16 * Math.PI * (1 - smooth(phase / .48))
    : phase < .665
      ? Math.PI * 1.69 * smooth((phase - .48) / .185)
      : Math.PI * (1.69 + .15 * smooth((phase - .665) / .335));
  const loop = smooth((phase - 0.4) / 0.12) * (1 - smooth((phase - 0.64) / 0.1));
  const feedLift = smooth((phase - 0.69) / 0.05) * (1 - smooth((phase - 0.96) / 0.04));
  const feed = (progress + 1 - smooth(phase / 0.3) - 0.5) * (b - a);
  const foot = pivot
    ? 3.5 *
      Math.min(
        1,
        rotation === 0 ? (local - cycle * 0.4) / (0.15 * hold) : (cycle * 0.4 + hold - local) / (0.15 * hold),
      )
    : 0;
  const count = index + Number(height <= 0 || phase >= 0.4);
  const stroke = progress * (b - a);
  const hands = ([-1, 1] as const).map((side) => ({
    side,
    x: side * (32 + 1.2 * Math.cos(distance / 14)),
    y: 12 + Math.sin(distance / 15) * 4 - stroke,
    yaw: side * 0.15 + (pivot ? Math.sin(rotation * Math.PI) * 0.12 : 0),
    curl: 0.14 + clamp01(foot / 3.5) * 0.2,
  }));
  return {
    index,
    count,
    phase,
    distance,
    point,
    angle,
    pivot,
    height,
    foot,
    hook,
    loop,
    feedLift,
    feed,
    hands,
    event: pivot
      ? 'pivot'
      : phase < 0.25
        ? 'lower'
        : phase < 0.45
          ? 'pierce'
          : phase < 0.61
            ? 'catch'
            : phase < 0.74
              ? 'tighten'
              : 'feed',
  };
}
