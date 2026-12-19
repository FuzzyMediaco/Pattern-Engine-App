import type { UniversalPatternBundle } from '../types/pattern';
import { sanitizeDiagramSvg } from '../local/librarySvg';

// Catalog drawings can be large. Cache only for the lifetime of the source
// object, and invalidate on any replacement of its raw SVG.
const art = new WeakMap<{svg:string},{raw:string;clean:string}>();
function artwork(drawing?:{svg:string}) {
  if (!drawing) return;
  const prior=art.get(drawing);
  if(prior?.raw===drawing.svg)return prior.clean;
  const clean=sanitizeDiagramSvg(drawing.svg);
  art.set(drawing,{raw:drawing.svg,clean});
  return clean;
}

// Runtime schemas rebuild object keys in schema order on import. Keep array
// order (seam orientation, stitch order) but normalize property insertion order.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k => [k,item[k]]))
    : item) ?? '';
}

// Distinguish ordinary navigation (undefined) from a broken guide (null).
// A well-formed code still needs a matching project in the signed-in library.
export function lessonIssue(hash:string) {
  if(!/^#sew(?:$|[=?&])/i.test(hash))return undefined;
  return /^#sew=([A-Z0-9]{5}-[A-Z0-9]{5})$/.exec(hash)?.[1]??null;
}

// A readable content label, never a credential or a validity test. Session,
// photos, creation time and navigation state do not belong on shared paper.
// Compare actual artwork and registration, never these labels, for reprints.
export function issueCode(pattern: UniversalPatternBundle) {
  const kit = pattern.techPack;
  const specific = canonicalJson([
    'paper-v3', pattern.title, pattern.baseSize, pattern.availableSizes, pattern.seamAllowanceMm,
    pattern.pieces.map(p => [p.pieceKey, p.name, p.cutQty, p.mirror, p.cutOnFold, p.materialGroup,
      p.materialSpec, p.fabricZone, p.pathD, p.seamAllowancePathD, artwork(p.catalogDrawing), p.notches,
      p.darts, p.grainlineStart, p.grainlineEnd, p.foldEdgeStart, p.foldEdgeEnd, p.constructionMarks,
      p.gradedContours.map(g => [g.sizeLabel, g.pathD, g.cutPathD, g.marksPathD, g.constructionMarks,
        g.dashArray, g.strokeColor, g.grainlineStart, g.grainlineEnd, g.foldEdgeStart, g.foldEdgeEnd]),
      p.sewingNotes, ...(p.flipForLayout ? ['paper-face-down'] : [])]),
    pattern.draftSpec?.stitch, kit?.materials, kit?.notions, kit?.cuttingInstructions,
    kit?.assemblySteps.map(s => [s.stepNumber, s.title, s.sourceInstruction ?? s.instruction, s.pieceKeysUsed, s.joinIds]),
    pattern.constructionGraph?.sizes.map(s => [s.size, s.joins, s.finishes, s.openings, s.brief.fabricWidthMm]),
  ]);
  return label(specific);
}

// Older issues omitted these fields. Store a separate comparison on new
// project records to keep existing printed references and links usable.
export function paperFacts(p: UniversalPatternBundle) {
  return label(canonicalJson([
    p.techPack.fabricSummary,
    p.pieces.map(q=>[q.pieceKey,q.catalogDrawing?.cutInstructions,q.flipForLayout]),
    p.techPack.assemblySteps.map(s=>[s.stepNumber,s.piecesUsed,s.binding]),
  ]));
}

function label(specific:string) {
  let low = 0x811c9dc5, high = 0x9e3779b9;
  for (let i = 0; i < specific.length; i++) {
    const n = specific.charCodeAt(i);
    low = Math.imul(low ^ n, 0x01000193);
    high = Math.imul(high ^ n, 0x5bd1e995);
  }
  const digits = (value: number) => (value >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-5);
  return digits(high) + '-' + digits(low);
}
