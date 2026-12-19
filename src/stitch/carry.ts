import type { ConfirmedDraftSpec, PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { block, ellipse, mm, pt, rect, round, step, type Plan } from '../local/blocks';
import { GraphBuilder, line, rim, type EdgeRef } from '../local/graphBuilder';
import { canonicalJson } from './issue';
import { carryClips, carryLayout,type InsertInput } from './carryLayout';
export { carryLayout } from './carryLayout';

type Layout = ReturnType<typeof carryLayout>;
const front = 'lining-front',
  back = 'lining-back';
const edge = (p: string, n: number, c = 0) => rim(p, c, n, n + 1);
const stripe = (p: string, x: number, y: number, w: number, h = 0, c = 0) =>
  line(p, c, [pt(x, y), pt(x + w, y + h)]);
const box = (p: string, x: number, y: number, w: number, h: number, c = 0) =>
  line(p, c, [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)]);
const eq = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const blank = (): Plan => ({ blocks: [], steps: [], notions: [], cutting: [] });
function writer(plan: Plan, g?: GraphBuilder,materials?:Map<string,[string,string]>) {
  function panel(
    id: string,
    name: string,
    w: number,
    h: number,
    zone: PatternPiece['fabricZone'] = 'Lining',
    count = 1,
    roundBase = false,
    material?: [string, string],
  ) {
    const p = block(id, name, roundBase ? ellipse(w, h, 128) : rect(w, h), count, zone);
    if (['lead-facing', 'lead-backing', 'bay-wipes', 'bay-wipe-facing'].includes(id)) {
      p.grainlineStart.x = 5;
      p.grainlineEnd.x = 5;
    }
    if (material) {
      materials?.set(id,material);
      p.sewingNotes = material[1] + '. ' + p.sewingNotes;
      if (g) {
        const piece = g.p(id);
        [piece.materialGroup, piece.materialSpec] = material;
      }
    }
    if (roundBase)
      for (const index of [0, 32, 64, 96])
        p.notches.push({ ...p.verticesMm[index], angleDeg: -90 + (index * 360) / 128, type: 'single' });
    plan.blocks.push(p);
    return p;
  }
  function join(id: string, a: EdgeRef, b: EdgeRef, at: string, detail?: string, overlay = false) {
    g?.join(id, a, b, at, {
      orientation: 'same',
      ...(overlay && { overlay: 'both' }),
      ...(detail && { insertion: detail }),
    });
  }
  function finish(key: string, at: string, c = 0, allowance?: number) {
    if (g)
      g.finish(
        rim(key, c, 0, g.n(key)),
        'finish',
        allowance === 0 ? 'Use exact cut edge' : 'Finish and turn allowances',
        at,
        allowance,
      );
  }
  function mark(id: string, r: EdgeRef, caption = id) {
    if (g) g.dimension(id, g.length(r), [{ ref: r }], 'exact', caption);
  }
  function stitches(label: string, t: string, keys: string[]) {
    step(plan, label, t, keys, 'center');
  }
  function supply(item: string, spec: string, quantity: string) {
    plan.notions.push({ item, spec, quantity });
  }
  return { plan, g, panel, join, finish, mark, stitches, supply };
}
type Writer = ReturnType<typeof writer>;

