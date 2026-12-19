import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { measurePath, smooth } from '../engineering/stitchMotion';
import type { Frame } from '../stitch/playback';
import { copyId, type Copy, type ConstructionAction } from '../stitch/timeline';
import type { Point2D as Point, UniversalPatternBundle as Pattern } from '../types/pattern';
import { pieceColor, assemblyStatus, buildAssemblyPiece, scaleForPattern } from '../utils/assemblyPreview';
import { fabricInstanceScale, sewnDetails } from '../utils/sewnForms';

export type Stage = {
  root: T.Group;
  width: number;
  height: number;
  eye: T.Vector3;
  at: T.Vector3;
  update: (frame: Frame, peel: boolean) => void;
};
export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const dark = 0x354044,
  steel = 0xb5c6cd,
  brass = 0xd3a758,
  paper = 0xf8f2e5,
  thread = 0x9c2352;
export const point = (p: Point, y = 0) => v(p.x, y, p.y);
export function mat(color: T.ColorRepresentation, metalness = 0, roughness = 0.65) {
  return new T.MeshStandardMaterial({ color, metalness, roughness, side: T.DoubleSide });
}
export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const obj = new T.Group();
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
export function mesh(parent: T.Object3D, geo: T.BufferGeometry, m: T.Material | number, x = 0, y = 0, z = 0) {
  const result = new T.Mesh(geo, typeof m === 'number' ? mat(m) : m);
  result.position.set(x, y, z);
  parent.add(result);
  return result;
}
export function box(parent: T.Object3D, m: T.Material | number, size: number[], pos: number[], r = 0) {
  const [w, h, d] = size;
  return mesh(parent, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), m, ...pos);
}
export function sphere(parent: T.Object3D, m: T.Material | number, size: number[], pos: number[]) {
  const ball = mesh(parent, new T.SphereGeometry(1, 16, 12), m, ...pos);
  ball.scale.set(size[0], size[1], size[2]);
  return ball;
}
export function rod(
  parent: T.Object3D,
  m: T.Material | number,
  a: T.Vector3,
  b: T.Vector3,
  r: number,
  top = r,
) {
  const dir = b.clone().sub(a),
    len = dir.length();
  const m1 = mesh(parent, new T.CylinderGeometry(top, r, len, 16), m);
  m1.position.copy(a).lerp(b, 0.5);
  m1.quaternion.setFromUnitVectors(v(0, 1, 0), dir.normalize());
  return m1;
}
export function line(parent: T.Object3D, points: T.Vector3[], color: number, dash = 0) {
  const geom = new T.BufferGeometry().setFromPoints(points);
  const material = dash
    ? new T.LineDashedMaterial({ color, dashSize: dash, gapSize: dash * 0.6 })
    : new T.LineBasicMaterial({ color });
  const l = new T.Line(geom, material);
  if (dash) l.computeLineDistances();
  parent.add(l);
  return l;
}
export function tube(parent: T.Object3D, pts: T.Vector3[], r: number, color: number) {
  const path = new T.CatmullRomCurve3(pts);
  return mesh(parent, new T.TubeGeometry(path, Math.max(12, pts.length * 3), r, 6, false), color);
}
export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
export function weave(pattern: Pattern, c: Copy, wrong = false) {
  const color = new T.Color(pieceColor(c.piece, pattern));
  if (wrong) color.lerp(new T.Color(0xf0e3d5), 0.4);
  const lining = c.piece.fabricZone === 'Lining' || /silk/i.test(c.piece.materialSpec ?? '');
  const m = mat(color, lining ? 0.14 : 0, lining ? 0.28 : 0.88);
  const texture = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#f1f1f1';
    ctx.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 16; row++)
      for (let col = 0; col < 16; col++) {
        const x = col * 4,
          y = row * 4,
          even = (row + col) % 2 === 0;
        ctx.fillStyle = even ? '#c4c4c4' : '#dedede';
        ctx.fillRect(x, y, 4, 4);
        ctx.fillStyle = even ? '#ffffff' : '#ececec';
        ctx.fillRect(x, y, even ? 3 : 4, even ? 4 : 3);
      }
  });
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(0.105, 0.105);
  m.map = texture;
  return m;
}
export function cloth(
  parent: T.Object3D,
  pattern: Pattern,
  c: Copy,
  wrong = false,
  outline = false,
  opening?: Point[],
) {
  const p = c.piece,
    edge = p.seamAllowanceVerticesMm?.length ? p.seamAllowanceVerticesMm : p.verticesMm;
  const shape = new T.Shape(edge.map((p) => new T.Vector2(p.x, p.y)));
  if (opening && opening.length >= 4)
    shape.holes.push(new T.Path(opening.map((p) => new T.Vector2(p.x, p.y))));
  const geo = new T.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);
  const panel = mesh(parent, geo, weave(pattern, c, wrong));
  panel.userData.copy = c;
  if (outline) {
    line(
      panel,
      [...edge, edge[0]].map((pt) => point(pt, 0.3)),
      0x51383f,
    );
    line(
      panel,
      [...p.verticesMm, p.verticesMm[0]].map((pt) => point(pt, 0.63)),
      0xffe9bf,
      2.8,
    );
  }
  return panel;
}
// A coil is longer than the visible opening. The measured stops bound
// the tape. The slider moves only between the turned ends of the box.
export function windowCoil(parent: T.Object3D, pts: Point[], under = false) {
  const path = measurePath(pts),
    p = path.at(path.total / 2);
  const tape = group(parent, p.x, -0.78, p.y);
  tape.rotation.y = -p.angle;
  const band = mat(0x513f37);
  if (under) {
    band.transparent = true;
    band.opacity = 0.44;
  }
  box(tape, band, [path.total, 0.3, 13], [0, 0, 0]);
  for (let x = 1.5; x < path.total; x += 2.5)
    box(tape, brass, [1.35, 0.6, 3.4], [x - path.total / 2, 0.31, 0], 0.15);
}

