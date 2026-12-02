import * as THREE from 'three';
import { svgPathProperties } from 'svg-path-properties';
import type { ConstructionRef, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';
import type { FabricPose } from './sewnForms';

const vector = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type Project = (p: Point2D) => THREE.Vector3;
type Rim = Extract<ConstructionRef, { kind: 'rim' }>;
const clamp = THREE.MathUtils.clamp;
function pointAt(piece: PatternPiece, index: number) {
  const pts = piece.verticesMm,
    from = Math.floor(index),
    t = index - from;
  const a = pts[from % pts.length],
    b = pts[(from + 1) % pts.length];
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

function frame(piece: PatternPiece, rim: Rim) {
  const a = pointAt(piece, rim.start),
    b = pointAt(piece, rim.end);
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.hypot(dx, dy);
  if (length < 1e-6) throw Error('This attachment has no measurable chord.');
  return (p: Point2D) => ({
    along: ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length),
    normal: ((p.y - a.y) * dx - (p.x - a.x) * dy) / length,
  });
}

/** Place a panel around its actual attachment chord. Keeping the measured free
 * contour preserves the characteristic fin sweep and the two lobes of the tail. */
function hinged(
  piece: PatternPiece,
  rim: Rim,
  start: THREE.Vector3,
  end: THREE.Vector3,
  away: THREE.Vector3,
): Project {
  const local = frame(piece, rim),
    tangent = end.clone().sub(start),
    length = tangent.length();
  if (!length) throw Error('The attachment cannot be posed.');
  tangent.divideScalar(length);
  const free = away.addScaledVector(tangent, -away.dot(tangent)).normalize();
  const sign = Math.sign(piece.verticesMm.reduce((sum, p) => sum + local(p).normal, 0)) || 1;
  return (p) => {
    const { along, normal } = local(p);
    return start
      .clone()
      .addScaledVector(tangent, along * length)
      .addScaledVector(free, normal * sign);
  };
}

function sharkPose(pattern: UniversalPatternBundle) {
  if (pattern.draftSpec?.constructionId !== 'hi' || !pattern.validation.passed) return;
  const pieces = new Map(pattern.pieces.map((piece) => [piece.name, piece]));
  const body = pieces.get('Body'),
    belly = pieces.get('Belly'),
    jaw = pieces.get('Above Mouth');
  const top = pieces.get('Top Of Fin'),
    bottom = pieces.get('Bottom Of Fin'),
    tail = pieces.get('Tail');
  const mouth = pieces.get('Mouth'),
    upperTeeth = pieces.get('Upper Teeth'),
    lowerTeeth = pieces.get('Lower Teeth');
  if (!body || !belly || !jaw || !top || !bottom || !tail || !mouth || !upperTeeth || !lowerTeeth) return;
  const graph = pattern.constructionGraph?.sizes[0];
  if (!graph || graph.blockers.length) return;
  const projections = new Map<string, Project>();
  const rims = (id: string) => {
    const join = graph.joins.find((j) => j.id === id);
    if (!join || join.a.kind !== 'rim' || join.b.kind !== 'rim') throw Error('Unrecognized Hi seam map.');
    return [join.a, join.b] as const;
  };
  const xEnd = pointAt(body, rims('Front snout seam')[0].start).x;
  const xRear = pointAt(body, rims('Belly side 1')[0].start).x;
  const root = rims('Tail root 1')[0];
  const tailX = pointAt(body, root.start).x;
  const bottomY = pointAt(body, rims('Jaw to body 1')[0].end).y;
  const width = body.widthMm,
    halfGirth = belly.heightMm * 0.46;
  const zAt = (x: number) => halfGirth * Math.sin(Math.PI * clamp((x - xRear) / (xEnd - xRear), 0, 1));
  const intersections = (x: number) => {
    let lo = Infinity,
      hi = -Infinity;
    const vertices = body.verticesMm;
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i],
        b = vertices[(i + 1) % vertices.length];
      if ((a.x < x && b.x < x) || (a.x > x && b.x > x) || a.x === b.x) continue;
      const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return [lo, hi];
  };
  // Sample the width profile once; the dorsal fin is part of the body cuts.
  const rows = Array.from({ length: 257 }, (_, i) => intersections((width * i) / 256));
  const dart = rims('Nose dart 1');
  const apex = pointAt(body, dart[0].end);
  const dartLegs = [pointAt(body, dart[0].start), pointAt(body, dart[1].end)];
  const [lowerAngle, upperAngle] = dartLegs.map((p) => Math.atan2(p.y - apex.y, p.x - apex.x));
  const bisector = (lowerAngle + upperAngle) / 2;
  // Close the measured nose wedge about the common dart apex. Its two cut tips
  // coincide in the assembled muzzle. Only the forward part of the body rotates.
  const closeDart = (p: Point2D) => {
    const dx = p.x - apex.x,
      dy = p.y - apex.y,
      angle = Math.atan2(dy, dx);
    const shift =
      angle > bisector
        ? (bisector - lowerAngle) * clamp((Math.PI - angle) / (Math.PI - lowerAngle), 0, 1)
        : (bisector - upperAngle) * clamp((Math.PI + angle) / (Math.PI + upperAngle), 0, 1);
    const rotate = shift * clamp(1 + dx / (width * 0.18), 0, 1);
    return {
      x: apex.x + dx * Math.cos(rotate) - dy * Math.sin(rotate),
      y: apex.y + dx * Math.sin(rotate) + dy * Math.cos(rotate),
    };
  };
  const folded: Project = (p) => {
    const sample = rows[clamp(Math.round((p.x / width) * 256), 0, 256)];
    const t = Number.isFinite(sample[0]) ? clamp((p.y - sample[0]) / (sample[1] - sample[0] || 1), 0, 1) : 0.5;
    const span = Math.sin(Math.PI * clamp((p.x - tailX) / (xEnd - tailX), 0, 1));
    const q = closeDart(p);
    const side = zAt(p.x) * Math.sin((t * Math.PI) / 2) + halfGirth * 0.5 * span * Math.sin(t * Math.PI);
    return vector(q.x - width * 0.5, bottomY - q.y, side * clamp((xEnd - p.x) / (xEnd - apex.x), 0, 1));
  };
  projections.set(body.pieceKey, folded);
  const ends = (piece: PatternPiece, rim: Rim, project: Project) =>
    [project(pointAt(piece, rim.start)), project(pointAt(piece, rim.end))] as const;
  const attachment = (id: string, child: PatternPiece, away: THREE.Vector3) => {
    const [host, rim] = rims(id),
      pos = ends(body, host, folded);
    const flat = hinged(child, rim, pos[1], pos[0], away);
    const local = frame(child, rim);
    const offsets = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32;
      const edgePoint = pointAt(child, rim.start + (rim.end - rim.start) * t);
      const corresponding = folded(pointAt(body, host.end + (host.start - host.end) * t));
      return { u: clamp(local(edgePoint).along, 0, 1), delta: corresponding.sub(flat(edgePoint)) };
    }).sort((a, b) => a.u - b.u);
    return (p: Point2D) => {
      const { along, normal } = local(p);
      const next = offsets.findIndex((v) => v.u >= along);
      const i = next < 0 ? 32 : Math.max(1, next);
      const left = offsets[i - 1],
        right = offsets[i];
      const mix = clamp((along - left.u) / (right.u - left.u || 1), 0, 1);
      return flat(p).addScaledVector(
        left.delta.clone().lerp(right.delta, mix),
        clamp(1 - Math.abs(normal) / (child.widthMm * 0.55), 0, 1),
      );
    };
  };
  projections.set(tail.pieceKey, attachment('Tail root 1', tail, vector(-1, 0, 0)));
  const fin = attachment('Upper fin root 1', top, vector(-0.3, -0.45, 1));
  projections.set(top.pieceKey, fin);
  // The lower fin has the same sewn free perimeter. Its own base joins the
  // lower body. Align the root endpoints, then project its measured outline.
  const finRoot = rims('Upper fin root 1')[1];
  const lowStart = rims('Lower fin at belly 1')[0].start,
    lowEnd = rims('Lower fin at jaw 1')[0].end;
  const finEnds = ends(top, finRoot, fin);
  const lower = hinged(
    bottom,
    { kind: 'rim', piece: bottom.pieceKey, copy: 0, start: lowStart, end: lowEnd },
    finEnds[1],
    finEnds[0],
    vector(-0.3, -0.45, 1),
  );
  projections.set(bottom.pieceKey, (p) => lower(p).add(vector(0, -width * 0.002, 0)));
  const above = attachment('Jaw to body 1', jaw, vector(-0.1, -1, -0.35));
  projections.set(jaw.pieceKey, above);
  const bellyFront = pointAt(belly, rims('Front belly dart')[0].start);
  const centerY = pointAt(belly, rims('Front belly dart')[0].end).y;
  const lipRoot = rims('Upper lip 1'),
    jawLip = ends(jaw, lipRoot[0], above);
  const upperMid = jawLip[1].clone();
  upperMid.z = 0;
  const mouthCorners = pointAt(mouth, lipRoot[1].start),
    mouthMid = pointAt(mouth, lipRoot[1].end);
  const lowerMid = pointAt(mouth, rims('Lower lip 1')[1].end);
  const mouthWidth = Math.abs(mouthCorners.x - mouthMid.x);
  const lowerJaw = upperMid.clone().add(vector(-width * 0.026, -Math.abs(lowerMid.y - mouthMid.y) * 0.7, 0));
  const row = (p: Point2D, pos: THREE.Vector3) => ({ x: p.x, distance: Math.abs(p.y - centerY), pos });
  const edgeRows = [row(bellyFront, lowerJaw)];
  const addEdge = (seam: string, bellySide: 0 | 1, host: PatternPiece, project: Project) => {
    const pair = rims(seam),
      source = pair[bellySide],
      target = pair[1 - bellySide];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24,
        p = pointAt(belly, source.start + t * (source.end - source.start));
      const mate = project(pointAt(host, target.end + t * (target.start - target.end)));
      edgeRows.push(row(p, mate));
    }
  };
  addEdge('Cheek to belly 1', 1, jaw, above);
  addEdge('Lower fin at belly 1', 1, bottom, lower);
  addEdge('Belly side 1', 1, body, folded);
  edgeRows.sort((a, b) => a.x - b.x);
  const underside: Project = (p) => {
    const index = edgeRows.findIndex((r) => r.x >= p.x);
    const upper = index < 0 ? edgeRows.length - 1 : Math.max(1, index);
    const a = edgeRows[upper - 1],
      b = edgeRows[upper];
    const f = clamp((p.x - a.x) / (b.x - a.x || 1), 0, 1);
    const edge = a.pos.clone().lerp(b.pos, f);
    const ratio = clamp((p.y - centerY) / (a.distance + (b.distance - a.distance) * f || 1), -1, 1);
    const bulge = Math.sin(Math.PI * clamp((p.x - bellyFront.x) / (edgeRows.at(-1)!.x - bellyFront.x), 0, 1));
    return edge.set(edge.x, edge.y - halfGirth * 0.24 * bulge * (1 - ratio * ratio), Math.abs(edge.z) * ratio);
  };
  projections.set(belly.pieceKey, underside);
  const inside: Project = (p) => {
    const side = clamp((p.x - mouthMid.x) / mouthWidth, -1, 1);
    const arch = 1 - Math.sqrt(Math.max(0, 1 - side * side));
    const upper = upperMid.clone().lerp(jawLip[0], arch);
    upper.z = side * jawLip[0].z;
    const denominator = lowerMid.y - mouthMid.y;
    const drop = clamp((p.y - mouthMid.y - arch * (mouthCorners.y - mouthMid.y)) / (denominator || 1), 0, 1);
    return upper.addScaledVector(lowerJaw.clone().sub(upperMid).setZ(0), drop * (1 - side * side));
  };
  projections.set(mouth.pieceKey, inside);
  for (const teeth of [upperTeeth, lowerTeeth]) {
    const [toothRef, lip] = rims(teeth.name + ' attachment');
    const from = pointAt(teeth, toothRef.start),
      to = pointAt(teeth, toothRef.end);
    const tipCentre = pointAt(teeth, toothRef.start + (toothRef.end - toothRef.start) / 2);
    const isUpper = teeth === upperTeeth;
    projections.set(teeth.pieceKey, (p) => {
      const t = clamp((p.x - from.x) / (to.x - from.x), 0, 1);
      const bodyPt = inside(pointAt(mouth, lip.end + (lip.start - lip.end) * t));
      const crown = Math.sin(Math.PI * t);
      const base = from.y * (1 - t) + to.y * t + (tipCentre.y - (from.y + to.y) / 2) * crown;
      return bodyPt.add(vector(width * 0.002, (isUpper ? -1 : 1) * Math.abs(p.y - base) * 0.76, 0));
    });
  }
  const tailMid = ends(body, root, folded);
  const axis = folded(pointAt(body, dart[0].start)).sub(tailMid[0].lerp(tailMid[1], 0.5));
  const level = -Math.atan2(axis.y, axis.x);
  return { projections, level };
}

