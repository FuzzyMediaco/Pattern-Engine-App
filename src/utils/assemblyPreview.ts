import * as THREE from 'three';
import { blazerAssembly } from './blazerAssembly';
import {catalogAssembly} from './catalogAssembly';
import { garmentAssembly } from './garmentAssembly';
import { componentAssembly } from './componentAssembly';
import { flatSewnForm } from './flatSewnForms';
import { sewnDetails, sewnForm, fabricInstanceScale, type FabricPose } from './sewnForms';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';

export function scaleForPattern(pieces: PatternPiece[]): number {
  return 0.78 / Math.max(180, ...pieces.map((p) => Math.max(p.widthMm || 120, p.heightMm || 120)));
}

function getAssemblyInstances(piece: PatternPiece): FabricPose[] {
  const spec3D = piece.assembly3D;
  if (piece.geometry) return Array.from({ length: piece.cutQty }, (_, copy) => {
    const dx = ((copy % 4) - (Math.min(piece.cutQty, 4) - 1) / 2) * 0.46;
    const dy = Math.floor(copy / 4) * 0.42;
    return { position: new THREE.Vector3(dx, dy + 0.72, 0),
      rotation: new THREE.Euler(0, piece.mirror && copy % 2 ? Math.PI : 0, 0),
      explode: new THREE.Vector3(dx * 0.5, dy * 0.35, 0.1 * (copy + 1)) };
  });
  const instances: FabricPose[] = [];
  const radCount = THREE.MathUtils.clamp(Math.round(spec3D?.radialInstances || 1), 1, 32);
  const radRadius = spec3D?.radialRadius || 0;
  const radTilt = THREE.MathUtils.degToRad(spec3D?.radialTiltDeg || 0);
  const mirrorDup = Boolean(spec3D?.mirrorDuplicate && radCount === 1);
  const basePos = new THREE.Vector3(
    spec3D?.position?.x ?? 0,
    spec3D?.position?.y ?? 0.72,
    spec3D?.position?.z ?? 0,
  );
  const baseRot = new THREE.Euler(
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.x ?? 0),
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.y ?? 0),
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.z ?? 0),
  );
  const baseExplode = new THREE.Vector3(
    spec3D?.explodeOffset?.x ?? 0,
    spec3D?.explodeOffset?.y ?? 0.15,
    spec3D?.explodeOffset?.z ?? 0.35,
  );

  if (radCount > 1) {
    for (let r = 0; r < radCount; r++) {
      const angle = (r / radCount) * Math.PI * 2;
      const pos = new THREE.Vector3(
        basePos.x + Math.sin(angle) * radRadius,
        basePos.y,
        basePos.z + Math.cos(angle) * radRadius,
      );
      const rot = new THREE.Euler(radTilt || baseRot.x, angle, baseRot.z);
      const exp = new THREE.Vector3(
        Math.sin(angle) * 0.42 + baseExplode.x * 0.3,
        baseExplode.y,
        Math.cos(angle) * 0.42 + baseExplode.z * 0.3,
      );
      instances.push({ position: pos, rotation: rot, explode: exp });
    }
  } else {
    instances.push({ position: basePos, rotation: baseRot, explode: baseExplode });
    if (mirrorDup) {
      const mPos = new THREE.Vector3(-basePos.x || -0.22, basePos.y, basePos.z);
      const mRot = new THREE.Euler(baseRot.x, -baseRot.y, -baseRot.z);
      const mExp = new THREE.Vector3(-baseExplode.x || -0.45, baseExplode.y, baseExplode.z);
      instances.push({ position: mPos, rotation: mRot, explode: mExp });
    }
  }
  return instances;
}

/**
 * Converts a 2D pattern piece outline (verticesMm) into a sculpted 3D mesh geometry
 * with cloth thickness, stuffed puffing (for plush/cushions/limbs), and cylindrical/spherical curvature.
 */