export function disposeStage(root: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>(),
    materials = new Set<T.Material>();
  root.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) {
      geometries.add(obj.geometry);
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) materials.add(m);
    }
  });
  materials.forEach((m) => {
    if ('map' in m && m.map instanceof T.Texture) m.map.dispose();
    m.dispose();
  });
  geometries.forEach((g) => g.dispose());
  root.removeFromParent();
}

// Interpolate a paper point on its own registered triangle. Never guess a
// location from the bounding box of an unrelated (or schematic) surface.
function onCloth(geometry: T.BufferGeometry, p: Point) {
  const flat = geometry.getAttribute('stitchMm'),
    pos = geometry.getAttribute('position');
  const indices = geometry.index;
  if (!flat || !indices) return;
  for (let k = 0; k < indices.count; k += 3) {
    const i = indices.getX(k),
      j = indices.getX(k + 1),
      l = indices.getX(k + 2);
    const x = flat.getX(i),
      y = flat.getY(i);
    const ax = flat.getX(j) - x,
      ay = flat.getY(j) - y,
      bx = flat.getX(l) - x,
      by = flat.getY(l) - y;
    const det = ax * by - ay * bx;
    if (Math.abs(det) < 1e-8) continue;
    const a = ((p.x - x) * by - (p.y - y) * bx) / det,
      b = (ax * (p.y - y) - ay * (p.x - x)) / det;
    if (a < -0.0005 || b < -0.0005 || a + b > 1.0005) continue;
    return v()
      .fromBufferAttribute(pos, i)
      .multiplyScalar(1 - a - b)
      .addScaledVector(v().fromBufferAttribute(pos, j), a)
      .addScaledVector(v().fromBufferAttribute(pos, l), b);
  }
}

