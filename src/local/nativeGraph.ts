import {declareCarry} from '../stitch/carry.ts';
import { GraphBuilder, rim, line, type EdgeRef } from './graphBuilder.ts';
import type { ConfirmedDraftSpec, Point2D } from '../types/pattern.ts';

const rectEdge = (key: string, i: number, copy = 0) => rim(key, copy, i, i + 1);
function perimeter(g: GraphBuilder, key: string, copy = 0) {
  return rim(key, copy, 0, g.n(key));
}
function slice(g: GraphBuilder, ref: EdgeRef, f: number, t: number) {
  if (ref.kind !== 'rim') throw Error('A boundary is required.');
  const n = g.n(ref.piece);
  const start = g.index(ref, f) % n,
    end = g.index(ref, t);
  return rim(ref.piece, ref.copy, start, end <= start ? end + n : end);
}
function xyzLine(key: string, copy: number, x: number, y: number, x2: number, y2: number) {
  return line(key, copy, [
    { x, y },
    { x: x2, y: y2 },
  ]);
}
/** Attach a new layer to an already sewn/finished edge; the second edge remains available for its structural seam. */
function laminate(
  g: GraphBuilder,
  layer: string,
  copy: number,
  parent: string,
  at: string,
  parentCopy = 0,
) {
  for (let i = 0; i < g.n(layer); i++)
    g.join(
      `${layer} ${copy + 1} layer edge ${i + 1}`,
      rectEdge(layer, i, copy),
      rectEdge(parent, i, parentCopy),
      at,
      { overlay: 'b', lane: layer + '-' + copy, insertion: 'Baste before closing the shell.' },
    );
}
function accessories(g: GraphBuilder, front: string) {
  if (g.pieces.some((p) => p.pieceKey === 'patch-pocket')) {
    const k = 'patch-pocket',
      p = g.p(k),
      surface = g.p(front),
      t = 'Attach the patch pocket';
    for (let i = 0; i < 4; i++)
      g.join('Pocket facing ' + (i + 1), rectEdge(k, i), rectEdge(k, i, 1), t);
    g.opening('Pocket turning gap', [slice(g, rectEdge(k, 2), 0.3, 0.7)], 0, t);
    const x = (surface.widthMm - p.widthMm) / 2,
      y = (surface.heightMm - p.heightMm) * 0.56;
    for (const i of [1, 2, 3]) {
      const a = p.verticesMm[i],
        b = p.verticesMm[(i + 1) % 4];
      g.join(
        'Pocket placement ' + (i + 1),
        rectEdge(k, i),
        xyzLine(front, 0, x + a.x, y + a.y, x + b.x, y + b.y),
        t,
        { overlay: 'both', lane: 'pocket placement' },
      );
    }
  }
  if (g.pieces.some((p) => p.pieceKey === 'applique')) {
    const k = 'applique',
      p = g.p(k),
      surface = g.p(front),
      q = perimeter(g, k);
    const center = g.point(q, 0.5),
      dx = (surface.widthMm - p.widthMm) / 2,
      dy = (surface.heightMm - p.heightMm) / 2;
    const outline = Array.from({ length: 513 }, (_, i) => {
      const a = g.point(q, i / 512);
      return { x: a.x + dx, y: a.y + dy };
    });
    g.join('Appliqué placement', q, line(front, 0, outline), 'Apply the contrast motif', {
      insertion: 'Stitch the folded edge in place before joining the shell.',
    });
  }
}
function bags(g: GraphBuilder, spec: ConfirmedDraftSpec) {
  const keys = new Set(g.pieces.map((p) => p.pieceKey));
  const boxed = g.n('bag-front') === 8,
    lined = keys.has('lining-front');
  const ops = g.steps.map((s) => s.title),
    zip = ops.includes('Set the top zipper');
  const sideStep = 'Sew the side and base seams',
    boxStep = 'Box the lower corners',
    bottom = boxed ? 4 : 2;
  for (const [a, b] of [
    ['bag-front', 'bag-back'],
    ...(lined ? [['lining-front', 'lining-back']] : []),
  ]) {
    const last = g.n(a) - 1;
    for (const [label, i] of [
      ['right side', 1],
      ['bottom', bottom],
      ['left side', last],
    ] as const)
      g.join(a + ' ' + label, rectEdge(a, i), rectEdge(b, i), sideStep, { orientation: 'same' });
    if (boxed)
      for (const k of [a, b]) {
        g.join(k + ' right box', rectEdge(k, 2), rectEdge(k, 3), boxStep);
        g.join(k + ' left box', rectEdge(k, 5), rectEdge(k, 6), boxStep);
      }
    if (!lined) {
      for (const p of [a, b])
        g.finish(
          rectEdge(p, 0),
          zip ? 'opening' : 'hem',
          zip ? 'Top zipper tape' : 'Turned top hem',
          zip ? 'Set the top zipper' : 'Finish the rim',
          spec.seamAllowanceMm,
        );
    }
  }
  if (lined) {
    for (const side of ['front', 'back'])
      g.join(
        'Bagged ' + side + ' rim',
        rectEdge('bag-' + side, 0),
        rectEdge('lining-' + side, 0),
        zip ? 'Set the top zipper' : 'Join the lining at the rim',
        zip ? { insertion: 'Sandwich zipper tape between the two layers.' } : {},
      );
    const outerWidth = g.length(rectEdge('lining-front', bottom)),
      gap = Math.min(100, outerWidth * 0.65);
    g.opening(
      'Lining turning gap',
      [
        slice(
          g,
          rectEdge('lining-front', bottom),
          0.5 - gap / (2 * outerWidth),
          0.5 + gap / (2 * outerWidth),
        ),
      ],
      50,
      'Close and settle the lining',
    );
  }
  if (zip) g.opening('Zipped opening', [rectEdge('bag-front', 0)], 25, 'Set the top zipper');
  g.dimension('Finished bag width', spec.scaleMm.width, [{ ref: rectEdge('bag-front', bottom) }]);
  g.dimension('Finished bag height', spec.scaleMm.height, [{ ref: rectEdge('bag-front', 1) }]);
  if (boxed)
    g.dimension('Boxed base depth', spec.scaleMm.depth!, [
      { ref: rectEdge('bag-front', 2), factor: 2 },
    ]);
  else
    g.dimension('Flat base depth', spec.scaleMm.depth ?? 0, [
      { ref: rectEdge('bag-front', 0), factor: 1 },
      { ref: rectEdge('bag-front', bottom), factor: -1 },
    ]);
  accessories(g, 'bag-front');
  declareCarry(g, spec);
  if (keys.has('strap')) {
    const key = 'strap',
      p = g.p(key),
      strapStep = 'Turn and topstitch straps',
      pack = spec.constructionId === 'backpack',
      wrist = spec.constructionId === 'pouch';
    const anchorStep = pack
      ? 'Anchor the shoulder straps'
      : wrist
        ? 'Position the wrist loop'
        : 'Attach the carry handles';
    const sidew = p.widthMm / 2;
    for (let i = 0; i < p.cutQty; i++) {
      g.join('Strap tube ' + (i + 1), rectEdge(key, 1, i), rectEdge(key, 3, i), strapStep);
      for (const j of [0, 2]) {
        // Ends of the turned tube are two fabric layers. Partition each tube end into its two half widths.
        const parent = pack ? 'bag-back' : wrist ? 'bag-front' : i ? 'bag-back' : 'bag-front',
          q = g.p(parent);
        let cx = q.widthMm * (pack ? (i ? 0.72 : 0.28) : j ? 0.72 : 0.28),
          cy = q.heightMm * (pack ? (j ? 0.68 : 0.2) : 0.2);
        if (wrist) {
          cx = q.widthMm - 0.02;
          cy = q.heightMm * 0.24;
        }
        for (const half of [0, 1]) {
          const target = wrist
            ? xyzLine(parent, 0, cx, cy, cx, cy + sidew)
            : xyzLine(parent, 0, cx - sidew / 2, cy, cx + sidew / 2, cy);
          g.join(
            `Strap ${i + 1} end ${j / 2 + 1} layer ${half + 1}`,
            rim(key, i, j + half / 2, j + (half + 1) / 2),
            target,
            anchorStep,
            { lane: 'strap-' + i + '-' + j + '-' + half },
          );
        }
      }
    }
    g.dimension('Requested finished strap length', Number(spec.options?.strapLengthMm), [
      { ref: rectEdge(key, 1) },
    ]);
    if (keys.has('backing'))
      for (let c = 0; c < 4; c++) {
        const patch = g.p('backing'),
          back = g.p('bag-back');
        const x = back.widthMm * (c < 2 ? 0.28 : 0.72),
          y = back.heightMm * (c % 2 ? 0.68 : 0.2);
        g.finish(
          perimeter(g, 'backing', c),
          'finish',
          'Stabilizer edges enclosed by layers',
          anchorStep,
          0,
        );
        g.join(
          'Reinforced shoulder anchor ' + (c + 1),
          xyzLine(
            'backing',
            c,
            (patch.widthMm - sidew) / 2,
            patch.heightMm / 2,
            (patch.widthMm + sidew) / 2,
            patch.heightMm / 2,
          ),
          xyzLine('bag-back', 0, x - sidew / 2, y, x + sidew / 2, y),
          anchorStep,
        );
      }
  }
  if (keys.has('casing')) {
    const k = 'casing',
      p = g.p(k);
    for (let c = 0; c < 2; c++) {
      const parent = c ? 'bag-back' : 'bag-front',
        face = g.p(parent),
        start = (face.widthMm - p.widthMm) / 2;
      for (const i of [0, 2]) {
        const y = face.heightMm * 0.08 + (i ? p.heightMm / 2 : 0);
        g.join(
          'Cord casing ' + (c + 1) + ' rail ' + (i / 2 + 1),
          rectEdge(k, i, c),
          xyzLine(parent, 0, start, y, start + p.widthMm, y),
          'Add the drawcord casings',
        );
      }
      for (const i of [1, 3])
        g.finish(rectEdge(k, i, c), 'opening', 'Hemmed cord entrance', 'Add the drawcord casings');
    }
  }
}
function cushion(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const ks = new Set(g.pieces.map((p) => p.pieceKey));
  const a = 'front',
    w = s.scaleMm.width,
    h = s.scaleMm.height;
  accessories(g, a);
  g.span('Finished cover width', a, 'width', w);
  g.span('Finished cover height', a, 'height', h);
  if (ks.has('back-upper')) {
    const u = 'back-upper',
      l = 'back-lower',
      sew = 'Close the outer seams',
      hem = 'Hem the envelope edges';
    const bh = g.p(u).heightMm,
      ratio = bh / h,
      overlap = 2 * bh - h;
    g.join('Envelope upper end', rectEdge(a, 0), rectEdge(u, 0), sew);
    g.join('Envelope lower end', rectEdge(a, 2), rectEdge(l, 2), sew);
    g.finish(rectEdge(u, 2), 'hem', 'Upper envelope mouth', hem);
    g.finish(rectEdge(l, 0), 'hem', 'Lower envelope mouth', hem);
    for (const i of [1, 3]) {
      const forward = i === 1;
      const upperFace = forward ? rim(a, 0, i, i + ratio) : rim(a, 0, i + 1 - ratio, i + 1);
      const lowerFace = forward ? rim(a, 0, i + ratio, i + 1) : rim(a, 0, i, i + 1 - ratio);
      const fraction = overlap / bh;
      const lowerSingle = forward ? rim(l, 0, i + fraction, i + 1) : rim(l, 0, i, i + 1 - fraction);
      const overlapping = forward ? rim(l, 0, i, i + fraction) : rim(l, 0, i + 1 - fraction, i + 1);
      const base = forward ? rim(a, 0, i + 1 - ratio, i + ratio) : rim(a, 0, i + 1 - ratio, i + ratio);
      g.join('Upper envelope side ' + i, rectEdge(u, i), upperFace, sew);
      g.join('Lower envelope side ' + i, lowerSingle, lowerFace, sew);
      g.join('Envelope overlap ' + i, overlapping, base, sew, {
        overlay: 'b',
        lane: 'envelope layering',
      });
    }
    g.opening('Envelope pad opening', [rectEdge(u, 2)], 50, 'Turn and fit the pad');
    if (ks.has('lining-front')) {
      laminate(g, 'lining-front', 0, a, 'Underline the panels');
      laminate(g, 'lining-back', 0, u, 'Underline the panels');
      laminate(g, 'lining-back', 1, l, 'Underline the panels');
    }
  } else {
    const zip = g.steps.some((t) => t.title === 'Set the cushion zipper'),
      close = 'Join the cushion cover';
    for (let i = 0; i < 4; i++)
      g.join(
        'Cushion edge ' + (i + 1),
        rectEdge(a, i),
        rectEdge('back', i),
        zip && i === 2 ? 'Set the cushion zipper' : close,
      );
    const gap = zip ? Math.min(w * 0.85, Math.max(w * 0.6, w - 70)) : w * 0.5;
    g.opening(
      zip ? 'Zipper access' : 'Pad turning gap',
      [slice(g, rectEdge(a, 2), 0.5 - gap / (2 * w), 0.5 + gap / (2 * w))],
      50,
      zip ? 'Set the cushion zipper' : 'Insert the pad and close',
    );
    if (ks.has('underlining')) {
      laminate(g, 'underlining', 0, a, 'Underline each panel');
      laminate(g, 'underlining', 1, 'back', 'Underline each panel');
    }
  }
}
function toys(g: GraphBuilder, s: ConfirmedDraftSpec) {
  if (s.constructionId === 'octopus') {
    const k = 'head-gore',
      c = g.p(k).cutQty,
      half = (g.n(k) - 1) / 2;
    const cap = 'base',
      a = 'tentacle',
      count = g.p(a).cutQty / 2,
      base = perimeter(g, cap);
    const sew = 'Sew the head gores';
    for (let i = 0; i < c; i++) {
      g.join(
        'Head meridian ' + (i + 1),
        rim(k, i, 0, half),
        rim(k, (i + 1) % c, half + 1, g.n(k)),
        sew,
      );
      g.join(
        'Underside sector ' + (i + 1),
        rim(k, i, half, half + 1),
        rim(cap, 0, (g.n(cap) * i) / c, (g.n(cap) * (i + 1)) / c),
        'Join the dome and underside',
      );
    }
    const edge = rim(k, 0, 0, half),
      len = g.length(edge),
      gap = Math.max(50, s.scaleMm.height * 0.93 * 0.35);
    g.opening(
      'Head turning gap',
      [slice(g, edge, Math.max(0, 0.5 - gap / len / 2), Math.min(1, 0.5 + gap / len / 2))],
      50,
      'Stuff and close the head',
    );
    for (let i = 0; i < count; i++) {
      g.join(
        'Tentacle ' + (i + 1) + ' perimeter',
        rim(a, i * 2, 1, g.n(a)),
        rim(a, i * 2 + 1, 1, g.n(a)),
        'Make the tentacles',
      );
      const halfWidth = g.length(rectEdge(a, 0)) / (g.length(base) * 2),
        center = (i + 0.5) / count;
      for (let j = 0; j < 2; j++)
        g.join(
          `Tentacle ${i + 1} root ${j + 1}`,
          rectEdge(a, 0, 2 * i + j),
          slice(g, base, center - halfWidth, center + halfWidth),
          'Position the tentacles',
          {
            overlay: 'b',
            lane: 'tentacles layer ' + j,
            insertion: 'Baste roots before joining the underside.',
          },
        );
    }
    g.dimension('Tip-to-tip span', s.scaleMm.width, [
      { ref: xyzLine(a, 0, g.p(a).widthMm / 2, 0, g.p(a).widthMm / 2, g.p(a).heightMm), factor: 2 },
      { ref: xyzLine(cap, 0, 0, g.p(cap).heightMm / 2, g.p(cap).widthMm, g.p(cap).heightMm / 2) },
    ]);
    accessories(g, k);
  } else {
    const a = 'front',
      b = 'back',
      edge = perimeter(g, a);
    for (const [from, to] of [
      [0, 0.5],
      [0.5, 1],
    ])
      g.join(
        'Body perimeter ' + (from ? 'left' : 'right'),
        slice(g, edge, from, to),
        slice(g, perimeter(g, b), from, to),
        'Join the body',
      );
    const size = g.length(edge),
      gap = Math.max(50, s.scaleMm.width * 0.25);
    g.opening(
      'Lower side turning gap',
      [slice(g, edge, Math.max(0, 0.5 - gap / (2 * size)), Math.min(1, 0.5 + gap / (2 * size)))],
      50,
      'Fill and finish',
    );
    g.span('Flat body width', a, 'width', s.scaleMm.width);
    if (g.pieces.some((p) => p.pieceKey === 'ear')) {
      const k = 'ear',
        n = g.n(k),
        width = g.length(rim(k, 0, n - 1, n));
      for (let c = 0; c < 2; c++) {
        g.join(
          'Ear ' + (c + 1) + ' perimeter',
          rim(k, 2 * c, 0, n - 1),
          rim(k, 2 * c + 1, 0, n - 1),
          'Make and baste the ears',
        );
        const center = c ? 0.9 : 0.1;
        for (let j = 0; j < 2; j++)
          g.join(
            `Ear ${c + 1} root ${j + 1}`,
            rim(k, 2 * c + j, n - 1, n),
            slice(g, edge, center - width / (size * 2), center + width / (size * 2)),
            'Make and baste the ears',
            {
              overlay: 'b',
              lane: 'ears layer ' + j,
              insertion: 'Sandwich ear roots inside the body seam.',
            },
          );
      }
    }
    accessories(g, a);
  }
}
function skirt(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const a = 'skirt-front',
    b = 'skirt-back',
    k = 'waistband',
    lining = g.pieces.some((p) => p.pieceKey === 'lining-front');
  for (const [f, back] of [[a, b], ...(lining ? [['lining-front', 'lining-back']] : [])]) {
    const ln = f.startsWith('lining'),
      sew = ln ? 'Add the shorter lining' : 'Join the skirt sides';
    g.join(f + ' left side', rectEdge(f, 3), rectEdge(back, 3), sew);
    g.join(f + ' right side', rectEdge(f, 1), rectEdge(back, 1), sew);
    for (const [i, p] of [f, back].entries()) {
      g.finish(
        rectEdge(p, 2),
        'hem',
        'Turn-up hem',
        ln ? sew : 'Level and hem the skirt',
        ln ? 12 : 25,
      );
      g.join(
        p + ' waist',
        rectEdge(p, 0),
        rectEdge(k, 0, i),
        ln ? sew : 'Attach the waistband',
        ln ? { overlay: 'b', lane: 'lining' } : {},
      );
    }
  }
  for (let i = 0; i < 2; i++) {
    g.join(
      'Waistband side ' + (i + 1),
      rectEdge(k, 1, i),
      rectEdge(k, 3, 1 - i),
      'Make the waistband ring',
    );
    g.join(
      'Inside waistband ' + (i + 1),
      rectEdge(k, 2, i),
      rectEdge(k, 0, i),
      'Attach the waistband',
      { overlay: 'b', lane: 'inner waistband' },
    );
  }
  g.opening(
    'Pull-on hip clearance',
    [rectEdge(a, 0), rectEdge(b, 0)],
    Number(s.measurements!.hip ?? s.measurements!.hips) + 25,
    'Fit the waist elastic',
  );
  g.dimension('Finished waist-to-hem length', s.scaleMm.height, [
    { ref: xyzLine(a, 0, g.p(a).widthMm / 2, 0, g.p(a).widthMm / 2, g.p(a).heightMm) },
    { ref: rectEdge(k, 1), factor: 0.5 },
  ]);
  accessories(g, a);
}
function roll(g: GraphBuilder, s: ConfirmedDraftSpec) {
  const a = 'face',
    b = 'back',
    pk = 'slot-pocket',
    t = 'tie';
  for (let i = 0; i < 4; i++)
    g.join('Organiser edge ' + (i + 1), rectEdge(a, i), rectEdge(b, i), 'Close the shell');
  g.opening(
    'Shell turning gap',
    [slice(g, rectEdge(a, 0), 0.35, 0.65)],
    50,
    'Topstitch and test the roll',
  );
  g.join('Slot pocket top', rectEdge(pk, 0), rectEdge(pk, 0, 1), 'Finish the pocket opening');
  for (let c = 0; c < 2; c++)
    for (let i = 1; i <= 3; i++) {
      const size = g.p(pk).heightMm / g.p(a).heightMm;
      const target =
        i === 2 ? rectEdge(a, i) : i === 1 ? rim(a, 0, 2 - size, 2) : rim(a, 0, 3, 3 + size);
      g.join(`Pocket layer ${c + 1} edge ${i}`, rectEdge(pk, i, c), target, 'Divide the tool slots', {
        overlay: 'b',
        lane: 'slot pocket ' + c,
      });
    }
  g.join('Tie long seam', rectEdge(t, 1), rectEdge(t, 3), 'Prepare the wrap tie');
  for (const i of [0, 2])
    g.join('Tie end ' + i, rim(t, 0, i, i + 0.5), rim(t, 0, i + 0.5, i + 1), 'Prepare the wrap tie');
  const cx = g.p(b).widthMm * 0.85,
    cy = g.p(b).heightMm * 0.5,
    p = g.p(t);
  g.join(
    'Tie anchorage',
    xyzLine(t, 0, 0, p.heightMm / 2, p.widthMm / 2, p.heightMm / 2),
    xyzLine(b, 0, cx - p.widthMm / 4, cy, cx + p.widthMm / 4, cy),
    'Prepare the wrap tie',
  );
  const n = Number(s.options?.slotCount || 6);
  for (let i = 1; i < n; i++) {
    const x = (g.p(pk).widthMm * i) / n,
      ph = g.p(pk).heightMm,
      h = g.p(a).heightMm;
    g.join(
      'Tool slot divider ' + i,
      xyzLine(pk, 0, x, 0, x, ph),
      xyzLine(a, 0, x, h - ph, x, h),
      'Divide the tool slots',
    );
  }
  g.span('Unrolled width', a, 'width', s.scaleMm.width);
  g.span('Unrolled height', a, 'height', s.scaleMm.height);
  accessories(g, b);
}
export function declareNative(g: GraphBuilder, s: ConfirmedDraftSpec) {
  switch (s.constructionId) {
    case 'tote':
    case 'pouch':
    case 'backpack':
      return bags(g, s);
    case 'cushion':
      return cushion(g, s);
    case 'octopus':
    case 'plush':
      return toys(g, s);
    case 'skirt':
      return skirt(g, s);
    case 'roll':
      return roll(g, s);
  }
}
