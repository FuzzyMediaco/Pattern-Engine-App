import type { ConfirmedDraftSpec } from '../types/pattern';
import { mm, round, selected } from '../local/blocks';
import { baysSchema, routeSchema } from './plan';

function clearance(name: string, have: number, need: number) {
  if (!Number.isFinite(have) || !Number.isFinite(need)) throw Error('Check the bag and insert measurements.');
  if (need - have > 0.01)
    throw Error(
      name +
        ' needs ' +
        mm(need) +
        ' but has ' +
        mm(have) +
        ' available. Allow ' +
        mm(Math.ceil(need - have)) +
        ' more or choose a smaller insert.',
    );
}

// Coordinates refer to the same stitch frame on both panels (look through
// the bag from the front). Never resize the contents to fit a small bag.
function bottleBay(spec: ConfirmedDraftSpec) {
  if (!spec.stitch?.bays) return;
  const b = baysSchema.parse(spec.stitch.bays);
  const { width: w, height: h, depth: d = 0 } = spec.scaleMm,
    left = d / 2;
  const bore = b.bottleDiameterMm + 2 * b.gripMm,
    foam = b.insulationMm;
  const outer = bore + 2 * foam,
    middle = bore + foam;
  // 4 mm per side for turn of cloth / seam bulk, plus handling room.
  // Only the partition rails move. Sleeve anchors and loaded bottle
  // clearance keep their own datum even in a widened compartment.
  const envelope = outer + 8,
    bottleLane = envelope + 12,
    dividerOffsetMm = b.divider ? (b.dividerOffsetMm ?? 0) : 0,
    lane = bottleLane + dividerOffsetMm;
  clearance('Open rim around the bottle and hand', w + d - 32, (Math.PI * envelope) / 2);
  clearance('Loaded bottle bay depth', d, bottleLane);
  clearance('Headroom to close the bag above the cap', h, b.bottleHeightMm + foam + Math.max(26, d / 4));
  const sleeveH = round(Math.min(0.83 * b.bottleHeightMm, b.bottleHeightMm - 16));
  clearance('Bottle wall above the insulated base', sleeveH - foam, 32);
  const centerX = left + bottleLane / 2;
  // Anchor next to the back lining. Five millimetres of clearance for the
  // folded webbing; the sleeve can be lifted away from the rear wall.
  const centerDepth = outer / 2 + 6;
  const railW = 66,
    dividerX = left + lane;
  const wingW = 22,
    dividerD = d - 12;
  const dividerH = Math.floor(Math.min(h - 70, Math.max(72, sleeveH - 8)));
  const reserve = b.divider ? railW + 10 : 8;
  const dryW = w - lane - reserve - 12;
  const needed = lane + reserve + 12 + 120;
  if (dividerOffsetMm > 0 && needed - w > 0.01 && needed - dividerOffsetMm <= w)
    throw Error(
      'Allow ' +
        mm(needed) +
        ' bag width for this divider position or shift the rails by at most ' +
        mm(Math.floor(w - (needed - dividerOffsetMm))) +
        ' to keep the wipe refill opening clear.',
    );
  clearance('Bag width for the sleeve and separate wipe pocket', w, needed);
  const dryRight = left + w - 12;
  const wipeW = Math.min(180, dryW),
    wipeX = dryRight - wipeW,
    wipeH = Math.min(120, Math.floor((h - 56) * 0.66));
  clearance('Wipe pack height', wipeH, 55);
  const wipeY = h - wipeH - 18;
  const wipeSlotW = Math.min(108, wipeW - 40),
    wipeSlotH = Math.min(36, wipeH - 30);
  const rimWidth = 24 + foam;
  // The walls have different neutral radii. Keep both actual stitch
  // circumferences; a stretch edge bridges them at the mouth.
  return {
    bore,
    outer,
    middle,
    envelope,
    lane,
    foam,
    sleeveH,
    centerX,
    centerDepth,
    dividerX,
    dividerOffsetMm,
    railW,
    dividerD,
    dividerH,
    wingW,
    dryW,
    dryRight,
    wipeX,
    wipeY,
    wipeW,
    wipeH,
    wipeSlotW,
    wipeSlotH,
    rimWidth,
  };
}

