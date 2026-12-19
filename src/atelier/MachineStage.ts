import * as T from 'three';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { measurePath } from '../engineering/stitchMotion';
import type { ConstructionAction } from '../stitch/timeline';
import {
  box,
  brass,
  cloth,
  dark,
  group,
  line,
  mat,
  mesh,
  point,
  rod,
  sphere,
  steel,
  thread,
  tube,
  v,
  windowCoil,
  type Stage,
} from './LessonRig';

// A teaching cutaway, in mm. The cloth plane is y=0, the needle lies on
// the y-axis and the operator sits on +z. Feed moves material towards -z.
function machine(parent: T.Group, zipFoot = 0) {
  const nickel = mat(steel, 0.56, 0.21),
    enamel = mat(0xf2eadd, 0.1, 0.25),
    charcoal = mat(dark, 0.28, 0.36);
  const gold = mat(brass, 0.55, 0.3);
  const axle = group(parent);
  box(parent, enamel, [50, 68, 42], [3, 73, -8], 7);
  box(parent, charcoal, [43, 3, 34], [3, 40, -8], 1.2);
  box(parent, nickel, [12, 3, 13], [0, 38, 0], 1);
  rod(axle, nickel, v(0, 16), v(0, 58), 2.7);
  box(axle, charcoal, [8, 7, 6], [1, 19, 0], 1);
  rod(axle, nickel, v(0, 16), v(0, 1.4), 0.49, 0.35);
  rod(axle, nickel, v(0, 1.4), v(), 0.35, 0.025);
  rod(axle, gold, v(5, 19), v(8, 19), 2.3);
  const eye = new T.TorusGeometry(0.29, 0.095, 6, 12);
  mesh(axle, eye, nickel, 0, 1.8, 0.33).scale.y = 1.85;
  const foot = group(parent);
  rod(foot, nickel, v(-4, 5, -8), v(-4, 48, -8), 2.4);
  box(foot, nickel, [14, 3, 5], [0, 2.1, -7], 1);
  for (const x of zipFoot ? [zipFoot * 4] : [-4, 4]) {
    box(foot, nickel, [5, 1.35, 16], [x, 1.08, 1.4], 0.55);
    box(foot, nickel, [5, 1.3, 5], [x, 1.9, 10.4], 0.6).rotation.x = -0.44;
  }
  // Omit the front half of the bed so the bobbin, point of the hook,
  // lock loop and return stroke stay inspectable from below.
  box(parent, charcoal, [99, 3, 55], [0, -3, -39], 1.4);
  for (const side of [-1, 1]) {
    box(parent, nickel, [37, 2, 24], [side * 29, -2, 0], 0.6);
    for (let n = 0; n < 6; n++) box(parent, charcoal, [0.3, 0.2, 18], [side * (15 + n * 5), -1, 0]);
  }
  const dogs = group(parent);
  for (const x of [-7, 7]) {
    box(dogs, charcoal, [3.3, 1.5, 21], [x, -1.4, 0]);
    for (let n = -5; n <= 5; n++)
      box(dogs, nickel, [2.85, 1.15, 1.3], [x, -0.35, n * 1.82]).rotation.x = 0.45;
  }
  const bobbin = group(parent, 0, -17, 1.3);
  rod(bobbin, charcoal, v(0, 0, -7), v(0, 0, -4.7), 11);
  rod(bobbin, gold, v(0, 0, -4.7), v(0, 0, 2), 7.3);
  for (let i = 0; i < 12; i++)
    mesh(bobbin, new T.TorusGeometry(7.25, 0.28, 6, 40), 0xeeb556, 0, 0, -4.35 + i * 0.52);
  rod(bobbin, nickel, v(0, 0, 2), v(0, 0, 2.7), 7.7);
  rod(bobbin, charcoal, v(0, 0, 2.7), v(0, 0, 3), 2.3);
  for (let i = 0; i < 8; i++)
    rod(
      bobbin,
      charcoal,
      v(Math.cos((i * Math.PI) / 4) * 5, Math.sin((i * Math.PI) / 4) * 5, 2.7),
      v(Math.cos((i * Math.PI) / 4) * 5, Math.sin((i * Math.PI) / 4) * 5, 2.95),
      1.38,
    );
  const hook = group(parent, 0, -17, 0.45);
  mesh(hook, new T.TorusGeometry(10.4, 1.4, 8, 42, Math.PI * 1.61), nickel).rotation.z = Math.PI * 0.62;
  rod(hook, nickel, v(-4, 9.6), v(0, 10.4), 1.65, 0.05);
  rod(hook, gold, v(0, 10.4), v(1.2, 10.1), 0.26, 0.05);
  tube(parent, [v(5, -16, 4), v(9, -10, 4), v(3, -2, 2), v(0, -1)], 0.19, 0xe0a238);
  const needleThread = line(parent, [v(), v(), v(), v(), v(), v()], thread);
  const loop = line(
    parent,
    Array.from({ length: 43 }, () => v()),
    0xe01d63,
  );
  return (pose: NonNullable<import('../stitch/playback').Frame['machine']>) => {
    axle.position.y = pose.height;
    foot.position.y = pose.foot;
    dogs.position.set(0, -2.55 + pose.feedLift * 2.7, -pose.feed);
    hook.rotation.z = -pose.hook;
    bobbin.rotation.z = -pose.distance * 0.045;
    const top = needleThread.geometry.attributes.position;
    top.setXYZ(0, 17, 48, 11);
    top.setXYZ(1, 9, 36, 5);
    top.setXYZ(2, 4, pose.height + 18, 3.2);
    top.setXYZ(3, 0.6, pose.height + 2.1, 0.4);
    top.setXYZ(4, 0, pose.height + 1.7, 0.43);
    top.setXYZ(5, 0, 0.4, -0.4);
    top.needsUpdate = true;
    needleThread.frustumCulled = false;
    const p = loop.geometry.attributes.position;
    loop.visible = pose.loop > 0.001;
    loop.frustumCulled = false;
    const sweep = Math.min(1, Math.max(0, (pose.phase - 0.48) / 0.15));
    for (let i = 0; i < 43; i++) {
      const angle = (i / 42) * Math.PI * 2;
      const r = pose.loop * (1.75 + sweep * 10);
      const y = pose.loop * (3.5 + sweep * 9);
      p.setXYZ(
        i,
        Math.sin(angle) * r,
        -0.45 - (1 - Math.cos(angle)) * y,
        Math.sin(angle) * pose.loop * 4 + pose.loop * 1.3,
      );
    }
    p.needsUpdate = true;
  };
}

