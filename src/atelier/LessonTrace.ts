import { upperBound, type StitchPlan } from '../engineering/stitchMotion';
import type { Point2D as Point } from '../types/pattern';

// Keep the plate in millimetres. Rotate long seams to use the available
// screen width and use one uniform scale for cloth, route and cursor.
export function tracingFrame(plan: StitchPlan, mirrored = false) {
  const points = plan.path.points;
  const farthest = (p: Point) =>
    points.reduce((best, q) =>
      Math.hypot(p.x - q.x, p.y - q.y) > Math.hypot(p.x - best.x, p.y - best.y) ? q : best,
    );
  const end = farthest(points[0]),
    start = farthest(end);
  const angle = Math.atan2(start.y - end.y, end.x - start.x);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const rotate = (p: Point) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y });
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of points) {
    const { x, y } = rotate(p);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const width = Math.max(x1 - x0, (y1 - y0) * 1.85, 1);
  const margin = width * 0.07;
  const height = Math.max(y1 - y0 + 2 * margin, width * 0.21);
  return {
    transform:
      (mirrored ? `translate(0 ${y0 + y1}) scale(1 -1) ` : '') + `rotate(${(angle * 180) / Math.PI})`,
    box: [x0 - (width - (x1 - x0)) / 2 - margin, (y0 + y1 - height) / 2, width + 2 * margin, height].join(
      ' ',
    ),
    unit: width / 350,
  };
}

export type Slip = 'start' | 'back' | 'drift' | 'skip';
export const traceAdvice: Record<Slip, string> = {
  start: 'Begin on the rose dot. Rest a finger there before moving along the seam.',
  back: 'You moved backwards. Start again at the dot and follow the arrow.',
  drift: 'You moved off the seam. Rejoin at the dot and guide the fabric more slowly.',
  skip: 'You skipped part of the seam. Return to the dot and trace each bend.',
};

// Screen tolerance is an input aid, never a claim about real stitch accuracy.
// Restrict nearest-point projection to the *current* arc, so a crossing,
// narrow return or closed contour cannot silently complete the lesson.
export function traceMove(
  plan: StitchPlan,
  cursor: number,
  point: Point,
  radius: number,
  down = false,
): { distance: number; slip?: Slip } {
  const { points, distances, total, at } = plan.path;
  const here = at(cursor);
  if (down)
    return Math.hypot(point.x - here.x, point.y - here.y) > radius
      ? { distance: cursor, slip: 'start' }
      : { distance: cursor };
  const limit = Math.min(total * 0.16, radius * 2);
  const first = Math.max(0, upperBound(distances, cursor - limit) - 1);
  let best = Infinity,
    offset = cursor;
  for (let i = first; i < points.length - 1 && distances[i] <= cursor + limit; i++) {
    const a = points[i],
      b = points[i + 1],
      length = distances[i + 1] - distances[i];
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    const t = Math.max(0, Math.min(length, (point.x - a.x) * dx + (point.y - a.y) * dy));
    const error = Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
    if (error < best) {
      best = error;
      offset = distances[i] + t;
    }
  }
  if (
    Math.abs(offset - cursor) > limit + 0.00001 ||
    Math.hypot(point.x - here.x, point.y - here.y) > limit + radius
  )
    return { distance: cursor, slip: 'skip' };
  if (best > radius) return { distance: cursor, slip: 'drift' };
  if (offset < cursor - radius * 0.45) return { distance: cursor, slip: 'back' };
  for (const i of plan.pivots) {
    const corner = plan.marks[i];
    if (cursor < corner && offset >= corner) return { distance: corner };
  }
  return {
    distance: Math.max(cursor, offset >= total - Math.min(total * 0.016, radius * 0.35) ? total : offset),
  };
}

// Follow one measured seam, independent of the lesson's playback clock.
// A corner pauses on the penetration until the operator explicitly pivots.
export function traceTime(plan: StitchPlan, distance: number, turned = false) {
  if (distance >= plan.path.total) return plan.duration;
  const i = Math.max(0, upperBound(plan.marks, distance) - 1);
  const ratio = (distance - plan.marks[i]) / (plan.marks[i + 1] - plan.marks[i]);
  const pivot = plan.pivots.has(i);
  if (pivot && !turned && ratio === 0) return plan.starts[i] + 0.4 * plan.cycle + 0.001;
  // invert smoothstep for intermediate positions during the feed phase
  const fraction = 0.5 - Math.sin(Math.asin(1 - 2 * ratio) / 3);
  return (
    plan.starts[i] +
    (pivot ? plan.hold : 0) +
    plan.cycle * (ratio === 0 ? (pivot ? 0.4 : 0) : 0.74 + 0.22 * fraction)
  );
}
