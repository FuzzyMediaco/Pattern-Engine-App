import * as T from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { packPatternPieces, paperManifest } from '../utils/patternExporter';
import { paperPair, reusablePaperTemplates } from '../utils/printTemplates';
import type { PaperFormat, Point2D as Point, UniversalPatternBundle as Pattern } from '../types/pattern';
import type { ConstructionAction, Timeline } from '../stitch/timeline';
import { clamp01, smooth } from '../engineering/stitchMotion';
import {
  box,
  brass,
  canvasTexture,
  cloth,
  dark,
  group,
  line,
  mat,
  mesh,
  paper,
  point,
  rod,
  sphere,
  steel,
  thread,
  tube,
  v,
  type Stage,
} from './LessonRig';

export function paperPlan(pattern: Pattern, format: PaperFormat, reuseTemplates = true, multiSize = false) {
  const packed = packPatternPieces(reuseTemplates ? reusablePaperTemplates(pattern.pieces) : pattern.pieces);
  const manifest = paperManifest(pattern, format, { multiSize, reuseTemplates, showSeamAllowance: true });
  const { tileWidth: w, tileHeight: h, overlap } = manifest;
  const tiles = manifest.tiles.map(({ code, left: x, top: y, templates, neighbors }) => ({
    x,
    y,
    code,
    neighbors,
    col: Math.round(x / (w - overlap)),
    row: Math.round(y / (h - overlap)),
    slots: packed.slots.filter((s) => templates.includes(s.piece.pieceKey)),
  }));
  const cols = 1 + Math.max(0, ...tiles.map((t) => t.col)),
    rows = 1 + Math.max(0, ...tiles.map((t) => t.row));
  const sheetsFor = (piece: string) =>
    tiles
      .filter((t) =>
        t.slots.some(
          (s) => s.piece.pieceKey === piece || paperPair(s.piece)?.some((p) => p.pieceKey === piece),
        ),
      )
      .map((t) => t.code);
  return { packed, tiles, w, h, rows, cols, sheetsFor, overlap, multiSize };
}
type Plan = ReturnType<typeof paperPlan>;
const tableEye = v(0, 115, 52);
function matBoard(parent: T.Object3D, width: number, depth: number, y = -3) {
  const m = mat(0x395c54);
  const tex = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#f5f7f6';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 10; i++) {
      const n = i * 25.6;
      ctx.fillStyle = i ? '#d6dcda' : '#b1c5bf';
      ctx.fillRect(n, 0, i ? 1 : 2, 256);
      ctx.fillRect(0, n, 256, i ? 1 : 2);
    }
  });
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(5, (5 * depth) / width);
  m.map = tex;
  box(parent, m, [width, Math.max(1, width / 85), depth], [0, y - width / 170, 0], width / 200);
}
function plane(parent: T.Object3D, w: number, h: number, tex: T.Texture, x = 0, y = 0, z = 0) {
  const m = mat(0xffffff);
  m.map = tex;
  const plane = mesh(parent, new T.PlaneGeometry(w, h), m, x, y, z);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}