function buildSculptedPieceGeometry(
  piece: PatternPiece,
  globalScaleFactor: number,
): {
  geometry: THREE.BufferGeometry;
  seamLineGeometry: THREE.BufferGeometry;
} {
  const spec3D = piece.assembly3D;
  const pts = piece.verticesMm;
  if (!pts || pts.length < 3 || pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error('This piece has no valid outline for an assembly preview.');

  const cx = piece.widthMm / 2;
  const cy = piece.heightMm / 2;
  const halfW = Math.max(10, piece.widthMm / 2) * globalScaleFactor;
  const halfH = Math.max(10, piece.heightMm / 2) * globalScaleFactor;

  const shape = new THREE.Shape();
  const seamPts: THREE.Vector3[] = [];

  // Dense imported paths retain their original vertices in the printable draft.
  // The display mesh needs fewer outline samples than a full-scale cutting sheet.
  const sampleCount = Math.min(512, pts.length);
  for (let i = 0; i < sampleCount; i++) {
    const pt = pts[Math.floor((i * pts.length) / sampleCount)];
    // Flip Y so top of pattern is +Y in 3D
    const sx = (pt.x - cx) * globalScaleFactor;
    const sy = -(pt.y - cy) * globalScaleFactor;
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
    seamPts.push(new THREE.Vector3(sx, sy, 0));
  }
  shape.closePath();
  if (seamPts.length > 0) seamPts.push(seamPts[0].clone());

  const thicknessMm = spec3D?.thicknessMm ?? 4;
  const depthWorld = Math.max(0.008, Math.min(0.24, thicknessMm * 0.0022));
  const isStuffed =
    thicknessMm >= 14 ||
    spec3D?.formType === 'stuffed-cushion' ||
    spec3D?.formType === 'tapered-limb' ||
    spec3D?.formType === 'dome-gore';

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depthWorld,
    bevelEnabled: isStuffed,
    bevelThickness: isStuffed ? depthWorld * 0.55 : 0.002,
    bevelSize: isStuffed ? Math.min(halfW, halfH) * 0.14 : 0.002,
    bevelSegments: isStuffed ? 3 : 1,
    curveSegments: 14,
  });

  // Center depth around z = 0
  geometry.translate(0, 0, -depthWorld / 2);

  const bendRad = THREE.MathUtils.degToRad(spec3D?.bendAngleDeg ?? 35);
  const posAttr = geometry.attributes.position;
  const formType = spec3D?.formType ?? 'curved-panel';

  const deformPoint = (x: number, y: number, z: number): [number, number, number] => {
    const nx = halfW > 0.001 ? Math.max(-1, Math.min(1, x / halfW)) : 0;
    const ny = halfH > 0.001 ? Math.max(-1, Math.min(1, y / halfH)) : 0;

    // Stuffed organic puffing from center toward edges
    let outZ = z;
    if (isStuffed) {
      const radial = Math.min(1, Math.hypot(nx, ny));
      const domePuff = Math.cos(radial * Math.PI * 0.5) * depthWorld * 0.85;
      outZ += Math.sign(z || 1) * domePuff;
    }

    // Apply form-specific curvature
    if (formType === 'dome-gore') {
      // Curve both horizontally & vertically into a spherical segment
      const theta = nx * (bendRad * 0.5);
      const phi = ny * (Math.abs(bendRad) * 0.42);
      const rX = Math.abs(bendRad) > 0.1 ? halfW / Math.max(0.25, Math.abs(bendRad * 0.5)) : 1.0;
      const curX = Math.sin(theta) * (rX + outZ);
      const curZ = (Math.cos(theta) - 1) * rX + Math.cos(phi) * 0.04 + outZ;
      const curY = y + (Math.cos(ny * 1.1) - 0.5) * 0.02;
      return [curX, curY, curZ];
    }

    if (formType === 'pleated-skirt-panel') {
      const theta = nx * (bendRad * 0.5);
      const r = Math.abs(bendRad) > 0.08 ? halfW / Math.abs(bendRad * 0.5) : 1.0;
      const flare = (1 - ny) * 0.09;
      const pleatRipple = Math.sin(nx * Math.PI * 5) * 0.014 * (1 - ny * 0.5);
      const curX = Math.sin(theta) * (r + flare + outZ + pleatRipple);
      const curZ = (Math.cos(theta) - 1) * r + outZ + flare * 0.6 + pleatRipple;
      return [curX, y, curZ];
    }

    if (formType === 'tapered-limb') {
      // Slightly curl limb gracefully along its Y length while curving cross-section around X
      const lengthCurl = (1 - ny) * 0.35;
      const crossR = halfW / Math.max(0.4, Math.abs(bendRad * 0.5));
      const theta = nx * (bendRad * 0.48);
      const curX = Math.sin(theta) * (crossR + outZ);
      const curZ = (Math.cos(theta) - 1) * crossR + outZ + Math.sin(lengthCurl) * 0.16;
      return [curX, y, curZ];
    }

    if (Math.abs(bendRad) > 0.05) {
      // Standard cylindrical wrap (tubes, curved front/back panels, straps, gussets)
      const halfArc = bendRad * 0.5;
      const r = halfW / Math.max(0.2, Math.abs(halfArc));
      const theta = nx * halfArc;
      const curX = Math.sin(theta) * (r + outZ);
      const curZ = Math.sign(bendRad) * (Math.cos(theta) - 1) * r + outZ;
      return [curX, y, curZ];
    }

    return [x, y, outZ];
  };

  for (let i = 0; i < posAttr.count; i++) {
    const [dx, dy, dz] = deformPoint(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    posAttr.setXYZ(i, dx, dy, dz);
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  // Build matching deformed seam overlay loop lifted 2mm above outer face
  const deformedSeam = seamPts.map((p) => {
    const [dx, dy, dz] = deformPoint(p.x, p.y, depthWorld * 0.55 + 0.003);
    return new THREE.Vector3(dx, dy, dz);
  });
  const seamLineGeometry = new THREE.BufferGeometry().setFromPoints(deformedSeam);

  return { geometry, seamLineGeometry };
}

export function buildAssemblyPiece(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number): {
  geometry: THREE.BufferGeometry;
  seamLineGeometry: THREE.BufferGeometry;
  instances: FabricPose[];
  scale: THREE.Vector3;
} {
  const sewn = blazerAssembly(pattern, piece, unit) ?? garmentAssembly(pattern, piece, unit) ?? catalogAssembly(pattern,piece,unit) ?? componentAssembly(pattern, piece, unit) ?? sewnForm(pattern, piece, unit) ?? flatSewnForm(pattern, piece, unit);
  if (sewn) return sewn;
  const { x, y, z } = piece.assembly3D?.scale ?? { x: 1, y: 1, z: 1 };
  return {
    ...buildSculptedPieceGeometry(piece, unit),
    instances: getAssemblyInstances(piece),
    scale: new THREE.Vector3(x, y, z),
  };
}

export function pieceColor(piece: PatternPiece, pattern: UniversalPatternBundle): string {
  if (pattern.draftSpec?.constructionId === 'hi') {
    const swatches: Record<string,string> = {'Belly contrast':'#e2dbcf','Mouth contrast':'#c68182','Tooth felt':'#eee5cc'};
    if (piece.materialGroup && swatches[piece.materialGroup]) return swatches[piece.materialGroup];
  }
  let primaryColor=pattern.primaryColor;
  if(pattern.draftSpec?.intent?.kind==='plush-shell' || pattern.draftSpec?.cloudDesign?.proposal.shape.kind==='surface'){
    if(piece.fabricZone==='Contrast')return '#e8cba8';
    const referencePalette:Record<string,string>={tan:'#bf8c60',beige:'#c9a17d',cream:'#d9bb95',orange:'#c97d50',gold:'#bf9752'};
    primaryColor=referencePalette[primaryColor.toLowerCase()] ?? primaryColor;
  }
  for (const candidate of [piece.assembly3D?.colorHex, primaryColor]) {
    const color = candidate?.trim().toLowerCase();
    if (color && (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(color) || Object.hasOwn(THREE.Color.NAMES, color))) {
      return color;
    }
  }
  return '#A86E88';
}

// Linearly interpolate depth, so crossing panels remain correctly occluded even on a
// device without WebGL. The three screen points have already been projected into pixels.
function shadeTriangle(
  image: ImageData,
  depths: Float32Array,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  color: THREE.Color,
  colorB = color,
  colorC = color,
) {
  const dx1 = b.x - a.x,
    dy1 = b.y - a.y;
  const dx2 = c.x - a.x,
    dy2 = c.y - a.y;
  const determinant = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(determinant) < 0.001) return;
  const xMin = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const xMax = Math.min(image.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const yMin = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const yMax = Math.min(image.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  const red = color.r * 255,
    green = color.g * 255,
    blue = color.b * 255;
  const drB=(colorB.r-color.r)*255, drC=(colorC.r-color.r)*255;
  const dgB=(colorB.g-color.g)*255, dgC=(colorC.g-color.g)*255;
  const dbB=(colorB.b-color.b)*255, dbC=(colorC.b-color.b)*255;
  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const dx = x + 0.5 - a.x,
        dy = y + 0.5 - a.y;
      const u = (dx * dy2 - dy * dx2) / determinant;
      const v = (dx1 * dy - dy1 * dx) / determinant;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const depth = a.z + u * (b.z - a.z) + v * (c.z - a.z);
      const index = y * image.width + x;
      if (depth < depths[index]) continue;
      depths[index] = depth;
      const pixel = index * 4;
      image.data[pixel] = red+u*drB+v*drC;
      image.data[pixel + 1] = green+u*dgB+v*dgC;
      image.data[pixel + 2] = blue+u*dbB+v*dbC;
    }
  }
}