const poseCache = new WeakMap<UniversalPatternBundle, ReturnType<typeof sharkPose>>();
function projectionsFor(pattern: UniversalPatternBundle) {
  if (pattern.draftSpec?.constructionId !== 'hi') return;
  if (!poseCache.has(pattern)) {
    // Old or edited project files may lack the expected seam assignments.
    try {
      poseCache.set(pattern, sharkPose(pattern));
    } catch {
      poseCache.set(pattern, undefined);
    }
  }
  return poseCache.get(pattern);
}

function mesh(piece: PatternPiece, project: Project, unit: number, landmarks: number[]) {
  const outline = piece.verticesMm;
  const step = Math.max(1, Math.floor(outline.length / 160));
  const indices = new Set(landmarks.map((i) => i % outline.length));
  for (let i = 0; i < outline.length; i += step) indices.add(i);
  const ring = [...indices]
    .sort((a, b) => a - b)
    .map((i) => pointAt(piece, i))
    .map((p) => new THREE.Vector2(p.x, p.y));
  const triangles = THREE.ShapeUtils.triangulateShape(ring, []);
  const positions: number[] = [],
    uv: number[] = [],
    faces: number[] = [],
    ids = new Map<string, number>();
  function vertex(p: THREE.Vector2) {
    const key = Math.round(p.x * 10000) + ',' + Math.round(p.y * 10000);
    if (ids.has(key)) return ids.get(key)!;
    const id = positions.length / 3;
    ids.set(key, id);
    positions.push(...project(p).multiplyScalar(unit).toArray());
    uv.push(p.x / 100, p.y / 100);
    return id;
  }
  const N = 6;
  for (const [a, b, c] of triangles) {
    const rows: number[][] = [];
    for (let i = 0; i <= N; i++) {
      const row: number[] = [];
      rows.push(row);
      for (let j = 0; j <= N - i; j++) {
        const p = ring[a]
          .clone()
          .multiplyScalar((N - i - j) / N)
          .addScaledVector(ring[b], i / N)
          .addScaledVector(ring[c], j / N);
        row.push(vertex(p));
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N - i; j++) {
        faces.push(rows[i][j], rows[i + 1][j], rows[i][j + 1]);
        if (j < N - i - 1) faces.push(rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
      }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const perimeter = [...ring, ring[0]].map((p) => project(p).multiplyScalar(unit));
  return { geometry, seamLineGeometry: new THREE.BufferGeometry().setFromPoints(perimeter) };
}

export function catalogAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const pose = projectionsFor(pattern),
    project = pose?.projections.get(piece.pieceKey);
  if (!pose || !project) return;
  const instances: FabricPose[] = Array.from({ length: piece.cutQty }, (_, copy) => ({
    position: vector(0, 0.45, 0),
    rotation: new THREE.Euler(0, 0, pose.level),
    mirrorZ: copy % 2 === 1,
    explode: vector(0, 0.08, copy % 2 === 1 ? -0.23 : 0.23),
  }));
  const landmarks = (pattern.constructionGraph?.sizes[0]?.joins ?? [])
    .flatMap((join) => [join.a, join.b])
    .flatMap((ref) => (ref.kind === 'rim' && ref.piece === piece.pieceKey ? [ref.start, ref.end] : []));
  return { ...mesh(piece, project, unit, landmarks), instances, scale: vector(1, 1, 1) };
}

/** Reproject the actual eye and gill embroidery from the Hi cutting sheet. */
export function catalogStitches(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  if (piece.name !== 'Body' || !piece.catalogDrawing) return;
  const project = projectionsFor(pattern)?.projections.get(piece.pieceKey);
  if (!project) return;
  const xml = new DOMParser().parseFromString(piece.catalogDrawing.svg, 'image/svg+xml');
  const prefix = piece.pieceKey + '-fs-';
  const offset = piece.verticesMm[0];
  const paths = [1, 2, 4, 5, 6, 7, 8]
    .map((id) => xml.getElementById(prefix + id)?.getAttribute('d'))
    .filter((d) => d != null);
  return paths.map((d) => {
    const path = new svgPathProperties(d),
      n = 36,
      length = path.getTotalLength();
    const line = Array.from({ length: n + 1 }, (_, i) => {
      const p = path.getPointAtLength((length * i) / n);
      return project({ x: p.x + offset.x, y: p.y + offset.y })
        .multiplyScalar(unit)
        .add(vector(0, 0, unit * 1.2));
    });
    return new THREE.BufferGeometry().setFromPoints(line);
  });
}
