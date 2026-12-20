import * as T from 'three';
import type { Frame } from '../stitch/playback';
import { smooth } from '../engineering/stitchMotion';
import { mat, mesh, v } from './LessonRig';

type Needle = NonNullable<Frame['machine']>;

// Emphasise both strands in a cutaway. One copper shuttle thread stays
// attached to the bobbin, the upper thread is caught by the rotary hook,
// passed round the case and taken up into the fabric. The relative timing
// is slowed for teaching and is independent of a real machine's gearing.
export function lockThread(p: Needle, out: T.Vector3[]) {
  const tip = p.height + 1.7;
  const capture = smooth((p.phase - 0.415) / 0.064);
  const wrap = Math.max(0, p.hook);
  const release = 1 - smooth((p.phase - 0.64) / 0.1);
  const grow = capture * release;
  for (let i = 0; i < out.length; i++) {
    const t = i / (out.length - 1),
      leg = t <= 0.5 ? t * 2 : 2 - t * 2;
    const angle = leg * wrap;
    const offset = Math.min(1, leg * 10, (1 - leg) * 9);
    // One side of the loop lies in front of the case and one behind.
    const radius = 11.6;
    const x = grow * radius * Math.sin(angle) + (1 - capture) * p.loop * offset * 2;
    const y = tip * (1 - t) - 0.58 * t;
    const z = (t <= 0.5 ? 1 : -1) * offset * (0.78 + 6.4 * grow);
    const surface = -17 + radius * Math.cos(angle);
    const pull = grow * Math.min(1, leg * 7);
    out[i].set(x, y + (surface - y) * pull, z + 0.4);
  }
}

// Reuse a narrow three-dimensional strand instead of one-pixel WebGL lines
// which disappear against the steel at high DPR and under rotation.
function strand(root: T.Group, count: number, color: number, r: number) {
  const sides = 6;
  const positions = new T.BufferAttribute(new Float32Array(count * sides * 3), 3);
  const normals = new T.BufferAttribute(new Float32Array(count * sides * 3), 3);
  const geo = new T.BufferGeometry();
  const indices: number[] = [];
  for (let i = 1; i < count; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides);
      indices.push(a - sides, b - sides, a, a, b - sides, b);
    }
  geo.setIndex(indices);
  geo.setAttribute('position', positions);
  geo.setAttribute('normal', normals);
  const thread = mesh(root, geo, mat(color, 0.03, 0.58));
  thread.frustumCulled = false;
  const points = Array.from({ length: count }, () => v());
  const axis = v(),
    normal = v(),
    side = v();
  const directions = Array.from({ length: sides }, (_, i) => [
    Math.sin((i * 2 * Math.PI) / sides),
    Math.cos((i * 2 * Math.PI) / sides),
  ]);
  function refresh() {
    side.set(0, 0, 1);
    for (let i = 0; i < count; i++) {
      const p = points[i];
      axis
        .copy(points[Math.min(count - 1, i + 1)])
        .sub(points[Math.max(0, i - 1)])
        .normalize();
      if (axis.lengthSq() < 0.1) axis.set(0, 1, 0);
      if (Math.abs(axis.dot(side)) > 0.98)
        side.set(Math.abs(axis.x) < 0.8 ? 1 : 0, 0, Math.abs(axis.x) < 0.8 ? 0 : 1);
      normal.crossVectors(axis, side).normalize();
      side.crossVectors(normal, axis).normalize();
      directions.forEach(([s, c], j) => {
        const x = normal.x * c + side.x * s,
          y = normal.y * c + side.y * s,
          z = normal.z * c + side.z * s;
        positions.setXYZ(i * sides + j, p.x + x * r, p.y + y * r, p.z + z * r);
        normals.setXYZ(i * sides + j, x, y, z);
      });
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  }
  return { thread, points, refresh };
}

export function machineThread(root: T.Group) {
  const top = strand(root, 6, 0xd32666, 0.19),
    loop = strand(root, 65, 0xea245f, 0.24);
  top.points[0].set(17, 48, 11);
  top.points[1].set(9, 36, 5);
  return (p: Needle) => {
    top.points[2].set(4, p.height + 18, 3.2);
    top.points[3].set(0.6, p.height + 2.1, 0.4);
    top.points[4].set(0, p.height + 1.7, 0.43);
    top.points[5].set(0, 0.4, -0.4);
    top.refresh();
    loop.thread.visible = p.loop > 0.0001;
    if (loop.thread.visible) {
      lockThread(p, loop.points);
      loop.refresh();
    }
  };
}