// Fingers use three bounded flexion joints. Their local origin is the tip of
// the index finger, so the reach limit stays independent of the cloth size.
function hand(parent: T.Group, side: number) {
  const skin = mat(0xc28362, 0, 0.82),
    nail = mat(0xf4c8b4, 0, 0.44);
  const wrist = group(parent);
  const palm = group(wrist, side * 24, 9, 62);
  sphere(palm, skin, [31, 10, 35], [0, 0, 0]);
  sphere(palm, skin, [18, 9, 24], [-side * 14, -0.5, 6]);
  rod(palm, skin, v(0, 0, 12), v(side * 4, 4, 335), 15, 27);
  const joints: { obj: T.Group; weight: number }[] = [];
  for (let finger = 0; finger < 5; finger++) {
    const thumb = finger === 4;
    const lengths = thumb
      ? [17, 14, 11]
      : [
          [20, 14.5, 12],
          [23, 17, 13],
          [21, 14, 12],
          [15, 10, 10],
        ][finger];
    const base = group(
      palm,
      side * (thumb ? -20 : -20 + finger * 13.5),
      -1,
      thumb ? -1 : -19 + Math.abs(finger - 1) * 2,
    );
    base.rotation.y = side * (thumb ? 0.58 : (1.2 - finger) * 0.1);
    let previous = base;
    for (const [n, d] of lengths.entries()) {
      const joint = group(previous);
      const r = (thumb ? 7.15 : finger === 3 ? 4.6 : 5.9) - n * 0.48;
      rod(joint, skin, v(), v(0, 0, -d), r + 0.2, r - 0.28);
      sphere(joint, skin, [r, r - 0.25, r], [0, 0, -d]);
      if (n === 2) sphere(joint, nail, [r * 0.74, 0.7, r * 1.08], [0, r - 0.46, -d + 1.5]);
      joints.push({ obj: joint, weight: [1, 0.75, 0.45][n] });
      previous = group(joint, 0, 0, -d);
    }
  }
  return (grip: { x: number; y: number; curl: number; yaw: number }) => {
    const bend = T.MathUtils.clamp(grip.curl, 0.1, 0.34);
    wrist.position.set(side * Math.max(31, Math.abs(grip.x) + 4), bend * 45, grip.y - 2);
    wrist.rotation.y = grip.yaw;
    joints.forEach(({ obj, weight }) => (obj.rotation.x = -bend * weight));
  };
}

