import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { panel, pose, vec } from './sewnForms';

const tau = 2 * Math.PI;
const bounded = (n: number) => Math.min(1, Math.max(0, n));

// Use the actual paper outline for the cross-section of an ear. This retains a
// pointed cat ear or a long rounded rabbit ear through the same sewing operation.
function sectionWidth(piece: PatternPiece, fraction: number) {
  const y = Math.max(0.001, Math.min(piece.heightMm - 0.001, piece.heightMm * fraction));
  const intersections: number[] = [];
  for (let i = 0; i < piece.verticesMm.length; i++) {
    const a = piece.verticesMm[i],
      b = piece.verticesMm[(i + 1) % piece.verticesMm.length];
    if ((a.y <= y && y < b.y) || (b.y <= y && y < a.y))
      intersections.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  return intersections.length > 1 ? Math.max(...intersections) - Math.min(...intersections) : 0;
}

function softCover(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number, plush: boolean) {
  const face = pattern.pieces.find((p) => p.pieceKey === 'front');
  if (!face) return;
  const width = face.widthMm * unit,
    height = face.heightMm * unit;
  const depth = Math.min(width, height) * (plush ? 0.32 : 0.21);
  const key = piece.pieceKey;
  const bodyPos = (u: number, v: number, side: number) => {
    const fx = 2 * u - 1,
      fy = 1 - 2 * v;
    if (plush) {
      const halfWidth = Math.sqrt(Math.max(0, 1 - fy * fy));
      return vec(
        (fx * halfWidth * width) / 2,
        (fy * height) / 2,
        side * depth * halfWidth * Math.sqrt(Math.max(0, 1 - fx * fx)),
      );
    }
    const fullness = Math.max(0, Math.sin(Math.PI * u) * Math.sin(Math.PI * v)) ** 0.63;
    return vec(
      ((fx * width) / 2) * (1 - 0.065 * Math.sin(Math.PI * v)),
      ((fy * height) / 2) * (1 - 0.065 * Math.sin(Math.PI * u)),
      side * depth * fullness,
    );
  };
  const placement = (sign: number) => pose(0, height / 2, 0, 0, vec(0, 0, sign * 0.4));
  if (
    [
      'front',
      'back',
      'back-upper',
      'back-lower',
      'underlining',
      'lining-front',
      'lining-back',
    ].includes(key)
  ) {
    const back = key.includes('back'),
      upper = key === 'back-upper' || key === 'lining-back',
      lower = key === 'back-lower';
    const partFraction = upper || lower ? piece.heightMm / face.heightMm : 1;
    const begin = lower ? 1 - partFraction : 0,
      sign = back ? -1 : 1;
    const lined = key.includes('lining');
    const poses = [placement(sign)];
    if (key === 'underlining') {
      const rear = placement(-1);
      rear.rotation.y = Math.PI;
      poses.push(rear);
    }
    if (key === 'lining-back') {
      const inverted = placement(-1);
      inverted.rotation.z = Math.PI;
      poses.push(inverted);
    }
    return panel((u, v) => {
      const p = bodyPos(back ? 1 - u : u, begin + v * partFraction, sign);
      p.z += sign * (lower ? depth * 0.015 : 0);
      if (lined) p.z *= 0.97;
      return p;
    }, poses);
  }
  if (key === 'ear') {
    const earWidth = piece.widthMm * unit,
      earHeight = piece.heightMm * unit;
    const x = width * 0.245,
      y = height * (0.5 + 0.5 * Math.sqrt(1 - ((2 * x) / width) ** 2));
    const left = pose(-x, y - 0.015 * height, 0, 0, vec(-0.25, 0.4, 0));
    const right = pose(x, y - 0.015 * height, 0, 0, vec(0.25, 0.4, 0));
    left.rotation.z = 0.21;
    right.rotation.z = -0.21;
    return panel(
      (u, v) => {
        const half = (sectionWidth(piece, 1 - v) * unit) / 2;
        return vec(
          Math.cos(u * tau) * half,
          v * earHeight,
          Math.sin(u * tau) * Math.min(half * 0.38, earWidth * 0.14),
        );
      },
      [left, right],
      28,
      20,
    );
  }
  if (key === 'patch-pocket' || key === 'applique') {
    return panel(
      (u, v) => {
        const oval = key === 'applique';
        const nx = oval ? (Math.cos(tau * u) * v) / 2 : u - 0.5,
          ny = oval ? (Math.sin(tau * u) * v) / 2 : 0.5 - v;
        const x = nx * piece.widthMm * unit,
          y = (oval ? height * 0.63 : height * 0.42) + ny * piece.heightMm * unit;
        const vBody = bounded(1 - y / height);
        const horiz = plush
          ? Math.max(0.03, Math.sqrt(1 - (1 - 2 * vBody) ** 2))
          : 1 - 0.065 * Math.sin(Math.PI * vBody);
        const p = bodyPos(bounded(0.5 + x / (width * horiz)), vBody, 1);
        p.z += depth * 0.015;
        return p;
      },
      [placement(1)],
    );
  }
}

function skirt(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const front = pattern.pieces.find((p) => p.pieceKey === 'skirt-front');
  const band = pattern.pieces.find((p) => p.pieceKey === 'waistband');
  if (!front || !band) return;
  const h = front.heightMm * unit,
    bandH = (band.heightMm * unit) / 2;
  const waist = ((pattern.draftSpec!.measurements?.waist || front.widthMm) * unit) / tau;
  const hem = (front.widthMm * unit) / Math.PI;
  const key = piece.pieceKey;
  function location(angle: number, fromTop: number, lining = false) {
    const taper = bounded(fromTop);
    const amplitude = (0.018 + 0.043 * Math.sin((taper * Math.PI) / 2)) * Math.sin(18 * angle);
    const radius = (waist + (hem - waist) * taper) * (1 + amplitude) * (lining ? 0.97 : 1);
    return vec(Math.sin(angle) * radius, h * (1 - taper), Math.cos(angle) * radius);
  }
  const frontPose = pose(),
    backPose = pose(0, 0, 0, Math.PI, vec(0, 0, -0.45));
  if (['skirt-front', 'skirt-back', 'lining-front', 'lining-back'].includes(key)) {
    const inLining = key.startsWith('lining'),
      relativeLength = piece.heightMm / front.heightMm;
    return panel(
      (u, v) => location((u - 0.5) * Math.PI, v * relativeLength, inLining),
      [key.includes('back') ? backPose : frontPose],
      56,
      18,
    );
  }
  if (key === 'waistband') {
    return panel(
      (u, v) => {
        const angle = (u - 0.5) * Math.PI,
          r = waist * (1 + 0.018 * Math.sin(18 * angle));
        return vec(r * Math.sin(angle), h + bandH * (1 - v), r * Math.cos(angle));
      },
      [frontPose, backPose],
      48,
      4,
    );
  }
  if (key === 'patch-pocket' || key === 'applique') {
    return panel(
      (u, v) => {
        const oval = key === 'applique';
        const x = (oval ? (Math.cos(tau * u) * v) / 2 : u - 0.5) * piece.widthMm * unit;
        const y = (oval ? (Math.sin(tau * u) * v) / 2 : 0.5 - v) * piece.heightMm * unit;
        const fraction = bounded((oval ? 0.32 : 0.5) - y / h);
        const radius = waist + (hem - waist) * fraction;
        const p = location(x / radius, fraction);
        p.z += waist * 0.02;
        return p;
      },
      [frontPose],
    );
  }
}

function roll(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const face = pattern.pieces.find((p) => p.pieceKey === 'face');
  if (!face) return;
  const w = face.widthMm * unit,
    h = face.heightMm * unit,
    r = w * 0.08;
  const crease = -w * 0.23;
  function sheet(x: number, y: number, offset: number) {
    if (x >= crease) return vec(x, y, offset);
    const angle = (crease - x) / r;
    return vec(
      crease - r * Math.sin(angle) + offset * Math.sin(angle),
      y,
      r * (1 - Math.cos(angle)) + offset * Math.cos(angle),
    );
  }
  const key = piece.pieceKey;
  if (['face', 'back', 'slot-pocket'].includes(key)) {
    const pocket = key === 'slot-pocket',
      exterior = key === 'back',
      panelH = piece.heightMm * unit;
    const slots = Number(pattern.draftSpec?.options?.slotCount || 6);
    return panel(
      (u, v) => {
        const x = (exterior ? 0.5 - u : u - 0.5) * w,
          y = (1 - v) * panelH;
        const lift = pocket
          ? w * 0.012 * (1 + 0.6 * Math.sin(Math.PI * u * slots) ** 2)
          : exterior
            ? -w * 0.004
            : 0;
        return sheet(x, y, lift);
      },
      [pose(0, 0, 0, 0, vec(0, 0, exterior ? -0.4 : 0.4))],
      Math.max(32, slots * 4),
      12,
    );
  }
  if (key === 'tie') {
    const centre = w * 0.41,
      span = (piece.heightMm * unit) / 2;
    return panel(
      (u, v) =>
        vec(
          centre + (u - 0.5) * span,
          h * 0.49 + ((v - 0.5) * piece.widthMm * unit) / 2 - 0.2 * span * Math.sin(Math.PI * u),
          -w * 0.012,
        ),
      [pose()],
    );
  }
  if (key === 'applique') {
    return panel(
      (u, v) =>
        sheet(
          w * 0.15 + (Math.cos(tau * u) * v * piece.widthMm * unit) / 2,
          h * 0.6 + (Math.sin(tau * u) * v * piece.heightMm * unit) / 2,
          -w * 0.009,
        ),
      [pose(0, 0, 0, 0, vec(0, 0, -0.35))],
    );
  }
}

export function flatSewnForm(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  switch (pattern.draftSpec?.constructionId) {
    case 'plush':
      return softCover(pattern, piece, unit, true);
    case 'cushion':
      return softCover(pattern, piece, unit, false);
    case 'skirt':
      return skirt(pattern, piece, unit);
    case 'roll':
      return roll(pattern, piece, unit);
  }
}
