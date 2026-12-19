import * as T from 'three';
import { smooth } from '../engineering/stitchMotion';
import type { ConstructionAction as Action, Copy } from '../stitch/timeline';
import type { UniversalPatternBundle as Pattern, Point2D as Point } from '../types/pattern';
import {
  box,
  brass,
  group,
  line,
  mat,
  mesh,
  rod,
  sphere,
  steel,
  thread,
  v,
  weave,
  type Stage,
} from './LessonRig';
import type { CuffJunction, TabJunction } from './LessonJunctions';
import { machineStage } from './MachineStage';

// The cuff guide has equal spacing. Reuse its distance attribute while
// stretching instead of allocating a fresh GPU buffer on every frame.
function spaceDashes(guide: T.Line, spacing: number) {
  const distances = guide.geometry.getAttribute('lineDistance');
  for (let i = 0; i < distances.count; i++) distances.setX(i, i * spacing);
  distances.needsUpdate = true;
}

const tau = 2 * Math.PI;
const polar = (angle: number, r: number, y: number) => v(Math.sin(angle) * r, y, Math.cos(angle) * r);

// Millimetres of remaining feed. Never leave a pin beneath the foot.
export const pinPresence = (mark: number, progress: number, size: number) =>
  smooth(((mark - progress) * size - 8) / 10);

export function cuffPose(c: CuffJunction, f: number, pin: boolean) {
  const reach = pin ? 1 : smooth((f - 0.08) / 0.54);
  const fitted = pin ? 1 : smooth((f - 0.42) / 0.52);
  return {
    circumference: c.width + (c.size - c.width) * reach,
    gap: (c.depth + (1.6 * c.size) / tau) * (1 - fitted),
    fitted,
  };
}

