import { catalogAnnotation } from './catalogDrawing';
import { part, surface } from './catalogSurface';
import { GraphBuilder, line, type EdgeRef } from './graphBuilder';
import type { Point2D } from '../types/pattern';

const patchStep = 'Build and attach the patch pockets';
const breastStep = 'Work the breast welt pocket';
const insideStep = 'Work the inside pockets';

const offset = (p: Point2D, from: Point2D, to: Point2D) => ({
  x: p.x - from.x + to.x,
  y: p.y - from.y + to.y,
});
const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);
const interpolate = (a: Point2D, b: Point2D, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const overlay = { overlay: 'both' as const, orientation: 'same' as const };
type Surface = ReturnType<typeof surface>;

function leftCrossing(vertices: Point2D[], y: number) {
  const crossings = vertices.flatMap((a, i) => {
    const b = vertices[(i + 1) % vertices.length];
    if (y < Math.min(a.y, b.y) || y >= Math.max(a.y, b.y)) return [];
    return [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)];
  });
  if (!crossings.length)
    throw Error('The patch pocket falls outside the side panel at this length.');
  return Math.min(...crossings);
}

function attachPatch(
  g: GraphBuilder,
  pocket: Surface,
  front: Surface,
  side: Surface,
  copy: number,
  fold: number,
) {
  // The native three-sided guide ends at the front/side seam. Continue its horizontal
  // bottom on the side panel after the shell panels have been joined and pressed.
  const [, upperLeft, , crossing] = catalogAnnotation(front.p, ['fabric', 'dashed'], 3);
  const pocketOrigin = g.point(pocket.edge(copy, 0), fold);
  const onFront = (point: Point2D) => offset(point, pocketOrigin, upperLeft);
  const hemY = Math.max(...side.p.verticesMm.map((p) => p.y));
  const frontHem = g.point(front.edge(copy, 0), 0);
  const sideY = hemY + crossing.y - frontHem.y;
  const onSide = (point: Point2D) =>
    offset(onFront(point), crossing, {
      x: leftCrossing(side.p.verticesMm, sideY),
      y: sideY,
    });
  const topstitch = (
    label: string,
    ref: EdgeRef,
    host: Surface,
    transform: (p: Point2D) => Point2D,
  ) => {
    const samples = Math.max(2, Math.ceil(g.length(ref) / 3));
    const traced = Array.from({ length: samples + 1 }, (_, i) =>
      transform(g.point(ref, i / samples)),
    );
    g.join(
      'Patch ' + (copy + 1) + ' attachment ' + label,
      ref,
      line(host.p.pieceKey, copy, traced),
      patchStep,
      overlay,
    );
  };
  const last = pocket.n - 2;
  for (let j = 0; j <= last; j++) {
    const rim = pocket.edge(copy, j);
    const ref = j === 0 ? part(g, rim, fold, 1) : j === last ? part(g, rim, 0, 1 - fold) : rim;
    const a = onFront(g.point(ref, 0)),
      b = onFront(g.point(ref, 1));
    if (Math.max(a.x, b.x) <= crossing.x + 0.001) topstitch(String(j), ref, front, onFront);
    else if (Math.min(a.x, b.x) >= crossing.x - 0.001) topstitch(String(j), ref, side, onSide);
    else {
      // Arc-length bisection also handles a rounded bottom corner straddling the join.
      let lo = 0,
        hi = 1;
      for (let n = 0; n < 24; n++) {
        const midpoint = (lo + hi) / 2;
        if (onFront(g.point(ref, midpoint)).x < crossing.x) lo = midpoint;
        else hi = midpoint;
      }
      const division = (hi + lo) / 2;
      topstitch(j + ' front', part(g, ref, 0, division), front, onFront);
      topstitch(j + ' side', part(g, ref, division, 1), side, onSide);
    }
  }
}

function patchPockets(g: GraphBuilder, front: Surface) {
  const pocket = surface(g, 'Pocket'),
    lining = surface(g, 'Pocket Lining'),
    side = surface(g, 'Side');
  for (let copy = 0; copy < 2; copy++) {
    const label = 'Patch ' + (copy + 1) + ' ';
    const top = pocket.edge(copy, pocket.n - 1),
      liningTop = lining.edge(copy, lining.n - 1);
    const margin = (g.length(top) - 50) / (2 * g.length(top));
    if (margin <= 0) throw Error('The patch pocket mouth cannot accommodate a 50 mm turning gap.');
    g.join(
      label + 'mouth left',
      part(g, top, 0, margin),
      part(g, liningTop, 0, margin),
      patchStep,
      { orientation: 'same' },
    );
    g.join(
      label + 'mouth right',
      part(g, top, 1 - margin, 1),
      part(g, liningTop, 1 - margin, 1),
      patchStep,
      { orientation: 'same' },
    );
    g.join(
      label + 'hand close turning gap',
      part(g, top, margin, 1 - margin),
      part(g, liningTop, margin, 1 - margin),
      patchStep,
      {
        orientation: 'same',
        insertion: 'Leave this span open until the lined pocket is turned; slipstitch it closed.',
      },
    );
    const fold =
      (g.length(pocket.edge(copy, 0)) - g.length(lining.edge(copy, 0))) /
      (2 * g.length(pocket.edge(copy, 0)));
    for (let j = 0; j < pocket.n - 1; j++) {
      const edge = pocket.edge(copy, j);
      if ((j === 0 || j === pocket.n - 2) && fold > 1e-6) {
        const right = j !== 0;
        const upper = right ? part(g, edge, 1 - fold, 1) : part(g, edge, 0, fold);
        const under = right ? part(g, edge, 1 - 2 * fold, 1 - fold) : part(g, edge, fold, 2 * fold);
        g.join(label + 'turned back side ' + j, upper, under, patchStep);
        const body = right ? part(g, edge, 0, 1 - 2 * fold) : part(g, edge, 2 * fold, 1);
        g.join(label + 'lined side ' + j, body, lining.edge(copy, j), patchStep, {
          orientation: 'same',
        });
      } else
        g.join(label + 'lining ' + j, edge, lining.edge(copy, j), patchStep, {
          orientation: 'same',
        });
    }
    attachPatch(g, pocket, front, side, copy, fold);
  }
}