function wire(r: NonNullable<Layout['route']>, s: Writer) {
  const { g, plan, panel, join, finish, mark, stitches, supply } = s;
  const {
    x,
    y,
    patchW: pw,
    patchH: ph,
    slotW: w,
    slotH: h,
    channelW: cw,
    channelH: ch,
    channelTop: cy,
    bankW: bw,
    bankH: bh,
    bankD: bd,
    bankY: by,
  } = r;
  const patch = 'lead-backing',
    face = 'lead-facing',
    shield = 'lead-shield',
    channel = 'lead-channel';
  const bank = 'bank-face',
    strip = 'bank-gusset',
    keeper = 'bank-keeper';
  const support = 'Back the pass-through',
    sew = 'Sew both exit boxes',
    cut = 'Clip and turn the cord openings';
  const cover = 'Cover the cord exit',
    guide = 'Make the service channel',
    cradle = 'Form the battery cradle',
    secure = 'Anchor the removable battery';
  panel(patch, 'Cord exit reinforcement', pw, ph, 'Interfacing');
  panel(face, 'Port facing', pw, ph, 'Lining', 2);
  panel(shield, 'Cord exit rain flap', pw, ph, 'Main', 2);
  panel(channel, 'Lift-open routing sleeve', cw, ch);
  panel(bank, 'Power bank pocket', bw, bh);
  panel(strip, 'Power bank gusset', bd, 2 * bh + bw);
  panel(keeper, 'Battery keeper', 20, bd + 54, 'Contrast');
  const shieldY = y - ph / 2;
  const leads = ['bag-front', front];
  plan.cutting.push(
    'Place both front templates in the same orientation looking through the bag from outside. Transfer the two cord boxes with thread marks. The port is a removable cord pass-through. Do not slit either panel yet. All electronics must come out before cleaning.',
  );
  stitches(
    support,
    'Test a full exit on scraps first. Hold the two fronts in their final positions and pin through the opening corners to match them. Baste reinforcement behind the outer front on its marked perimeter. Finish the edges of both facings.',
    [patch, ...leads, face],
  );
  join('Exit support', rim(patch, 0, 0, 4), box(leads[0], x - pw / 2, shieldY, pw, ph), support);
  // The two faced exits are independent. There must be no permanent stitch
  // tying the lining to the shell here before the bag is turned.
  for (const [i, p] of leads.entries()) {
    finish(face, support, i);
    const opening = box(p, x - w / 2, y - h / 2, w, h);
    if (i === 1)
      join(
        'Align both openings',
        opening,
        box(leads[0], x - w / 2, y - h / 2, w, h),
        'Align the removable exit',
        'Tack corners after turning.',
        true,
      );
    join('Exit rectangle ' + (i + 1), box(face, (pw - w) / 2, (ph - h) / 2, w, h, i), opening, sew);
    if (i === 0) join('Stabilized exit', box(patch, (pw - w) / 2, (ph - h) / 2, w, h), opening, sew);
    g?.opening('Plug width ' + (i + 1), [stripe(p, x - w / 2, y, w)], w - 8, cut);
    g?.opening('Plug depth ' + (i + 1), [stripe(p, x, y - h / 2, 0, h)], h - 8, cut);
    carryClips(pw / 2, ph / 2, w, h).forEach((points, n) =>
      mark(
        'Clip after sewing ' + (i + 1) + ' · ' + (n + 1),
        line(face, i, points),
        'Cut only after sewing box',
      ),
    );
  }
  stitches(
    sew,
    'Match each facing to its own panel, right sides together. Stitch each ' +
      mm(w) +
      ' × ' +
      mm(h) +
      ' rectangle entirely around with short stitches. Keep the lining independent of the shell. Check all four sides from both faces before clipping.',
    [face, patch, ...leads],
  );
  stitches(
    cut,
    'After checking the stitching, slit each center through its own facing and panel. Stop short at both ends and snip diagonally toward the corners, preserving the stitches. Push each facing to the wrong side, press and edge-stitch. Pass the largest plug through both boxes, then remove it.',
    [face, ...leads],
  );
  for (let i = 0; i < 4; i++) join('Hood seam ' + (i + 1), edge(shield, i), edge(shield, i, 1), cover);
  g?.opening('Hood turning gap', [rim(shield, 0, 0.18, 0.82)], 20, cover);
  join(
    'Hood hinge',
    edge(shield, 0),
    stripe(leads[0], x - pw / 2, shieldY, pw),
    cover,
    'Enclose the turn gap in this line.',
    true,
  );
  stitches(
    cover,
    'Place flap pieces right sides together. Leave the marked top gap open and sew the rest. Turn, tuck and press. Stitch the top edge over the box along the upper reinforcement line, closing the gap. Keep the other edges loose. This is a splash shield only.',
    [shield, leads[0]],
  );
  finish(channel, guide);
  join('Channel hinge', edge(channel, 3), stripe(front, x - cw / 2, cy + ch, 0, -ch), guide, undefined, true);
  join(
    'Channel release',
    stripe(channel, cw - 6, 0, 0, ch),
    stripe(front, x + cw / 2 - 6, cy, 0, ch),
    guide,
    'Mate with narrow hook and loop.',
  );
  for (const [i, t] of [0.18, 0.82].entries()) {
    const y = cy + t * ch;
    mark('Soft strain loop ' + (i + 1), stripe(front, x - 7, y, 14));
  }
  stitches(
    guide,
    'Finish and turn the sleeve edges under. Sew one long edge at the hinge mark on the lining. Sew 10 mm hook and loop along the other. Leave both ends open. Keep the lead clear of the needle. Tack two short tape loops at the strain marks with an opening snap on each free end. The cord must lift out without feeding a plug through the loops.',
    [channel, front],
  );
  supply('Service channel fasteners', '10 mm sew-on hook and loop, paired', mm(ch));
  supply('Opening strain loops', 'Two 55 mm lengths of soft 8 mm tape and two sew-on snaps', '2 sets');
  const u = 2 * bh + bw;
  for (const [i, d] of [bh, bh + bw].entries()) mark('Gusset corner ' + (i + 1), stripe(strip, 0, d, bd));
  join('Battery U seam', rim(bank, 0, 1, 4), edge(strip, 1), cradle);
  g?.finish(edge(bank, 0), 'hem', 'Pocket mouth', cradle);
  for (const i of [0, 2]) g?.finish(edge(strip, i), 'hem', 'Gusset lip', cradle);
  join(
    'Cradle placement',
    edge(strip, 3),
    line(front, 0, [pt(x - bw / 2, by), pt(x - bw / 2, by + bh), pt(x + bw / 2, by + bh), pt(x + bw / 2, by)]),
    secure,
  );
  g?.dimension('Unfolded battery gusset', u, [{ ref: edge(strip, 1) }]);
  g?.opening('Battery access', [edge(bank, 0)], bw - 12, secure);
  stitches(
    cradle,
    'Hem the pocket top and both short gusset ends. With right sides together, match the two gusset bars to the lower corners. Sew the gusset to the pocket along the two sides and base, clipping the allowance as needed at each turn. Leave the top fully open.',
    [bank, strip],
  );
  finish(keeper, secure);
  const kx = x - bw * 0.24;
  join('Keeper hinge', stripe(keeper, 1, 3, 18), stripe(front, kx - 9, by - 18, 18), secure);
  join(
    'Keeper release',
    stripe(keeper, 5, bd + 46, 10),
    stripe(bank, bw * 0.26 - 5, 25, 10),
    secure,
    'Openable snap at center.',
  );
  stitches(
    secure,
    'Press under the free gusset edge, pin on the marked U and sew the pocket to the lining. Finish the keeper edges, sew the short end above the pocket and set a snap at the opposite mark. Keep the device controls and socket accessible. Test with a blank spacer before closing the lining.',
    [front, strip, bank, keeper],
  );
  supply('Battery keeper snap', 'Sew-on, on keeper and pocket', '1 pair');
  supply(
    'Removable charging lead',
    'Allow at least ' +
      mm(r.bendMm) +
      ' bend radius. Confirm connector, power rating and heat limits with the equipment maker.',
    '1 lead, at least ' + mm(r.leadMm) + ' inside, plus phone reach',
  );
}