// A local view of the wrist. Both surfaces of the rib have one shared
// fold. Only the edge named by the current join meets the pin line.
export function cuffStage(pattern: Pattern, a: Action, c: CuffJunction): Stage {
  const root = new T.Group(),
    turn = group(root);
  const { depth, size, marks } = c,
    radius = size / tau;
  const active = group(turn),
    arm = group(turn);
  const pin = a.kind === 'pin',
    sewing = a.kind === 'sew';
  const extension = c.previousEdge ? depth * 0.55 : 0;
  root.rotation.z = 0.81;

  const inset = pattern.seamAllowanceMm;
  const tall = depth * 1.26;
  const shape = (parent: T.Group, copy: Copy, height: number, rib: boolean, inside = false) => {
    const count = rib ? Math.min(512, 4 * Math.ceil(size / 4)) : 96;
    const geo = new T.PlaneGeometry(size, height, count, 12);
    const surface = weave(pattern, copy, rib || inside);
    // A tinted lining in this sectional view identifies the two targets.
    if (copy.piece.fabricZone === 'Lining') surface.color.lerp(new T.Color(0x466e65), 0.65);
    const body = mesh(parent, geo, surface);
    body.userData.copy = copy;
    const p = geo.getAttribute('position'),
      uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size, uv.getY(i) * height);
    const edge = line(
      parent,
      Array.from({ length: count + 1 }, () => v()),
      inside ? 0xe3d4b6 : 0x714037,
    );
    const raw = edge.geometry.getAttribute('position');
    edge.frustumCulled = false;
    return (r: number, from: number, to: number, spread: number) => {
      for (let i = 0; i <= count; i++) {
        const angle = (i * tau) / count;
        const ribbing = rib ? 0.34 * Math.cos((angle * count) / 4) : 0;
        for (let j = 0; j <= 12; j++) {
          const x = j / 12;
          const rr = r + ribbing + spread * (1 - x);
          const y = from + (to - from) * x;
          p.setXYZ(i + j * (count + 1), rr * Math.sin(angle), y, rr * Math.cos(angle));
          if (!j) raw.setXYZ(i, rr * Math.sin(angle), y, rr * Math.cos(angle));
        }
      }
      p.needsUpdate = true;
      raw.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    };
  };
  const tube = shape(arm, c.sleeve, tall, false);
  tube(radius - 0.88, -inset, tall, 0);
  const inner = shape(active, c.cuff, depth, true, true);
  const outer = shape(active, c.cuff, depth, true);
  const previous = c.previousEdge && shape(active, c.previousEdge.copy, tall, false, true);
  const edge = line(
    active,
    Array.from({ length: 129 }, () => v()),
    0xffca52,
    2.5,
  );
  edge.frustumCulled = false;
  const registration = marks.map((m, i) => {
    const angle = m * tau;
    const head = group(active),
      marker = group(arm),
      needle = group(active);
    const color = i === 0 ? thread : i === 1 ? 0x126a71 : 0xf4b940;
    rod(head, color, v(0, 0, 0), v(0, 6, 0), 0.9);
    rod(marker, color, v(0, -inset, 0), v(0, 1, 0), 1);
    rod(needle, steel, v(0, 12, 4), v(0, -7, -3), 0.37, 0.15);
    sphere(needle, color, [2.55, 2.55, 2.55], [0, 12, 4]);
    marker.position.copy(polar(angle, radius - 0.4, 0));
    needle.rotation.y = angle;
    return { angle, needle, head };
  });
  const seam = line(active, [v(), v()], 0xffe3be, 1.6);
  seam.frustumCulled = false;
  line(arm, [v(0, -inset, radius - 0.4), v(0, tall, radius - 0.4)], 0x802f4a, 2.4);
  const guide = group(active),
    needle = group(guide);
  guide.visible = sewing;
  rod(needle, steel, v(), v(0, 0, 29), 0.22, 0.62);
  rod(needle, brass, v(0, 0, 25), v(0, 0, 30), 2.3);
  line(needle, [v(0.2, 0, 2), v(0.75, 0, 23), v(1, 0, 30)], thread);
  for (const z of [-1.6, 1.6]) rod(guide, steel, v(-4, z, 1.2), v(4, z, 1.2), 0.85);
  const sewn =
    sewing && a.stitches
      ? line(
          active,
          a.stitches.marks.map((m) => polar((tau * m) / c.width, radius + 2.22, 0)),
          thread,
        )
      : undefined;
  if (sewn) {
    sewn.material.linewidth = 2;
    sewn.frustumCulled = false;
  }
  const span = Math.max(3.42 * radius, 2.6 * depth);
  const extra = extension * 0.67;
  return {
    root,
    width: span * 1.46 + extra,
    height: span * 1.18 + extra,
    at: v(),
    eye: v(0.36, -0.52, 1),
    update({ f, machine, progress }, peel) {
      const { circumference, gap, fitted } = cuffPose(c, f, pin || sewing);
      const base = circumference / tau;
      const spread = peel ? Math.min(12, radius * 0.32) : 0;
      const free = depth * 0.22;
      const front = base + 1.6;
      const near = base + 0.18;
      // On the second join keep the first sleeve attached to the other lip.
      if (previous) previous(base - 2.6, free - inset, -extension, spread * 0.2);

      const join = seam.geometry.getAttribute('position');
      join.setXYZ(0, 0, -inset, front + spread + 0.8);
      join.setXYZ(1, 0, depth, front + 0.8);
      join.needsUpdate = true;
      spaceDashes(seam, Math.hypot(depth + inset, spread));
      outer(front, -inset, depth, spread);
      inner(near, free - inset, depth, 0);
      arm.position.y = gap * 0.5;
      active.position.y = -gap * 0.5;
      const pos = edge.geometry.getAttribute('position');
      for (let i = 0; i <= 128; i++) {
        const at = polar((tau * i) / 128, front + spread + 0.55, 0);
        pos.setXYZ(i, at.x, 0, at.z);
      }
      pos.needsUpdate = true;
      spaceDashes(edge, 2 * (front + spread + 0.55) * Math.sin(Math.PI / 128));
      for (const [i, { angle, needle, head }] of registration.entries()) {
        const r = front + spread + 0.4;
        const insert = sewing
          ? pinPresence(angle / tau, progress, size)
          : pin
            ? smooth(f * registration.length - i)
            : 0;
        head.position.copy(polar(angle, r, 0));
        head.visible = insert < 0.6;
        needle.visible = insert > 0;
        needle.position.copy(polar(angle, r + (1 - insert) * 15, 4 * (1 - insert)));
      }
      if (sewn && machine) {
        const travel = tau * progress;
        guide.position.copy(polar(travel, front + spread + 0.48, 0));
        guide.rotation.y = travel;
        needle.position.z = machine.height;
        sewn.geometry.setDrawRange(0, machine.count);
        sewn.scale.x = sewn.scale.z = (radius + 2.22 + spread) / (radius + 2.22);
        turn.rotation.y = 0.28 - travel;
        edge.visible = machine.count < 2;
      } else
        turn.rotation.y = (c.cuff.copy % 2 ? -1 : 1) * (pin ? 0.28 + tau * smooth(f) : -0.54 + 0.82 * fitted);
      turn.position.y = -(tall - Math.max(extension, inset)) / 2;
      root.scale.setScalar(0.8 + 0.66 * fitted);
    },
  };
}