// Use the same assembled surfaces as the project viewer. Ghost unworked
// pieces only on request. No generic proxy is presented as a sewn result.
export function assemblyStage(pattern: Pattern, partial: boolean, inspection?: ConstructionAction): Stage {
  const fit = inspection?.fit,
    nesting = inspection?.kind === 'nest';
  const participants = new Set(inspection?.copies.map(copyId));
  const lining = inspection?.copies.find((c) => c.piece.fabricZone === 'Lining' && !c.piece.materialGroup)
    ?.piece.materialSpec;
  const status = assemblyStatus(pattern);
  if (status.kind === 'unavailable') throw Error(status.reason);
  const root = new T.Group(),
    assembly = group(root);
  const unit = scaleForPattern(pattern.pieces);
  const layers = pattern.pieces.flatMap((piece) => {
    const surface = buildAssemblyPiece(pattern, piece, unit);
    if (surface.schematic) throw Error('No verified placement for ' + piece.name + '.');
    const details = sewnDetails(pattern, piece, unit);
    return surface.instances.map((pose, copy) => {
      const c = { piece, copy };
      const { geometry, seamLineGeometry } = surface.copies?.[copy] ?? surface;
      const material = mat(pieceColor(piece, pattern));
      const panel = mesh(assembly, geometry, material);
      panel.userData.copy = c;
      panel.scale.copy(fabricInstanceScale(surface.scale, pose));
      panel.rotation.copy(pose.rotation);
      panel.position.copy(pose.position);
      const stitch = new T.LineBasicMaterial({ color: 0x4e3541, transparent: true, opacity: 0.5 });
      panel.add(new T.Line(seamLineGeometry, stitch));
      if (!inspection?.temporary) for (const geo of details) panel.add(new T.Line(geo, stitch));
      const guides = fit?.flatMap((m, index) =>
        m.runs
          .filter((r) => copyId(r.copy) === copyId(c))
          .flatMap((run) => {
            const path = measurePath(run.path);
            const points = Array.from({ length: 41 }, (_, k) =>
              onCloth(geometry, path.at(path.total * (0.0001 + (k * 0.9998) / 40))),
            );
            if (!points.every(Boolean)) return [];
            const track = tube(panel, points as T.Vector3[], unit * 3.4, 0xffd040);
            track.renderOrder = 12;
            track.material.depthTest = false;
            track.material.transparent = true;
            const marker = sphere(panel, 0x732b43, [unit * 8, unit * 8, unit * 8], [0, 0, 0]);
            marker.renderOrder = 13;
            marker.material.depthTest = false;
            marker.material.transparent = true;
            return [{ index, track, marker, points: points as T.Vector3[] }];
          }),
      );
      const inner = piece.fabricZone === 'Lining' && (!piece.materialGroup || piece.materialSpec === lining);
      return { id: copyId(c), panel, pose, material, stitch, guides, inner };
    });
  });
  const bounds = new T.Box3().setFromObject(assembly);
  const size = bounds.getSize(v()),
    center = bounds.getCenter(v());
  assembly.position.copy(center).negate();
  const span = Math.max(size.length(), 0.001);
  return {
    root,
    width: span * (nesting ? 1.2 : 1.05),
    height: Math.max(size.y * 1.15, span * 0.73),
    eye: v(0.35, 0.19, 1),
    at: v(),
    update({ action, state, f, cueIndex }, peel) {
      const attached = new Set<string>();
      if (partial)
        for (const join of pattern.constructionGraph?.sizes.find((g) => g.size === pattern.baseSize)?.joins ??
          []) {
          if (state.joins.has(join.id))
            for (const ref of [join.a, join.b]) attached.add(ref.piece + '/' + ref.copy);
        }
      root.rotation.y = partial ? 0 : (f - 0.5) * 1.25;
      if (fit) root.rotation.y = f * Math.PI * 2;
      if (nesting) root.rotation.y = (f - 0.5) * 0.84;
      const current = fit?.[cueIndex - 1];
      const showLining = current?.runs.some((r) => r.copy.piece.fabricZone === 'Lining');
      for (const { id, pose, panel, material, stitch, guides, inner } of layers) {
        panel.visible = !inspection || participants.has(id);
        const active =
          (partial && action.copies.some((c) => copyId(c) === id)) ||
          !!current?.runs.some((r) => copyId(r.copy) === id);
        guides?.forEach(({ index, track, marker, points }) => {
          track.visible = marker.visible = cueIndex === index + 1;
          const local = f * (fit!.length + 1) - cueIndex;
          const distance = Math.max(0, Math.min(40, local * 40)),
            i = Math.min(39, Math.floor(distance));
          marker.position.copy(points[i]).lerp(points[i + 1], distance - i);
        });
        const future = partial && !active && !attached.has(id);
        panel.position
          .copy(pose.position)
          .addScaledVector(pose.explode, peel ? 0.52 : partial && active ? 0.17 : 0);
        if (nesting && inner) {
          const t = smooth((f - 0.04) / 0.88);
          panel.position.add(v((1 - t) * span * -0.19, (1 - t) * span * -0.14, (1 - t) * span * 0.16));
        }
        const translucent = !inner && (nesting || !!showLining);
        material.transparent = future || translucent;
        material.opacity = future ? 0.067 : translucent ? 0.23 : 1;
        material.depthWrite = !future && !translucent;
        stitch.opacity = future ? 0.08 : translucent ? 0.19 : 0.5;
        material.emissive.set(active || (nesting && inner) ? 0x642d19 : 0);
      }
    },
  };
}
