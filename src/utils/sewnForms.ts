import {carryAssembly} from '../stitch/carryAssembly';
import {contourThreads} from './contourAssembly';
import {catalogStitches} from './catalogAssembly';
import {blazerStitches} from './blazerAssembly';
import {enclosureStitches} from './composedAssembly';
import {garmentStitches} from './garmentAssembly';
import {tailoredCut,type GarmentPoseInput} from './garmentPose';
import {waistcoatStitches} from './waistcoatAssembly';
import { stuffedLoftPoint } from '../local/developable/stuffedLoft';
import { embroideryOnLoft } from '../local/developable/embroidery';
import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';

export interface FabricPose {
  mirrorZ?: boolean;
  mirrorX?: boolean;
  position: THREE.Vector3;
  rotation: THREE.Euler;
  explode: THREE.Vector3;
}

export function fabricInstanceScale(scale: THREE.Vector3, instance: FabricPose) {
  return new THREE.Vector3(instance.mirrorX ? -scale.x : scale.x,scale.y,instance.mirrorZ ? -scale.z : scale.z);
}

type Surface = (u: number, v: number) => THREE.Vector3;
export const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tau = Math.PI * 2;

export function panel(surface: Surface, instances: FabricPose[], columns = 24, rows = 16) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const perimeter: THREE.Vector3[] = [];
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= columns; x++) {
      const u = x / columns,
        v = y / rows;
      positions.push(...surface(u, v).toArray());
      uvs.push(u, 1 - v);
      if (x < columns && y < rows) {
        const a = y * (columns + 1) + x;
        indices.push(a, a + columns + 1, a + 1, a + 1, a + columns + 1, a + columns + 2);
      }
    }
  }
  for (let x = 0; x <= columns; x++) perimeter.push(surface(x / columns, 0));
  for (let y = 1; y <= rows; y++) perimeter.push(surface(1, y / rows));
  for (let x = columns - 1; x >= 0; x--) perimeter.push(surface(x / columns, 1));
  for (let y = rows - 1; y >= 0; y--) perimeter.push(surface(0, y / rows));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return {
    geometry,
    seamLineGeometry: new THREE.BufferGeometry().setFromPoints(perimeter),
    instances,
    scale: vec(1, 1, 1),
  };
}

export function pose(x = 0, y = 0, z = 0, yaw = 0, explode = vec(0, 0, 0.35)): FabricPose {
  return { position: vec(x, y, z), rotation: new THREE.Euler(0, yaw, 0), explode };
}

export function ring(count: number, y: number): FabricPose[] {
  return Array.from({ length: count }, (_, i) => {
    const yaw = (tau * i) / count;
    return pose(0, y, 0, yaw, vec(Math.sin(yaw) * 0.45, 0.12, Math.cos(yaw) * 0.45));
  });
}

// The sewn gore is one sector of the dome. The cut dome-tip and matched base
// interval determine those sectors, and each pair of tentacle panels makes one limb.
function octopus(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const underside = pattern.pieces.find((p) => p.pieceKey === 'base');
  const limb = pattern.pieces.find((p) => p.pieceKey === 'tentacle');
  if (!underside || !limb || !pattern.draftSpec) return;
  const radius = (underside.widthMm * unit) / 2;
  const height = pattern.draftSpec.scaleMm.height * 0.93 * unit;
  const rootRadius = (limb.widthMm * unit) / Math.PI;
  const floor = rootRadius * 1.45;
  if (piece.pieceKey === 'head-gore') {
    const count = piece.cutQty;
    return panel(
      (u, v) => {
        const angle = ((u - 0.5) * tau) / count,
          meridian = (v * Math.PI) / 2;
        const r = radius * Math.sin(meridian) * (1 + 0.017 * Math.sin(u * Math.PI));
        return vec(r * Math.sin(angle), height * Math.cos(meridian), r * Math.cos(angle));
      },
      ring(count, floor),
    );
  }
  if (piece.pieceKey === 'base') {
    return panel(
      (u, v) => vec(v * radius * Math.sin(tau * u), 0, v * radius * Math.cos(tau * u)),
      [pose(0, floor - 0.001, 0, 0, vec(0, -0.45, 0))],
      48,
      2,
    );
  }
  if (piece.pieceKey === 'tentacle') {
    const length = piece.heightMm * unit;
    return panel(
      (u, v) => {
        const t = u * tau;
        const r = rootRadius * (1 - 0.64 * v) * Math.sqrt(1 - v ** 8);
        return vec(
          r * Math.cos(t),
          rootRadius * (0.3 + 0.5 * Math.cos(v * Math.PI) + 0.4 * v ** 4) + r * Math.sin(t) * 0.72,
          radius * 0.93 + length * v,
        );
      },
      ring(Math.max(1, Math.round(piece.cutQty / 2)), rootRadius * 0.35),
    );
  }
  if (piece.pieceKey === 'applique') {
    return panel(
      (u, v) =>
        vec(
          (Math.cos(tau * u) * v * piece.widthMm * unit) / 2,
          height * 0.38 + (Math.sin(tau * u) * v * piece.heightMm * unit) / 2,
          radius * 0.94,
        ),
      [pose(0, floor, 0)],
    );
  }
}

