import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import type { Design, Endpoint } from '../local/developable/design';
import { distance } from '../local/developable/geometry';
import { transformPoint, type LayoutMatrix } from '../local/materialLayout';

type Placement = { matrix: LayoutMatrix; ring: THREE.Vector2[]; box: THREE.Box2 };
type Surface = Map<string, Placement>;
const cache = new WeakMap<UniversalPatternBundle, Surface | null>();
const tolerance = 0.001;

// Develop neighboring flat panels across their actual shared edges. Do not
// guess folds or combine parts if this development overlaps or fails to close.
function develop(pattern: UniversalPatternBundle, design: Design): Surface | null {
  if (
    design.fill ||
    design.patchPocket ||
    design.panels.length < 2 ||
    design.panels.some((p) => p.quantity !== 1 || !['panel', 'outline'].includes(p.form.kind)) ||
    design.joins.some(
      (j) =>
        j.mode !== 'match' ||
        j.orientation !== 'opposite' ||
        j.overlay ||
        j.a.through ||
        j.b.through ||
        j.a.panel === j.b.panel,
    )
  )
    return null;
  const pieces = new Map(pattern.pieces.map((p) => [p.pieceKey, p]));
  const placed: Surface = new Map();
  function place(id: string, matrix: LayoutMatrix) {
    const piece = pieces.get(id);
    if (!piece?.geometry) return false;
    const ring = piece.verticesMm.map((p) => {
      const { x, y } = transformPoint(p, matrix);
      return new THREE.Vector2(x, y);
    });
    const box = new THREE.Box2().setFromPoints(ring);
    for (const other of placed.values()) {
      const overlap = box.clone().intersect(other.box).getSize(new THREE.Vector2());
      if (Math.min(overlap.x, overlap.y) > tolerance) return false;
    }
    placed.set(id, { matrix, ring, box });
    return true;
  }
  function ends(ref: Endpoint) {
    const g = pieces.get(ref.panel)?.geometry;
    if (!g) return;
    const i = g.edges.findIndex((e) => e.id === ref.edge);
    if (g.edges[i]?.kind !== 'line') return;
    // A paired slot leaves an interruption on the same straight axis.
    return [g.edges[i - 1]?.to ?? g.start, g.edges[i].to];
  }
  if (!place(design.panels[0].id, [1, 0, 0, 1, 0, 0])) return null;
  for (const [id, host] of placed) {
    for (const { a, b } of design.joins) {
      if (id !== a.panel && id !== b.panel) continue;
      const [left, right] = id === a.panel ? [a, b] : [b, a];
      const fixed = ends(left),
        loose = ends(right);
      if (!fixed || !loose) return null;
      const [end, start] = fixed.map((p) => transformPoint(p, host.matrix));
      const [p, q] = loose;
      if (Math.abs(distance(start, end) - distance(p, q)) > tolerance) return null;
      const neighbor = placed.get(right.panel);
      if (neighbor) {
        if (
          distance(transformPoint(p, neighbor.matrix), start) > tolerance ||
          distance(transformPoint(q, neighbor.matrix), end) > tolerance
        )
          return null;
        continue;
      }
      const theta = Math.atan2(end.y - start.y, end.x - start.x) - Math.atan2(q.y - p.y, q.x - p.x);
      const c = Math.cos(theta),
        s = Math.sin(theta);
      if (!place(right.panel, [c, s, -s, c, start.x - p.x * c + p.y * s, start.y - p.x * s - p.y * c])) return null;
    }
  }
  return placed.size === pieces.size ? placed : null;
}

export function flatAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number, design: Design) {
  if (!cache.has(pattern)) cache.set(pattern, develop(pattern, design));
  const surface = cache.get(pattern);
  const p = surface?.get(piece.pieceKey);
  if (!p || !surface) return;
  const center = new THREE.Box2();
  for (const { box } of surface.values()) center.union(box);
  const origin = center.getCenter(new THREE.Vector2());
  const vertices = p.ring.map((t) => new THREE.Vector3(t.x - origin.x, origin.y - t.y, 0).multiplyScalar(unit));
  const faces = THREE.ShapeUtils.triangulateShape(p.ring.slice(), []).flatMap(([a, b, c]) => [c, b, a]);
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices).setIndex(faces);
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      piece.verticesMm.flatMap((p) => [p.x / 100, p.y / 100]),
      2,
    ),
  );
  geometry.computeVertexNormals();
  const shift = p.box.getCenter(new THREE.Vector2()).sub(origin);
  const explode = new THREE.Vector3(shift.x, -shift.y, 0).normalize().multiplyScalar(0.32);
  return {
    geometry,
    seamLineGeometry: new THREE.BufferGeometry().setFromPoints([...vertices, vertices[0]]),
    instances: [{ position: new THREE.Vector3(), rotation: new THREE.Euler(), explode }],
    scale: new THREE.Vector3(1, 1, 1),
  };
}
