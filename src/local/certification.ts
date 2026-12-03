import type {UniversalPatternBundle} from '../types/pattern';
import {applyGraphDrawings,checkConstruction,GraphBuilder} from './constructionGraph';
import {buildCuttingLayoutSvg,planCuttingLayout} from './geometryTools';
import {mm} from './blocks';

export function registerConstruction(bundle:UniversalPatternBundle,graph:GraphBuilder) {
  const size=graph.data.size;
  (bundle.constructionGraph ??= {version:1,sizes:[]}).sizes.push(graph.data);
  if (size === bundle.baseSize) {
    for (const step of bundle.techPack.assemblySteps) {
      const joins = graph.data.joins.filter((j) => j.step === step.title);
      step.joinIds = joins.map((j) => j.id);
      const keys = new Set([
        ...(step.pieceKeysUsed || []),
        ...joins.flatMap((j) => [j.a.piece, j.b.piece]),
      ]);
      for (const finish of graph.data.finishes)
        if (finish.step === step.title) keys.add(finish.ref.piece);
      step.pieceKeysUsed = [...keys];
      step.piecesUsed = step.pieceKeysUsed.map((key) => graph.p(key).name);
    }
  }
  applyGraphDrawings(bundle, graph.data);
}

export function finalizeCertification(bundle: UniversalPatternBundle) {
  const fabricWidth = Number(bundle.draftSpec?.options?.fabricWidthMm ?? 1400);
  bundle.techPack.cuttingLayoutSvg = buildCuttingLayoutSvg(bundle.pieces, fabricWidth);
  const materialDetails = bundle.techPack.materials;
  bundle.techPack.materials = planCuttingLayout(bundle.pieces, fabricWidth).map((row) => {
    const title = row.zone === 'Main' ? 'Main fabric' : row.zone + ' fabric';
    const spec =
      row.placements[0].piece.materialSpec ||
      (row.placements[0].piece.materialGroup && bundle.draftSpec?.fabricType + ', '+row.zone.toLowerCase()) ||
      materialDetails.find((m) => m.item.toLowerCase() === title.toLowerCase())?.spec ||
      (row.zone === 'Main' ? bundle.techPack.fabricSummary : row.zone);
    return {
      item: title,
      spec,
      quantity: `${(Math.ceil(row.lengthMm / 50) * 0.05).toFixed(2)} m × ${mm(fabricWidth)} wide`,
    };
  });
  bundle.techPack.estimatedYardage = bundle.techPack.materials
    .map((m) => m.item + ' ' + m.quantity.split(' ×')[0])
    .join(' · ');
  const verdict = checkConstruction(bundle);
  const delta = Math.max(0, ...verdict.seamParityChecks.map((c) => c.deltaMm));
  bundle.validation = {
    ...bundle.validation,
    passed: verdict.passed,
    seamParityChecks: verdict.seamParityChecks,
    maxDeltaMm: delta,
    blockers: verdict.blockers,
    summaryNotes: [...verdict.notes, ...verdict.blockers.slice(0, 8)],
  };
  return bundle;
}