type InsertLayout = NonNullable<Layout['bays']>;
function bottle(b: InsertLayout, s: Writer, spec: InsertInput) {
  const { g, plan, panel, join, finish, mark, stitches, supply } = s;
  const { bore, outer, middle, foam, sleeveH: sh, centerX: cx, rimWidth } = b;
  const H = spec.scaleMm.height;
  const practice = 'Test the bottle stack',
    body = 'Sew the bottle cylinders',
    end = 'Set each round base',
    assemble = 'Nest the sleeve layers',
    bind = 'Bind the bottle mouth',
    anchor = 'Mount the removable bottle sleeve';
  const shell = 'bay-shell',
    core = 'bay-core',
    lining = 'bay-lining',
    tape = 'bay-rim',
    tab = 'bay-tab';
  const dims: [string, string, number, number, PatternPiece['fabricZone']][] = [
    [shell, 'Bottle shell', outer, sh, 'Main'],
    [lining, 'Bottle lining', bore, sh - foam, 'Lining'],
  ];
  if (foam) dims.push([core, 'Insulation', middle, sh - foam / 2, 'Interfacing']);
  const layers: string[] = [];
  for (const [id, name, d, h, zone] of dims) {
    const base = id + '-end',
      w = Math.PI * d;
    const mat: [string, string] | undefined =
      id === core
        ? ['Insulation', mm(foam) + ' sewable thermal batting, use without seam allowance']
        : undefined;
    const wall = panel(id, name + ' wall', w, h, zone, 1, false, mat);
    panel(base, name + ' round base', d, d, zone, 1, true, mat);
    layers.push(id, base);
    for (let i = 1; i < 4; i++) wall.notches.push({ ...pt((w * i) / 4, h), angleDeg: 90, type: 'single' });
    if (id === core) {
      finish(id, body, 0, 0);
      finish(base, end, 0, 0);
    }
    g?.join(
      name + ' vertical seam',
      edge(id, 1),
      edge(id, 3),
      body,
      id === core ? { overlay: 'both', insertion: 'Butt edges without overlap.' } : {},
    );
    g?.join(name + ' base seam', edge(id, 2), rim(base, 0, 0, g.n(base)), end, {
      registerEnds: true,
      ...(id === core ? { overlay: 'both' as const, insertion: 'Whipstitch edges together.' } : {}),
    });
    g?.dimension(name + ' walked circumference', w, [{ ref: rim(base, 0, 0, g.n(base)) }]);
    g?.span(name + ' diameter', base, 'width', d);
  }
  plan.cutting.push(
    'Trace each round base with its matching wall. ' +
      (foam ? 'The insulation is cut at its finished edge with zero seam allowance. ' : '') +
      'Transfer the body marks as if looking through the bag from the front. Keep rear lining orientation consistent.',
  );
  stitches(
    practice,
    'Test the full layer stack and binding on scraps using your machine. Aim for at least ' +
      mm(bore) +
      ' clear inside diameter and check the ' +
      mm(outer) +
      ' outside before attachment. Confirm cap and hand access with the bag loaded.',
    layers,
  );
  stitches(
    body,
    'Sew each fabric wall into its own tube along the short edges, right sides together. Press the shell and lining seams in opposite directions.' +
      (foam ? ' Butt the batting edges and zigzag over a narrow backing tape. Avoid overlap.' : ''),
    dims.map(([id]) => id),
  );
  stitches(
    end,
    'Match each wall seam and three quarter marks to its own base. Stitch each cloth circle to the bottom of its matching tube, clipping the allowance as needed. Keep upper edges open.' +
      (foam ? ' Whipstitch the batting disk edge to edge with its tube.' : ''),
    layers,
  );
  if (foam) {
    join(
      'Core stay',
      stripe(core + '-end', middle / 2 - 8, middle / 2, 16),
      stripe(shell + '-end', outer / 2 - 8, outer / 2, 16),
      assemble,
      'Loose hand tacks without compressing the loft.',
    );
    supply('Butt seam tape', 'Narrow backing tape for the insulation wall', mm(sh - foam / 2));
  }
  stitches(
    assemble,
    'Turn the shell right side out. Seat ' +
      (foam ? 'the insulated cup, tack at the base, then insert ' : '') +
      'the lining with its right side facing the bottle. Align the upper edges. Check effective diameter and keep the seams staggered.',
    layers,
  );
  const stretch = Math.ceil((outer / bore - 1) * 100);
  panel(tape, 'Stretch rim binding', Math.PI * bore, rimWidth, 'Contrast', 1, false, [
    'Stretch binding',
    'Recovery knit with at least ' + Math.max(stretch, 10) + '% recoverable crosswise stretch',
  ]);
  g?.join('Rim ring', edge(tape, 1), edge(tape, 3), bind);
  g?.join('Inner rim', edge(tape, 0), edge(lining, 0), bind, { orientation: 'same' });
  g?.join('Outer rim', edge(tape, 2), edge(shell, 0), bind, {
    easeRatio: bore / outer,
    mechanics: foam ? 'stretch' : 'match',
    insertion: 'Quarter the ring and stretch only the binding to fit the outside.',
  });
  g?.opening('Clear bottle mouth', [edge(lining, 0)], Math.PI * bore - 0.02, bind);
  stitches(
    bind,
    'Stitch the binding short ends together. Match quarters and sew one long edge to the lining. Wrap over all layers and turn the remaining allowance under. Stretch the outer edge evenly by ' +
      stretch +
      '% to cover the shell rim and edge-stitch. Check recovery on a scrap. Keep the bore clear.',
    [lining, shell, tape],
  );
  const drop = Math.min(sh * 0.2, 27);
  panel(tab, 'Removable sleeve tabs', 30, drop + 14, 'Contrast', 2);
  for (const i of [0, 1]) {
    finish(tab, anchor, i);
    const ty = sh * (i ? 0.6 : 0.18);
    join(
      'Bottle tab ' + (i + 1),
      stripe(tab, 4, 5, 22, 0, i),
      stripe(shell, (Math.PI * outer) / 2 - 11, ty, 22),
      anchor,
    );
    join(
      'Bottle release ' + (i + 1),
      stripe(tab, 6, 5 + drop, 18, 0, i),
      stripe(back, cx - 9, H - sh + ty + drop, 18),
      anchor,
      'Removable snap, centered on mark.',
    );
  }
  stitches(
    anchor,
    'Turn under tab edges. Sew tab tops at the two shell marks by hand through the outer layer only. Keep the lining free. Back the snap sites with scrap fabric and set two sew-on snap pairs on tabs and rear lining. Clip the sleeve in and check the base sits flat, then remove it.',
    [shell, tab, back],
  );
  supply('Bottle sleeve snaps', 'Sew-on with reinforcement scraps', '2 pairs');
}

