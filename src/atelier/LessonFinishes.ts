import * as T from 'three';
import { smooth } from '../engineering/stitchMotion';
import type { ConstructionAction } from '../stitch/timeline';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { box, group, line, mesh, rod, steel, thread, tube, v, weave, type Stage } from './LessonRig';

// Develop a rectangular self-seamed strip into a tube. The moving fold
// sweeps from the free end to the registered half-depth line. The second
// surface always returns outside the first, with one shared seam.
export function ringStage(pattern: Pattern, a: ConstructionAction): Stage {
  const root = new T.Group();
  const { width, depth } = a.loop!,
    radius = width / (2 * Math.PI);
  const thickness = Math.min(1.1, radius * 0.025);
  const copy = a.copies[0];
  const columns = 80,
    rows = 64;
  const geo = new T.PlaneGeometry(width, 2 * depth, columns, rows);
  const cloth = mesh(root, geo, weave(pattern, copy));
  cloth.userData.copy = copy;
  const position = geo.getAttribute('position'),
    uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * depth * 2);
  const circles = [0, rows / 2, rows].map((row) => ({
    row,
    edge: line(
      root,
      Array.from({ length: columns + 1 }, () => v()),
      row === rows / 2 ? 0xffcf70 : thread,
    ),
  }));
  const seam = line(
    root,
    Array.from({ length: rows + 1 }, () => v()),
    0xffede1,
  );
  const fromVertex = (line: T.Line, index: number, source: number) => {
    const p = line.geometry.getAttribute('position');
    p.setXYZ(index, position.getX(source) * 1.006, position.getY(source), position.getZ(source) * 1.006);
    p.needsUpdate = true;
  };
  return {
    root,
    width: radius * 3.1,
    height: depth * 2.45 + radius * 0.6,
    eye: v(0.58, 0.62, 1),
    at: v(),
    update({ f }, peel) {
      const fold = smooth((f - 0.06) / 0.88),
        center = -depth * (1 - fold);
      for (let row = 0; row <= rows; row++) {
        const d = depth * (1 - (2 * row) / rows);
        const rolled = Math.max(0, center - d);
        const r = radius + (thickness * 2 + (peel ? radius * 0.16 : 0)) * smooth(rolled / 2.8);
        for (let col = 0; col <= columns; col++) {
          const angle = (2 * Math.PI * col) / columns;
          position.setXYZ(
            row * (columns + 1) + col,
            r * Math.sin(angle),
            d + 2 * rolled,
            r * Math.cos(angle),
          );
        }
        fromVertex(seam, row, row * (columns + 1));
      }
      for (const { row, edge } of circles)
        for (let col = 0; col <= columns; col++) fromVertex(edge, col, row * (columns + 1) + col);
      position.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      root.rotation.y = (f - 0.5) * 0.65;
      root.position.y = -depth * 0.5 * fold;
    },
  };
}

// Magnified local view along two registered straight folds. Walk the
// actual needle plan, alternating the near and far fold at each mark.
export function ladderStage(pattern: Pattern, a: ConstructionAction): Stage {
  const root = new T.Group(),
    plan = a.stitches!,
    length = plan.path.total;
  const width = Math.min(32, Math.max(14, length * 0.19));
  const folds = a.copies.slice(0, 2).map((copy, index) => {
    const side = index === 0 ? -1 : 1,
      g = group(root);
    const fabric = weave(pattern, copy);
    const panel = box(g, fabric, [length, 1.3, width], [0, -0.65, side * width * 0.5]);
    panel.userData.copy = copy;
    rod(g, fabric, v(-length / 2, -0.65, 0), v(length / 2, -0.65, 0), 0.7);
    return { g, side };
  });
  const needle = group(root);
  rod(needle, steel, v(), v(14, 2, -2), 0.18, 0.48);
  tube(needle, [v(14, 2, -2), v(21, 5, -5), v(24, 6, 1), v(19, 7, 6)], 0.3, thread);
  const stitches = plan.marks.map(() => line(root, [v(), v(), v(), v()], thread));
  return {
    root,
    width: length + 51,
    height: width * 2.6 + 12,
    eye: v(-0.2, 1, 0.42),
    at: v(),
    update({ machine, f }, peel) {
      if (!machine) return;
      const space = 0.8 + 3.4 * (1 - smooth((f - 0.81) / 0.18)) + (peel ? 6 : 0);
      for (const { g, side } of folds) g.position.z = side * space;
      const side = (i: number) => (i % 2 === 0 ? -1 : 1);
      for (let i = 0; i < stitches.length; i++) {
        const stitch = stitches[i],
          s = side(i);
        stitch.visible = i < machine.count;
        const x = plan.marks[i] - length / 2,
          prev = plan.marks[Math.max(0, i - 1)] - length / 2;
        const pos = stitch.geometry.getAttribute('position');
        pos.setXYZ(0, prev, 0.2, -s * space);
        pos.setXYZ(1, prev, 0.2, s * space);
        pos.setXYZ(2, prev + 0.18, 0.21, s * (space + 1.1));
        pos.setXYZ(3, x, 0.21, s * (space + 1.1));
        pos.needsUpdate = true;
        stitch.frustumCulled = false;
      }
      const s = side(machine.index);
      const z = s * (1 - 2 * smooth((machine.phase - 0.7) / 0.3)) * (space + 1.1);
      needle.position.set(machine.distance - length / 2, Math.max(-0.7, machine.height * 0.24), z);
      needle.rotation.y = s * 0.11;
      needle.visible = machine.index < plan.marks.length - 1;
    },
  };
}
