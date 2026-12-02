import type { ConfirmedDraftSpec, PatternPiece, Point2D } from '../types/pattern';
import { GraphBuilder, line } from './graphBuilder';
import { surface, part } from './catalogSurface';

const op = {
  cut: 'Cut and transfer the construction marks',
  topFinish: 'Finish the scooped armhole and outer edges',
  topShoulder: 'Sew the two marked shoulder lines',
  topSide: 'Close the marked side seam',
  detail: 'Embroider the face and close the darts',
  upper: 'Build the upper shell',
  teeth: 'Baste the tooth rows to the mouth',
  jaw: 'Build the lower jaw and belly',
  close: 'Join the two shells and fins',
  stuff: 'Turn, fill and close the shark',
};

export function tamikoHiSteps(id: string, pieces: PatternPiece[], _spec?: ConfirmedDraftSpec) {
  const steps: Array<{ title: string; instruction: string; used: PatternPiece[] }> = [];
  const step = (title: string, instruction: string, ...names: string[]) =>
    steps.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  step(
    op.cut,
    id === 'tamiko'
      ? 'Place both straight fold intervals on the fabric fold shown on the layout, with the grain arrow parallel to the selvedges. Cut one continuous panel. Transfer all three pairs of internal stitching endpoints to both layers. Keep the outer edges at the printed rectangle.'
      : 'Cut the numbered pairs as mirror images. Transfer the mouth centre, tooth limits, tail and fin junctions, turning marks and face details. Use non-fraying felt for the contrasting tooth rows.',
  );
  if (id === 'tamiko') {
    step(
      op.topFinish,
      'Open out the panel. Narrow-hem the curved armhole to the sewing line, clipping the allowance where needed. Keep the outside rectangle at its cut size: use the selvedge or overcast each remaining raw edge without turning it under.',
    );
    step(
      op.topShoulder,
      'Fold the panel on its original fold with right sides together. Pin the two layers at all marked endpoints. Stitch each of the two short shoulder lines between its own pair of marks, securing both ends. Leave the span between their neck endpoints free for the head.',
    );
    step(
      op.topSide,
      'Stitch the long internal line between the underarm and hem marks through both thicknesses. Secure each end. Open out the top, then check head and arm clearance and the chest fit.',
    );
  } else {
    step(
      op.detail,
      'Embroider the eyes and gills on the two body faces while they lie flat. On each body fold the muzzle dart right sides together and stitch its matched legs to the point. Close each of the two belly darts in the same way. Trim bulky allowance and press the darts to one side.',
      'Body',
      'Belly',
    );
    step(
      op.upper,
      'Match one tail half and the convex-root upper fin to each body half at their marked bases. Stitch the paired body halves around the nose and back. Sew the fin-shaped back profile, the tail outline, and the lower tail seam, leaving the marked gap open below the tail.',
      'Body',
      'Tail',
      'Top Of Fin',
    );
    step(
      op.teeth,
      'Centre each felt row between its matching marks on the right side of the mouth. Point the free teeth inward. Baste only the smooth base to the mouth, keeping the individual teeth free.',
      'Mouth',
      'Upper Teeth',
      'Lower Teeth',
    );
    step(
      op.jaw,
      'Join the long straight centre-front edges of the two above-mouth panels. Sew their marked mouth portions to the upper mouth, with the teeth between layers. Sew the lower mouth and remaining jaw edges to the belly at their separate marks. Attach each lower fin base to the jaw and belly at the marked transition.',
      'Above Mouth',
      'Mouth',
      'Belly',
      'Bottom Of Fin',
    );
    step(
      op.close,
      'Lay the upper and lower shells right sides together. Match snout and tail junctions. Sew each belly side to its body panel, each jaw to the corresponding face, and each upper fin perimeter to its lower fin. Backstitch at the fin roots and clip the allowances at tight curves.',
      'Body',
      'Above Mouth',
      'Belly',
      'Top Of Fin',
      'Bottom Of Fin',
    );
    step(
      op.stuff,
      'Turn through the marked gap beneath the tail. Fill the fin tips and tail first, then gradually fill the body. Fold the allowances inward and ladder-stitch the marked gap closed. Check every joint before use.',
      'Body',
    );
  }
  return steps;
}

