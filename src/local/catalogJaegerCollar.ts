import { part, surface } from './catalogSurface';
import { GraphBuilder, line } from './graphBuilder';

const step = 'Shape and set the two-part collar';
type Surface = ReturnType<typeof surface>;

/** A path along the middle of each layer for hand-basting the canvas to the collar felt. */
function bastingLine(g: GraphBuilder, layer: Surface) {
  const across = (neckEdge: number, outerEdge: number, t: number) => {
    const neck = g.point(layer.edge(0, neckEdge), t);
    const outer = g.point(layer.edge(0, outerEdge), 1 - t);
    return { x: (neck.x + outer.x) / 2, y: (neck.y + outer.y) / 2 };
  };
  const points = [
    across(1, 4, 0.8),
    across(1, 4, 0.4),
    across(1, 4, 0),
    across(0, 5, 0.6),
    across(0, 5, 0.2),
  ];
  return line(layer.p.pieceKey, 0, points);
}

export function declareJaegerCollar(g: GraphBuilder) {
  const upper = surface(g, 'Collar');
  const stand = surface(g, 'Collar Stand');
  const felt = surface(g, 'Under Collar');
  const canvas = surface(g, 'Under Collar canvas');
  const front = surface(g, 'Front'),
    facing = surface(g, 'Front Facing');
  const back = surface(g, 'Back'),
    lining = surface(g, 'Back lining');
  if (stand.n !== 6 || upper.n !== 8 || felt.n !== 8 || canvas.n !== 8) {
    g.block('The selected collar has unfamiliar stand, gorge or fall boundaries.');
    return;
  }
  for (const layer of [upper, stand, felt, canvas]) {
    if (layer.p.cutQty !== 1 || layer.p.cutOnFold) {
      g.block('Each tailored collar layer must be cut once at its full width.');
      return;
    }
  }
  // Both symmetric halves are drawn in the native seam. The dashed internal
  // roll line is used to shape the upper collar, never to fold its cut template.
  g.join('Stand to upper collar, left half', stand.edge(0, 3), upper.edge(0, 0), step);
  g.join('Stand to upper collar, right half', stand.edge(0, 4), upper.edge(0, 7), step);

  g.join(
    'Baste and pad-stitch collar canvas to felt',
    bastingLine(g, canvas),
    bastingLine(g, felt),
    step,
    {
      orientation: 'same',
      insertion:
        'Align centre backs and baste through both layers. Pad-stitch the canvas while holding the collar in its rolled shape.',
    },
  );
  g.finish(
    canvas.edge(0, 0, canvas.n),
    'finish',
    'Trim the canvas to the felt stitch line with no extra allowance',
    step,
    0,
  );

  for (const copy of [0, 1]) {
    const place = copy === 0 ? 'right' : 'left';
    // Right lower arc starts at its gorge; the left arc starts at centre back.
    // Walk to the shoulder using a separate body interval. Any discrepancy is
    // retained in the length of the remaining join and checked by the graph.
    for (const [layer, bodyFront, neckEdge, bodyBack, name] of [
      [felt, front, 7, back, 'Felt to shell'],
      [stand, facing, 1, lining, 'Stand to facing and lining'],
    ] as const) {
      const arc = layer.edge(0, copy);
      const foreNeck = bodyFront.edge(copy, neckEdge),
        backNeck = bodyBack.edge(copy, 6);
      const split = g.length(copy === 0 ? foreNeck : backNeck) / g.length(arc);
      if (!(split > 0 && split < 1)) {
        g.block(place + ' shoulder does not fall within the drafted collar neckline.');
        continue;
      }
      const frontPart = part(g, arc, copy === 0 ? 0 : split, copy === 0 ? split : 1);
      const backPart = part(g, arc, copy === 0 ? split : 0, copy === 0 ? 1 : split);
      g.join(name + ', ' + place + ' front neck', frontPart, foreNeck, step, {
        orientation: copy === 0 ? 'opposite' : 'same',
      });
      g.join(name + ', ' + place + ' back neck', backPart, backNeck, step, {
        orientation: copy === 0 ? 'same' : 'opposite',
      });
    }

    const orientation = copy === 0 ? 'opposite' : 'same';
    g.join(
      'Undercollar to ' + place + ' lapel gorge',
      felt.edge(0, copy === 0 ? 7 : 2),
      front.edge(copy, 8),
      step,
      { orientation },
    );
    // The short stand end and the upper-collar gorge together occupy the facing gorge.
    const gorge = facing.edge(copy, 2);
    const standEnd = stand.edge(0, copy === 0 ? 5 : 2);
    const junction = g.length(standEnd) / g.length(gorge);
    if (!(junction > 0 && junction < 1)) {
      g.block('The collar stand end cannot fit the ' + place + ' facing gorge.');
      continue;
    }
    g.join(place + ' stand end to facing gorge', standEnd, part(g, gorge, 0, junction), step, {
      orientation,
    });
    g.join(
      place + ' upper collar to facing gorge',
      upper.edge(0, copy === 0 ? 6 : 1),
      part(g, gorge, junction, 1),
      step,
      { orientation },
    );
  }

  const fall = [
    'left collar point',
    'left outer collar',
    'right outer collar',
    'right collar point',
  ];
  for (const [index, name] of fall.entries()) {
    g.join(
      'Fell ' + name + ' to undercollar',
      upper.edge(0, 2 + index),
      felt.edge(0, 3 + index),
      step,
      { orientation: 'same' },
    );
  }
}