function wipePocket(b: InsertLayout, s: Writer) {
  const { g, panel, join, finish, mark, stitches } = s;
  const { wipeX: wx, wipeY: wy, wipeW: wwi, wipeH: wh, wipeSlotW: sw, wipeSlotH: sy } = b;
  const wipes = 'bay-wipes',
    facing = 'bay-wipe-facing',
    sew = 'Sew the wipe window',
    clip = 'Turn the wipe opening',
    set = 'Set the wipe pouch';
  panel(wipes, 'Wipe refill pocket', wwi, wh);
  panel(facing, 'Wipe slot facing', sw + 24, sy + 22);
  finish(facing, sew);
  join('Wipe window', box(wipes, (wwi - sw) / 2, (wh - sy) / 2, sw, sy), box(facing, 12, 11, sw, sy), sew);
  carryClips((sw + 24) / 2, (sy + 22) / 2, sw, sy).forEach((points, n) =>
    mark('Wipe slit ' + (n + 1), line(facing, 0, points), 'Cut only after sewing box'),
  );
  stitches(
    sew,
    'Finish the facing edges. Lay it face down on the wipe pocket, match its centered ' +
      mm(sw) +
      ' × ' +
      mm(sy) +
      ' marks and sew all four sides. Check both faces before making an opening.',
    [wipes, facing],
  );
  stitches(
    clip,
    'Only after checking the stitching, slit the center and snip into the four corners without breaking a stitch. Turn the facing through and press. Topstitch the window. Use it to access a separately sealed wipe pack.',
    [wipes, facing],
  );
  const gusset = 'bay-wipe-gusset',
    depth = b.wipeGussetD;
  const form = 'Form the refill gusset';
  const path = rim(wipes, 0, 1, 4);
  const rear = [pt(wx + wwi, wy), pt(wx + wwi, wy + wh), pt(wx, wy + wh), pt(wx, wy)];
  if (depth) {
    const run = 2 * wh + wwi;
    panel(gusset, 'Wipe pocket gusset', depth, run);
    for (const [i, at] of [wh, wh + wwi].entries())
      mark('Refill corner ' + (i + 1), stripe(gusset, 0, at, depth));
    join('Wipe pocket U', path, edge(gusset, 1), form);
    join('Refill gusset to rear lining', edge(gusset, 3), line(back, 0, rear.reverse()), set);
    for (const end of [0, 2]) g?.finish(edge(gusset, end), 'hem', 'Refill gusset lip', form);
    g?.dimension('Unfolded refill gusset', run, [{ ref: edge(gusset, 1) }]);
    g?.opening('Refill depth clearance', [edge(gusset, 0)], b.packD, set);
    stitches(
      form,
      'Hem the pocket mouth and both short ends of the ' +
        mm(depth) +
        ' gusset. Match its long edge to the pocket with right sides together. Start at the top right and stop with the needle down at each corner bar. Clip only the gusset allowance to just short of the stitch line, pivot, then continue around the base and up the second side. Finish the raw edges together.',
      [wipes, gusset],
    );
  } else join('Wipe pocket U', path, line(back, 0, rear), set);
  g?.finish(edge(wipes, 0), 'hem', 'Wipe refill mouth', depth ? form : set);
  g?.opening('Wipe refill access', [edge(wipes, 0)], b.legacy ? 120 : wwi, set);
  g?.opening('Wipe pull slot', [stripe(wipes, (wwi - sw) / 2, wh / 2, sw)], sw, set);
  stitches(
    set,
    (b.legacy
      ? ''
      : 'Test a sealed refill up to ' +
        mm(b.packW) +
        ' wide, ' +
        mm(b.packH) +
        ' tall and ' +
        mm(b.packD) +
        ' deep. Check the actual dispensing tab lines up with the window. ') +
      (depth
        ? 'Turn the free long gusset allowance under. Pin to the rear lining along the marked U, matching both lower corners and keeping the window clear. Baste and load the pack from the top. Check hand access and remove it before topstitching the U. Reinforce both ends. Leave the top open.'
        : 'Hem the upper edge. Press the other three allowances under and sew the pocket U on the rear lining. Backstitch at the mouth. Test with a slim pack, leaving both the refill edge and dispensing slot open.'),
    depth ? [wipes, gusset, back] : [wipes, back],
  );
}

