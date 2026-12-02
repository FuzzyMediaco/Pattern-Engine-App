import { isClosedPath } from './campaign-outlines.mjs';
import { draftLocalPattern, updateLocalGuide } from 'campaign:construction';
import { buildStandaloneSvg, exportPatternPdf, exportTechPackPdf } from 'campaign:exporter';
import { renderAssemblyPreview } from 'campaign:preview';
import { checkConstruction } from 'campaign:gate';

const cutOptions = { multiSize: false, showSeamAllowance: true };
function extent(points) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}
function numbers(points) {
  return points?.length >= 3 && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}
function shapeArea(points) {
  return Math.abs(
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + p.x * q.y - p.y * q.x;
    }, 0) / 2,
  );
}
function canonicalGeometry(pattern) {
  return JSON.stringify(
    pattern.pieces.map((p) => [p.pieceKey, p.pathD, p.seamAllowancePathD, p.cutQty, p.gradedContours]),
  );
}
function metrics(pattern) {
  const pieces = pattern.pieces.map((p) => ({
    key: p.pieceKey,
    name: p.name,
    cut: p.cutQty,
    zone: p.fabricZone,
    fold: p.cutOnFold,
    mirror: p.mirror,
    widthMm: p.widthMm,
    heightMm: p.heightMm,
    stitchOutlineMm: extent(p.verticesMm),
    finite: numbers(p.verticesMm) && numbers(p.seamAllowanceVerticesMm),
    areaMm2: Math.round(shapeArea(p.verticesMm)),
    cutClosed: isClosedPath(p.seamAllowancePathD),
    notches: p.notches.length,
    darts: p.darts.length,
    grainMm: Math.round(
      Math.hypot(p.grainlineEnd.x - p.grainlineStart.x, p.grainlineEnd.y - p.grainlineStart.y),
    ),
    hasNativeDrawing: !!p.catalogDrawing,
    gradeCount: p.gradedContours.length,
  }));
  const keys = new Set(pieces.map((p) => p.key));
  const actualUses = pattern.techPack.assemblySteps.flatMap((s) => s.pieceKeysUsed || []);
  const covered = new Set(actualUses);
  const assemblySteps = pattern.techPack.assemblySteps.map((s) => ({
    number: s.stepNumber,
    title: s.title,
    used: s.pieceKeysUsed || [],
  }));
  const filteredSeams = pattern.validation.seamParityChecks.map((s) => ({
    pieceA: s.pieceA,
    pieceB: s.pieceB,
    edgeA: s.edgeA,
    edgeB: s.edgeB,
    lengthAMm: s.lengthAMm,
    lengthBMm: s.lengthBMm,
    deltaMm: s.deltaMm,
    status: s.status,
  }));
  const gate = checkConstruction ? checkConstruction(pattern) : null;
  return {
    pieces,
    assemblySteps,
    selectionLevel: pattern.proficiencyLevel,
    sizes: pattern.availableSizes,
    yardage: pattern.techPack.estimatedYardage,
    garmentGrainlines: pieces.filter((p) => p.grainMm > 0).length,
    instructionDanglingKeys: [...new Set(actualUses.filter((k) => !keys.has(k)))],
    unusedPieceKeys: pieces.map((p) => p.key).filter((k) => !covered.has(k)),
    gradeOutlineCount: pieces.reduce((sum, p) => sum + p.gradeCount, 0),
    seams: filteredSeams,
    engineValidation: pattern.validation,
    gate,
    notes: checkConstruction
      ? []
      : [
          'This revision has no construction-graph gate. Dataset records its measurements without claiming coverage of undeclared edges.',
        ],
  };
}
function measureGuideLevels(current) {
  const levels = [1, 4, 7, 10].map((level) => updateLocalGuide(current, level));
  return {
    geometryIdentical: levels.every((p) => canonicalGeometry(p) === canonicalGeometry(current)),
    instructionWords: levels.map((p) => ({
      level: p.proficiencyLevel,
      words: p.techPack.assemblySteps
        .map((s) => s.instruction.trim().split(/\s+/).length)
        .reduce((a, b) => a + b, 0),
    })),
  };
}

let current;
globalThis.campaign = {
  draft(spec) {
    current = draftLocalPattern(spec);
    current = {
      ...current,
      draftSpec: current.draftSpec ?? { ...spec, proficiencyLevel: spec.proficiencyLevel },
    };
    const preview = renderAssemblyPreview(current);
    if (preview) {
      current.finishedPreviewImageUrl = preview;
      current.finishedPreviewCaption = 'Approximate assembly based on the drafted pieces.';
    }
    const report = metrics(current);
    report.guideRewrites = measureGuideLevels(current);
    return report;
  },
  reopen(project) {
    const revised = updateLocalGuide(project, project.proficiencyLevel);
    if (canonicalGeometry(revised) !== canonicalGeometry(project))
      throw new Error('Changing the guide changed the drafted geometry.');
    const wordingChanged =
      JSON.stringify(revised.techPack.assemblySteps) !== JSON.stringify(project.techPack.assemblySteps);
    current = wordingChanged ? revised : project;
    return { wordingChanged, guideRewrites: measureGuideLevels(current) };
  },
  project() {
    return JSON.stringify(current, null, 2);
  },
  svg() {
    return buildStandaloneSvg(current, cutOptions);
  },
  print(format = 'letter') {
    return exportPatternPdf(current, format, cutOptions);
  },
  techPack() {
    return exportTechPackPdf(current);
  },
};
