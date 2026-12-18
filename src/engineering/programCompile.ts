import {
  componentDesignSchema,
  type ComponentForm,
  type ComponentPanel,
  type Design,
  type Endpoint,
} from '../local/developable/design';
import { buildForm } from '../local/developable/forms';
import { distance, pt, sampleGeometry, type Edge, type Point } from '../local/developable/geometry';
import { attachPatchPocket } from '../local/developable/patchPocket';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import { arithmetic } from './programArithmetic';
import { programTool, type ProgramTool } from './programSchema';

type Panel = ProgramTool['panels'][number];
type Value = (expression: number | string) => number;
type Span = { edge: string; mm: number; straight: boolean; points: Point[] };
type Table = { piece: ComponentPanel; edges: Span[]; aliases: Map<string, Span[]> };
type Rail = { id: string; copy: number; parts: Span[]; name: string };
const copies = (n: number) => Array.from({ length: n }, (_, i) => i);
const length = (parts: Span[]) => parts.reduce((n, p) => n + p.mm, 0);
const label = (ref: Rail) => ref.id + '.' + (ref.copy + 1) + '.' + ref.name;
const end = (r: Rail, part: Span[] = r.parts): Endpoint => ({
  panel: r.id,
  copy: r.copy,
  edge: part[0].edge,
  ...(part.length > 1 && { through: part[part.length - 1].edge }),
});
const mm = (n: number) => Number(n.toFixed(3)) + ' mm';

function form(p: Panel, number: Value): ComponentForm {
  const args = p.size?.map(number) ?? [];
  if ((p.profile !== undefined) !== (p.form === 'band')) throw Error('Only a band requires a profile panel ID.');
  if ((p.points !== undefined) !== (p.form === 'path' || p.form === 'strip'))
    throw Error('Provide point rows only for a custom path or developed strip.');
  const check = (n: number, m = n) => {
    if (args.length < n || args.length > m)
      throw Error(p.id + ' needs ' + n + (n !== m ? ' or ' + m : '') + ' size fields for its ' + p.form + '.');
  };
  switch (p.form) {
    case 'rect':
      check(2, 3);
      return { kind: 'panel', width: args[0], height: args[1], corner: args[2] ?? 0 };
    case 'disc':
      check(1);
      return { kind: 'circle', diameter: args[0] };
    case 'ellipse':
      check(2);
      return { kind: 'ellipse', width: args[0], height: args[1] };
    case 'tube':
      check(3);
      return { kind: 'frustum', largeDiameter: args[0], smallDiameter: args[1], axialLength: args[2] };
    case 'band':
      check(1);
      return { kind: 'band', profile: p.profile!, depth: args[0] };
    case 'gore':
      check(2);
      return { kind: 'gore', diameter: args[0], height: args[1], panels: p.copies ?? 0 };
    case 'strip': {
      check(0);
      return {
        kind: 'developed-strip',
        rows: p.points!.map((row) => {
          if (row.length !== 6) throw Error('Every strip row needs two XYZ points.');
          const [a, b, c, d, e, f] = row.map(number);
          return [
            [a, b, c],
            [d, e, f],
          ];
        }),
      };
    }
    case 'path': {
      check(0);
      const [origin, ...rows] = p.points!.map((row) => row.map(number));
      if (origin.length !== 2) throw Error('Start a custom path at a single [x,y] point.');
      const start = pt(origin[0], origin[1]);
      const edges = rows.map((row, i): Edge => {
        const id = 'e' + (i + 1),
          to = pt(row[row.length - 2], row[row.length - 1]);
        if (row.length === 2) return { id, kind: 'line', to };
        const c = pt(row[0], row[1]);
        if (row.length === 4) return { id, kind: 'quadratic', control: c, to };
        if (row.length === 5) return { id, kind: 'arc', center: c, radians: row[2], to };
        if (row.length === 6) return { id, kind: 'cubic', control1: c, control2: pt(row[2], row[3]), to };
        throw Error('Use a line, Bézier segment or circular arc on ' + p.id + '.');
      });
      if (distance(edges[edges.length - 1].to, start) > 1e-5)
        edges.push({ id: 'e' + (edges.length + 1), kind: 'line', to: start });
      return { kind: 'outline', geometry: { version: 1, start, edges } };
    }
  }
}