function drawVisibleStitch(
  ctx: CanvasRenderingContext2D,
  geometry: THREE.BufferGeometry,
  transform: THREE.Matrix4,
  depths: Float32Array,
  fit: number,
  offsetX: number,
  offsetY: number,
  detail: boolean,
) {
  const points = geometry.getAttribute('position');
  const previous = new THREE.Vector3(),
    next = new THREE.Vector3();
  const { width, height } = ctx.canvas;
  ctx.beginPath();
  let penDown = false;
  for (let i = 0; i < points.count; i++) {
    next.fromBufferAttribute(points, i).applyMatrix4(transform);
    next.set(offsetX + next.x * fit, offsetY - next.y * fit, next.z);
    const samples = i ? Math.max(1, Math.ceil(Math.hypot(next.x - previous.x, next.y - previous.y))) : 1;
    for (let step = 1; step <= samples; step++) {
      const t = i ? step / samples : 1;
      const x = previous.x + (next.x - previous.x) * t,
        y = previous.y + (next.y - previous.y) * t;
      const z = previous.z + (next.z - previous.z) * t;
      const visible =
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        z >= depths[Math.floor(y) * width + Math.floor(x)] - 1.5 / fit;
      if (visible) {
        if (penDown) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      penDown = visible;
    }
    previous.copy(next);
  }
  ctx.lineWidth = detail ? 2.4 : 0.9;
  ctx.lineCap = 'round';
  ctx.strokeStyle = detail ? '#34262b' : 'rgba(65, 39, 49, 0.22)';
  ctx.stroke();
}

/** Render the same fabric meshes and assembly transforms as the 3D studio on a plain 2D canvas. */
export function renderAssemblyPreview(pattern: UniversalPatternBundle, viewIndex = 0): string | undefined {
  if (typeof document === 'undefined' || !pattern.pieces.length) return;
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const design = pattern.draftSpec?.componentDesign;
  const smoothSurface = Boolean(pattern.draftSpec?.constructionId === 'hi' || design?.fill || design?.panels.some(panel => panel.form.kind === 'developed-strip'));
  const pieceScale = scaleForPattern(pattern.pieces);
  const view = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(pattern.draftSpec?.intent?.kind === 'plush-shell' || pattern.draftSpec?.cloudDesign?.proposal.shape.kind === 'surface' ? .52 : .24, -0.37 - (viewIndex * Math.PI) / 2, 0, 'XYZ'),
  );
  const light = new THREE.Vector3(-0.35, 0.55, 0.76).normalize();
  const extent = new THREE.Box3();
  const meshes: {
    points: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    normals?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    transform: THREE.Matrix4;
    color: THREE.Color;
  }[] = [];
  const stitches: { geometry: THREE.BufferGeometry; transform: THREE.Matrix4; detail: boolean }[] = [];
  const point = new THREE.Vector3();
  for (const piece of pattern.pieces) {
    const { geometry, seamLineGeometry, instances, scale } = buildAssemblyPiece(pattern, piece, pieceScale);
    const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
    const points = triangles.getAttribute('position');
    const color = new THREE.Color(pieceColor(piece, pattern));
    const details = sewnDetails(pattern, piece, pieceScale);
    for (const [index, instance] of instances.entries()) {
      const rotation = new THREE.Quaternion().setFromEuler(instance.rotation);
      const transform = new THREE.Matrix4().compose(instance.position, rotation, fabricInstanceScale(scale,instance)).premultiply(view);
      for (let i = 0; i < points.count; i++) {
        extent.expandByPoint(point.fromBufferAttribute(points, i).applyMatrix4(transform));
      }
      meshes.push({ points, transform, color, normals: smoothSurface ? triangles.getAttribute('normal') : undefined });
      stitches.push({ geometry: seamLineGeometry, transform, detail: false });
      if (index === 0 || instance.mirrorZ) {
        for (const line of details) stitches.push({ geometry: line, transform, detail: true });
      }
    }
    if (triangles !== geometry) triangles.dispose();
    geometry.dispose();
    seamLineGeometry.dispose();
  }
  if (extent.isEmpty()) return;

  const { width, height } = canvas;
  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, '#FCFAF7');
  backdrop.addColorStop(1, '#EDE3E8');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const size = extent.getSize(new THREE.Vector3());
  const center = extent.getCenter(new THREE.Vector3());
  const fit = Math.min((width * 0.77) / Math.max(size.x, 0.001), (height * 0.77) / Math.max(size.y, 0.001));
  const floor = height * 0.49 + (size.y * fit) / 2;
  ctx.save();
  ctx.translate(width / 2, floor + 3);
  ctx.scale(Math.max(32, size.x * fit * 0.53), 12);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  shadow.addColorStop(0, 'rgba(73, 47, 61, 0.24)');
  shadow.addColorStop(1, 'rgba(73, 47, 61, 0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();

  const pixels = ctx.getImageData(0, 0, width, height);
  const depths = new Float32Array(width * height).fill(-Infinity);
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    side = new THREE.Vector3();
  const tint = new THREE.Color(), tintB = new THREE.Color(), tintC = new THREE.Color();
  const vertexNormal = new THREE.Vector3();
  const screenX = width / 2 - center.x * fit,
    screenY = height * 0.49 + center.y * fit;
  const toScreen = (v: THREE.Vector3) => v.set(screenX + v.x * fit, screenY - v.y * fit, v.z);
  for (const { points, normals, transform, color } of meshes) {
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(transform);
    for (let i = 0; i + 2 < points.count; i += 3) {
      a.fromBufferAttribute(points, i).applyMatrix4(transform);
      b.fromBufferAttribute(points, i + 1).applyMatrix4(transform);
      c.fromBufferAttribute(points, i + 2).applyMatrix4(transform);
      normal.subVectors(b, a).cross(side.subVectors(c, a));
      if (Math.abs(normal.z) <= 1e-12) continue;
      normal.normalize();
      if (normal.z < 0) normal.negate();
      tint
        .copy(color)
        .multiplyScalar(0.59 + Math.max(0, normal.dot(light)) * 0.62)
        .convertLinearToSRGB();
      if (normals) {
        const vertexTint = (i:number, out:THREE.Color) => {
          vertexNormal.fromBufferAttribute(normals,i).applyNormalMatrix(normalMatrix);
          if (vertexNormal.dot(normal)<0) vertexNormal.negate();
          out.copy(color).multiplyScalar(.51+Math.max(0,vertexNormal.dot(light))*.68).convertLinearToSRGB();
        };
        vertexTint(i,tint); vertexTint(i+1,tintB); vertexTint(i+2,tintC);
        shadeTriangle(pixels,depths,toScreen(a),toScreen(b),toScreen(c),tint,tintB,tintC);
      } else {
        shadeTriangle(pixels,depths,toScreen(a),toScreen(b),toScreen(c),tint);
      }
    }
  }
  ctx.putImageData(pixels, 0, 0);
  for (const stitch of stitches)
    drawVisibleStitch(ctx, stitch.geometry, stitch.transform, depths, fit, screenX, screenY, stitch.detail);
  return canvas.toDataURL('image/png');
}
