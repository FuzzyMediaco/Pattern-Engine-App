import type { ConfirmedDraftSpec, PatternPiece } from '../types/pattern';
import { GraphBuilder, line, type EdgeRef } from './graphBuilder';
import { surface, part, walkBand } from './catalogSurface';
import { catalogAnnotation } from './catalogDrawing';

const prepare = 'Cut and mark the legs',
  rear = 'Construct the back welt pockets',
  pocket = 'Make the side-seam pockets',
  legs = 'Join the legs and crotch',
  waist = 'Attach the elastic casing',
  hem = 'Finish the ankle openings';
export function pacoSteps(pieces: PatternPiece[]) {
  const steps: Array<{ title: string; instruction: string; used: PatternPiece[] }> = [];
  const add = (title: string, instruction: string, ...names: string[]) =>
    steps.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  add(
    prepare,
    'Cut left and right legs, allowing the 30 mm of drafted pull-on clearance at the seat. Transfer the pocket marks, fold lines and seam matches to the fabric. Mark the waist, inseam and outside-leg edges separately.',
  );
  if (pieces.some((p) => p.name === 'Back Pocket Bag'))
    add(
      rear,
      'Fuse each interfacing rectangle to the wrong side of its welt. Press the welt lengthwise. Baste its folded edge to the lower side of the marked opening on the back leg. Position the unfolded bag against the other side and stitch two equal parallel rows between the end marks. Slash through the centre and clip diagonally toward the ends. Turn the welt and bag inward, square and secure each triangular end, then sew the two bag sides. Baste the upper bag layers to the marked waist interval.',
      'Back',
      'Back Pocket Bag',
      'Back Pocket Welt',
      'Back Pocket Welt Interfacing',
    );
  if (pieces.some((p) => p.name === 'Front Pocket Bag'))
    add(
      pocket,
      'Cut both pocket bags on their marked fold. Join each long facing extension on the front and back outseams to opposite halves of the bag opening. Turn the extensions inward at the original side seam. Clip the allowance to the turn points and finish the short returns. Sew the rest of each bag closed and staystitch its top layers into the front waist. Secure the opening ends with bar tacks.',
      'Front',
      'Back',
      'Front Pocket Bag',
    );
  add(
    legs,
    'With right sides together, stitch outside seams above and below the pocket mouths, then the inseams from ankle to fork. Turn one leg right side out and insert it inside the other. Match the inner-leg junction and sew the centre-front and centre-back crotch seam in one pass. Reinforce the fork.',
    'Front',
    'Back',
  );
  add(
    waist,
    'Sew the casing short ends into a ring and leave a small gap in the inner half for threading. Fold in half and join both long edges at the waist, matching centres and sides. Thread elastic, fit it to the wearer, overlap and secure the elastic. Stitch the threading gap shut.',
    'Front',
    'Back',
    'Waistband',
  );
  add(
    hem,
    pieces.some((p) => p.name === 'Cuff')
      ? 'Sew each ankle casing into a ring. Fold and attach it, matching the front and back hem marks. Thread ankle elastic, check it stretches over the heel, then join it and close the gap.'
      : 'Turn the leg hems up to the printed allowance, finish the raw edges and stitch. Check the opened ankle clears the measured heel.',
    'Cuff',
    'Front',
    'Back',
  );
  return steps;
}
export function declarePaco(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const f = surface(g, 'Front'),
    b = surface(g, 'Back'),
    band = surface(g, 'Waistband');
  const bags = g.pieces.some((p) => p.name === 'Front Pocket Bag'),
    cuff = g.pieces.some((p) => p.name === 'Cuff') ? surface(g, 'Cuff') : undefined;
  const fHem = bags ? 5 : 1,
    bWaist = bags ? 7 : 3;
  if (![bWaist + 3, bWaist + 2].includes(b.n) || ![fHem + 5, fHem + 4].includes(f.n)) {
    g.block('Unrecognized Paco leg or crotch outline.');
    return;
  }
  const waists: EdgeRef[] = [];
  for (let i = 0; i < 2; i++) {
    g.join('Inseam ' + (i + 1), f.edge(i, fHem + 1), b.edge(i, 0), legs);
    if (bags) {
      g.join('Upper outseam ' + (i + 1), f.edge(i, 0), b.edge(i, 6), legs);
      g.join('Lower outseam ' + (i + 1), f.edge(i, 4), b.edge(i, 2), legs);
      const bag = surface(g, 'Front Pocket Bag');
      for (let j = 0; j < 2; j++) {
        const copy = 2 * i + j,
          leg = j ? b : f,
          flap = leg.edge(i, j ? 4 : 2),
          andWaist = leg.edge(i, j ? bWaist : f.n - 1);
        const opening = bag.edge(copy, 0),
          t = 1 - g.length(flap) / g.length(opening);
        if (t <= 0 || t >= 1) {
          g.block('The side pocket opening overruns its bag.');
          continue;
        }
        g.join('Pocket facing ' + i + ' ' + j, flap, part(g, opening, t, 1), pocket);
        g.finish(part(g, opening, 0, t), 'finish', 'Finish bag edge above pocket mouth', pocket);
        g.finish(leg.edge(i, j ? 3 : 1), 'finish', 'Enclose upper pocket return', pocket);
        g.finish(leg.edge(i, j ? 5 : 3), 'finish', 'Enclose lower pocket return', pocket);
        g.finish(bag.edge(copy, 3), 'fold', 'Pocket lining fold', prepare, 0);
        const anchored = bag.edge(copy, 4),
          legFrac = g.length(anchored) / g.length(andWaist);
        g.join(
          'Stay pocket to waist ' + i + ' ' + j,
          anchored,
          part(g, andWaist, j ? 0 : 1 - legFrac, j ? legFrac : 1),
          pocket,
          { overlay: 'b', insertion: 'Baste pocket top into the waist seam.' },
        );
      }
      g.join('Pocket bag bowl ' + i, bag.edge(i * 2, 1, 3), bag.edge(i * 2 + 1, 1, 3), pocket);
    } else g.join('Outseam ' + (i + 1), f.edge(i, 0), b.edge(i, 2), legs);
    const ankle = [f.edge(i, fHem), b.edge(i, 1)];
    waists.push(f.edge(i, f.n - 1), b.edge(i, bWaist));
    g.dimension(
      'Flat ankle circumference ' + i,
      s.measurements!.heel * (1 + Number(s.options?.heelEase ?? 5) / 100),
      ankle.map((ref) => ({ ref })),
    );
    g.opening('Leg opening over heel ' + i, ankle, s.measurements!.heel, hem);
    if (cuff) {
      walkBand(g, ankle, cuff.edge(i, 0), 'Ankle casing ' + i, hem);
      g.join('Ankle casing ends ' + i, cuff.edge(i, 1), cuff.edge(i, 3), hem);
      g.finish(cuff.edge(i, 2), 'finish', 'Folded casing return', hem);
    } else
      for (const ref of ankle) g.finish(ref, 'hem', 'Turned ankle hem', hem, 4 * s.seamAllowanceMm);
  }
  g.join('Centre-front rise', f.edge(0, fHem + 2, f.n - 1), f.edge(1, fHem + 2, f.n - 1), legs);
  g.join('Centre-back rise', b.edge(0, bWaist + 1, b.n), b.edge(1, bWaist + 1, b.n), legs);
  walkBand(g, waists, band.edge(0, 0), 'Waist casing', waist);
  g.join('Waist casing ends', band.edge(0, 1), band.edge(0, 3), waist);
  g.finish(band.edge(0, 2), 'finish', 'Casing return', waist);
  g.opening(
    'Unstretched waist over seat',
    waists,
    Math.max(s.measurements!.seat, s.measurements!.hips ?? 0) + 25,
    waist,
  );
  if (!g.pieces.some((p) => p.name === 'Back Pocket Bag')) return;
  const welt = surface(g, 'Back Pocket Welt'),
    backing = surface(g, 'Back Pocket Welt Interfacing'),
    bag = surface(g, 'Back Pocket Bag');
  const slit = catalogAnnotation(b.p, ['fabric', 'lashed'], 1);
  const support = catalogAnnotation(b.p, ['lining', 'lashed'], 3);
  const bagSlit = catalogAnnotation(bag.p, ['lining', 'lashed'], 1);
  const base = welt.edge(0, 1);
  const slitLength = Math.hypot(slit[1].x - slit[0].x, slit[1].y - slit[0].y);
  const ends = (1 - slitLength / g.length(base)) / 2;
  if (ends <= 0 || ends >= 0.5) {
    g.block('The welt has no reinforcement beyond the slit ends.');
    return;
  }
  for (let i = 0; i < 2; i++) {
    const a = i * 2,
      c = a + 1;
    for (let edge = 0; edge < 4; edge++)
      g.join(
        'Fuse welt backing ' + i + ' ' + edge,
        backing.edge(i, edge),
        welt.edge(i, edge),
        rear,
        {
          overlay: 'b',
          insertion: 'Fuse the welt support inside its allowance without stretching.',
        },
      );
    g.join(
      'Sew welt lips ' + i,
      part(g, welt.edge(i, 1), ends, 1 - ends),
      line(b.p.pieceKey, i, slit),
      rear,
    );
    g.join(
      'Sew pocket lining to slit ' + i,
      line(bag.p.pieceKey, a, bagSlit),
      line(b.p.pieceKey, i, slit),
      rear,
    );
    for (const [lo, hi] of [
      [0, ends],
      [1 - ends, 1],
    ])
      g.finish(part(g, welt.edge(i, 1), lo, hi), 'finish', 'Enclose ends of welt', rear);
    for (const k of [0, 2, 3]) g.finish(welt.edge(i, k), 'finish', 'Enclose welt return', rear);
    for (const k of [0, 2])
      g.join('Back pocket side ' + i + ' ' + k, bag.edge(a, k), bag.edge(c, k), rear);
    for (const n of [a, c]) {
      g.finish(bag.edge(n, 1), 'fold', 'Pocket bottom fold', prepare, 0);
      g.join(
        'Stay pocket top to back waist ' + n,
        bag.edge(n, 3),
        line(b.p.pieceKey, i, [support[0], support[3]]),
        rear,
      );
    }
  }
}
