import type { Design, Endpoint } from '../local/developable/design';
import { fabricSwatch } from '../local/developable/clothRelax';

export type TurningLoad = { stackMm: number; rigidMm: number };
const key = (e: Pick<Endpoint,'panel'|'copy'>) => e.panel + '.' + (e.copy + 1);

/** Estimate the bulkiest pair of folded banks in this connected article.
 * Each bank folds once as the work passes through the opening. Count an
 * attached backing once per physical copy, even when it has many joins.
 * Padding and hardware on a detachable item stay with its own article. */
export function turningLoad(design: Design, members: Set<string>, fabric: string): TurningLoad {
  // Use the existing heavier stock preset for compressible pile and
  // dense felt too. It is an estimate until a folded sample is supplied.
  const thickness = fabricSwatch(/fleece|minky|wool|felt/i.test(fabric) ? 'firm' : fabric).thicknessMm;
  const pieces = new Map(design.panels.map(p => [p.id,p]));
  const backs = new Map<string,Set<string>>();
  const layered = new Set<string>();
  for (const {a,b,overlay} of design.joins) {
    if (!overlay || !members.has(key(b))) continue;
    // The generated overlays were added after the physical sewing groups
    // were resolved. Their thickness is on the source layer operation.
    if (!members.has(key(a))) {
      layered.add(key(b));
      continue;
    }
    const children = backs.get(key(b)) ?? new Set<string>();
    children.add(key(a));
    backs.set(key(b),children);
  }
  const cloth = new Map<string,number>();
  for (const member of members) {
    const id = member.split('.')[0], role = pieces.get(id)!.material;
    let mm = role === 'Lining' ? .3 : role === 'Interfacing' ? .6 : thickness;
    if (layered.has(member)) for (const layer of design.features ?? []) {
      if (layer.panel && layer.panel !== id) continue;
      if (layer.kind === 'lining') mm += layer.thicknessMm ?? .3;
      if (layer.kind === 'padding') mm += layer.thicknessMm ?? 4;
      if (layer.kind === 'interfacing') mm += layer.thicknessMm ?? .6;
    }
    cloth.set(member,mm);
  }
  const bank = (e: Endpoint) => {
    const attached = new Set([key(e)]);
    let mm = 0;
    for (const piece of attached) {
      mm += cloth.get(piece)!;
      for (const layer of backs.get(piece) ?? []) attached.add(layer);
    }
    return mm;
  };
  let stackMm = 0, rigidMm = 0;
  for (const seam of design.joins) if (!seam.overlay && members.has(key(seam.a))) {
    stackMm = Math.max(stackMm,2 * (bank(seam.a) + bank(seam.b)));
  }
  for (const m of design.motion ?? []) {
    if (!members.has(key(m)) || !m.hardwareMm) continue;
    // Removable payload dimensions (bottles, cables, etc.) describe items
    // inserted later. Only permanent rigid parts must turn with this cloth.
    if (['buckle','snap','button','zip','placket','lap'].includes(m.kind))
      rigidMm = Math.max(rigidMm,...m.hardwareMm,m.hardwareDepthMm ?? 0);
  }
  return {stackMm,rigidMm};
}