function closeBagSides(
  g: GraphBuilder,
  bag: Surface,
  host: Surface,
  rectangle: Point2D[],
  step: string,
  label: string,
) {
  const fold = catalogAnnotation(bag.p, ['dashed', 'lining'], 1);
  for (const [j, lowerFirst] of [false, true].entries()) {
    const side = bag.edge(0, j * 2);
    const length = g.length(side);
    const top = g.point(side, lowerFirst ? 1 : 0);
    const depth = dist(top, fold[j]);
    if (depth <= 0 || depth * 2 >= length)
      throw Error('Pocket fold or opening height is invalid on ' + bag.p.name);
    const fraction = depth / length;
    const upper = lowerFirst ? part(g, side, 1 - fraction, 1) : part(g, side, 0, fraction);
    const lower = lowerFirst
      ? part(g, side, 1 - 2 * fraction, 1 - fraction)
      : part(g, side, fraction, 2 * fraction);
    const returnEdge = lowerFirst
      ? part(g, side, 0, 1 - 2 * fraction)
      : part(g, side, 2 * fraction, 1);
    const end = j === 0 ? [rectangle[1], rectangle[2]] : [rectangle[0], rectangle[3]];
    g.join(label + ' bag side ' + (j + 1), upper, lower, step);
    g.join(label + ' bag end at slit ' + (j + 1), returnEdge, line(host.p.pieceKey, 0, end), step, {
      overlay: 'b',
      orientation: lowerFirst ? 'opposite' : 'same',
      insertion: 'Catch the small triangle at the clipped end of the pocket opening.',
    });
  }
}

function breastPocket(g: GraphBuilder, front: Surface) {
  const welt = surface(g, 'Chest Pocket Welt'),
    bag = surface(g, 'Chest Pocket Bag');
  const rect = catalogAnnotation(front.p, ['fabric', 'dashed'], 5);
  const lip = line(front.p.pieceKey, 0, [rect[2], rect[3]]);
  g.join('Breast welt left end', welt.edge(0, 0), welt.edge(0, 1), breastStep);
  g.join('Breast welt right end', welt.edge(0, 3), welt.edge(0, 4), breastStep);
  g.join('Breast welt lower lip', welt.edge(0, 2), lip, breastStep, {
    overlay: 'b',
    orientation: 'same',
  });
  g.join('Breast welt folded return', welt.edge(0, 5), lip, breastStep, {
    overlay: 'b',
  });
  g.join('Breast pocket bag lower lip', bag.edge(0, 1), welt.edge(0, 2), breastStep, {
    overlay: 'b',
    orientation: 'same',
  });
  const upper = bag.edge(0, 3);
  const inset = 5 / g.length(upper);
  g.join(
    'Breast bag upper lip',
    part(g, upper, inset, 1 - inset),
    line(front.p.pieceKey, 0, [
      interpolate(rect[0], rect[1], inset),
      interpolate(rect[0], rect[1], 1 - inset),
    ]),
    breastStep,
    { overlay: 'b', orientation: 'same' },
  );
  for (const [start, end] of [
    [0, inset],
    [1 - inset, 1],
  ]) {
    g.finish(part(g, upper, start, end), 'finish', 'Turn upper bag corner inside slit', breastStep);
  }
  closeBagSides(g, bag, front, rect, breastStep, 'Breast');
}

function insidePocket(g: GraphBuilder, front: Surface) {
  const facing = surface(g, 'Front Facing'),
    welt = surface(g, 'Inner Pocket Welt'),
    bag = surface(g, 'Inner Pocket Bag');
  const neck = g.point(front.edge(0, 7), 0),
    facingNeck = g.point(facing.edge(0, 1), 0);
  const rect = catalogAnnotation(front.p, ['fabric', 'dashed'], 6).map((p) =>
    offset(p, neck, facingNeck),
  );
  for (let i = 0; i < 2; i++) {
    const host = line(facing.p.pieceKey, 0, i === 0 ? [rect[0], rect[1]] : [rect[2], rect[3]]);
    for (const j of [0, 2]) {
      const edge = welt.edge(i, j);
      g.join(
        'Inside welt ' + (i + 1) + ' folded end ' + j,
        part(g, edge, 0, 0.5),
        part(g, edge, 0.5, 1),
        insideStep,
      );
    }
    g.join('Inside welt ' + (i + 1) + ' lip', welt.edge(i, 1), host, insideStep, {
      overlay: 'b',
      orientation: i === 0 ? 'opposite' : 'same',
    });
    g.join('Inside welt ' + (i + 1) + ' return', welt.edge(i, 3), host, insideStep, {
      overlay: 'b',
      orientation: i === 0 ? 'same' : 'opposite',
    });
    g.join(
      'Inside bag to welt ' + (i + 1),
      bag.edge(0, i === 0 ? 3 : 1),
      welt.edge(i, 1),
      insideStep,
      { overlay: 'b', orientation: i === 0 ? 'opposite' : 'same' },
    );
  }
  closeBagSides(g, bag, facing, rect, insideStep, 'Inside');
}

export function declareJaegerPockets(g: GraphBuilder) {
  const front = surface(g, 'Front');
  patchPockets(g, front);
  breastPocket(g, front);
  insidePocket(g, front);
}
