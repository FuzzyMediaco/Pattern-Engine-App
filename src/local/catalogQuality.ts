import type { ConfirmedDraftSpec, PatternPiece } from '../types/pattern';
import { GraphBuilder, line, rim, type EdgeRef } from './graphBuilder';
import { surface, part, walkBand } from './catalogSurface';
import { op } from './catalogOperations';
import { panelEdges } from './panelJoins';

import { declareOctoplushy } from './catalogOctoplushy';
import { declareSimon } from './simonGraph';
import { declareTamikoHi } from './catalogTamikoHi';
import { buildJaeger } from './catalogJaeger';
import { declareHugo } from './catalogHugo';
import { declarePaco } from './catalogPaco';
const stepsForPanel = 'Finish the designated panel edges';
export { stepsForPanel };
function kimono(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const f = surface(g, 'Front'),
    b = surface(g, 'Back'),
    sl = surface(g, 'Sleeve'),
    band = surface(g, 'Front and neck band'),
    belt = surface(g, 'Tie belt');
  g.separateItem(belt.p.pieceKey);
  const neck: EdgeRef[] = [];
  for (let i = 0; i < 2; i++) {
    const halfSleeve = g.length(sl.edge(i, 3)) / 2;
    const frac = halfSleeve / g.length(f.edge(i, 2));
    g.join('Shoulder ' + (i + 1), f.edge(i, 1), b.edge(i, 1), op.shoulder);
    g.join(
      'Front sleeve insertion ' + (i + 1),
      part(g, f.edge(i, 2), 0, frac),
      part(g, sl.edge(i, 3), 0, 0.5),
      op.robeSleeve,
    );
    g.join(
      'Back sleeve insertion ' + (i + 1),
      part(g, b.edge(i, 2), 0, frac),
      part(g, sl.edge(i, 3), 0.5, 1),
      op.robeSleeve,
    );
    g.join(
      'Body side ' + (i + 1),
      part(g, f.edge(i, 2), frac, 1),
      part(g, b.edge(i, 2), frac, 1),
      op.side,
    );
    g.join('Sleeve underarm ' + (i + 1), sl.edge(i, 0), sl.edge(i, 2), op.side);
    g.finish(sl.edge(i, 1), 'hem', 'Sleeve hem', op.robeBelt, s.seamAllowanceMm);
    g.finish(f.edge(i, 3), 'hem', 'Front hem', op.robeBelt, s.seamAllowanceMm);
    g.finish(b.edge(i, 3), 'hem', 'Back hem', op.robeBelt, s.seamAllowanceMm);
    g.finish(b.edge(i, 4), 'fold', 'Centre-back fold', op.prep, 0);
  }
  neck.push(f.edge(0, 4), f.edge(0, 0), b.edge(0, 0), b.edge(1, 0), f.edge(1, 0), f.edge(1, 4));
  walkBand(g, neck, band.edge(0, 1), 'Collar and front band', op.robeBand);
  g.finish(
    band.edge(0, 3),
    'finish',
    'Enclose collar attachment seam with topstitching',
    op.robeBand,
  );
  for (const i of [0, 2]) g.finish(band.edge(0, i), 'finish', 'Finish band end', op.robeBand);
  g.join('Turn belt tube', belt.edge(0, 1), belt.edge(0, 3), op.robeBelt);
  for (const i of [0, 2]) g.finish(belt.edge(0, i), 'finish', 'Turn under belt end', op.robeBelt);
  const body = s.measurements!;
  g.dimension(
    'Robe chest/hip circumference excluding wrap overlap',
    Math.max(body.chest, body.hips) + Number(s.options?.ease ?? 180),
    [{ ref: b.edge(0, 3), factor: 4 }],
  );
  g.dimension('Finished robe length', body.garmentLength, [{ ref: f.edge(0, 2) }]);
}
function gloves(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const { p } = surface(g, 'Glove');
  g.separateItem(p.pieceKey, 2);
  const end = g.n(p.pieceKey) - 1;
  for (let i = 0; i < 4; i += 2) {
    const r = (copy: number, a: number, b: number) => rim(p.pieceKey, copy, a, b);
    g.join('Hand and finger perimeter ' + (i / 2 + 1), r(i, 0, end), r(i + 1, 0, end), op.glove);
    for (const copy of [i, i + 1])
      g.finish(
        r(copy, end, end + 1),
        'opening',
        'Bound wrist opening',
        op.wrist,
        s.seamAllowanceMm,
      );
    g.opening(
      'Relaxed wrist clears the hand ' + (i / 2 + 1),
      [r(i, end, end + 1), r(i + 1, end, end + 1)],
      s.measurements!.hand,
      op.wrist,
    );
    g.dimension(
      'Hand width plus ease, pair ' + (i / 2 + 1),
      s.measurements!.hand + Number(s.options?.ease ?? 6),
      [{ ref: r(i, end, end + 1), factor: 2 }],
    );
  }
}