export function machineStage(pattern: Pattern, a: ConstructionAction, under = false): Stage {
  let zipFoot = a.zipFoot ? -1 : 0;
  if (a.zipTape) {
    const { piece, copy } = a.copies[0],
      tape = measurePath(a.zipTape),
      p = tape.at(tape.total / 2);
    const normal =
      -(piece.widthMm / 2 - p.x) * Math.sin(p.angle) + (piece.heightMm / 2 - p.y) * Math.cos(p.angle);
    zipFoot = (normal < 0 ? -1 : 1) * (piece.mirror && copy % 2 ? -1 : 1);
  }
  const root = new T.Group(),
    rig = machine(root, zipFoot);
  const hands = [hand(root, -1), hand(root, 1)];
  const plan = a.stitches!;
  const layers = a.copies.slice(0, 2).map((c, i) => {
    const pivot = group(root),
      panel = group(pivot);
    const wrong = i === 1 && a.face === 'right sides together';
    const path = a.paths[i] ?? a.paths[0];
    const closed = path[0].x === path.at(-1)!.x && path[0].y === path.at(-1)!.y;
    const mirror = !!(c.piece.mirror && c.copy % 2 !== 0) !== (wrong && !closed);
    const surface = cloth(panel, pattern, c, wrong, false, a.window?.outlines[i]);
    if (i === 0 && a.window) windowCoil(panel, a.window.coil, under);
    if (under) {
      surface.material.transparent = true;
      surface.material.opacity = 0.45;
    }
    if (a.zipTape && i === 0) {
      const tape = measurePath(a.zipTape),
        center = tape.at(tape.total * 0.5);
      const nx = -Math.sin(center.angle),
        ny = Math.cos(center.angle);
      const sign =
        (c.piece.widthMm / 2 - center.x) * nx + (c.piece.heightMm / 2 - center.y) * ny >= 0 ? 1 : -1;
      // Both teeth and tape use the registered physical run. The tape
      // stops short of any extra facing allowance at the top.
      const fabric = mat(0x5b443a);
      const band = group(panel, center.x, a.join?.overlay ? -0.27 : 0.15, center.y);
      band.rotation.y = -center.angle;
      box(band, fabric, [tape.total, 0.16, 12], [0, 0, 0]);
      for (let d = 1.5; d < tape.total; d += 3)
        box(band, brass, [1.7, 0.35, 3.2], [d - tape.total / 2, 0.12, sign * 5.5], 0.12);
    }
    const tool = a.tools[i] ?? plan.path;
    const track = tool.points.map((p) => point(p, 0.19));
    line(panel, track, 0xffeac0, 1.45);
    const punctures = plan.marks.map((d) => point(tool.at((d / plan.path.total) * tool.total), 0.39));
    const seam = new T.Line(
      new T.BufferGeometry().setFromPoints(punctures),
      new T.LineBasicMaterial({ color: thread }),
    );
    const marks = new T.Points(
      new T.BufferGeometry().setFromPoints(punctures),
      new T.PointsMaterial({ size: 3, color: 0xffefd5, sizeAttenuation: false }),
    );
    panel.add(seam, marks);
    const sign = mirror ? -1 : 1;
    panel.scale.x = sign;
    return { pivot, panel, tool, seam, marks, sign };
  });
  const underCamera = { width: 52, height: 44, eye: v(8, -14, 65), at: v(0, -11, 0) };
  return {
    root,
    width: 126,
    height: 77,
    eye: v(47, 72, 117),
    at: v(0, 6, 4),
    ...(under ? underCamera : {}),
    update({ machine: pose, progress }, peel) {
      if (!pose) return;
      rig(pose);
      hands.forEach((move, i) => move(pose.hands[i]));
      layers.forEach(({ panel, pivot, tool, seam, marks, sign }, i) => {
        const p = tool.at(progress * tool.total);
        const angle =
          i === 0 ||
          plan.pivots.has(pose.index) ||
          (plan.pivots.has(pose.index + 1) && progress * plan.path.total === plan.marks[pose.index + 1])
            ? pose.angle
            : p.angle;
        panel.position.set(-sign * p.x, 0, -p.y);
        pivot.rotation.y = sign === 1 ? angle - Math.PI / 2 : Math.PI / 2 - angle;
        const layer = a.join?.overlay && a.face === 'right side' ? layers.length - 1 - i : i;
        pivot.position.y = (layer + 1 - layers.length) * 0.48 + (peel && layer === 1 ? 13 : 0);
        marks.geometry.setDrawRange(0, pose.count);
        seam.geometry.setDrawRange(0, pose.count);
      });
    },
  };
}