// Clip only the display, preserving the curve of the actual cut edge.
function crop(poly: Point[], axis: 'x' | 'y', bound: number, side = 1) {
  const result: Point[] = [];
  for (const [i, p] of poly.entries()) {
    const q = poly[(i + 1) % poly.length];
    const inP = side * (p[axis] - bound) >= 0,
      inQ = side * (q[axis] - bound) >= 0;
    if (inP) result.push(p);
    if (inP !== inQ) {
      const t = (bound - p[axis]) / (q[axis] - p[axis]);
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return result;
}
function patch(parent: T.Group, pattern: Pattern, copy: Copy, edge: Point[], reverse: boolean) {
  const contour = new T.Shape(edge.map((p) => new T.Vector2(p.x, p.y)));
  const geometry = new T.ShapeGeometry(contour).rotateX(Math.PI / 2);
  const piece = mesh(parent, geometry, weave(pattern, copy, reverse));
  piece.userData.copy = copy;
  line(
    parent,
    [...edge, edge[0]].map((p) => v(p.x, reverse ? -0.2 : 0.2, p.y)),
    0x724d42,
  );
  return piece;
}
function tape(parent: T.Group, from: number, to: number) {
  const strip = mat(0x493932);
  const length = to - from;
  box(parent, strip, [12, 0.44, length], [-2, 0.5, from + length / 2]);
  for (let d = from + 1; d <= to - 1; d += 2.6) box(parent, brass, [3, 0.97, 1.42], [3, 0.98, d], 0.12);
  line(parent, [v(-3, 1.06, from), v(-3, 1.06, to)], 0xffe3ba, 2.5);
}
function halfTab(parent: T.Group, pattern: Pattern, b: TabJunction, folded: boolean) {
  const cut = b.tab.piece.seamAllowanceVerticesMm ?? b.tab.piece.verticesMm;
  const coords = cut.map((p) => ({ x: p.x, y: folded ? p.y - b.depth : p.y }));
  return patch(parent, pattern, b.tab, crop(crop(coords, 'y', 0), 'y', b.depth, -1), folded);
}

export function tabStage(pattern: Pattern, a: Action, b: TabJunction): Stage {
  const root = new T.Group();
  const { depth: d, width: w } = b;
  const pin = a.kind === 'pin',
    allowance = pattern.seamAllowanceMm;
  const h = pin ? a.tools[0].total : Math.min(a.tools[0].total, d * 1.27);
  const span = pin ? h + d + 2 * allowance : d * 4.65;
  const mounted = group(root),
    base = group(mounted);
  if (pin) mounted.rotation.y = -Math.PI / 2;
  base.scale.x = b.shell.piece.mirror && b.shell.copy % 2 ? -1 : 1;
  base.position.x = -w * 0.66 * base.scale.x;
  const hinge = group(base, 0, 0, d);
  const top = group(hinge, 0, 0, d);
  const front = group(base);
  const width = pin ? Math.min(h * 0.31, 135) : w + Math.min(60, d);
  const layers = [b.shell, b.facing].map((c, i) => {
    const end = a.paths[i][0];
    const edge = (c.piece.seamAllowanceVerticesMm ?? c.piece.verticesMm).map((p) => ({
      x: p.x - end.x,
      y: p.y - end.y,
    }));
    const local = crop(crop(crop(edge, 'y', 0, -1), 'y', -h - allowance), 'x', width, -1);
    return patch(
      i ? top : front,
      pattern,
      c,
      local.map((p) => ({ x: p.x, y: i ? -p.y : p.y })),
      !!i,
    );
  });
  halfTab(base, pattern, b, false);
  const upper = halfTab(hinge, pattern, b, true);
  tape(base, -Math.min(h, b.length), d);
  rod(base, 0xe0bc63, v(-allowance, 0.6, d), v(w + allowance, 0.6, d), 0.78);
  line(base, [v(0, 0.27, 0), v(w, 0.27, 0)], thread, 1.8);
  line(hinge, [v(0, -0.28, d), v(w, -0.28, d)], thread, 1.8);
  line(top, [v(0, -0.53, 0), v(0, -0.53, h)], thread, 2.3);
  const pinTargets = (a.pins ?? []).map((f) => {
    const pin = group(base, 0, 2, -f * h);
    rod(pin, steel, v(-7, 2, 0), v(12, -1, 0), 0.7, 0.18);
    sphere(pin, thread, [3.3, 3.3, 3.3], [-7, 2, 0]);
    return pin;
  });
  return {
    root,
    width: span * 1.14,
    height: pin ? span * 0.52 : span * 0.94,
    at: v(),
    eye: pin ? v(0.1, 1, 0.37) : v(-1.1, 0.98, 0.83),
    update({ f }, peel) {
      const close = pin ? 1 : smooth((f - 0.04) / 0.89);
      const angle = close * (peel ? Math.PI * 0.78 : Math.PI);
      hinge.rotation.x = -angle;
      hinge.position.y = 2.3 * close;
      base.position.z = pin ? (h - d) / 2 : -(d * 0.5 + (d + h) * Math.cos(angle) * 0.44);
      base.position.y = pin ? 0 : -Math.sin(angle) * (h + d) * 0.46;
      pinTargets.forEach((item, i) => {
        const placed = smooth(f * pinTargets.length - i);
        item.visible = placed > 0 && !peel;
        item.position.y = 2 + (1 - placed) * 46;
      });
      const reveal = smooth((close - 0.73) / 0.2);
      layers[1].material.transparent = true;
      layers[1].material.opacity = 1 - 0.45 * reveal;
      upper.material.transparent = true;
      upper.material.opacity = 1 - 0.44 * reveal;
      if (!pin) mounted.scale.setScalar(1 + 0.42 * smooth((close - 0.54) / 0.46));
    },
  };
}

// Extend the taped edge behind the needle only when the two tab
// attachments have been verified. No extra stitches under the tab are
// credited to the front seam.
export function tabMachineStage(pattern: Pattern, a: Action, b: TabJunction, under: boolean): Stage {
  const stage = machineStage(pattern, { ...a, face: 'wrong side' }, under);
  const mounts: T.Object3D[] = [];
  stage.root.traverse((o) => {
    if (o.userData.copy && o.parent) mounts.push(o.parent);
  });
  for (const [i, panel] of mounts.entries()) {
    const seam = a.paths[i][0];
    const end = group(panel, seam.x, 0.05, seam.y);
    if (i) end.scale.z = -1;
    if (i) end.position.z += b.depth;
    const half = halfTab(end, pattern, b, !!i);
    if (!i) {
      tape(end, 0, b.depth);
      end.scale.y = 0.28;
    }
    if (under) {
      half.material.transparent = true;
      half.material.opacity = 0.45;
    }
  }
  return stage;
}