function leadRoute(spec: ConfirmedDraftSpec, bay: ReturnType<typeof bottleBay>) {
  if (!spec.stitch?.route) return;
  const r = routeSchema.parse(spec.stitch.route);
  const { width: w, height: h, depth: d = 0 } = spec.scaleMm;
  const slotW = r.plugWidthMm + 8,
    slotH = r.plugHeightMm + 8;
  const patchW = slotW + 42,
    patchH = slotH + 42,
    channelW = Math.max(38, slotW + 12);
  const bankW = r.batteryWidthMm + 12,
    bankD = r.batteryDepthMm + 8,
    bankH = r.batteryHeightMm - 8;
  const low = bay ? bay.dividerX + (spec.stitch?.bays?.divider ? bay.railW + 10 : 8) : d / 2 + 12;
  const high = d / 2 + w - 12,
    support = Math.max(bankW, patchW, channelW);
  clearance('Width for battery cradle and its opening', high - low, support);
  const center = (high + low) / 2;
  const stride = Math.min((high - low - support) / 2, w * 0.14);
  const x = round(center + (r.side === 'left' ? -1 : 1) * stride);
  const y = round(Math.max(58, patchH / 2 + 40, 0.23 * h));
  // Put the opening above the front patch. Avoid top handle anchors
  // and the drawcord casing. If the slot would cross a handle, move inward.
  let axis = x;
  if (spec.constructionId === 'tote') {
    const strap = Number(spec.options?.strapWidthMm || 30);
    const targets = [0.28 * (w + d), 0.72 * (w + d)];
    const clear = (u: number) =>
      targets.every((t) => Math.abs(u - t) >= (strap + patchW) / 2 + 7) ||
      y - patchH / 2 > 0.2 * (h + d / 2) + strap + 8;
    if (!clear(axis)) {
      const options = Array.from(
        { length: 100 },
        (_, i) => center + (((high - low - support) * 0.5 * (i + 1)) / 100) * (r.side === 'left' ? -1 : 1),
      ).filter(clear);
      if (!options.length)
        throw Error(
          'The exit cover meets a handle anchor. Move the strap, widen the bag or choose a smaller plug.',
        );
      axis = round(options.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0]);
    }
  }
  if (selected(spec, 'pocket', 'pockets'))
    clearance('Space above the front patch pocket', 0.56 * (h + d / 2 - 0.36 * h), y + patchH / 2 + 10);
  if (selected(spec, 'badge', 'patch', 'applique', 'appliqué'))
    throw Error('Move the front appliqué clear of the cord route before drafting both on this panel.');
  clearance('Loaded depth for the cradle and service bend', d, bankD + 2 * r.bendMm + (bay ? 38 : 10));
  const bankY = h - bankH - 18;
  const channelTop = y + Math.max(patchH / 2 + 6, r.bendMm + 6),
    channelBottom = bankY - 36;
  clearance(
    'Bag height with battery and an accessible sleeve',
    h,
    bankH + 18 + 36 + channelTop + Math.max(r.bendMm, 32),
  );
  const channelH = channelBottom - channelTop;
  // One radius turn at the opening. Reserve a service loop with the
  // specified minimum radius. Do not promise external phone reach.
  const straight = bankY - 8 - y - r.bendMm;
  const pathMm = round(straight + (r.bendMm * Math.PI) / 2 + bankD / 2);
  const serviceMm = Math.ceil(2 * Math.PI * r.bendMm);
  const slackMm = Math.ceil(Math.max(25, pathMm * 0.15));
  const leadMm = Math.ceil(pathMm + serviceMm + slackMm);
  return {
    x: axis,
    y,
    slotW,
    slotH,
    patchW,
    patchH,
    channelW,
    channelTop,
    channelH,
    bankW,
    bankH,
    bankD,
    bankY,
    pathMm,
    serviceMm,
    slackMm,
    leadMm,
    bendMm: r.bendMm,
  };
}

export function carryLayout(spec: ConfirmedDraftSpec) {
  const bays = bottleBay(spec),
    route = leadRoute(spec, bays);
  if (route || bays) {
    if (!selected(spec, 'lining', 'lined'))
      throw Error(
        'Add a lining to support the removable inserts and keep their fasteners away from the outer shell.',
      );
    if (!['tote', 'backpack', 'pouch'].includes(spec.constructionId || ''))
      throw Error('These inserts need a measured boxed bag.');
  }
  return { route, bays };
}

// The same X/Y release cuts drive the transfer marks and the scrap
// exercise. Return open segments only. A square has no central segment.
export function carryClips(x: number, y: number, w: number, h: number) {
  const ends = [-1, 1].map((i) => ({
    x: x + (i * Math.max(0, w - h)) / 2,
    y: y + (i * Math.max(0, h - w)) / 2,
  }));
  const paths = w === h ? [] : [ends];
  for (const u of [-1, 1])
    for (const v of [-1, 1]) {
      paths.push([
        ends[(w >= h ? u : v) > 0 ? 1 : 0],
        { x: x + u * (w / 2 - 0.7), y: y + v * (h / 2 - 0.7) },
      ]);
    }
  return paths;
}