function sandy(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const sk = surface(g, 'Skirt'),
    band = surface(g, 'Waistband');
  if (sk.n !== 6 || band.n !== 4) {
    g.block(
      'This skirt configuration requires an independently described waistband or fold topology.',
    );
    return;
  }
  const total = sk.p.cutQty * 2,
    waist: EdgeRef[] = [];
  for (let i = 0; i < total; i++) {
    g.finish(sk.edge(i, 0, 2), 'hem', 'Curved skirt hem', op.skirtHem);
    g.finish(sk.edge(i, 5), 'fold', 'Panel centre on the fold', op.prep, 0);
    waist.push(sk.edge(i, 3, 5));
  }
  for (let n = 0; n < sk.p.cutQty; n++) {
    const a = sk.edge(2 * n, 2),
      b = sk.edge((2 * n + total - 1) % total, 2);
    if (n === 0) {
      const fraction = Math.min(220, g.length(a) * 0.5) / g.length(a);
      const stop = 1 - fraction;
      g.join('Side seam below zip', part(g, a, 0, stop), part(g, b, 0, stop), op.skirtSide);
      const za = part(g, a, stop, 1),
        zb = part(g, b, stop, 1);
      g.finish(za, 'opening', 'Zipper tape left', op.skirtZip);
      g.finish(zb, 'opening', 'Zipper tape right', op.skirtZip);
      g.opening(
        'Waist with zipper open',
        [...waist, za, zb],
        s.measurements!.hips + 25,
        op.skirtZip,
      );
    } else g.join('Skirt panel join ' + n, a, b, op.skirtSide);
  }
  const body = s.measurements!,
    target = (body.waist + body.hips) / 2;
  const bandLong = band.edge(0, 1);
  const coverage = target / g.length(bandLong);
  if (coverage >= 1) {
    g.block('The waistband lacks its closure extension.');
    return;
  }
  walkBand(g, waist, part(g, bandLong, 0, coverage), 'Waistband to skirt', op.skirtBand);
  g.finish(part(g, bandLong, coverage, 1), 'finish', 'Button overlap', op.skirtBand);
  for (const i of [0, 2, 3])
    g.finish(band.edge(0, i), 'finish', 'Enclosed waistband edge', op.skirtBand);
  g.dimension(
    'Waist at midpoint between waist and hip',
    target,
    waist.map((ref) => ({ ref })),
  );
  const fraction = Number(s.options?.lengthBonus ?? 50) / 100;
  g.dimension(
    'Length including finished band',
    (body.waistToFloor - body.waistToHips / 2) * fraction,
    [{ ref: sk.edge(0, 2) }, { ref: band.edge(0, 0), factor: 0.5 }],
  );
}
function tee(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const sweat = s.constructionId === 'sven';
  const f = surface(g, 'Front'),
    b = surface(g, 'Back'),
    sl = surface(g, 'Sleeve'),
    nb = surface(g, 'Neckband');
  if (f.n !== (sweat ? 8 : 7) || b.n !== f.n || sl.n !== 8) {
    g.block('The selected shoulder or sleeve topology is unfamiliar.');
    return;
  }
  const details = g.pieces.find((p) => p.name === 'Back opening binding');
  const binding = details ? surface(g, 'Back opening binding') : undefined;
  const neck: EdgeRef[] = [],
    hems: EdgeRef[] = [],
    slits: EdgeRef[] = [];
  const capStart = sweat ? 1 : 2,
    capEnd = capStart + 5;
  for (let i = 0; i < 2; i++) {
    const fore = f.edge(i, 2, f.n - 3),
      hind = b.edge(i, 2, b.n - 3),
      cap = sl.edge(i, capStart, capEnd);
    const shoulder = g.length(fore) / g.length(cap);
    g.join('Shoulder ' + (i + 1), f.edge(i, f.n - 3), b.edge(i, b.n - 3), op.shoulder);
    if (shoulder > 0 && shoulder < 1) {
      g.join('Front sleeve cap ' + (i + 1), fore, part(g, cap, 0, shoulder), op.sleeve, {
        orientation: 'same',
        insertion: 'Match the front underarm and the marked shoulder junction.',
      });
      g.join('Back sleeve cap ' + (i + 1), hind, part(g, cap, shoulder, 1), op.sleeve, {
        orientation: 'opposite',
        insertion: 'Match the marked shoulder junction and the back underarm.',
      });
    } else g.block('The front armhole is longer than the full sleeve cap.');
    g.join('Body side ' + (i + 1), f.edge(i, 1), b.edge(i, 1), op.side);
    g.join('Sleeve underarm ' + (i + 1), sl.edge(i, capStart - 1), sl.edge(i, capEnd), op.side);
    g.finish(f.edge(i, f.n - 1), 'fold', 'Centre-front fold', op.prep, 0);
    const fold = b.edge(i, b.n - 1);
    if (binding) {
      const half = g.length(binding.edge(0, 0)) / 2;
      const end = half / g.length(fold);
      slits.push(part(g, fold, 0, end));
      g.join(
        'Back slash binding ' + (i + 1),
        part(g, fold, 0, end),
        part(g, binding.edge(0, 0), i / 2, (i + 1) / 2),
        op.keyhole,
      );
      g.finish(part(g, fold, end, 1), 'fold', 'Centre back below keyhole', op.prep, 0);
    } else g.finish(fold, 'fold', 'Centre-back fold', op.prep, 0);
    neck.push(f.edge(i, f.n - 2), b.edge(i, b.n - 2));
    hems.push(f.edge(i, 0), b.edge(i, 0));
  }
  if (binding) {
    for (const i of [1, 2, 3])
      g.finish(binding.edge(0, i), 'finish', 'Binding return and short ends', op.keyhole);
    for (const i of [1, 3]) g.finish(nb.edge(0, i), 'opening', 'Button and loop end', op.neck);
  } else g.join('Neckband short ends', nb.edge(0, 1), nb.edge(0, 3), op.neck);
  const ordered = [neck[1], neck[0], neck[2], neck[3]];
  walkBand(
    g,
    ordered,
    nb.edge(0, 0),
    'Neckband stretch join',
    op.neck,
    Number(s.options?.neckbandRatio ?? 90) / 100,
  );
  g.finish(nb.edge(0, 2), 'finish', 'Enclose neckline with second band layer', op.neck);
  const head = s.measurements?.head;
  if (!head || head < 250 || head > 850)
    g.block('Enter a measured head circumference to check the neck opening.');
  else g.opening('Relaxed pull-over head clearance', [nb.edge(0, 0), ...slits], head + 25, op.neck);
  const chest = s.measurements!.chest,
    ease = Number(s.options?.chestEase ?? (sweat ? 15 : 12)) / 100;
  const widthRefs = [f, b].map((surface) => {
    const outer = g.point(surface.edge(0, 2), 0),
      atFold = g.point(surface.edge(0, surface.n - 1), 0);
    return { ref: line(surface.p.pieceKey, 0, [{ x: atFold.x, y: outer.y }, outer]), factor: 2 };
  });
  g.dimension('Chest including wearing ease', chest * (1 + ease), widthRefs);
  const body = s.measurements!;
  const hip = sweat ? body.hips : Math.max(body.hips, body.waist);
  g.dimension(
    'Body hem before ribbing or turning',
    hip * (sweat ? 1.08 : 1.18),
    hems.map((ref) => ({ ref })),
  );
  if (!sweat) {
    const bodyLength =
      (body.hpsToWaistBack + body.waistToHips) * (1 + Number(s.options?.lengthBonus ?? 15) / 100);
    g.dimension(
      'Centre front from neck seam to finished hem',
      bodyLength - body.hpsToWaistBack * 0.25,
      [{ ref: f.edge(0, f.n - 1) }],
    );
  }
  if (!sweat) {
    for (const h of hems) g.finish(h, 'hem', 'Body hem', op.hem, 3 * s.seamAllowanceMm);
    for (const i of [0, 1])
      g.finish(sl.edge(i, 0), 'hem', 'Sleeve hem', op.hem, 3 * s.seamAllowanceMm);
    return;
  }
  const wb = surface(g, 'Waistband'),
    cuff = surface(g, 'Cuff');
  // From centre front the quarter hems walk through the left side, centre
  // back and right side in order. Adjacent front copies meet at the fold.
  walkBand(g, [hems[0], hems[1], hems[3], hems[2]], wb.edge(0, 0), 'Bottom ribbing', op.band, 0.85);
  g.join('Waistband short ends', wb.edge(0, 1), wb.edge(0, 3), op.band);
  g.finish(wb.edge(0, 2), 'finish', 'Folded waistband return', op.band);
  for (const i of [0, 1]) {
    g.join('Cuff to wrist ' + (i + 1), cuff.edge(i, 0), sl.edge(i, 7), op.band, {
      easeRatio: 0.85,
      insertion: 'Stretch ribbing cut at 85% to the marked wrist opening.',
    });
    g.join('Cuff short ends ' + (i + 1), cuff.edge(i, 1), cuff.edge(i, 3), op.band);
    g.finish(cuff.edge(i, 2), 'finish', 'Folded cuff return', op.band);
  }
}
function panels(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const panels = s.customPieces || [],
    joins = s.panelJoins || [];
  const copies = (p: PatternPiece) => p.cutQty * (p.cutOnFold ? 2 : 1);
  for (const [i, j] of joins.entries()) {
    const a = g.pieces[j.a],
      b = g.pieces[j.b];
    const ea = panelEdges(panels[j.a])[j.edgeA],
      eb = panelEdges(panels[j.b])[j.edgeB];
    if (!a || !b || !ea || !eb) continue;
    if (copies(a) !== copies(b)) {
      g.block('Unfolded matching intervals must have the same number of physical copies.');
      continue;
    }
    for (let c = 0; c < copies(a); c++) {
      g.join(
        'Custom J' + (i + 1) + ' pair ' + (c + 1),
        rim(a.pieceKey, c, ea.start, ea.end),
        rim(b.pieceKey, c, eb.start, eb.end),
        'Sew join J' + (i + 1),
      );
    }
  }
  for (const [i, p] of panels.entries()) {
    const piece = g.pieces[i];
    if (!piece) continue;
    const edges = panelEdges(p);
    g.span(p.name + ' authored width', piece.pieceKey, 'width', p.width);
    g.span(p.name + ' authored height', piece.pieceKey, 'height', p.height);
    for (const [idx, e] of edges.entries())
      for (let c = 0; c < copies(piece); c++) {
        const ref = rim(piece.pieceKey, c, e.start, e.end);
        if (e.onFold) g.finish(ref, 'fold', 'Cut on fold', g.steps[0].title, 0);
        const manner = p.edgeTreatments?.[idx];
        if (manner) g.finish(ref, manner, p.name + ' ' + e.name, stepsForPanel, s.seamAllowanceMm);
      }
  }
}
export function declareCatalog(g: GraphBuilder, s: ConfirmedDraftSpec) {
  switch (s.constructionId) {
    case 'kimono':
      return kimono(g, s);
    case 'glove':
      return gloves(g, s);
    case 'sandy':
      return sandy(g, s);
    case 'octoplushy':
      return declareOctoplushy(g, s);
    case 'simon':
      return declareSimon(g, s);
    case 'tamiko':
    case 'hi':
      return declareTamikoHi(g, s);
    case 'jaeger':
      return buildJaeger(g, s);
    case 'hugo':
      return declareHugo(g, s);
    case 'paco':
      return declarePaco(g, s);
    case 'teagan':
    case 'sven':
      return tee(g, s);
    case 'panel':
      return panels(g, s);
    default:
      g.block(
        'Experimental construction: the native designer’s complete sewing boundaries, fit and attachment order have not yet been independently mapped.',
      );
      return;
  }
}
