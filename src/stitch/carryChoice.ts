import type { StitchPlan } from './plan';
import type { UnitSystem } from '../types/pattern';
import type { Actions } from './actions';
import { change, measurement, editAmount } from './changes';
import { namedLength, dimensionsInText, normalizeFractions, lengthQuantity } from '../local/intakeDimensions';

export type Inserts = NonNullable<StitchPlan['bays']>;
// Older projects always had sleeve + wipes. Keep the same dimensions, marks,
// operation text and revision fingerprint until the maker changes that module.
export const hasBottle = (b?: Inserts | null) => !!b && (b.bottle ?? b.wipes === undefined);
export const hasWipes = (b?: Inserts | null) => !!b && (b.wipes ?? b.bottle === undefined);
export const legacyInserts = (b: Inserts) => b.bottle === undefined && b.wipes === undefined;
export const wipeSample = { wipeWidthMm: 130, wipeHeightMm: 80, wipeDepthMm: 8 };
export const baysDefault = (): Inserts => ({
  bottle: true,
  wipes: false,
  divider: false,
  dividerOffsetMm: 0,
  bottleDiameterMm: 76,
  bottleHeightMm: 215,
  insulationMm: 5,
  gripMm: 4,
  ...wipeSample,
});
export type InsertKind = 'bottle' | 'wipes' | 'divider';
export function toggleInsert(b: Inserts | null, key: InsertKind, enabled: boolean): Inserts | null {
  if (b && legacyInserts(b) && key === 'divider') return { ...b, divider: enabled };
  const next: Inserts = {
    ...wipeSample,
    ...(b ?? baysDefault()),
    bottle: hasBottle(b),
    wipes: hasWipes(b),
    [key]: enabled,
  };
  return next.bottle || next.wipes || next.divider ? next : null;
}
export const bottleWanted =
  /\b(?:(?:bottle|drink|cup) (?:holsters?|sleeves?|holders?|pockets?|bays?|compartments?)|insulated (?:(?:drink|cup|removable|water|bottle) ){0,2}(?:pockets?|sleeves?|compartments?|bottles?))\b/i;
export const wipeWanted =
  /\b(?:wipes|dispens(?:ing|er)[- ]pockets?|dispensing (?:slot|window|opening)|(?:wipes?|tissue|refill)[- ](?:pockets?|window|dispenser|slot|refill|pack|packet|width|height|depth|thickness)|wipe[- ]through)\b/i;
export const dividerWanted =
  /\b(?:dividers?|(?:moving|sliding|adjustable|removable|internal|movable) partitions?)\b/i;
export const bayWanted = new RegExp(
  [bottleWanted, wipeWanted, dividerWanted].map((r) => r.source).join('|'),
  'i',
);

// Match a tuple only next to a named refill. Its width, height and thickness
// must never accidentally overwrite the outer dimensions of the carrier.
const size = String.raw`${lengthQuantity}(?:[ -]*(?:mm|cm|inches|inch|in\b|["″]))?`;
const measures = String.raw`\b${size}\s*[×x]\s*${size}(?:\s*[×x]\s*${size})?`;
const refill = String.raw`(?:wipes?(?: pack| packet| refill)?|refill(?: pack)?|pack of wipes)\b`;
const packTuple = new RegExp(
  String.raw`(?:\b${refill}(?: is| measures| measuring| size| of)?\s*[:=]?\s*(${measures})|(${measures})\s+${refill})`,
  'i',
);
export function separateRefill(text: string) {
  const source = normalizeFractions(text);
  const match = packTuple.exec(source);
  return { carrier: match ? source.replace(packTuple, '') : text, tuple: match?.[1] ?? match?.[2] };
}

export function carrySummary(p: StitchPlan) {
  const b = p.bays;
  return [
    p.route ? 'a removable cable path and battery cradle' : '',
    hasBottle(b) ? (b?.insulationMm ? 'an insulated bottle sleeve' : 'a removable bottle sleeve') : '',
    hasWipes(b) ? 'a wipe refill pocket' : '',
    b?.divider ? 'a movable divider' : '',
  ]
    .filter(Boolean)
    .join(' and ');
}