function partition(b: InsertLayout, s: Writer, spec: InsertInput) {
  const { g, panel, join, finish, mark, stitches, supply } = s;
  const H = spec.scaleMm.height;
  const { dividerX: dx, railW: rw, dividerD: dd, dividerH: dh, wingW: ww, wipeW: wwi } = b;
  const rail = 'bay-rail',
    divider = 'bay-divider',
    wing = 'bay-wing';
  const rails = 'Back the divider rails',
    make = 'Make the partition',
    mount = 'Fit the adjustable divider';
  panel(rail, 'Divider rail backing', rw, dh, 'Interfacing', 2);
  panel(divider, 'Dry bay partition', dd, dh, 'Main', 2);
  panel(wing, 'Divider end wing', ww, dh, 'Contrast', 2);
  const ry = H - dh - 6;
  const firstStation = b.lane + ww / 2;
  for (const i of [0, 1]) {
    const panelKey = i ? back : front;
    finish(rail, rails, i, 0);
    join(
      'Rail backing ' + (i + 1),
      box(rail, 1, 1, rw - 2, dh - 2, i),
      box(panelKey, dx + 1, ry + 1, rw - 2, dh - 2),
      rails,
    );
    for (let j = 0; j < 3; j++)
      mark('Divider station ' + (j + 1), stripe(panelKey, dx + ww * j + ww / 2, ry, 0, dh));
    if (b.dividerOffsetMm)
      g?.dimension('First station from the left base corner ' + (i + 1), firstStation, [
        { ref: line(panelKey, 0, [pt((spec.scaleMm.depth ?? 0) / 2, ry), pt(dx + ww / 2, ry)]) },
      ]);
    finish(wing, make, i);
    join(
      'Divider hinge ' + (i + 1),
      edge(wing, 3, i),
      edge(divider, i === 0 ? 3 : 1),
      make,
      'Catch the wing in the partition seam.',
      true,
    );
    join(
      'Divider release ' + (i + 1),
      stripe(wing, ww / 2, 0, 0, dh, i),
      stripe(panelKey, dx + ww / 2, ry, 0, dh),
      mount,
      'Engage hook and loop on the same station at both ends.',
    );
  }
  for (let i = 0; i < 4; i++) join('Partition seam ' + (i + 1), edge(divider, i), edge(divider, i, 1), make);
  g?.opening('Partition turn gap', [rim(divider, 0, 0.22, 0.78)], 40, make);
  stitches(
    rails,
    (b.dividerOffsetMm
      ? 'Allow ' +
        mm(b.dividerOffsetMm) +
        (b.bottle ? ' extra beside the bottle. Leave its tabs in place. ' : ' extra in the left bay. ') +
        'Looking through the bag from the front, check the first tape center is ' +
        mm(firstStation) +
        ' from the left boxed corner on both panels. ' +
        (b.wipes
          ? (b.wipeGussetD ? 'Check the full pack fits the ' : 'Check a slim refill fits the ') +
            mm(wwi) +
            ' wide wipe pocket. '
          : '')
      : '') +
      (b.wipeGussetD && !b.dividerOffsetMm
        ? 'Measure ' +
          mm(firstStation) +
          ' from the left boxed corner to the first station on both panels, leaving the refill gusset room to open. '
        : '') +
      'Back both lining panels on the wrong side at matching rail rectangles. Sew three parallel loop strips centered on the marked lines on each right side. Check station numbers match front to back. Leave the main zipper path clear.',
    [front, back, rail],
  );
  stitches(
    make,
    'Turn wing allowances under and sew hook strips down the centers. Baste one long side of each wing into the partition end seam, wings folded inside. Join both partition faces right sides together, leaving the marked gap. Turn, close the gap and press the wings toward the dry side.',
    [divider, wing],
  );
  stitches(
    mount,
    'Dry-fit over a cardboard base. Attach both wings to matching stations. Begin at the ' +
      (b.bottle ? 'bottle' : 'left') +
      ' side and shift by ' +
      mm(ww) +
      ' or ' +
      mm(2 * ww) +
      ' toward the dry area. Check ' +
      (b.bottle ? 'bottle removal' : 'access to both bays') +
      ' past the closure at each position. Remove the partition before sewing the bag shut.',
    [divider, wing, front, back],
  );
  supply(
    'Divider fasteners',
    '20 mm sew-on loop tape for both rails and hook tape for two wings',
    mm(6 * dh) + ' loop + ' + mm(2 * dh) + ' hook',
  );
}