function shears(parent: T.Object3D) {
  const root = group(parent),
    metal = mat(steel, 0.45, 0.25),
    handle = mat(0x843051, 0.18, 0.3);
  const blades = [-1, 1].map((s) => {
    const blade = group(root, -27, 1.8 + s * 0.52);
    rod(blade, metal, v(-21, 0, s * 6), v(), 1.7, 1.2);
    rod(blade, metal, v(), v(27, 0, 0), 1.75, 0.07);
    const ring = mesh(blade, new T.TorusGeometry(6.4, 1.8, 8, 28), handle, -26, 0, s * 7);
    ring.rotation.x = Math.PI / 2;
    ring.scale.x = s === 1 ? 1.38 : 1;
    return blade;
  });
  rod(root, brass, v(-27, 0), v(-27, 4.5), 1.8);
  return {
    root,
    move: (t: number) =>
      blades.forEach((b, i) => (b.rotation.y = (i === 0 ? -1 : 1) * 0.22 * Math.sin(Math.PI * t) ** 2)),
  };
}
export function paperStage(t: Timeline, a: ConstructionAction, plan: Plan): Stage {
  const root = new T.Group();
  if (a.kind === 'calibrate') {
    matBoard(root, 285, 168);
    const page = canvasTexture(1024, 768, (ctx) => {
      ctx.scale(5, 5);
      ctx.fillStyle = '#fffbf1';
      ctx.fillRect(0, 0, 205, 154);
      ctx.fillStyle = '#312735';
      ctx.font = 'bold 5px sans-serif';
      ctx.fillText('PATTERN ENGINE', 10, 17);
      ctx.font = '4.8px sans-serif';
      ctx.fillText(t.paper === 'letter' ? 'US LETTER' : t.paper.toUpperCase(), 10, 31);
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('100%', 10, 46);
      ctx.font = '4px sans-serif';
      ctx.fillText('ACTUAL SIZE', 10, 54);
      ctx.fillText('1    Check width', 10, 78);
      ctx.fillText('2    Check height', 10, 88);
      ctx.lineWidth = 0.65;
      ctx.strokeStyle = '#42323f';
      ctx.strokeRect(75, 20, 100, 100);
      ctx.strokeStyle = '#932953';
      ctx.strokeRect(83, 28, 101.6, 101.6);
      ctx.fillStyle = '#42323f';
      ctx.font = 'bold 8px sans-serif';
      ctx.fillText('100 mm', 110, 70);
      ctx.fillStyle = '#932953';
      ctx.font = '5px sans-serif';
      ctx.fillText('4 in  /  101.6 mm', 108, 82);
    });
    plane(root, 204.8, 153.6, page);
    const ruler = group(root, -27, 1, -56.8);
    const grad = canvasTexture(960, 144, (ctx) => {
      ctx.fillStyle = '#e4b262';
      ctx.fillRect(0, 0, 960, 144);
      ctx.fillStyle = '#322025';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i <= 110; i++) {
        const x = 40 + i * 8;
        ctx.fillRect(x, 0, i % 5 ? 1.4 : 2.2, i % 10 === 0 ? 61 : i % 5 === 0 ? 42 : 24);
        if (i % 10 === 0) ctx.fillText(String(i), x, 98);
      }
    });
    plane(ruler, 120, 18, grad, 55, 1, 9);
    return {
      root,
      width: 267,
      height: 170,
      eye: v(0, 110, 25),
      at: v(),
      update: ({ f }) => {
        const r = smooth((f - 0.27) / 0.45);
        ruler.position.set(-27.4 - 5 * Math.sin(r * Math.PI), 2 + Math.sin(r * Math.PI) * 13, -56.8);
        ruler.rotation.y = (-r * Math.PI) / 2;
      },
    };
  }
  const { w, h, cols, rows, tiles, overlap } = plan;
  const spanX = cols * (w - overlap) + overlap,
    spanY = rows * (h - overlap) + overlap;
  const scale = a.kind === 'trace' ? 1 : 1.16;
  const content = group(root, -spanX / 2, 0, -spanY / 2);
  matBoard(root, spanX * 1.27, spanY * 1.25, -5);
  const paperTiles = tiles.map(({ x, y, slots, row, col, code }, i) => {
    const page = group(content, x, 0, y);
    const pixels = Math.max(112, Math.min(550, Math.ceil(2700 / Math.sqrt(tiles.length))));
    const tex = canvasTexture(pixels, Math.round((pixels * h) / w), (ctx) => {
      ctx.scale(pixels / w, pixels / w);
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#b77486';
      ctx.lineWidth = w * 0.009;
      ctx.strokeRect(0, 0, w, h);
      ctx.save();
      ctx.translate(-x, -y);
      for (const slot of slots) {
        ctx.save();
        ctx.translate(slot.x, slot.y);
        ctx.lineWidth = Math.max(1.4, w * 0.006);
        ctx.strokeStyle = '#6b2047';
        ctx.stroke(new Path2D(slot.piece.seamAllowancePathD));
        if (plan.multiSize)
          for (const grade of slot.piece.gradedContours) {
            ctx.strokeStyle = grade.strokeColor;
            ctx.stroke(new Path2D(grade.cutPathD ?? grade.pathD));
          }
        ctx.lineWidth = w * 0.003;
        ctx.strokeStyle = '#464050';
        ctx.setLineDash([5, 3]);
        ctx.stroke(new Path2D(slot.piece.pathD));
        ctx.setLineDash([]);
        const a = slot.piece.grainlineStart,
          b = slot.piece.grainlineEnd;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      ctx.fillStyle = '#742342';
      ctx.font = 'bold ' + w * 0.095 + 'px sans-serif';
      ctx.fillText(code, w * 0.042, h * 0.105);
    });
    plane(page, w, h, tex, w / 2, (i % 4) * 0.35, h / 2);
    const tape = box(page, mat(0xe6c583), [w * 0.043, 0.5, h * 0.64], [w - 2, 2, h / 2]);
    tape.material.transparent = true;
    tape.material.opacity = 0.62;
    return { page, tape, x, y, row, col };
  });
  const trace = a.kind === 'trace';
  const traces = trace
    ? plan.packed.slots.map(({ piece, x, y }) => {
        const p = piece.seamAllowanceVerticesMm ?? piece.verticesMm;
        return line(
          content,
          [...p, p[0]].map((q) => v(q.x + x, 4, q.y + y)),
          0xbe1d50,
        );
      })
    : [];
  const tool = shears(content);
  tool.root.visible = a.kind === 'trim';
  tool.root.scale.setScalar((w / 190) * 1.7);
  return {
    root,
    width: spanX * scale * 1.08,
    height: spanY * scale,
    eye: v(0, 100, 25),
    at: v(),
    update: ({ f }) => {
      paperTiles.forEach(({ page, x, y, col, row, tape }, i) => {
        const motion = a.kind === 'trim' ? 1 : trace ? 0 : 1 - smooth(f * 1.45 - (0.45 * i) / tiles.length);
        page.position.set(
          x + (col - (cols - 1) / 2) * w * 0.11 * motion,
          motion * 7,
          y + (row - (rows - 1) / 2) * h * 0.11 * motion,
        );
        tape.visible = !trace && col < cols - 1 && motion < 0.01;
      });
      traces.forEach((p, i) =>
        p.geometry.setDrawRange(
          0,
          Math.ceil(p.geometry.attributes.position.count * clamp01(f * traces.length - i)),
        ),
      );
      const tile = paperTiles[Math.min(paperTiles.length - 1, Math.floor(f * paperTiles.length))];
      if (tile) {
        tool.root.position.copy(tile.page.position).add(v(w, 4, ((f * tiles.length) % 1) * h));
        tool.root.rotation.y = -Math.PI / 2;
      }
      tool.move(f * tiles.length * 4);
    },
  };
}

