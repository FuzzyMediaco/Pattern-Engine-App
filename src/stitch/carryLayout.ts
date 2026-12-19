import type { ConfirmedDraftSpec } from '../types/pattern';
import { mm, round, selected } from '../local/blocks';
import { baysSchema, flatRefillLimitMm, routeSchema } from './plan';
import { hasBottle, hasWipes, legacyInserts, wipeSample } from './carryChoice';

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
export type InsertInput=Pick<ConfirmedDraftSpec,'scaleMm'|'stitch'>;
function bottleBay(spec: InsertInput) {
  if (!spec.stitch?.bays) return;
  const b = baysSchema.parse(spec.stitch.bays);
  const { width: w, height: h, depth: d = 0 } = spec.scaleMm,
    left = d / 2;
  const bottle = hasBottle(b),
    wipes = hasWipes(b),
    legacy = legacyInserts(b);
  if (!bottle && !b.divider && !wipes) throw Error('Choose at least one insert or remove the empty organizer.');
  const bore = bottle ? b.bottleDiameterMm + 2 * b.gripMm : 0,
    foam = bottle ? b.insulationMm : 0;
  const outer = bore + 2 * foam,
    middle = bore + foam;
  // Allow 4 mm on either side for seam bulk. Only the rail moves when
  // the maker widens the lane. Never steal space from the actual sleeve.
  const envelope = bottle ? outer + 8 : 0,
    bottleLane = bottle ? envelope + 12 : 0,
    dividerOffsetMm = b.divider ? (b.dividerOffsetMm ?? 0) : 0,
    railW = 66,
    wingW = 22,
    dividerD = d - 12;
  const sleeveH = bottle ? round(Math.min(0.83 * b.bottleHeightMm, b.bottleHeightMm - 16)) : 0;
  if (bottle) {
    clearance('Open rim around the bottle and hand', w + d - 32, (Math.PI * envelope) / 2);
    clearance('Loaded bottle bay depth', d, bottleLane);
    clearance('Headroom to close the bag above the cap', h, b.bottleHeightMm + foam + Math.max(26, d / 4));
    clearance('Bottle wall above the insulated base', sleeveH - foam, 32);
  }
  const centerX = left + bottleLane / 2,
    centerDepth = bottle ? outer / 2 + 6 : d / 2;
  const dividerH = Math.floor(Math.min(h - 70, Math.max(72, bottle ? sleeveH - 8 : h * 0.6)));
  if (b.divider) {
    clearance('Divider height below the closure', dividerH, 55);
    clearance('Divider seam for a 40 mm turning gap', dividerD * 0.56, 40);
  }
  // In a flat patch pocket the face must travel around both sides of a
  // rigid refill and under its base. Retain the old flat envelope on
  // saved projects which predate separate refill measurements.
  const packW = wipes && !legacy ? (b.wipeWidthMm ?? wipeSample.wipeWidthMm) : 0,
    packH = wipes && !legacy ? (b.wipeHeightMm ?? wipeSample.wipeHeightMm) : 0,
    packD = wipes && !legacy ? (b.wipeDepthMm ?? wipeSample.wipeDepthMm) : 0;
  // A bulky refill is held by a separate U gusset, rather than relying
  // on a flat patch to stretch around the pack. Include loading ease.
  const wipeGussetD = packD > flatRefillLimitMm ? packD + 8 : 0;
  const mouth = wipes ? (legacy ? 120 : Math.max(120, packW + (wipeGussetD ? 12 : 2 * packD + 8))) : 0;
  const reserve = b.divider ? railW + 10 : bottle ? 8 : 0;
  // Independent rails prefer one third across the base. A full box can
  // move the free datum left, never the bottle station or a user's offset.
  const freeRail = Math.floor((w - railW) / 3);
  const datum = wipeGussetD ? Math.min(freeRail, Math.floor(w - reserve - 12 - mouth)) : freeRail;
  const baseLane = bottle ? bottleLane : b.divider ? Math.max(28, datum) : 0;
  const lane = baseLane + dividerOffsetMm,
    dividerX = left + lane;
  const dryW = w - lane - reserve - 12;
  const needed = lane + reserve + 12 + Math.max(mouth, b.divider ? 28 : 0);
  if (dividerOffsetMm > 0 && needed - w > 0.01 && needed - dividerOffsetMm <= w)
    throw Error(
      'Allow ' +
        mm(needed) +
        ' bag width for this divider position or shift the rails by at most ' +
        mm(Math.floor(w - (needed - dividerOffsetMm))) +
        (wipes ? ' to keep the wipe refill opening clear.' : ' to keep the dry bay open.'),
    );
  clearance(
    wipes ? 'Bag width for the wipe refill and attachments' : 'Bag width for inserts and grip room',
    w,
    needed,
  );
  const dryRight = left + w - 12;
  const wipeW = wipes ? (legacy ? Math.min(180, dryW) : mouth) : 0,
    wipeX = dryRight - wipeW,
    wipeH = wipes
      ? legacy
        ? Math.min(120, Math.floor((h - 56) * 0.66))
        : packH + (wipeGussetD ? 10 : packD + 8)
      : 0;
  if (wipes) {
    clearance('Wipe pack height', wipeH, 55);
    if (!legacy) {
      clearance(
        'Clearance to slide the refill below the bag closure',
        h,
        wipeH + 18 + Math.max(36, (wipeGussetD || packD) + 15),
      );
      clearance('Wipe refill thickness and finger access', d, (wipeGussetD || packD) + 24);
    }
  }
  const wipeY = h - wipeH - 18;
  const wipeSlotW = wipes ? Math.min(108, wipeW - 40, packW ? packW - 16 : Infinity) : 0,
    wipeSlotH = wipes ? Math.min(36, wipeH - 30, packH ? packH - 12 : Infinity) : 0;
  const rimWidth = 24 + foam;
  // The walls have different neutral radii. Keep both actual stitch
  // circumferences; a stretch edge bridges them at the mouth.
  return {
    bottle,
    wipes,
    legacy,
    packW,
    packH,
    packD,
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
    wipeGussetD,
    wipeSlotW,
    wipeSlotH,
    rimWidth,
  };
}