function extensions(spec: ConfirmedDraftSpec, plan: Plan, g?: GraphBuilder) {
  if (!spec.stitch?.route && !spec.stitch?.bays) return;
  writeInserts(spec,plan,carryLayout(spec),g);
}
export function writeInserts(spec:InsertInput,plan:Plan,{route,bays}:Layout,g?:GraphBuilder,materials?:Map<string,[string,string]>){
  const s = writer(plan, g,materials);
  if (route) wire(route, s);
  if (bays?.bottle) bottle(bays, s, spec);
  if (bays?.wipes) wipePocket(bays, s);
  if (bays && spec.stitch?.bays?.divider) partition(bays, s, spec);
}
export function addCarry(plan: Plan, spec: ConfirmedDraftSpec) {
  extensions(spec, plan);
}
export function declareCarry(g: GraphBuilder, spec: ConfirmedDraftSpec) {
  extensions(spec, blank(), g);
}

export function finishCarry(plan: Plan, spec: ConfirmedDraftSpec) {
  if (!spec.stitch?.route && !spec.stitch?.bays) return;
  finishInserts(plan,spec,carryLayout(spec));
}
export function finishInserts(plan:Plan,spec:InsertInput,{route,bays}:Layout){
  if (route) {
    step(
      plan,
      'Align the removable exit',
      'After turning the bag, align the two faced openings and hand tack their edges together at the four corners, clear of the pass-through. Test with the widest plug. Open the sleeve, keeper and both strain loops. Check the path while the bag is loaded.',
      ['bag-front', front, 'lead-facing', 'lead-shield'],
      'center',
    );
    step(
      plan,
      'Install and remove the lead',
      'Unplug first. Seat the power bank with its port up, snap the keeper and lay in the cable. Feed the plug out under the flap. Leave a loose service loop outside the sleeve and slack at the turn behind the exit. Close the strain loops and sleeve without pinching. Allow ' +
        mm(route.pathMm) +
        ' to the exit including the bend, ' +
        mm(route.serviceMm) +
        ' for a service loop and ' +
        mm(route.slackMm) +
        ' for movement, plus outside reach. Keep bends at least ' +
        mm(route.bendMm) +
        ' in radius. Check ventilation and heat limits. Before cleaning, unplug, open all fasteners, withdraw the lead and remove the battery. Do not rely on this flap for waterproofing.',
      ['bank-face', 'bank-keeper', 'lead-channel', 'lead-facing', front],
      'center',
    );
  }
  if (bays && !bays.legacy) {
    const wall = !!spec.stitch?.bays?.divider;
    const charging = route
      ? ' Check the battery keeper and cable bend remain reachable with everything loaded.'
      : '';
    step(
      plan,
      bays.bottle ? 'Load and remove the bottle insert' : 'Load and test the organizer',
      (bays.bottle ? 'Snap the cup to the rear wall and seat the bottle. ' : '') +
        (wall
          ? 'Install the divider at matching stations. Peel both wings free before moving it. Test all three positions. '
          : '') +
        (bays.wipes
          ? 'Slide the sealed refill down through the top of its pocket and pull a wipe through the window. '
          : '') +
        'Close the main opening without strain. Reopen it and remove each item separately.' +
        charging +
        (bays.bottle ? ' Lift the bottle straight out and unsnap the sleeve before washing.' : '') +
        (bays.foam ? ' Test thermal performance and food safety separately.' : ''),
      [
        ...(bays.bottle ? ['bay-shell', 'bay-tab'] : []),
        ...(bays.wipes ? ['bay-wipes'] : []),
        ...(bays.wipeGussetD ? ['bay-wipe-gusset'] : []),
        ...(wall ? ['bay-divider'] : []),
        back,
      ],
      'center',
    );
  } else if (bays)
    step(
      plan,
      'Load and remove the bottle insert',
      'Fasten the removable cup to the rear wall. ' +
        (spec.stitch?.bays?.divider
          ? 'Refit the divider at matching stations and check that both wings peel free. '
          : '') +
        'Try the full bottle, wipe refill and dry contents together. Test closing and pulling the bottle straight out. Unsnap and remove the sleeve before cleaning. Thermal performance and safe food storage require separate testing.',
      ['bay-shell', 'bay-tab', 'bay-wipes', ...(spec.stitch?.bays?.divider ? ['bay-divider'] : []), back],
      'center',
    );
}