function iron(parent: T.Object3D) {
  const g = group(parent);
  const path = new T.Shape();
  path.moveTo(-26, -13);
  path.quadraticCurveTo(6, -17, 31, 0);
  path.quadraticCurveTo(6, 17, -26, 13);
  path.closePath();
  for (const [h, d, color] of [
    [0, 2, steel],
    [2.8, 9, paper],
    [12, 1, 0x9d445d],
  ]) {
    const geo = new T.ExtrudeGeometry(path, {
      depth: d,
      bevelThickness: 0.5,
      bevelSize: 0.6,
      bevelSegments: 2,
    });
    geo.rotateX(-Math.PI / 2);
    mesh(g, geo, mat(color, h === 0 ? 0.6 : 0.1, 0.25), 0, h, 0);
  }
  tube(g, [v(-18, 12), v(-19, 22), v(-11, 24), v(7, 23), v(16, 13)], 3.8, dark);
  rod(g, brass, v(0, 14), v(0, 16), 5);
  return g;
}

export function layoutStage(pattern: Pattern, t: Timeline, a: ConstructionAction): Stage {
  const layout = t.layouts[a.layoutIndex!],
    root = new T.Group();
  const { width: w, lengthMm: h } = layout;
  const mat = group(root, -w / 2, 0, -h / 2);
  matBoard(root, w * 1.1, h * 1.15, -4);
  const panels = layout.placements.flatMap((placement, index) =>
    [placement.transform, placement.unfolded].flatMap((transform, j) => {
      if (!transform) return [];
      const [a, b, c, d, e, f] = transform;
      const tile = group(mat);
      tile.matrixAutoUpdate = false;
      const p = placement.piece;
      const surface = cloth(tile, pattern, placement, false, true);
      if (j) {
        surface.material.opacity = 0.5;
        surface.material.transparent = true;
      }
      const from = point(p.grainlineStart, 1),
        to = point(p.grainlineEnd, 1);
      const grain = new T.ArrowHelper(
        to.clone().sub(from).normalize(),
        from,
        to.distanceTo(from),
        0xffe6ac,
        Math.min(14, to.distanceTo(from) * 0.2),
        8,
      );
      tile.add(grain);
      return [
        (t: number) => {
          const rise = 1 - smooth(t * 1.75 - (index / layout.placements.length) * 0.75);
          tile.matrix.set(a, 0, c, e, 0, 1, 0, rise * w * 0.09, b, 0, d, f + rise * h * 0.08, 0, 0, 0, 1);
          tile.matrixWorldNeedsUpdate = true;
        },
      ];
    }),
  );
  return {
    root,
    width: w * 1.15,
    height: h * 1.15 + 20,
    eye: tableEye,
    at: v(),
    update: ({ f }) => panels.forEach((fn) => fn(f)),
  };
}