function tamiko(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const top = surface(g, 'Top'),
    p = top.p,
    marks = p.notches || [];
  if (top.n !== 7 || marks.length !== 5) {
    g.block('The Tamiko fold, armhole or five internal seam endpoints could not be identified.');
    return;
  }
  // FreeSewing sprinkle order: outer shoulder, outer neck, side underarm,
  // armhole-side neck, side hem. The armhole shoulder is part of the perimeter.
  const [outerShoulder, outerNeck, underarm, innerNeck, sideHem] = marks;
  const innerShoulder = g.point(top.edge(0, 2), 0),
    oppositeUnderarm = g.point(top.edge(0, 4), 0);
  const across = (copy: number, a: Point2D, b: Point2D) => line(p.pieceKey, copy, [a, b]);
  for (const c of [0, 1]) {
    for (const i of [1, 4]) g.finish(top.edge(c, i), 'fold', 'Continuous fabric fold', op.cut, 0);
    g.finish(top.edge(c, 2, 4), 'hem', 'Narrow curved armhole hem', op.topFinish, s.seamAllowanceMm);
    for (const i of [0, 5, 6])
      g.finish(top.edge(c, i), 'finish', 'Selvedge or overcast outside edge', op.topFinish, 0);
  }
  for (const [label, a, b, step] of [
    ['Outside shoulder', outerShoulder, outerNeck, op.topShoulder],
    ['Armhole shoulder', innerShoulder, innerNeck, op.topShoulder],
    ['Side seam', underarm, sideHem, op.topSide],
  ] as const)
    g.join(label, across(0, a, b), across(1, a, b), step, { orientation: 'same' });
  const chest = s.options?.draftForHighBust ? s.measurements?.highBust : s.measurements?.chest;
  if (!chest) g.block('Supply the torso circumference used to draft this top.');
  else
    g.dimension('Chest including wearing ease', chest * (1 + Number(s.options?.chestEase ?? 2) / 100), [
      { ref: across(0, underarm, oppositeUnderarm), factor: 2 },
    ]);
  const head = s.measurements?.head;
  if (!head) g.block('Supply the measured head circumference to check the neck opening.');
  else
    g.opening(
      'Head clearance between the shoulder seams',
      [across(0, outerNeck, innerNeck), across(1, outerNeck, innerNeck)],
      head + 25,
      op.topShoulder,
    );
}