const carryId = /^(bay-|bank-|lead-)/;
/** Regenerate only the mechanism evidence. An old insert may still be
 * self-consistent after a device or sleeve measurement has changed. */
export function carryBlockers(bundle: UniversalPatternBundle): string[] {
  const spec = bundle.draftSpec;
  const actual = bundle.pieces.filter((p) => carryId.test(p.pieceKey));
  if (!spec?.stitch?.route && !spec?.stitch?.bays) {
    return actual.length && ['backpack', 'tote', 'pouch'].includes(spec?.constructionId ?? '')
      ? ['This insert is missing its device or bottle measurements. Restore the project before printing.']
      : [];
  }
  try {
    const graph = bundle.constructionGraph?.sizes.find((a) => a.size === bundle.baseSize);
    if (!graph) return ['Rebuild the bag and its insert together.'];
    const review = new GraphBuilder(
      bundle.pieces.map((p) => ({ ...p })),
      bundle.techPack.assemblySteps,
      spec,
      bundle.baseSize,
    );
    const fresh = blank();
    extensions(spec, fresh, review);
    finishCarry(fresh, spec);
    const problems: string[] = [];
    if (actual.length !== fresh.blocks.length) problems.push('Update the number of accessory templates.');
    for (const b of fresh.blocks) {
      const p = actual.find((q) => q.pieceKey === b.pieceKey);
      if (
        !p ||
        p.cutQty !== b.cutQty ||
        !eq(p.verticesMm, b.verticesMm) ||
        p.materialGroup !== review.p(b.pieceKey).materialGroup ||
        p.materialSpec !== review.p(b.pieceKey).materialSpec ||
        p.fabricZone !== b.fabricZone
      )
        problems.push('Update the ' + b.name + ' cut before printing.');
    }
    for (const item of fresh.notions)
      if (
        !bundle.techPack.notions.some(
          (n) => n.item === item.item && n.spec === item.spec && n.quantity === item.quantity,
        )
      )
        problems.push('Check the ' + item.item + ' supply and quantity.');
    for (const key of ['joins', 'measures', 'finishes', 'openings'] as const) {
      const checked = new Set(graph[key].map(canonicalJson));
      if (review.data[key].some((item) => !checked.has(canonicalJson(item))))
        problems.push('Redraft the insert. Its ' + key + ' no longer match the contents.');
    }
    let last = -1;
    for (const op of fresh.steps) {
      const ix = bundle.techPack.assemblySteps.findIndex((a) => a.title === op.title);
      if (ix <= last || bundle.techPack.assemblySteps[ix].sourceInstruction !== op.instruction) {
        problems.push('Refresh the instructions for “' + op.title + '” before printing.');
        break;
      }
      last = ix;
    }
    return problems;
  } catch (e) {
    return [e instanceof Error ? e.message : 'Rebuild the bag and its inserts before printing.'];
  }
}