function bag(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const insert = carryAssembly(pattern, piece, unit);
  if (insert) return insert;
  const spec = pattern.draftSpec!;
  const w = spec.scaleMm.width * unit,
    h = spec.scaleMm.height * unit;
  const d = Math.max(w * 0.06, (spec.scaleMm.depth || 0) * unit);
  const key = piece.pieceKey,
    backpack = spec.constructionId === 'backpack';
  const spread = (u: number) => Math.sign(u) * Math.abs(u) ** 0.55;
  function shell(u: number, v: number) {
    const a = (u - 0.5) * Math.PI;
    const taper = 0.94 + 0.06 * Math.sin(v * Math.PI) - (backpack ? 0.18 * v ** 3 : 0);
    return vec(
      w * 0.5 * taper * spread(Math.sin(a)),
      v * h,
      d * 0.5 * spread(Math.cos(a)) * (0.94 + 0.06 * Math.sin(v * Math.PI)),
    );
  }
  const current = pose();
  if (key === 'bag-front' || key === 'bag-back' || key === 'lining-front' || key === 'lining-back') {
    const lining = key.startsWith('lining');
    const back = key.endsWith('back');
    const sewn = panel(
      (u, v) => shell(u, 1 - v).multiplyScalar(lining ? 0.97 : 1),
      [
        pose(
          0,
          lining ? h * 0.012 : 0,
          0,
          back ? Math.PI : 0,
          vec(0, lining ? 0.35 : 0, back ? -0.45 : 0.45),
        ),
      ],
    );
    return sewn;
  }
  if (key === 'strap') {
    const stripWidth = piece.widthMm * unit * 0.5;
    const rise = Math.min(h * 0.65, Math.max(h * 0.12, piece.heightMm * unit * 0.31 - w * 0.18));
    if (backpack) {
      return panel(
        (u, v) =>
          vec((u - 0.5) * stripWidth, h * (0.14 + v * 0.78), -d * (0.48 + 0.65 * Math.sin(Math.PI * v))),
        [pose(-w * 0.22, 0, 0, 0, vec(-0.25, 0.3, -0.3)), pose(w * 0.22, 0, 0, 0, vec(0.25, 0.3, -0.3))],
      );
    }
    const wristLoop = spec.constructionId === 'pouch';
    return panel(
      (u, v) => {
        const a = v * Math.PI;
        const r = (wristLoop ? w * 0.085 : w * 0.26) + (u - 0.5) * stripWidth;
        return vec(
          (wristLoop ? w * 0.42 : 0) + Math.cos(a) * r,
          h + Math.sin(a) * (rise + (u - 0.5) * stripWidth),
          d * 0.47,
        );
      },
      wristLoop ? [current] : [current, pose(0, 0, 0, Math.PI, vec(0, 0.32, -0.32))],
    );
  }
  if (key === 'patch-pocket' || key === 'applique') {
    const pw = Math.min(w * 0.85, piece.widthMm * unit),
      ph = Math.min(h * 0.8, piece.heightMm * unit);
    return panel(
      (u, v) => {
        const q =
          key === 'applique'
            ? vec((Math.cos(u * tau) * v) / 2, (Math.sin(u * tau) * v) / 2, 0)
            : vec(u - 0.5, 0.5 - v, 0);
        const x = pw * q.x,
          y = h * 0.43 + ph * q.y;
        const a = Math.asin(Math.sign(x) * Math.min(1, Math.abs((2 * x) / (w * 0.94)) ** (1 / 0.55)));
        return vec(x, y, shell(a / Math.PI + 0.5, y / h).z + d * 0.02);
      },
      key==='patch-pocket' && piece.cutQty===2
        ? [current,pose(0,0,-Math.min(.8*unit,d*.01),0,vec(0,.16,.2))] : [current],
    );
  }
  if (key === 'casing') {
    return panel(
      (u, v) => {
        const p = shell(u, 0.98 - v * Math.min(0.15, (piece.heightMm * unit) / (2 * h)));
        p.z += d * 0.015;
        return p;
      },
      [current, pose(0, 0, 0, Math.PI)],
    );
  }
  if (key === 'backing') {
    return panel(
      (u, v) => vec((u - 0.5) * piece.widthMm * unit, -v * piece.heightMm * unit, -d * 0.45),
      [
        pose(-w * 0.22, h * 0.92),
        pose(w * 0.22, h * 0.92),
        pose(-w * 0.22, h * 0.24),
        pose(w * 0.22, h * 0.24),
      ],
    );
  }
}

export function sewnForm(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  switch (pattern.draftSpec?.constructionId) {
    case 'octopus':
      return octopus(pattern, piece, unit);
    case 'backpack':
    case 'pouch':
    case 'tote':
      return bag(pattern, piece, unit);
  }
}

