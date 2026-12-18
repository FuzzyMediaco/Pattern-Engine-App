import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { carryLayout } from './carryLayout';
import { panel, pose, vec } from '../utils/sewnForms';

// Sewn-state study. Coordinates come from the same panel marks as the
// transfers. Shell loft and layer spacing are illustrative, not a cloth solve.
export function carryAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const spec = pattern.draftSpec;
  if (!spec?.stitch?.bays && !spec?.stitch?.route) return;
  const { route: r, bays: b } = carryLayout(spec);
  const { width: w, height: h, depth: d = 0 } = spec.scaleMm;
  const flat = w + d,
    mid = flat / 2;
  const { widthMm: pw, heightMm: ph, pieceKey: k } = piece;
  const pos = (x: number, y: number, z: number) => vec(unit * (x - mid), unit * (h - y), unit * z);
  const lift = (dx = 0, dy = 0, dz = 0) => pose(0, 0, 0, 0, vec(dx, dy, dz));
  const plane = (x: number, y: number, z: number, dz: number, copies = 1) =>
    panel(
      (u, v) => pos(x + pw * u, y + ph * v, z),
      Array.from({ length: copies }, (_, i) => pose(0, 0, i * unit * 0.7, 0, vec(0, 0, dz * (1 + 0.35 * i)))),
      5,
      5,
    );
  const zipped = spec.closures?.includes('zipper') || spec.features?.includes('zipper');
  const shoulderY = (h + d / 2) * 0.2,
    waistY = (h + d / 2) * 0.68;
  const radius = Math.min(w * 0.08, d * 0.22);
  function surface(x: number, y: number, skin = 0) {
    const edge = Math.abs(x - mid) - w / 2;
    const side = Math.sign(x - mid);
    let lateral = Math.min(Math.abs(x - mid), w / 2);
    let reach = Math.min(d / 2, x, flat - x);
    if (Math.abs(edge) < radius) {
      const t = ((edge / radius + 1) * Math.PI) / 4;
      lateral = w / 2 - radius + radius * Math.sin(t);
      reach = d / 2 - radius + radius * Math.cos(t);
    }
    // Compress the upper edges to the closed zipper tapes and soften the
    // transition. Preserve full working depth around the lower inserts.
    const a = Math.min(1, Math.max(0, y / (h * 0.18)));
    const gather = zipped ? 0.02 + (0.98 * (1 - Math.cos(Math.PI * a))) / 2 : 1;
    const fold = Math.max(0, y - h);
    const drape =
      Math.min(3, d * 0.02) *
      Math.sin((Math.PI * y) / h) *
      (0.65 * Math.sin(x / 46 + y / 90) + 0.35 * Math.cos(x / 24 - y / 22));
    const z = Math.max(0, reach - fold - skin) * gather * (1 + drape / (d / 2));
    return { x: mid + side * lateral * (1 - (skin * 2) / w), y: Math.min(h - skin, y), z };
  }
  if (['bag-front', 'bag-back', 'lining-front', 'lining-back'].includes(k)) {
    const back = k.endsWith('back'),
      lining = k.startsWith('lining'),
      side = back ? -1 : 1;
    const skin = lining ? 1.7 : 0;
    return panel(
      (u, v) => {
        // Wrap the two side half-panels around the boxed base and tuck
        // the centre bottom run toward the common longitudinal seam.
        const y = (h + d / 2) * v,
          x = u * flat;
        const p = surface(x, y, skin);
        return pos(p.x, p.y, side * p.z);
      },
      [lift(0, lining ? 0.18 : 0, side * (lining ? 0.26 : 0.55))],
      80,
      64,
    );
  }
  // Estimate the loop rise from the actual sewn run. A fixed arch can
  // leave handles floating clear of both attachment marks.
  const fit = (path: (t: number, rise: number) => [number, number]) => {
    let low = 0,
      high = ph;
    for (let i = 0; i < 24; i++) {
      const rise = (low + high) / 2;
      let [x, y] = path(0, rise),
        length = 0;
      for (let n = 1; n <= 96; n++) {
        const [u, v] = path(n / 96, rise);
        length += Math.hypot(u - x, v - y);
        x = u;
        y = v;
      }
      if (length > ph) high = rise;
      else low = rise;
    }
    return low;
  };
  if (k === 'strap' && spec.constructionId === 'tote') {
    const end = flat * 0.22;
    const rise = fit((t, r) => [end * Math.cos(Math.PI * t), r * Math.sin(Math.PI * t)]);
    const front = lift(0, 0.2, 0.58),
      rear = pose(0, 0, 0, Math.PI, vec(0, 0.2, -0.58));
    return panel(
      (u, v) => {
        const a = v * Math.PI;
        const x = mid - end * Math.cos(a);
        const p = surface(x, shoulderY);
        const o = ((u - 0.5) * pw) / 2;
        return pos(p.x + o * Math.cos(a), shoulderY - (rise - o) * Math.sin(a), p.z + 1.2);
      },
      [front, rear],
      6,
      64,
    );
  }
  if (k === 'strap' && spec.constructionId === 'backpack') {
    const p = surface(flat * 0.28, shoulderY),
      q = surface(flat * 0.28, waistY);
    const path = (t: number, r: number): [number, number] => [
      Math.min(h - 3, shoulderY + t * (waistY - shoulderY) - r * Math.sin(2 * Math.PI * t)),
      p.z + t * (q.z - p.z) + 0.56 * r * (1 - Math.cos(2 * Math.PI * t)),
    ];
    const rise = fit(path);
    return panel(
      (u, v) => {
        const [y, z] = path(v, rise);
        return pos(p.x + ((u - 0.5) * pw) / 2, y, -z - 0.6);
      },
      [lift(-0.1, 0.12, -0.67), pose(2 * (mid - p.x) * unit, 0, 0, 0, vec(0.1, 0.12, -0.67))],
      6,
      72,
    );
  }
  if (k === 'backing')
    return panel(
      (u, v) => vec(pw * (u - 0.5) * unit, -ph * (v - 0.5) * unit),
      [0.28, 0.72].flatMap((x) =>
        [shoulderY, waistY].map((y) => {
          const p = surface(x * flat, y);
          return pose(
            (p.x - mid) * unit,
            (h - p.y) * unit,
            (Math.max(8, 0.16 * d) - p.z) * unit,
            0,
            vec(0, 0.12, -0.41),
          );
        }),
      ),
      4,
      4,
    );
  if (k === 'patch-pocket') {
    const y = (h + d / 2 - ph) * 0.56;
    return plane(mid - pw / 2, y, d / 2 + 1, 0.62, 2);
  }
  if (r) {
    const { x, y, patchW, patchH, bankW, bankH, bankD, bankY, channelW, channelTop } = r;
    const fx = x - patchW / 2,
      fy = y - patchH / 2,
      fz = d / 2;
    const anchorX = x - bankW / 2;
    if (k === 'lead-shield')
      return panel(
        (u, v) => {
          const p = surface(fx + pw * u, fy + ph * v);
          return pos(p.x, p.y, p.z + 2 + v * 4);
        },
        [lift(0, 0.1, 0.74), pose(0, 0, -unit, 0, vec(0, 0.1, 0.69))],
        8,
        6,
      );
    if (k === 'lead-facing')
      return panel(
        (u, v) => {
          const p = surface(fx + pw * u, fy + ph * v);
          return pos(p.x, p.y, p.z - 1);
        },
        [lift(0, 0.1, 0.45), pose(0, 0, -unit, 0, vec(0, 0.1, 0.32))],
        6,
        6,
      );
    if (k === 'lead-backing')
      return panel(
        (u, v) => {
          const p = surface(fx + pw * u, fy + ph * v);
          return pos(p.x, p.y, p.z - 0.55);
        },
        [lift(0, 0, 0.5)],
        6,
        6,
      );
    if (k === 'lead-channel')
      return panel(
        (u, v) => pos(x - channelW / 2 + pw * u, channelTop + ph * v, fz - 4.2 - 6 * Math.sin(Math.PI * u)),
        [lift(0.15, 0.18, 0.2)],
        12,
        12,
      );
    if (k === 'bank-face') return plane(anchorX, bankY, fz - bankD - 4, 0.12);
    if (k === 'bank-gusset')
      return panel(
        (u, v) => {
          const run = v * ph,
            depth = fz - 4 - u * pw;
          if (run < bankH) return pos(anchorX + bankW, bankY + run, depth);
          if (run < bankH + bankW) return pos(anchorX + bankW + bankH - run, bankY + bankH, depth);
          return pos(anchorX, bankY + ph - run, depth);
        },
        [lift(0.14, 0.02, 0.1)],
        4,
        64,
      );
    if (k === 'bank-keeper')
      return panel(
        (u, v) => {
          const t = v * ph;
          return pos(
            x - bankW * 0.24 + (u - 0.5) * pw,
            bankY - 21 + Math.min(13, t) + Math.max(0, t - 13 - bankD),
            fz - 5 - Math.min(bankD, Math.max(0, t - 13)),
          );
        },
        [lift(0, 0.1, 0.08)],
        4,
        40,
      );
  }
  if (b) {
    const { centerX: x, centerDepth, outer, bore, sleeveH, dividerX: dx, dividerD: dd, dividerH: dh } = b;
    const z = centerDepth - d / 2;
    if (/^bay-(shell|lining|core)(-end)?$/.test(k)) {
      const end = k.endsWith('-end');
      const depth = k.includes('core') ? b.foam / 2 : k.includes('lining') ? Math.max(0.5, b.foam) : 0;
      const ring = (u: number, v: number) => {
        const angle = 2 * Math.PI * u,
          radius =
            ((end ? pw / 2 : pw / (2 * Math.PI)) - (b.foam === 0 && k.includes('lining') ? 0.45 : 0)) *
            (end ? v : 1);
        return pos(
          x + radius * Math.sin(angle),
          h - depth - 2 - (end ? 0 : (1 - v) * ph),
          z + radius * Math.cos(angle),
        );
      };
      return panel(ring, [lift(-0.2, 0.18 + (end ? -0.1 : depth * 0.026), 0)], 48, end ? 2 : 14);
    }
    if (k === 'bay-rim')
      return panel(
        (u, v) => {
          const a = 2 * Math.PI * u,
            t = v * ph,
            around = Math.max(0, Math.min(b.foam, t - 12));
          const q = bore / 2 + around + (v > 0.5 ? 0.85 : -0.85);
          return pos(
            x + q * Math.sin(a),
            h - sleeveH - 2 + Math.max(0, 12 - t, t - 12 - b.foam),
            z + q * Math.cos(a),
          );
        },
        [lift(-0.2, 0.63, 0)],
        48,
        24,
      );
    if (k === 'bay-tab')
      return panel(
        (u, v) => pos(x + (u - 0.5) * pw, h - sleeveH + sleeveH * 0.18 - 7 + ph * v, z - outer / 2 - 2 * v),
        [lift(-0.2, 0.19, -0.12), pose(0, -unit * sleeveH * 0.42, 0, 0, vec(-0.2, 0.18, -0.1))],
        6,
        4,
      );
    if (b.wipes && k.startsWith('bay-wipe')) {
      const project = (x: number, y: number, depth: number) => {
        const p = surface(b.wipeX + x, b.wipeY + y, 3);
        return pos(p.x, p.y, -p.z + depth);
      };
      if (k === 'bay-wipe-gusset') {
        // The ends and both corner marks are explicit mesh rows. The two
        // long edges land on the rear lining and on the pocket perimeter.
        return panel(
          (u, v) => {
            const side = 3 * v,
              depth = u * pw;
            if (side <= 1) return project(b.wipeW, b.wipeH * side, depth);
            if (side <= 2) return project(b.wipeW * (2 - side), b.wipeH, depth);
            return project(0, b.wipeH * (3 - side), depth);
          },
          [lift(0, 0, -0.2)],
          6,
          36,
        );
      }
      // Both layers turn through the same centered slot. Place exact nodes
      // along the slot edges and omit its centre from the mesh, so inspecting
      // the opening never reveals a second solid rectangle behind it.
      const face = k === 'bay-wipes';
      const zone = (t: number, span: number, opening: number) => {
        const step = t * 3,
          margin = (span - opening) / 2;
        return step <= 1
          ? margin * step
          : step <= 2
            ? margin + (step - 1) * opening
            : span - margin * (3 - step);
      };
      const layer = panel(
        (u, v) =>
          project(
            (b.wipeW - pw) / 2 + zone(u, pw, b.wipeSlotW),
            (b.wipeH - ph) / 2 + zone(v, ph, b.wipeSlotH),
            b.wipeGussetD + (face ? 1 : 0),
          ),
        [lift(0, 0, face ? -0.16 : -0.24)],
        12,
        12,
      );
      const triangles = layer.geometry.getIndex()!;
      const used: number[] = [];
      for (let i = 0; i < triangles.count; i += 6) {
        const cell = i / 6,
          col = cell % 12,
          row = Math.floor(cell / 12);
        if (row < 4 || row >= 8 || col < 4 || col >= 8)
          for (let j = 0; j < 6; j++) used.push(triangles.getX(i + j));
      }
      layer.geometry.setIndex(used);
      layer.geometry.computeVertexNormals();
      return layer;
    }
    if (k === 'bay-divider')
      return panel(
        (u, v) => pos(dx, h - dh - 6 + v * ph, pw * (0.5 - u)),
        [lift(0.19, 0.17, 0), pose(unit, 0, 0, 0, vec(0.22, 0.17, 0))],
        10,
        8,
      );
    if (k === 'bay-wing' || k === 'bay-rail') {
      const dz = k === 'bay-wing' ? dd - 1 : d - 8;
      return panel(
        (u, v) => pos(dx + u * pw, h - dh - 6 + v * ph, dz / 2),
        [lift(0.14, 0, 0.17), pose(0, 0, -dz * unit, 0, vec(0.14, 0, -0.17))],
        6,
        4,
      );
    }
  }
}