function deformed(surface: T.Mesh, axis: Point[], kind: 'fold' | 'turn', size: number) {
  const modified = new TessellateModifier(Math.max(4, size / 32), 6).modify(surface.geometry);
  surface.geometry.dispose();
  surface.geometry = modified;
  const pos = modified.getAttribute('position');
  const rest = pos.clone();
  const [a, b] = axis;
  const cx = (Math.min(...axis.map((p) => p.x)) + Math.max(...axis.map((p) => p.x))) / 2;
  const cy = (Math.min(...axis.map((p) => p.y)) + Math.max(...axis.map((p) => p.y))) / 2;
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    nx = (a.y - b.y) / d,
    ny = (b.x - a.x) / d;
  const sign =
    surface.geometry.boundingBox?.getCenter(v()) ??
    new T.Box3().setFromBufferAttribute(pos as T.BufferAttribute).getCenter(v());
  const side = (sign.x - cx) * nx + (sign.z - cy) * ny > 1 ? -1 : 1;
  return (f: number) => {
    const fold = Math.PI * smooth(f) * 0.995;
    for (let i = 0; i < pos.count; i++) {
      const x = rest.getX(i),
        y = rest.getZ(i);
      if (kind === 'turn') {
        const t = smooth((f - (Math.abs(y - cy) / size) * 0.27) * 1.39);
        const bend = Math.sin(Math.PI * t);
        pos.setXYZ(
          i,
          cx + (x - cx) * (1 - bend * 0.82),
          Math.sin(t * Math.PI * 2) * size * 0.075 - 6 * t,
          cy + (y - cy) * (1 - bend),
        );
      } else {
        const s = (x - cx) * nx + (y - cy) * ny;
        if (s * side <= 0) continue;
        const move = s * (Math.cos(fold) - 1);
        pos.setXYZ(i, x + nx * move, Math.abs(s) * Math.sin(fold), y + ny * move);
      }
    }
    pos.needsUpdate = true;
    modified.computeVertexNormals();
  };
}