function leadRoute(spec: InsertInput, bay: ReturnType<typeof bottleBay>, host?:ConfirmedDraftSpec) {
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
  const low =
    bay && (bay.bottle || spec.stitch?.bays?.divider)
      ? bay.dividerX + (spec.stitch?.bays?.divider ? bay.railW + 10 : 8)
      : d / 2 + 12;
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
  if (host?.constructionId === 'tote') {
    const strap = Number(host.options?.strapWidthMm || 30);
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
  if (host && selected(host, 'pocket', 'pockets'))
    clearance('Space above the front patch pocket', 0.56 * (h + d / 2 - 0.36 * h), y + patchH / 2 + 10);
  if (host && selected(host, 'badge', 'patch', 'applique', 'appliqué'))
    throw Error('Move the front appliqué clear of the cord route before drafting both on this panel.');
  const overlapsRefill = !!bay?.wipes && axis + support / 2 > bay.wipeX && axis - support / 2 < bay.dryRight;
  const serviceRoom = bay?.legacy ? 38 : overlapsRefill ? (bay!.wipeGussetD || bay!.packD) + 18 : 10;
  clearance('Loaded depth for the cradle and service bend', d, bankD + 2 * r.bendMm + serviceRoom);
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

export function insertLayout(spec: InsertInput,host?:ConfirmedDraftSpec) {
  const bays = bottleBay(spec),
    route = leadRoute(spec, bays,host);
  return {route,bays};
}
export function carryLayout(spec: ConfirmedDraftSpec) {
  const frame=spec.componentDesign?.insertFrame;
  if(frame&&spec.options?.atelierKind==='program'){
    // A custom shape may be larger or smaller than its carrying cavity.
    // Its component compiler has already paired and measured both rails.
    return insertLayout({stitch:spec.stitch,scaleMm:frame});
  }
  const {route,bays}=insertLayout(spec,spec);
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
      paths.push([ends[(w >= h ? u : v) > 0 ? 1 : 0], { x: x + u * (w / 2 - 0.7), y: y + v * (h / 2 - 0.7) }]);
    }
  return paths;
}
