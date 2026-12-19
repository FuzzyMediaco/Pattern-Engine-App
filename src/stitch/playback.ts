import { clamp01, smooth, stitchMotion, upperBound, type StitchPlan } from '../engineering/stitchMotion';
import type { ConstructionAction, Timeline } from './timeline';
import type { WatchBookmark } from './record';

export type Transport = { direction: 1 | -1; speed: number; loop: boolean; pauseEach: boolean };
export function actionAt(t: Timeline, time: number) {
  let low = 0,
    high = t.actions.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (t.actions[mid].start <= time) low = mid;
    else high = mid;
  }
  return t.actions[low];
}

// Checkpoints are immutable states at action boundaries. The only simulation
// needed after a seek is the local motion from this action's checkpoint.
export function actionPose(action: ConstructionAction, elapsed: number) {
  const offset = Math.max(0, Math.min(action.duration, elapsed));
  const f = offset / action.duration;
  const machine = action.stitches ? stitchMotion(action.stitches, offset) : undefined;
  const progress = machine ? machine.distance / action.stitches!.path.total : f;
  const sequential = action.kind === 'clip' || action.kind === 'mark' || action.kind === 'cut';
  const local = sequential ? progress * action.tools.length : progress;
  const toolIndex = sequential ? Math.max(0, Math.min(action.tools.length - 1, Math.floor(local))) : 0;
  const tool = action.tools[toolIndex];
  const travel = clamp01(local - toolIndex);
  const contact = machine?.point ?? tool?.at(tool.total * travel);
  const cueIndex = Math.max(
    0,
    upperBound(
      action.events.map((e) => e.at),
      offset,
    ) - 1,
  );
  const layers = action.copies.map(({ piece, copy }, i) => {
    const path = action.tools[i] ?? action.tools[0];
    const location = path?.at(
      path.total * (action.kind === 'pair' || action.kind === 'pin' ? 0.5 : progress),
    );
    const align = action.kind === 'pair' ? smooth(f) : 1;
    const mirror = piece.mirror && copy % 2 !== 0;
    const flip = i === 1 && action.face === 'right sides together';
    const gap = action.kind === 'pair' ? (1 - align) * Math.max(piece.widthMm, piece.heightMm) * 0.55 : 0;
    return {
      key: piece.pieceKey,
      copy,
      mirror,
      flip,
      x: (i === 0 ? -1 : 1) * gap,
      y: 0,
      lift: i * 1.1 + (i === 1 ? gap * 0.2 : 0),
      location,
      angle: location?.angle ?? 0,
    };
  });
  return {
    action,
    offset,
    f,
    progress,
    machine,
    toolIndex,
    travel,
    contact,
    cueIndex,
    cue: action.events[cueIndex],
    layers,
    state: f >= 1 ? action.after : action.before,
  };
}
export type Frame = ReturnType<typeof actionPose>;
// Match the nearest new puncture while retaining its cycle phase. Corner
// positions are mandatory in both plans, including the entire pivot hold.
export function retimeStitch(frame: Frame, plan: StitchPlan) {
  const previous = frame.action.stitches;
  const pose = frame.machine;
  if (!previous || !pose) return frame.offset;
  if (frame.offset >= previous.duration) return plan.duration + frame.offset - previous.duration;
  const at = previous.marks[pose.index];
  const lower = Math.max(0, upperBound(plan.marks, at) - 1);
  const index = plan.marks[lower + 1] - at < at - plan.marks[lower] ? lower + 1 : lower;
  let elapsed = pose.phase * plan.cycle;
  if (plan.pivots.has(index)) {
    if (pose.pivot)
      elapsed = 0.4 * plan.cycle + frame.offset - previous.starts[pose.index] - 0.4 * previous.cycle;
    else if (pose.phase > 0.4) elapsed += plan.hold;
  }
  return plan.starts[index] + elapsed;
}

export function frameAt(t: Timeline, time: number) {
  const action = actionAt(t, time);
  return actionPose(action, time - action.start);
}
export function resumeTime(t: Timeline, watch?: WatchBookmark) {
  const a = watch && t.actions.find((a) => a.id === watch.id);
  return a ? a.start + Math.min(watch!.offset, a.duration - 0.00001) : undefined;
}

const epsilon = 0.000001;
export function advance(t: Timeline, now: number, delta: number, options: Transport) {
  const { direction, loop, pauseEach, speed } = options;
  const current = actionAt(t, now);
  const next = now + Math.max(0, delta) * direction * speed;
  const out = direction === 1 ? next >= current.start + current.duration : next < current.start;
  if (out && loop) {
    const offset = (next - current.start) % current.duration;
    return { time: current.start + (offset < 0 ? offset + current.duration : offset), stopped: false };
  }
  const end = direction === 1 ? next >= t.duration : next <= 0;
  const stop = end || (out && pauseEach);
  return {
    time: end
      ? direction === 1
        ? t.duration
        : 0
      : stop
        ? direction === 1
          ? current.start + current.duration
          : current.start - epsilon
        : next,
    stopped: stop,
  };
}

export function singleStep(t: Timeline, time: number, direction: 1 | -1) {
  const a = actionAt(t, time),
    plan = a.stitches;
  if (plan) {
    const at = time - a.start;
    const points = plan.starts.map((s) => s + plan.cycle * 0.4);
    const i = direction === 1 ? upperBound(points, at + epsilon) : upperBound(points, at - epsilon) - 1;
    if (i >= 0 && i < points.length) return a.start + points[i];
  }
  return direction === 1
    ? Math.min(t.duration, a.start + a.duration)
    : t.actions[Math.max(0, a.index - 1)].start;
}

export function captionFor(frame: Frame, level: number) {
  const { cue, action } = frame;
  const words = cue.text;
  if (level <= 3) return words + (cue.hint ? ' ' + cue.hint : '');
  if (level >= 8 && cue.at === 0 && action.join) return cue.label + ' · ' + action.join.id;
  return words;
}