export function workStage(pattern: Pattern, a: ConstructionAction): Stage {
  const root = new T.Group(),
    pieces = a.copies.slice(0, a.kind === 'clip' ? 1 : 2);
  const pairing = ['pair', 'pin', 'sample', 'check', 'hand'].includes(a.kind) && pieces.length > 1;
  const first = pieces[0]?.piece;
  const detail = !!a.opening || a.kind === 'clip';
  const active = a.paths.flat();
  const xRange = Math.max(...active.map((p) => p.x)) - Math.min(...active.map((p) => p.x));
  const yRange = Math.max(...active.map((p) => p.y)) - Math.min(...active.map((p) => p.y));
  const windowTurn = !!a.facingPath;
  const width = detail
    ? Math.max(windowTurn ? 185 : 90, xRange + 65)
    : Math.max(70, ...pieces.map((c) => c.piece.widthMm)) + 36;
  const height = detail
    ? Math.max(windowTurn ? 135 : 68, yRange + 56)
    : Math.max(50, ...pieces.map((c) => c.piece.heightMm)) + 36;
  const span = Math.max(width, height);
  const tableWidth = pairing ? width * 2.25 : width * 1.34;
  const board = group(root);
  matBoard(
    board,
    Math.max(tableWidth * 1.16, height * 2.4),
    Math.max(height * 1.3, width * 0.85),
    -span * 0.045,
  );
  const layers = pieces.map((c, i) => {
    const base = group(root),
      panel = group(base),
      piece = c.piece;
    const turn = a.kind === 'turn' && (i === 1 || pieces.length === 1);
    const fold = a.kind === 'fold';

    const closed =
      !!a.paths[i]?.length &&
      a.paths[i][0].x === a.paths[i].at(-1)!.x &&
      a.paths[i][0].y === a.paths[i].at(-1)!.y;
    const mirrored =
      !!(piece.mirror && c.copy % 2 === 1) !==
      (i === 1 && a.face === 'right sides together' && pairing && !closed);
    panel.scale.x = mirrored ? -1 : 1;
    const frame = a.opening?.path ?? a.paths[i] ?? [];
    const local = i === 1 && a.facingPath ? a.facingPath : frame;
    const surface = cloth(
      panel,
      pattern,
      c,
      a.face === 'wrong side' || (i === 1 && a.face === 'right sides together') || turn,
      !fold && !turn,
      windowTurn ? local : undefined,
    );
    if (windowTurn && i === 1 && surface.material instanceof T.MeshStandardMaterial)
      surface.material.color.lerp(new T.Color(0x95475a), 0.28);
    if (windowTurn && i === 0 && surface.material instanceof T.MeshStandardMaterial)
      surface.material.color.lerp(new T.Color(0xf6ede1), 0.16);
    const focus =
      detail && local.length
        ? {
            x: (Math.min(...local.map((p) => p.x)) + Math.max(...local.map((p) => p.x))) / 2,
            y: (Math.min(...local.map((p) => p.y)) + Math.max(...local.map((p) => p.y))) / 2,
          }
        : { x: piece.widthMm / 2, y: piece.heightMm / 2 };
    panel.position.set((mirrored ? 1 : -1) * focus.x, 0, -focus.y);
    const bend =
      (fold || turn) && local.length >= 2
        ? deformed(surface, local, fold ? 'fold' : 'turn', Math.max(piece.widthMm, piece.heightMm))
        : undefined;
    if (mirrored && turn) surface.material.side = T.DoubleSide;
    const runs = windowTurn && i === 1 ? [] : pairing ? [a.paths[i] ?? []] : a.paths;
    const edgeColor = a.kind === 'clip' ? 0xe1393f : 0xffdf86;
    const strokes = runs
      .filter((p) => p.length)
      .map((p) => {
        const pts = p.map((q) => point(q, 1.23));
        line(panel, pts, edgeColor, 2.2);
        if ((a.kind === 'clip' || a.kind === 'cut') && p.length > 1) return tube(panel, pts, 0.6, 0x82253e);
        return line(panel, pts, thread);
      });
    if (a.opening?.path.length && !turn)
      line(
        panel,
        local.map((p) => point(p, 0.78)),
        0xfaf0db,
      );
    for (const e of a.protectedEdges)
      if (e.copy.piece.pieceKey === piece.pieceKey)
        line(
          panel,
          e.path.map((p) => point(p, 0.92)),
          0xff532f,
        );
    const targets = a.tools[i] ?? a.tools[0];
    const pins =
      (a.kind === 'pin' || a.kind === 'pair') && targets
        ? [0, 0.5, 1].map((t) => {
            const p = targets.at(targets.total * t);
            const pin = group(panel, p.x, 2, p.y);
            const scale = span / 240;
            rod(pin, steel, v(0, 0, -8), v(0, 1, 8), 0.42);
            sphere(pin, 0xffb632, [2.4, 2.4, 2.4], [0, 1, 8]);
            pin.scale.setScalar(scale);
            return pin;
          })
        : [];
    const anchor = targets?.at(targets.total * 0.5);
    const heading = anchor ? (mirrored ? Math.PI - anchor.angle : anchor.angle) : 0;
    const center = anchor ? v((anchor.x - focus.x) * (mirrored ? -1 : 1), 0, anchor.y - focus.y) : v();
    return { base, panel, strokes, pins, bend, heading, center };
  });
  const primary = layers[0]?.panel ?? root;
  const scissors = a.kind === 'cut' || a.kind === 'clip' ? shears(primary) : undefined;
  const chalk = a.kind === 'mark' ? group(primary) : undefined;
  if (chalk) {
    rod(chalk, 0xf7dec1, v(), v(12, 15, 0), 1.8, 5);
    rod(chalk, 0xf8efda, v(), v(2, 2), 0.3, 2);
  }
  const press = a.kind === 'press' ? iron(primary) : undefined;
  const needle = a.kind === 'hand' ? group(primary) : undefined;
  if (needle) {
    rod(needle, steel, v(), v(13, 3, -12), 0.15, 0.8);
    tube(needle, [v(13, 3, -12), v(27, 8, -19), v(12, 5, -20), v(-9, 1, -6)], 0.42, thread);
  }
  const slider = a.kind === 'hardware' ? group(primary) : undefined;
  if (slider) {
    const zipped = a.hardware === 'zip';
    if (zipped) {
      box(slider, mat(brass, 0.45, 0.25), [13, 3, 9], [0, 2, 0], 1.5);
      box(slider, dark, [12, 2, 4], [-8, 4, 0], 0.8);
      const tool = a.tools[0];
      if (tool?.total > 0)
        for (let d = 0; d < tool.total; d += Math.max(2, tool.total / 150)) {
          const p = tool.at(d);
          box(primary, brass, [1.3, 1.2, 4], [p.x, 1.48, p.y]).rotation.y = -p.angle;
        }
    } else if (a.hardware === 'thread') {
      rod(slider, steel, v(-8, 2), v(6, 2), 1.2, 0.65);
      mesh(slider, new T.TorusGeometry(2.3, 0.62, 8, 18), steel, -9, 2, 0).rotation.x = Math.PI / 2;
      tube(slider, [v(-9, 2, 0), v(-16, 2, 0.4), v(-23, 1, 1), v(-28, 1, 2)], 1.7, 0x88354e);
    } else {
      rod(slider, brass, v(0, 1), v(0, 3), 6.3);
      for (const x of [-2, 2]) rod(slider, dark, v(x, 3), v(x, 3.4), 0.6);
    }
  }
  const tufts =
    a.kind === 'stuff' ? Array.from({ length: 11 }, () => sphere(primary, paper, [6, 5, 7], [0, 0, 0])) : [];
  const sample = a.kind === 'sample' || a.kind === 'check';
  const fullWidth = pairing ? tableWidth : width * 1.17;
  return {
    root,
    width: fullWidth,
    height: height * 1.09,
    eye: tableEye,
    at: v(),
    update: (frame, peel) => {
      const { f, progress, toolIndex, travel, contact: p } = frame;
      board.visible = !peel;
      layers.forEach(({ base, bend, strokes, pins, heading, center }, i) => {
        if (pairing) {
          const amount = sample ? 0 : a.kind === 'pair' ? smooth(f) : 1;
          const angle = heading - layers[0].heading;
          const yaw = Math.atan2(Math.sin(angle), Math.cos(angle));
          const dest = center.clone().applyAxisAngle(v(0, 1), yaw).negate().add(layers[0].center);
          base.position.set((i === 0 ? -1 : 1) * width * 0.51, 0, 0).lerp(dest, amount);
          const layer = a.join?.overlay && a.face === 'right side' ? layers.length - 1 - i : i;
          base.position.y =
            layer * (span * 0.008 + (peel ? span * 0.22 : 0) + span * 0.12 * Math.sin(Math.PI * amount));
          base.rotation.y =
            yaw * amount + (i === 0 ? 1 : -1) * 0.045 * (sample ? Math.sin(f * Math.PI) : 1 - amount);
        } else base.position.y = i * ((a.kind === 'press' && windowTurn ? -3 : 2) + (peel ? span * 0.18 : 0));
        bend?.(f);
        pins.forEach((p, i) => {
          p.visible = a.kind === 'pin' && f > (i + 0.25) / 3;
        });
        strokes.forEach((s, j) => {
          const n = s.geometry.index?.count ?? s.geometry.attributes.position.count;
          const part = pairing ? progress : j < toolIndex ? 1 : j === toolIndex ? travel : 0;
          s.geometry.setDrawRange(0, Math.ceil(n * part));
        });
      });
      if (p) {
        const tool = scissors?.root ?? chalk ?? press ?? needle ?? slider;
        if (tool) {
          const pulse = (f * 7) % 1;
          const lift = press
            ? Math.max(0, Math.sin(pulse * Math.PI * 2)) * 9
            : needle
              ? (frame.machine?.height ?? 0) * 0.28
              : 0;
          tool.position.set(p.x, 2 + lift, p.y);
          tool.rotation.y = -p.angle;
          if (!slider) tool.scale.setScalar(Math.max(0.34, Math.min(2.2, span * 0.0038)));
        }
        scissors?.move(f * (a.kind === 'cut' ? 16 : 6));
        tufts.forEach((tuft, i) => {
          const k = clamp01(f * 2 - i / 10);
          tuft.position.set(p.x + Math.cos(i * 4) * 11, 25 * (1 - k), p.y + (1 - k) * 33 + Math.sin(i) * 6);
        });
      }
    },
  };
}
