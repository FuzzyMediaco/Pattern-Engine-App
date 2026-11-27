import type { ConfirmedDraftSpec, Point2D } from '../types/pattern';
import { GraphBuilder, line, type EdgeRef } from './graphBuilder';
import { surface, part } from './catalogSurface';
import { catalogAnnotation } from './catalogDrawing';
import { profiledShirt, shirtSteps as S } from './simonOperations';

/** The long-sleeve, integral front bands, full yoke and angled barrel cuff have
 * independent seam maps. Other native style options remain experimental. */
export function declareSimon(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const o = s.options || {},
    m = s.measurements!;
  if (!profiledShirt(s)) {
    g.block('The selected cuff, hem, front band or yoke variant has a different native seam map.');
    return;
  }
  const faces = ['Front Right', 'Front Left'].map((n) => surface(g, n));
  const b = surface(g, 'Back'),
    y = surface(g, 'Yoke'),
    sl = surface(g, 'Sleeve'),
    c = surface(g, 'Collar'),
    st = surface(g, 'Collar Stand');
  const cf = surface(g, 'Cuff'),
    tower = surface(g, 'Sleeve Placket Overlap'),
    binding = surface(g, 'Sleeve Placket Underlap');
  const under = g.pieces.some((p) => p.name === 'Undercollar') ? surface(g, 'Undercollar') : undefined;
  if (
    !under ||
    b.n !== 9 ||
    y.n !== 8 ||
    faces.some((f) => f.n !== 12) ||
    sl.n !== 13 ||
    c.n !== 8 ||
    under.n !== 7 ||
    st.n !== 12 ||
    cf.n !== 6 ||
    tower.n !== 8 ||
    binding.n !== 4
  ) {
    g.block(
      'The selected shirt does not expose the profiled trim, cuff-pleat, yoke or bodice geometry.',
    );
    return;
  }
  const necks: EdgeRef[] = [],
    chest: { ref: EdgeRef }[] = [],
    waist: { ref: EdgeRef; factor?: number }[] = [];
  const pair = (label: string, a: EdgeRef, b: EdgeRef, step: string) => g.join(label, a, b, step);
  // Interfacing is laminated over the complete matching fabric surface before construction.
  for (const [p, copies] of [
    [c, [0]],
    [under, [0]],
    [st, [0, 1]],
    [cf, [0, 2]],
  ] as const) {
    const fuse = surface(g, p.p.name + ' interfacing');
    copies.forEach((copy, j) =>
      g.join('Fuse ' + p.p.name + ' ' + (j + 1), fuse.edge(j, 0, fuse.n), p.edge(copy, 0, p.n), S.fuse, {
        overlay: 'b',
        orientation: 'same',
      }),
    );
  }
  for (let i = 0; i < 2; i++) {
    const side = i + 1,
      f = faces[i],
      yokeBack = i ? 7 : 0,
      shoulder = i ? 5 : 2,
      scye = i ? 6 : 1,
      yn = i ? 4 : 3;
    const standNeck = i ? st.edge(0, 0, 2) : st.edge(0, 10, 12),
      standEnd = i ? 2 : 9;
    const collarNeck = i ? c.edge(0, 0) : c.edge(0, 7),
      underNeck = i ? under.edge(0, 0) : under.edge(0, 6);
    for (const [ply, step] of [
      [0, S.back],
      [1, S.back],
    ] as const)
      g.join(
        'Back yoke ' + side + ' layer ' + (ply + 1),
        y.edge(ply, yokeBack),
        b.edge(i, 7),
        step,
        ply ? { overlay: 'b' } : {},
      );
    for (const ply of [0, 1])
      g.join(
        'Shoulder ' + side + ' layer ' + (ply + 1),
        y.edge(ply, shoulder),
        f.edge(0, 7),
        S.shoulder,
        ply ? { overlay: 'b' } : {},
      );
    g.finish(b.edge(i, 8), 'fold', 'Uncut centre-back fold', S.cut, 0);
    pair('Flat-felled body side ' + side, f.edge(0, 1, 4), b.edge(i, 1, 4), S.side);
    pair('Flat-felled sleeve underarm ' + side, sl.edge(i, 0), sl.edge(i, 6), S.side);
    const fNeck = f.edge(0, 8),
      yNeck = y.edge(0, yn);
    // The stand meets the neckline from centre back to centre front on one side,
    // and in the opposite walk direction on the other.
    const neckLength = g.length(yNeck) + g.length(fNeck);
    const nfrac = (i ? g.length(yNeck) : g.length(fNeck)) / neckLength;
    const ynBand = part(g, standNeck, i ? 0 : nfrac, i ? nfrac : 1),
      fnBand = part(g, standNeck, i ? nfrac : 0, i ? 1 : nfrac);
    pair('Set stand to yoke ' + side, ynBand, yNeck, S.neck);
    g.join('Enclose inside yoke neck ' + side, y.edge(1, yn), ynBand, S.neck, {
      overlay: 'b',
    });
    pair('Set stand to front neck ' + side, fnBand, fNeck, S.neck);
    const outerExtension = g.length(st.edge(0, standEnd)),
      flatTop = f.edge(0, 9),
      frac = outerExtension / g.length(flatTop);
    if (frac <= 0 || frac >= 1) {
      g.block('The folded button band does not fit its stand extension.');
      return;
    }
    pair('Folded placket end to stand ' + side, part(g, flatTop, 0, frac), st.edge(0, standEnd), S.neck);
    g.finish(part(g, flatTop, frac, 1), 'finish', 'Turned-back top of button band', S.front);
    g.finish(f.edge(0, 10), 'opening', 'Button-front opening', S.front);
    g.finish(f.edge(0, 11), 'hem', 'Turned-back hem end of button band', S.hem);
    g.finish(f.edge(0, 0), 'hem', 'Curved front hem', S.hem, 3 * s.seamAllowanceMm);
    g.finish(b.edge(i, 0), 'hem', 'Back hem', S.hem, 3 * s.seamAllowanceMm);
    for (const [n, [inner, outer]] of [
      [i ? st.edge(1, 0, 2) : st.edge(1, 10, 12), standNeck],
      [st.edge(1, standEnd), st.edge(0, standEnd)],
    ].entries())
      g.join('Inside stand topstitch ' + side + ' ' + (n + 1), inner, outer, S.neck, { overlay: 'b' });
    necks.push(standNeck);
    const ck = i ? st.edge(0, 4, 6) : st.edge(0, 6, 8),
      inside = i ? st.edge(1, 4, 6) : st.edge(1, 6, 8);
    const freeFrac = (m.neck * Number(o.collarGap ?? 2.5)) / 200 / g.length(ck);
    if (freeFrac <= 0 || freeFrac >= 1) {
      g.block('Collar gap needs a separate stand-end map for these options.');
      return;
    }
    const cwLo = i ? freeFrac : 0,
      cwHi = i ? 1 : 1 - freeFrac,
      gapLo = i ? 0 : 1 - freeFrac,
      gapHi = i ? freeFrac : 1;
    pair('Collar to outer stand ' + side, collarNeck, part(g, ck, cwLo, cwHi), S.stand);
    pair('Undercollar to inside stand ' + side, underNeck, part(g, inside, cwLo, cwHi), S.stand);
    pair(
      'Gap before collar point ' + side,
      part(g, ck, gapLo, gapHi),
      part(g, inside, gapLo, gapHi),
      S.stand,
    );
    const rounded = i ? 3 : 8;
    pair('Turn rounded end of stand ' + side, st.edge(0, rounded), st.edge(1, rounded), S.stand);
    const arms = [b.edge(i, 4, 7), y.edge(0, scye), f.edge(0, 4, 7)],
      cap = sl.edge(i, 1, 6);
    const armLength = arms.reduce((n, r) => n + g.length(r), 0),
      ratio = 1 + Number(o.sleevecapEase ?? 0) / 100;
    let walked = 0;
    arms.forEach((arm, j) => {
      const from = walked / armLength;
      walked += g.length(arm);
      const segment = part(g, cap, from, j === 2 ? 1 : walked / armLength);
      g.join(
        'Set sleeve ' + side + ' ' + ['back', 'yoke', 'front'][j],
        segment,
        arm,
        S.sleeve,
        ratio === 1
          ? {}
          : {
              easeRatio: ratio,
              insertion:
                'Distribute the selected ' +
                Number(o.sleevecapEase) +
                '% sleeve-cap ease between pitch marks.',
            },
      );
      if (j === 1)
        g.join('Hold inner yoke at armhole ' + side, y.edge(1, scye), arm, S.sleeve, { overlay: 'b' });
    });
    g.dimension('Complete ' + side + ' sleeve cap minus eased armhole', 0, [
      { ref: cap },
      ...arms.map((ref) => ({ ref, factor: -ratio })),
    ]);
    const slitStart = g.point(sl.edge(i, 8), 0),
      slitLen = (m.shoulderToWrist * Number(o.sleevePlacketLength ?? 25)) / 100;
    const slit = line(sl.p.pieceKey, i, [slitStart, { x: slitStart.x, y: slitStart.y - slitLen }]);
    pair('Attach narrow sleeve binding ' + side, binding.edge(i, 0), slit, S.placket);
    pair('Attach sleeve tower ' + side, tower.edge(i, 6), slit, S.placket);
    for (const k of [1, 2, 3])
      g.finish(binding.edge(i, k), 'finish', 'Underlap folded return and ends', S.placket);
    g.finish(tower.edge(i, 0, 6), 'finish', 'Fold and edgestitch the sleeve tower', S.placket);
    g.finish(tower.edge(i, 7), 'finish', 'Baste lower tower edge into the wrist', S.placket);
    for (const k of [9, 11])
      g.finish(sl.edge(i, k), 'fold', 'Knife pleat intake at the cuff', S.pleat, s.seamAllowanceMm);
    // Begin at the slit and walk chronologically around the closed sleeve tube.
    const sewn = [8, 10, 12, 7].map((k) => sl.edge(i, k));
    const cuffEdge = cf.edge(2 * i, 1),
      available = g.length(cuffEdge);
    let consumed = 0;
    sewn.forEach((r, j) => {
      const begin = consumed / available;
      consumed += g.length(r);
      const end = j === 3 ? 1 : consumed / available;
      if (begin < 0 || begin >= 1 || end > 1) {
        g.block('The sleeve after pleating exceeds the cut cuff.');
        return;
      }
      pair('Set wrist to cuff ' + side + ' ' + (j + 1), part(g, cuffEdge, begin, end), r, S.cuff);
    });
    g.join('Fold inner cuff over wrist ' + side, cf.edge(2 * i + 1, 1), cuffEdge, S.cuff, {
      overlay: 'b',
    });
    for (const k of [0, 2, 3, 4, 5])
      pair('Turn cuff ' + side + ' edge ' + (k + 1), cf.edge(2 * i, k), cf.edge(2 * i + 1, k), S.cuff);
    for (const [panel, copy] of [
      [f, 0],
      [b, i],
    ] as const) {
      const cp = g.point(panel.edge(copy, 4), 0),
        c0 = g.point(panel.edge(copy, 0), 0);
      const wp = g.point(panel.edge(copy, 3), 0);
      const cross = (p: Point2D) => line(panel.p.pieceKey, copy, [p, { x: c0.x, y: p.y }]);
      chest.push({ ref: cross(cp) });
      waist.push({ ref: cross(wp) });
    }
    const [dart] = b.p.darts;
    if (dart)
      waist.push({
        ref: line(b.p.pieceKey, i, [dart.leg1, dart.leg2]),
        factor: -1,
      });
  }
  pair('Turn right collar point', c.edge(0, 1), under.edge(0, 1), S.collar);
  pair('Turn left collar point', c.edge(0, 6), under.edge(0, 5), S.collar);
  pair('Roll outside collar edge', c.edge(0, 2, 6), under.edge(0, 2, 5), S.collar);
  const wristButtonSpacing = catalogAnnotation(cf.p, ['simon-wrist-fit'], 1);
  g.dimension(
    'Wrist circumference at the standard cuff button',
    m.wrist * (1 + Number(o.cuffEase ?? 20) / 100),
    [{ ref: line(cf.p.pieceKey, 0, wristButtonSpacing) }],
  );
  g.dimension('Shirt chest at underarm', m.chest * (1 + Number(o.chestEase ?? 15) / 100), chest);
  g.dimension('Shaped waist after sewing darts', m.waist * (1 + Number(o.waistEase ?? 15) / 100), waist);
  g.dimension(
    'Collar stand at the centre-front closure line',
    m.neck * (1 + Number(o.collarEase ?? 2) / 100),
    necks.map((ref) => ({ ref })),
  );
  g.opening('Full-length button-front opening', [faces[0].edge(0, 10)], m.hpsToWaistBack, S.front);
}