function hi(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const body = surface(g, 'Body'),
    tail = surface(g, 'Tail'),
    mouth = surface(g, 'Mouth'),
    face = surface(g, 'Above Mouth'),
    belly = surface(g, 'Belly'),
    upper = surface(g, 'Top Of Fin'),
    lower = surface(g, 'Bottom Of Fin');
  if ([body.n, tail.n, mouth.n, face.n, belly.n, upper.n, lower.n].join() !== '19,5,4,4,10,3,3') {
    g.block('This shark has an unrecognized body, jaw or fin contour.');
    return;
  }
  const gap = body.edge(0, 13),
    n = g.length(gap),
    opening = Math.min(n * 0.5, Math.max(50, n * 0.32));
  const lo = (1 - opening / n) / 2,
    hi = 1 - lo;
  g.join('Dorsal body seam', body.edge(0, 2, 12), body.edge(1, 2, 12), op.upper);
  g.join('Front snout seam', body.edge(0, 18), body.edge(1, 18), op.upper);
  g.join('Tail perimeter', tail.edge(0, 0, 4), tail.edge(1, 0, 4), op.upper);
  for (const [i, a, b] of [
    [1, 0, lo],
    [2, hi, 1],
  ] as const)
    g.join('Under-tail seam ' + i, part(g, gap, a, b), part(g, body.edge(1, 13), a, b), op.upper);
  g.join('Close filled shark', part(g, gap, lo, hi), part(g, body.edge(1, 13), lo, hi), op.stuff);
  g.opening('Under-tail turning opening', [part(g, gap, lo, hi)], 50, op.stuff);
  g.join('Front jaw centre', face.edge(0, 0), face.edge(1, 0), op.jaw);
  g.join('Front belly dart', belly.edge(0, 0), belly.edge(0, 1), op.detail);
  g.join('Rear belly dart', belly.edge(0, 5), belly.edge(0, 6), op.detail);
  for (const c of [0, 1]) {
    const side = (label: string) => label + ' ' + (c + 1);
    g.join(side('Nose dart'), body.edge(c, 0), body.edge(c, 1), op.detail);
    g.join(side('Tail root'), body.edge(c, 12), tail.edge(c, 4), op.upper);
    g.join(side('Upper fin root'), body.edge(c, 15), upper.edge(c, 0), op.upper);
    g.join(side('Jaw to body'), body.edge(c, 16, 18), face.edge(c, 1), op.close);
    g.join(side('Belly side'), body.edge(c, 14), belly.edge(0, c ? 7 : 4), op.close);
    g.join(side('Pectoral fin outline'), upper.edge(c, 1, 3), lower.edge(c, 0, 2), op.close);
    const nose = face.edge(c, 3),
      frontBelly = belly.edge(0, c ? 9 : 2),
      upperLip = mouth.edge(0, c),
      // Upper edges wind corner-to-center then center-to-corner. Lower
      // edges go around the opposite way. Keep both lips of each physical
      // cheek on the same half of the mouth lining.
      lowerLip = mouth.edge(0, 3 - c);
    const mouthFraction = 1 - g.length(upperLip) / g.length(nose),
      lipFraction = g.length(lowerLip) / g.length(frontBelly);
    g.join(side('Upper lip'), part(g, nose, mouthFraction, 1), upperLip, op.jaw);
    g.join(
      side('Lower lip'),
      c ? part(g, frontBelly, 1 - lipFraction, 1) : part(g, frontBelly, 0, lipFraction),
      lowerLip,
      op.jaw,
    );
    g.join(
      side('Cheek to belly'),
      part(g, nose, 0, mouthFraction),
      c ? part(g, frontBelly, 0, 1 - lipFraction) : part(g, frontBelly, lipFraction, 1),
      op.jaw,
    );
    const bottom = lower.edge(c, 2),
      finFraction = 1 - g.length(face.edge(c, 2)) / g.length(bottom);
    g.join(side('Lower fin at jaw'), part(g, bottom, finFraction, 1), face.edge(c, 2), op.jaw);
    g.join(
      side('Lower fin at belly'),
      part(g, bottom, 0, finFraction),
      belly.edge(0, c ? 8 : 3),
      op.jaw,
    );
  }
  for (const [name, begin] of [
    ['Upper Teeth', 0],
    ['Lower Teeth', 2],
  ] as const) {
    const teeth = surface(g, name),
      arc = teeth.edge(0, 0, 2),
      lip = mouth.edge(0, begin, begin + 2);
    const portion = g.length(arc) / g.length(lip);
    g.join(name + ' attachment', arc, part(g, lip, (1 - portion) / 2, (1 + portion) / 2), op.teeth, {
      overlay: 'b',
      insertion: 'Centre the smooth felt base between marks. Baste only this edge.',
    });
    g.finish(teeth.edge(0, 2, teeth.n), 'finish', 'Exposed non-fraying felt teeth', op.teeth, 0);
  }
  // These drafting-system landmark distances are independent of the imported outlines.
  const factor = Number(s.options?.size ?? 100) / 100;
  for (const [label, i, target] of [
    ['Muzzle shaping depth', 0, 117.67274991262845],
    ['Tail root width', 12, 91.32736600274856],
  ] as const) {
    const edge = body.edge(0, i);
    g.dimension(label, target * factor, [
      { ref: line(body.p.pieceKey, 0, [g.point(edge, 0), g.point(edge, 1)]) },
    ]);
  }
}
export function declareTamikoHi(g: GraphBuilder, s: ConfirmedDraftSpec) {
  return s.constructionId === 'tamiko' ? tamiko(g, s) : hi(g, s);
}
