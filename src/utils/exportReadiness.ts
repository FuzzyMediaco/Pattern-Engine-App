import {bandProof} from '../engineering/bandProof';
import {verifyCenter} from '../engineering/sectionMeasure';
import {kitBlockers} from '../stitch/shopping';
import {projectProblems} from '../engineering/project';
import {instructionAtLevel} from '../local/skillGuide';
import {programFeatureBlockers} from '../engineering/featureChecks';
import {verifyInventory} from '../stitch/assurance';
import {stitchSchema} from '../stitch/plan';
import {trouserBlockers} from '../stitch/trousers';
import {carryBlockers} from '../stitch/carry';
import {jacketBlockers} from '../stitch/jacketWindow';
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
    try { verifyCenter(pattern); }
    catch { problems.add('Recheck the specified height halfway across the actual stitch line.'); }
    bandProof(pattern).forEach(p=>problems.add(p));
    kitBlockers(pattern).forEach(p=>problems.add(p));
    projectProblems(pattern).forEach(p=>problems.add(p));
    const spec = pattern.draftSpec;
    if(pattern.atelier?.version===2&&!verifyInventory(spec?.stitch,pattern.atelier.features))
      problems.add('A required feature is missing from this revision. Restore the complete project before printing.');
    const ids=pattern.pieces.map(p=>p.pieceKey);
    const program=spec?.constructionId==='components'&&!!spec.componentDesign?.features?.length;
    if(program||ids.some(id=>id.startsWith('at-'))||spec?.componentDesign?.motion||spec?.componentDesign?.drafting)
      programFeatureBlockers(pattern).forEach(x=>problems.add(x));
    // Check for orphaned inserts even when an edited project lost its
    // complete draftSpec. A generic closed outline is insufficient proof.
    if (ids.some(id=>/^(?:lead-|bay-|bank-)/.test(id))&&!spec?.stitch?.route&&!spec?.stitch?.bays)
      problems.add('Restore the original carry insert measurements before exporting.');
    if (ids.some(id=>/^bomber-window-/.test(id))&&(!spec?.stitch?.window||!spec.componentDesign?.bomber))
      problems.add('Restore the registered inside pocket and lining before exporting.');
    if (ids.includes('trouserFront')&&ids.includes('waistFront')&&!spec?.stitch?.trousers)
      problems.add('Restore the trouser fit and band settings before exporting.');
    if (spec?.stitch) {
      const job=stitchSchema.parse(spec.stitch);
      for(const step of pattern.techPack.assemblySteps){
        if(!step.sourceInstruction||step.instruction!==instructionAtLevel(step.sourceInstruction,step.title,pattern.proficiencyLevel)){
          problems.add('Rebuild the sewing directions before printing. The displayed instructions have changed.');
          break;
        }
      }
      if(job.trousers && spec.constructionId!=='stitch-trousers')problems.add('The measured trouser foundation is missing.');
      if(!program&&(job.bays||job.route)&&!['backpack','tote','pouch'].includes(spec.constructionId??''))problems.add('The insert needs a matching bag.');
      if(!program&&(job.window||job.collar||job.lining)&&!spec.componentDesign?.bomber)problems.add('The jacket details have no matching garment.');
    }
    if(spec?.constructionId==='stitch-trousers'||spec?.stitch?.trousers)trouserBlockers(pattern).forEach(x=>problems.add(x));
    if(!program&&(spec?.stitch?.route||spec?.stitch?.bays||['tote','pouch','backpack'].includes(spec?.constructionId??'')))carryBlockers(pattern).forEach(x=>problems.add(x));
    if(spec?.componentDesign?.bomber)jacketBlockers(pattern).forEach(x=>problems.add(x));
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
