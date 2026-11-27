import svgpath from 'svgpath';
import { svgPathProperties } from 'svg-path-properties';
import type { ConfirmedDraftSpec, PatternPiece } from '../types/pattern';
import { GraphBuilder, line } from './graphBuilder';
import { surface, part } from './catalogSurface';
import { scaleCatalogLength, replaceCatalogCut } from './catalogContours';
const cut = 'Cut eight matched arm pairs',
  shells = 'Sew the crown and underside',
  arms = 'Pair and shape the arms',
  turn = 'Turn, stuff and close the crown';
export function octoplushySteps(pieces: PatternPiece[], s: ConfirmedDraftSpec) {
  const ratio = Number(s.options?.bottomArmReductionPlushy ?? 80);
  const steps = [
    [
      cut,
      'Cut eight upper head-and-arm panels and eight corresponding underside panels, keeping pile direction consistent. Mark all crown, arm root, tip and pairing notches. Embroider the face on the two intended front gores before joining them.',
    ],
    [
      shells,
      'Sew the neighbouring crown gores together from the crown to each marked arm root in order around the head. Leave the marked turning gap in the last seam. Join neighbouring underside panels from their common centre to the arm roots to make the underside star.',
    ],
    [
      arms,
      `Place the two shells right sides together. Sew each underside arm to its matching upper arm, working independently from each root to its tip and matching intermediate marks. The underside seam is ${ratio}% of the upper seam. Ease the longer layer evenly between each pair of marks to shape the curled arms. Clip the inward corners at each root.`,
    ],
    [
      turn,
      'Turn through the marked crown gap, ease each arm out with a blunt tool and stuff the tips first. Distribute filling evenly through the head, then ladder-stitch the gap and secure both ends.',
    ],
  ];
  return steps.map(([title, instruction]) => ({ title, instruction, used: pieces }));
}
function armLength(d: string, start: number, end: number) {
  return new svgPathProperties(d)
    .getParts()
    .filter((s) => s.length > 0.002)
    .slice(start, end)
    .reduce((sum, s) => sum + s.length, 0);
}
export function prepareOctoplushy(pieces: PatternPiece[], s: ConfirmedDraftSpec) {
  if ((s.options?.type ?? 'octoplushy') !== 'octoplushy') return;
  const outer = pieces.find((p) => p.name === 'Head Section1'),
    lower = pieces.find((p) => p.name === 'Arm Section1');
  if (!outer || !lower) return;
  replaceCatalogCut(outer, s.seamAllowanceMm);
  // The native option controls axial arm length only; tip curvature otherwise leaves
  // several mm of additional unallocated ease. Develop the underside to the requested
  // stitch-line ratio while retaining native arm width, root landmarks and rounded tips.
  const goal =
    (armLength(outer.pathD, 3, 5) * Number(s.options?.bottomArmReductionPlushy ?? 80)) / 100;
  let lo = 0.1,
    hi = 3;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (armLength(svgpath(lower.pathD).scale(1, mid).toString(), 1, 3) < goal) lo = mid;
    else hi = mid;
  }
  scaleCatalogLength(lower, (lo + hi) / 2, s.seamAllowanceMm);
}
export function declareOctoplushy(g: GraphBuilder, s: ConfirmedDraftSpec) {
  if ((s.options?.type ?? 'octoplushy') !== 'octoplushy') {
    g.block(
      'The squid and long octopus variants need their separate eye, fin and tentacle topology verified.',
    );
    return;
  }
  const head = surface(g, 'Head Section1'),
    low = surface(g, 'Arm Section1'),
    ratio = Number(s.options?.bottomArmReductionPlushy ?? 80) / 100;
  if (head.n !== 10 || low.n !== 6) {
    g.block(
      'The printed upper/underside contours do not expose the expected arm and crown landmarks.',
    );
    return;
  }
  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8,
      left = head.edge(i, 0, 3),
      right = head.edge(next, 7, 10);
    if (i !== 7) g.join('Crown gore ' + (i + 1), left, right, shells);
    else {
      const a = 0.2,
        lo = part(g, left, a, 0.75),
        b = part(g, right, 0.25, 1 - a);
      g.join('Crown above opening', part(g, left, 0, a), part(g, right, 1 - a, 1), shells);
      g.join('Crown below opening', part(g, left, 0.75, 1), part(g, right, 0, 0.25), shells);
      g.join('Ladder-stitch crown opening', lo, b, turn);
      g.opening('Turning and stuffing gap', [lo], 50, turn);
    }
    g.join('Star underside ' + (i + 1), low.edge(i, 0), low.edge(next, 5), shells);
    for (const [k, top, under] of [
      [0, head.edge(i, 3, 5), low.edge(i, 1, 3)],
      [1, head.edge(i, 5, 7), low.edge(i, 3, 5)],
    ] as const)
      g.join('Arm ' + (i + 1) + ' side ' + (k + 1), under, top, arms, {
        easeRatio: ratio,
        insertion: `Distribute the ${ratio * 100}% underside at the printed arm marks.`,
      });
  }
  const l = g.point(head.edge(0, 1), 0),
    r = g.point(head.edge(0, 9), 0);
  g.dimension(
    'Eight equatorial gores at the selected head circumference',
    (400 * Number(s.options?.size ?? 100)) / 100,
    [{ ref: line(head.p.pieceKey, 0, [l, r]), factor: 8 }],
  );
}