// These embroidery marks belong to the octopus guide's face step. They travel
// with the front gore in exploded view and with the body when the camera turns.
export function sewnDetails(
  pattern: UniversalPatternBundle,
  piece: PatternPiece,
  unit: number,
  pose:GarmentPoseInput = 'relaxed',
): THREE.BufferGeometry[] {
  const item=tailoredCut(pattern,piece);
  if(item)return sewnDetails(item.bundle,item.cut,unit,pose);
  if(pattern.draftSpec?.constructionId==='waistcoat')return waistcoatStitches(pattern,piece,unit,pose);
  if(pattern.draftSpec?.componentDesign?.freeform)return contourThreads(pattern,piece,unit);
  const stitches = catalogStitches(pattern,piece,unit);
  if (stitches) return stitches;
  const enclosure=enclosureStitches(pattern,piece,unit);
  if (enclosure) return enclosure;
  const blazer = blazerStitches(pattern,piece,unit,pose);
  if (blazer) return blazer;
  const garment = garmentStitches(pattern,piece,unit,pose);
  if (garment) return garment;
  const spec = pattern.draftSpec;
  const design = spec?.componentDesign;
  const form = design?.panels.find(p=>p.id===piece.pieceKey)?.form;
  const markings = design?.embroidery?.filter(d=>d.panel===piece.pieceKey) ?? [];
  if (form?.kind === 'loft-sheet' && markings.length) {
    const target = design?.lofts?.find(l=>l.id===form.target);
    if (!target) return [];
    return markings.map(mark => {
      const {points,locate} = embroideryOnLoft(target,form.sector,mark.triangle,mark.size,mark.style,mark.anchor,mark.widthMm);
      // The guide calls for filled embroidery. Show stitches within the same
      // printed circular boundary; no independent decorative surface is added.
      const center = points.slice(0,-1).reduce((sum,p)=>({x:sum.x+p.x/24,y:sum.y+p.y/24}),{x:0,y:0});
      const spiral = mark.style === 'arc' ? points : Array.from({length:145},(_,i)=>{
        const edge = points[i%24];
        const fraction = i/144;
        return {x:center.x+(edge.x-center.x)*fraction,y:center.y+(edge.y-center.y)*fraction};
      });
      return new THREE.BufferGeometry().setFromPoints(spiral.map(p=>{
        const {ids,vertices,weights} = locate(p);
        if (design?.fill === 'loose-fiber') {
          const across = ids.reduce((sum,id,i)=>sum+weights[i]*(id%2),0);
          const level = ids.reduce((sum,id,i)=>sum+weights[i]*Math.floor(id/2),0);
          const point = new THREE.Vector3(...stuffedLoftPoint(target,form.sector,across,level));
          const along = new THREE.Vector3(...stuffedLoftPoint(target,form.sector,across+.001,level)).sub(point);
          const up = new THREE.Vector3(...stuffedLoftPoint(target,form.sector,across,level+.001)).sub(point);
          return point.addScaledVector(up.cross(along).normalize(),.6).multiplyScalar(unit);
        }
        const normal = new THREE.Vector3(...vertices[2]).sub(new THREE.Vector3(...vertices[0]))
          .cross(new THREE.Vector3(...vertices[1]).sub(new THREE.Vector3(...vertices[0]))).normalize();
        const point = new THREE.Vector3(...vertices[0]).multiplyScalar(weights[0])
          .addScaledVector(new THREE.Vector3(...vertices[1]),weights[1])
          .addScaledVector(new THREE.Vector3(...vertices[2]),weights[2]);
        return point.addScaledVector(normal,.4).multiplyScalar(unit);
      }));
    });
  }
  if (spec?.constructionId !== 'octopus' || piece.pieceKey !== 'head-gore') return [];
  const underside = pattern.pieces.find((p) => p.pieceKey === 'base');
  if (!underside) return [];
  const radius = (underside.widthMm * unit) / 2,
    height = spec.scaleMm.height * 0.93 * unit;
  const surface = (x: number, y: number) =>
    vec(x, y, Math.sqrt(Math.max(0, radius ** 2 * (1 - (y / height) ** 2) - x ** 2)) + radius * 0.02);
  const curves: THREE.Vector3[][] = [-1, 1].map((sign) =>
    Array.from({ length: 15 }, (_, i) => {
      const t = (Math.PI * i) / 14;
      return surface(
        sign * radius * 0.34 + Math.cos(t) * radius * 0.093,
        height * 0.35 + Math.sin(t) * radius * 0.085,
      );
    }),
  );
  curves.push(
    Array.from({ length: 18 }, (_, i) => {
      const u = i / 17;
      return surface(radius * (u - 0.5) * 0.22, height * 0.31 - radius * 0.055 * Math.sin(u * Math.PI));
    }),
  );
  return curves.map((points) => new THREE.BufferGeometry().setFromPoints(points));
}