function register(piece: ComponentPanel, prior: ComponentPanel[], budget: { vertices: number }): Table {
  const { geometry, edgeGroups } = buildForm(piece.form, prior);
  const { points, ranges } = sampleGeometry(geometry);
  budget.vertices += piece.quantity * points.length;
  if (points.length > 1800 || budget.vertices > 18000)
    throw Error('Split the project into simpler curves before drafting.');
  if (hasCrossingBoundary(points)) throw Error(piece.id + ' crosses its own boundary. Redraw the affected edges.');
  const area =
    points.reduce((a, p, i) => {
      const q = points[(i + 1) % points.length];
      return a + p.x * q.y - p.y * q.x;
    }, 0) / 2;
  if (area < 10)
    throw Error(piece.id + ' needs a clockwise, noncollapsed boundary with Y measured down the sheet.');
  const lines = new Set(geometry.edges.filter((e) => e.kind === 'line').map((e) => e.id));
  const edges = Array.from(edgeGroups ?? ranges, ([edge, { start, end }]) => {
    let sum = 0;
    for (let i = start; i < end; i++) sum += distance(points[i], points[(i + 1) % points.length]);
    const path = points.slice(start, end);
    path.push(points[end % points.length]);
    return { edge, mm: sum, straight: lines.has(edge), points: path };
  });
  const aliases = new Map<string, Span[]>([['all', edges]]);
  for (const e of edges) aliases.set(e.edge, [e]);
  const byPrefix = (name: string, prefix: string) => {
    const list = edges.filter((e) => e.edge.startsWith(prefix));
    if (list.length) aliases.set(name, list);
  };
  switch (piece.form.kind) {
    case 'frustum':
      byPrefix('large', 'largeRim');
      byPrefix('small', 'smallRim');
      break;
    case 'band':
      byPrefix('near', 'near-');
      byPrefix('far', 'far-');
      break;
    case 'developed-strip':
      byPrefix('left', 'left');
      byPrefix('right', 'right');
      break;
  }
  return { piece, edges, aliases };
}

function spans(table: Table, name: string): Span[] {
  const group = table.aliases.get(name);
  if (group) return group;
  const [from, to] = name.split(':');
  const a = table.edges.findIndex((s) => s.edge === from),
    b = table.edges.findIndex((s) => s.edge === to);
  if (a < 0 || b < a)
    throw Error(
      'Choose an ordered interval on ' +
        table.piece.id +
        '. Available edges are ' +
        [...table.aliases.keys()].join(', ') +
        '.',
    );
  return table.edges.slice(a, b + 1);
}

// A backing cannot pivot at a corner to follow a different host. Check the
// full sampled walk after a rigid translation and rotation, including bends.
function aligns(a: Rail, b: Rail) {
  const path = (r: Rail) => [r.parts[0].points[0], ...r.parts.flatMap((s) => s.points.slice(1))];
  const x = path(a),
    y = path(b);
  if (x.length !== y.length) return false;
  const angle = (p: Point[]) => Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
  const theta = angle(x) - angle(y),
    c = Math.cos(theta),
    s = Math.sin(theta);
  return y.every((point, i) => {
    const dx = point.x - y[0].x,
      dy = point.y - y[0].y;
    return distance(x[i], pt(x[0].x + c * dx - s * dy, x[0].y + s * dx + c * dy)) <= 0.5;
  });
}

/** Translate data into the existing, auditable component graph. Time and memory
 * are bounded before the more expensive offset and graph validation passes. */
