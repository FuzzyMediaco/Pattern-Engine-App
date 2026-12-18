import type { UniversalPatternBundle } from '../types/pattern';

// Runtime schemas rebuild object keys in schema order on import. Keep array
// order (seam orientation, stitch order) but normalize property insertion order.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k => [k,item[k]]))
    : item) ?? '';
}

// A readable content label, never a credential or a validity test. Session,
// photos, creation time and navigation state do not belong on shared paper.
// Compare actual artwork and registration, never these labels, for reprints.
export function issueCode(pattern: UniversalPatternBundle) {
  const kit = pattern.techPack;
  const specific = canonicalJson([
    'paper-v2', pattern.title, pattern.baseSize, pattern.availableSizes, pattern.seamAllowanceMm,
    pattern.pieces.map(p => [p.pieceKey, p.name, p.cutQty, p.mirror, p.cutOnFold, p.materialGroup,
      p.materialSpec, p.fabricZone, p.pathD, p.seamAllowancePathD, p.catalogDrawing?.svg, p.notches,
      p.darts, p.grainlineStart, p.grainlineEnd, p.foldEdgeStart, p.foldEdgeEnd, p.constructionMarks,
      p.gradedContours.map(g => [g.sizeLabel, g.pathD, g.cutPathD, g.marksPathD, g.constructionMarks]),
      p.sewingNotes]),
    pattern.draftSpec?.stitch, kit?.materials, kit?.notions, kit?.cuttingInstructions,
    kit?.assemblySteps.map(s => [s.title, s.instruction, s.joinIds]),
  ]);
  let low = 0x811c9dc5, high = 0x9e3779b9;
  for (let i = 0; i < specific.length; i++) {
    const n = specific.charCodeAt(i);
    low = Math.imul(low ^ n, 0x01000193);
    high = Math.imul(high ^ n, 0x5bd1e995);
  }
  const digits = (value: number) => (value >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-5);
  return digits(high) + '-' + digits(low);
}