// Resolve linked negatives ("without a divider or wipes") separately from
// unrelated requests ("remove the wipes and add a movable divider").
function requested(text: string, target: RegExp) {
  let selected: boolean | undefined;
  const negative =
    /\b(?:no|without|omit|skip|remove|drop|lose|delete|exclude|instead of|take out|don't want|do not want|don't add|do not add)\b/i;
  let omit = false;
  for (const part of text.split(/(\b(?:but|and|or|plus|then|with)\b|[,;.!?])/i)) {
    if (/^(?:but|then|with|plus|[;.!?])$/i.test(part)) omit = false;
    if (/\b(?:add|include|keep|retain|give|put|install)\b/i.test(part)) omit = false;
    if (target.test(part)) {
      const before = part.slice(0, part.search(target));
      // In “without removing X or adding Y”, X stays and Y is absent.
      const preserve =
        /\b(?:without (?:removing|losing|dropping|changing)|(?:do not|don't) (?:remove|drop|lose|change)) (?:the |my |existing )*$/i.test(
          before,
        );
      selected = preserve || (!omit && !negative.test(before));
    }
    if (negative.test(part)) omit = true;
  }
  return selected;
}

export function insertRequest(request: string) {
  const text = request
    .replaceAll('’', "'")
    .replace(/\b(?:replace|swap)\s+([^,.!?;]+?)\s+(?:with|for)\s+/gi, 'remove $1 and add ');
  const bottle =
    requested(text, bottleWanted) ??
    (/\b(?:no|drop|remove|omit|without) (?:the |an? )?(?:insulated )?(?:sleeve|bottle|bay)\b/i.test(text)
      ? false
      : undefined);
  return { bottle, wipes: requested(text, wipeWanted), divider: requested(text, dividerWanted) };
}

export function resolveInserts(prior: Inserts | null, request: string, units: UnitSystem, actions: Actions) {
  const has = (op: Actions[number]['op']) => actions.some((a) => a.op === op);
  const val = (op: Actions[number]['op']) => actions.find((a) => a.op === op)?.mm ?? undefined;
  const wants = insertRequest(request);
  const tuple = separateRefill(request).tuple;
  const refillSize = tuple ? dimensionsInText(tuple, units) : {};
  const medium = !prior && /\bmedium(?:[- ]sized?)? (?:sample|pack|refill|size)\b/i.test(request);
  const b: Inserts = prior ? { ...prior } : { ...baysDefault(), bottle: false };
  if (medium) Object.assign(b, { wipeWidthMm: 160, wipeHeightMm: 100, wipeDepthMm: 35 });
  const dividerCommand =
    request.split(/[,;!?]|\b(?:and|but|while)\b/i).find((s) => dividerWanted.test(s)) ?? '';
  const shift = /\b(?:move|shift|slide) (?:the )?(?:divider|partition)/i.test(dividerCommand)
    ? editAmount(dividerCommand, units)
    : undefined;
  const wider = change(
    request,
    '(?:bottle )?(?:bay|compartment|lane)(?: width)?',
    b.dividerOffsetMm ?? 0,
    units,
  );
  const manualOffset = namedLength(request, 'divider offset', units);
  // Do not add a bundle of optional extras just because a planner inferred
  // them from a project's category. On unrelated edits, preserve the inventory.
  const explicit = bayWanted.test(request);
  const bottle =
    wants.bottle ??
    (has('remove-bay') && !explicit ? false : hasBottle(prior) || (!explicit && has('bottle-bay')));
  const wipes =
    wants.wipes ?? (has('remove-wipes') && !explicit ? false : hasWipes(prior) || (!explicit && has('wipes')));
  const divider =
    wants.divider ??
    (has('remove-divider') && !explicit
      ? false
      : !!prior?.divider ||
        wider !== undefined ||
        manualOffset !== undefined ||
        (!explicit && (has('divider') || has('dividerOffset'))));
  if (!bottle && !wipes && !divider) return null;
  if (
    !prior ||
    !legacyInserts(prior) ||
    !bottle ||
    !wipes ||
    wants.wipes !== undefined ||
    actions.some((a) => a.op.startsWith('wipe'))
  ) {
    b.bottle = bottle;
    b.wipes = wipes;
    b.divider = divider;
    for (const k of ['wipeWidth', 'wipeHeight', 'wipeDepth'] as const) {
      const name = k === 'wipeDepth' ? '(?:thickness|depth)' : k.slice(4).toLowerCase();
      const old = b[`${k}Mm`] ?? wipeSample[`${k}Mm`];
      const updated = measurement(request, '(?:wipes?(?: pack| refill| packet)?|refill) ' + name, old, units);
      const axis = k === 'wipeWidth' ? 'width' : k === 'wipeHeight' ? 'height' : 'depth';
      // Keep the fitted envelope across unrelated edits. Do not replace a
      // pack already measured by the maker with the model's next sample.
      const revisingPack =
        /\b(?:larger|smaller|bigger|change|resize|wider|thinner|thicker|taller|widen|deeper|different|new|replace|measure|size|dimensions?|width|height|depth)\b/i.test(
          request,
        ) && /\b(?:wipes?|refill|pack)\b/i.test(request);
      const suggested = !hasWipes(prior) || revisingPack ? val(k) : undefined;
      b[`${k}Mm`] = (wipes ? (updated ?? refillSize[axis] ?? suggested) : undefined) ?? old;
    }
  } else b.divider = divider;
  if (divider) {
    b.dividerOffsetMm =
      shift !== undefined
        ? (b.dividerOffsetMm ?? 0) + (/\bleft\b/i.test(dividerCommand) ? -shift : shift)
        : (wider ?? manualOffset ?? val('dividerOffset') ?? b.dividerOffsetMm);
  }
  if (bottle)
    for (const key of ['bottleDiameter', 'bottleHeight', 'grip', 'insulation'] as const) {
      b[`${key}Mm`] =
        measurement(
          request,
          key.replace(/[A-Z]/g, (x) => ' ' + x),
          b[`${key}Mm`],
          units,
        ) ??
        val(key) ??
        (key === 'insulation' && /thicker insulation/i.test(request) ? b.insulationMm + 2 : b[`${key}Mm`]);
    }
  return b;
}