export function compileProgram(
  input: ProgramTool,
  dimensions: { width: number; height: number; depth: number },
  allowanceMm: number,
): Design {
  const tool = programTool.parse(input);
  if (
    ![dimensions.width, dimensions.height, dimensions.depth].every(
      (n) => Number.isFinite(n) && n > 0 && n <= 3500,
    ) ||
    !Number.isFinite(allowanceMm) ||
    allowanceMm < 0 ||
    allowanceMm > 35
  )
    throw Error('Check programme dimensions and seam allowance in millimetres.');
  const map = new Map<string, Table>();
  function lookup(id: string) {
    const item = map.get(id);
    if (!item) throw Error('Define panel ' + id + ' before referencing its edges.');
    return item;
  }
  const { calculate: n, verify } = arithmetic(dimensions, allowanceMm, tool.lets ?? {}, (ref) => {
    const [id, edge] = ref.split('.');
    return length(spans(lookup(id), edge));
  });
  const design: Design = {
    version: 1,
    panels: [],
    joins: [],
    finishes: [],
    ...(tool.contrastColor && { undersideColor: tool.contrastColor }),
    ...(tool.fill && { fill: 'loose-fiber' }),
  };
  const budget = { vertices: 0 };
  let cuts = tool.pocket ? 1 : 0;
  for (const p of tool.panels) {
    if (map.has(p.id)) throw Error('Use a distinct panel ID instead of repeating ' + p.id + '.');
    const quantity = p.copies ?? 1;
    if ((cuts += quantity) > 64) throw Error('Split the design into batches of at most 64 physical cuts.');
    if (p.mirror && quantity % 2 !== 0) throw Error('Mirror ' + p.id + ' in complete pairs.');
    const next: ComponentPanel = {
      id: p.id,
      label: p.label ?? p.id.replace(/_/g, ' '),
      material: p.material ?? 'Main',
      quantity,
      mirror: p.mirror ?? false,
      form: form(p, n),
    };
    const checked = componentDesignSchema.shape.panels.element.safeParse(next);
    if (!checked.success) throw Error('Check dimensions for ' + p.id + '. ' + checked.error.issues[0].message);
    map.set(p.id, register(next, design.panels, budget));
    design.panels.push(next);
  }
  verify();

  function rails(handle: string, expandNext = false) {
    const [id, key, tail] = handle.split('.');
    const table = lookup(id),
      name = tail ?? key,
      count = table.piece.quantity;
    const parts = spans(table, name);
    if (!tail && count !== 1) throw Error('Give ' + id + ' a copy number (1–' + count + ') or * for every copy.');
    if (tail && key === 'next' && !expandNext) throw Error('Use next only with a matching * on the first edge.');
    const indices = !tail
      ? [0]
      : key === '*'
        ? copies(count)
        : key === 'next'
          ? copies(count).map((i) => (i + 1) % count)
          : [Number(key) - 1];
    if (indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count))
      throw Error('There are ' + count + ' copies of ' + id + '.');
    return indices.map((copy) => ({ id, copy, parts, name }));
  }

  // Claim each physical edge once. A backing uses the host as a non-consuming
  // overlay. A seam slot subdivides one claim rather than masking a second join.
  const claims = new Set<string>();
  function claim(r: Rail) {
    for (const part of r.parts) {
      const k = r.id + '.' + (r.copy + 1) + '.' + part.edge;
      if (claims.has(k)) throw Error(k + ' was used twice. Split the edge or remove a duplicate join.');
      claims.add(k);
    }
  }
  function finish(edge: Endpoint, treatment: Design['finishes'][number]['treatment'], allowance?: number) {
    if (design.finishes.length >= 144) throw Error('Simplify the edge finishes.');
    design.finishes.push({ edge, treatment, ...(allowance !== undefined && { allowanceMm: allowance }) });
  }
  function stitch(j: Design['joins'][number]) {
    if (design.joins.length >= 144) throw Error('Simplify the join groups.');
    design.joins.push(j);
  }
  for (const [index, sew] of (tool.joins ?? []).entries()) {
    const left = rails(sew.a),
      right = rails(sew.b, sew.a.includes('.*.'));
    if (left.length !== right.length)
      throw Error('Paired seam ' + (index + 1) + ' requires one partner for each physical copy.');
    const kind = sew.kind ?? 'match',
      overlay = kind === 'overlay',
      mode = overlay ? 'match' : kind;
    const ratio = sew.ratio === undefined ? 1 : n(sew.ratio);
    if (mode === 'match' ? ratio !== 1 : ratio === 1 || ratio > 4 || ratio < 0.3)
      throw Error('Give every eased or gathered seam its actual first length divided by its second length.');
    if (mode === 'ease' && Math.max(ratio, 1 / ratio) > 1.15)
      throw Error('This much take-up needs a gather or a redesigned seam.');
    const special = [sew.opening, sew.gap, sew.zip].filter((x) => x !== undefined).length;
    if (special > 1 || (kind !== 'match' && special) || (sew.at !== undefined && sew.opening === undefined))
      throw Error('Use only one opening, turning gap or zipper on a matched seam.');
    for (const [i, a] of left.entries()) {
      const b = right[i];
      claim(a);
      if (!overlay) claim(b);
      const l = length(a.parts),
        r = length(b.parts);
      if (Math.abs(l - r * ratio) > 1 + 1e-6)
        throw Error(
          label(a) +
            ' measures ' +
            mm(l) +
            ' but ' +
            label(b) +
            ' measures ' +
            mm(r) +
            '. Recalculate the matching edge with walk() or state the intended ratio.',
        );
      const orientation =
        sew.orientation ??
        (overlay ||
        a.name === 'far' ||
        b.name === 'far' ||
        (a.name === 'all' && b.name === 'all') ||
        (a.id === b.id && a.name === b.name)
          ? 'same'
          : 'opposite');
      if (overlay && (a.id === b.id || orientation !== 'same' || !aligns(a, b)))
        throw Error(
          'Align the backing and host curves in the same direction. Use the same outline for both layers.',
        );
      const direction =
        orientation === 'same' ? 'Match the start marks together.' : 'Match each start mark to the other end.';
      const names = label(a) + ' and ' + label(b);
      const base = { orientation, mode, ...(overlay && { overlay: true }), ...(mode !== 'match' && { ratio }) };
      if (sew.opening !== undefined || sew.zip !== undefined) {
        if (![a, b].every((p) => p.parts.length === 1 && p.parts[0].straight))
          throw Error('Choose individual straight edges for a zipper or an access slot.');
        if (sew.opening !== undefined) {
          const size = n(sew.opening),
            center = sew.at !== undefined ? n(sew.at) : 0.5;
          if (
            size < 15 ||
            size > 1000 ||
            center < 0.1 ||
            center > 0.9 ||
            Math.min(l, r) * Math.min(center, 1 - center) - size / 2 < 12 - 1e-6
          )
            throw Error('Keep at least 12 mm of stitching on each end of a 15–1000 mm slot.');
          const flip = orientation === 'opposite';
          const sub = (rail: Rail, part: 'before' | 'after' | 'opening', c: number) => ({
            ...end(rail),
            window: { part, spanMm: size, center: c },
          });
          finish(sub(a, 'opening', center), 'open');
          finish(sub(b, 'opening', flip ? 1 - center : center), 'open');
          for (const first of [true, false])
            stitch({
              ...base,
              a: sub(a, first ? 'before' : 'after', center),
              b: sub(b, first !== flip ? 'before' : 'after', flip ? 1 - center : center),
              registerEnds: true,
              instruction:
                'Place ' +
                names +
                ' right sides together. ' +
                direction +
                ' Sew the marked section ' +
                (first ? 'before' : 'after') +
                ' the ' +
                mm(size) +
                ' slot. Backstitch at the opening. ' +
                (first
                  ? 'Keep the slot unsewn.'
                  : 'Press the allowances open. Turn under and topstitch around the slot, reinforcing both ends. Test access.'),
            });
        } else {
          const zip = n(sew.zip!);
          if (zip < 100 || zip > 900) throw Error('Use an invisible zipper between 100 and 900 mm long.');
          if (Math.max(Math.abs(l - zip), Math.abs(r - zip)) > 1)
            throw Error('Use a zipper fitted to the ' + mm(l) + ' seam on ' + label(a) + '.');
          stitch({
            ...base,
            a: end(a),
            b: end(b),
            registerEnds: true,
            zipperMm: zip,
            zipperStyle: 'invisible',
            instruction:
              'Fit ' +
              mm(zip) +
              ' of usable invisible zipper teeth along ' +
              names +
              '. ' +
              direction +
              ' Open the zipper and pin each tape right sides together to its edge. Sew near the coil with an invisible zipper foot. Check both stops and leave it open for turning.',
          });
        }
        continue;
      }

      // Split compatible profiles into individually walked seam pairs. A ring
      // gets a single turning gap on the last repetition, away from corners.
      const mates = orientation === 'same' ? b.parts : [...b.parts].reverse();
      const sections =
        a.parts.length === mates.length && a.parts.every((p, k) => Math.abs(p.mm - mates[k].mm * ratio) <= 1);
      const gap = sew.gap !== undefined && i === left.length - 1 ? n(sew.gap) : undefined;
      if (!sections && (gap !== undefined || overlay || (a.name === 'all' && b.name === 'all')))
        throw Error('Match the corner sequence along ' + names + ' or name individual edges for the join.');
      const pairs = sections
        ? a.parts.map((p, k) => ({
            a: [p],
            b: [mates[k]],
            length: p.mm,
            straight: p.straight && mates[k].straight,
          }))
        : [{ a: a.parts, b: b.parts, length: l, straight: false }];
      const candidates = pairs
        .filter((p) => p.length >= (gap ?? 0) + 12)
        .sort((x, y) => Number(y.straight) - Number(x.straight) || y.length - x.length);
      if (gap !== undefined && (!candidates.length || gap < 50 || gap > 500))
        throw Error('Use a turning gap of 50–500 mm on a seam long enough to secure both ends.');
      for (const pair of pairs) {
        const turning = gap !== undefined && pair === candidates[0];
        stitch({ ...base, a: end(a, pair.a), b: end(b, pair.b), ...(turning && { turningGapMm: gap }) });
      }
    }
  }
  for (const row of tool.finishes ?? []) {
    for (const r of rails(row.edge)) {
      claim(r);
      const allowance = row.allowance !== undefined ? n(row.allowance) : row.how === 'bind' ? 0 : allowanceMm;
      if (row.how === 'hem' && allowance < 5) throw Error('A turned hem needs at least 5 mm.');
      finish(end(r), row.how, allowance);
    }
  }
  for (const table of map.values()) {
    const p = table.piece;
    for (const index of copies(p.quantity)) {
      const unused = table.edges.filter((e) => !claims.has(p.id + '.' + (index + 1) + '.' + e.edge));
      if (unused.length)
        throw Error(
          'Join or finish ' +
            p.id +
            ' copy ' +
            (index + 1) +
            ' along ' +
            unused.map((e) => e.edge).join(', ') +
            '.',
        );
    }
  }
  // A finished free edge is not proof that this physical copy is attached.
  // Check graph reachability before the optional surface-mounted pocket is added.
  const key = (e: Endpoint) => e.panel + '.' + (e.copy + 1);
  const neighbors = new Map<string, Set<string>>();
  for (const { id: panel, quantity } of design.panels) {
    for (const i of copies(quantity)) neighbors.set(panel + '.' + (i + 1), new Set());
  }
  for (const { a, b } of design.joins) {
    neighbors.get(key(a))!.add(key(b));
    neighbors.get(key(b))!.add(key(a));
  }
  const connected = new Set([design.panels[0].id + '.1']);
  for (const id of connected) for (const other of neighbors.get(id)!) connected.add(other);
  for (const id of neighbors.keys())
    if (!connected.has(id)) throw Error(id + ' is detached. Connect its sewing edges to the assembly.');
  // Baste the backing and insert zippers while their hosts are still flat.
  // Preserve authored order within each phase, including paired slot seams.
  const phase = (j: Design['joins'][number]) => (j.overlay ? 0 : j.zipperMm ? 1 : 2);
  design.joins.sort((a, b) => phase(a) - phase(b));
  const gap = design.joins.some((j) => !!j.turningGapMm);
  if (design.panels.some((p) => p.form.kind === 'gore') && !gap)
    throw Error('Leave a marked turning gap on a gore seam for filling.');
  if (design.fill && (!gap || design.finishes.length))
    throw Error('A filled shell needs a closing turning gap and cannot have a free edge.');
  if (!gap && !design.finishes.length && !design.joins.some((j) => j.zipperMm))
    throw Error('This closed construction needs a zipper or a turning gap.');
  if (tool.pocket) {
    const q = tool.pocket;
    attachPatchPocket(
      design,
      q.wall,
      {
        widthMm: n(q.width),
        heightMm: n(q.height),
        centerFraction: q.center === undefined ? 0.5 : n(q.center),
        topInsetMm: n(q.top),
        contrast: q.contrast ?? false,
      },
      allowanceMm,
    );
  }
  return componentDesignSchema.parse(design);
}
