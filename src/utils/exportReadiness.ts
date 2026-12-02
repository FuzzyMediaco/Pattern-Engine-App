import svgpath from 'svgpath';
import { checkConstruction } from '../local/constructionGraph';
import { sampleCatalogOutline } from '../local/catalogDrawing';
import { buildClosedPathD } from '../local/geometryTools';
import type { Point2D, UniversalPatternBundle } from '../types/pattern';

// A path can be closed explicitly with Z, or by physically coincident endpoints.
function closedOutline(d: string): boolean {
  if (!d || /NaN|Infinity/i.test(d)) return false;
  const parsed = svgpath(d).abs().unshort().unarc();
  if ('err' in parsed && parsed.err) return false;
  let start: [number, number] | null = null;
  let end: [number, number] = [0, 0];
  let segments = 0;
  let valid = true;
  const boundaryClosed = () =>
    start !== null && segments >= 2 && Math.hypot(end[0] - start[0], end[1] - start[1]) < 0.02;
  parsed.iterate((s) => {
    if (s.slice(1).some((v) => !Number.isFinite(v))) valid = false;
    if (s[0] === 'M') {
      if (start && !boundaryClosed()) valid = false;
      start = [s[1], s[2]];
      end = start;
      segments = 0;
    } else {
      segments++;
      if (s[0] === 'Z' || s[0] === 'z') end = start || end;
      else if (s[0] === 'H') end = [s[1], end[1]];
      else if (s[0] === 'V') end = [end[0], s[1]];
      else end = [Number(s.at(-2)), Number(s.at(-1))];
    }
  });
  return valid && boundaryClosed();
}

// The topology checks use vertices. The paths painted into a PDF must represent those same vertices.
function matchesDraft(d: string, points: Point2D[], catalog: boolean) {
  if (!points || points.length < 3) return false;
  if (!catalog)
    return (
      d === buildClosedPathD(points) ||
      svgpath(d).abs().round(3).toString() ===
        svgpath(buildClosedPathD(points)).abs().round(3).toString()
    );
  const sample = sampleCatalogOutline(d).points;
  return (
    sample.length === points.length &&
    sample.every((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) < 0.01)
  );
}

export function exportBlockers(pattern: UniversalPatternBundle): string[] {
  const problems = new Set<string>();
  if (!pattern.constructionGraph)
    return [
      'This project has no verified construction graph. Re-draft its measurements before printing.',
    ];
  try {
    const proof = checkConstruction(pattern);
    for (const reason of proof.blockers) problems.add(reason);
    if (!proof.passed && !proof.blockers.length)
      problems.add('The construction checks did not complete.');
    if (!pattern.validation?.passed) {
      const saved = pattern.validation?.blockers || [];
      if (saved.length) saved.forEach((reason) => problems.add(reason));
      else
        problems.add(
          'The draft has unresolved construction checks. Review the measurements and draft it again.',
        );
    }
    for (const piece of pattern.pieces) {
      if (!closedOutline(piece.pathD) || !closedOutline(piece.seamAllowancePathD))
        problems.add(`${piece.name} needs complete, closed stitch and cut lines.`);
      else if (
        !piece.geometry && (!matchesDraft(piece.pathD, piece.verticesMm, !!piece.catalogDrawing) ||
        !matchesDraft(
          piece.seamAllowancePathD,
          piece.seamAllowanceVerticesMm || [],
          !!piece.catalogDrawing,
        ))
      )
        problems.add(
          `${piece.name} has a print outline that differs from its measured construction.`,
        );
      for (const g of piece.gradedContours) {
        if (!closedOutline(g.pathD) || !closedOutline(g.cutPathD || ''))
          problems.add(
            `${piece.name}, size ${g.sizeLabel}, is missing a closed stitch or cut line.`,
          );
        else if (
          !g.geometry && (!matchesDraft(g.pathD, g.points, false) ||
          !matchesDraft(g.cutPathD!, g.cutPoints || [], false))
        )
          problems.add(
            `${piece.name}, size ${g.sizeLabel}, has a print outline that differs from its measurements.`,
          );
      }
    }
  } catch {
    problems.add(
      'The stored geometry could not be checked. Review the dimensions and re-draft this project.',
    );
  }
  return [...problems];
}

export function requireExportable(pattern: UniversalPatternBundle) {
  const blockers = exportBlockers(pattern);
  if (blockers.length) throw new Error('Printing is on hold. ' + blockers.join(' '));
}
