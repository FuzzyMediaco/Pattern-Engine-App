import type { AssemblyStep, ConfirmedDraftSpec, UniversalPatternBundle } from '../types/pattern';
import { getCatalogDesign } from './catalogInfo';
import { applyGraphDrawings, GraphBuilder } from './constructionGraph';
import { buildPieceAccurateStepDiagramSvg } from './geometryTools';

type Draft = (spec: ConfirmedDraftSpec) => UniversalPatternBundle;
const garments = [
  { id: 'hugo', name: 'Hoodie' },
  { id: 'paco', name: 'Joggers' },
] as const;

function optionsFor(spec: ConfirmedDraftSpec, id: string) {
  const values = spec.options || {},
    selected: NonNullable<ConfirmedDraftSpec['options']> = {};
  if (values.fabricWidthMm !== undefined) selected.fabricWidthMm = values.fabricWidthMm;
  for (const field of getCatalogDesign(id)!.options) {
    const value = values[id + '.' + field.key] ?? values[field.key];
    if (value !== undefined) selected[field.key] = value;
  }
  return selected;
}

/** Compose the two separate finished garments. Piece keys and SVG symbol IDs are
 * already scoped by their native design. Seam names, marks and step titles also
 * receive a garment prefix so shared terms can never identify the wrong join. */
export function draftTracksuit(spec: ConfirmedDraftSpec, draft: Draft): UniversalPatternBundle {
  const components = garments.map(({ id, name }) => ({
    label: name,
    bundle: draft({
      ...spec,
      constructionId: id,
      objectName: name,
      subSilhouette: name,
      options: optionsFor(spec, id),
    }),
  }));
  const lead = components[0].bundle;
  const pieces = components.flatMap(({ label, bundle }) =>
    bundle.pieces.map((p) => {
      const name = label + ' · ' + p.name;
      const pose = p.assembly3D;
      // Each standalone assembly has its own origin. Stack the two articles
      // vertically so the jogger panels do not occupy the hoodie in the preview.
      const assembly3D = pose && {
        ...pose,
        position: { ...pose.position, y: pose.position.y + (label === 'Hoodie' ? 0.48 : -0.48) },
        partSummary: name + ' (' + p.fabricZone + ')',
      };
      return { ...p, name, assembly3D };
    }),
  );
  const names = new Map(pieces.map((p) => [p.pieceKey, p.name]));
  if (names.size !== pieces.length) throw Error('The two tracksuit patterns share a piece identifier.');
  const level = spec.proficiencyLevel ?? 4;
  const steps: AssemblyStep[] = [];
  const pack = lead.techPack;
  const cutting = new Set<string>();
  const notions = new Map<string, (typeof pack.notions)[number]>();
  const materials = new Map<string, (typeof pack.materials)[number]>();
  const sources = new Map<string, (typeof lead.searchCitations)[number]>();
  const size = lead.baseSize;
  const graph = new GraphBuilder(pieces, steps, spec, size).data;
  graph.separateItems = [];
  for (const [index, { label, bundle }] of components.entries()) {
    const qualify = (name: string) => label + ' · ' + name;
    for (const original of bundle.techPack.assemblySteps) {
      const step = {
        ...original,
        stepNumber: steps.length + 1,
        title: qualify(original.title),
        piecesUsed: (original.pieceKeysUsed || []).map((key) => names.get(key)!),
        joinIds: original.joinIds?.map(qualify),
      };
      step.diagramSvg = buildPieceAccurateStepDiagramSvg(step, pieces, level);
      steps.push(step);
    }
    bundle.techPack.cuttingInstructions.forEach((note) => cutting.add(qualify(note)));
    for (const row of bundle.techPack.notions) notions.set(row.item, row);
    for (const row of bundle.techPack.materials) {
      const prior = materials.get(row.item);
      if (prior && prior.spec !== row.spec)
        materials.set(row.item, { ...prior, spec: prior.spec + '. ' + row.spec });
      else if (!prior) materials.set(row.item, row);
    }
    bundle.searchCitations.forEach((link) => sources.set(link.uri, link));
    if (bundle.baseSize !== size || bundle.availableSizes.length !== 1)
      graph.blockers.push(qualify('The measured sizes of the two garments must agree.'));
    const source = bundle.constructionGraph?.sizes.find((g) => g.size === size);
    if (!source) {
      graph.blockers.push(qualify('The component has no measured construction graph.'));
      continue;
    }
    graph.joins.push(
      ...source.joins.map((j) => ({
        ...j,
        id: qualify(j.id),
        step: qualify(j.step),
        ...(j.lane ? { lane: qualify(j.lane) } : {}),
      })),
    );
    graph.finishes.push(
      ...source.finishes.map((f) => ({ ...f, label: qualify(f.label), step: qualify(f.step) })),
    );
    graph.measures.push(...source.measures.map((m) => ({ ...m, label: qualify(m.label) })));
    graph.openings.push(
      ...source.openings.map((o) => ({ ...o, label: qualify(o.label), step: qualify(o.step) })),
    );
    if (index > 0) graph.separateItems.push({ piece: bundle.pieces[0].pieceKey, copy: 0 });
    graph.separateItems.push(...(source.separateItems || []));
    graph.blockers.push(...source.blockers.map(qualify));
    if (!bundle.validation.passed)
      graph.blockers.push(
        ...(bundle.validation.blockers || ['Component verification failed.']).map(qualify),
      );
  }
  if (spec.gradingStyle === 'multi-size')
    graph.blockers.push(
      'The tracksuit contains one measured hoodie and one measured pair of joggers. Supply a separately measured body for each additional size.',
    );
  const rib = materials.get('Contrast fabric');
  if (rib) {
    rib.spec = 'Stretch rib knit for the hoodie cuffs and waistband';
    notions.delete('Cuff and hem ribbing');
  }
  const lining = materials.get('Lining fabric');
  if (lining) lining.spec = 'Lightweight pocket lining for the joggers';
  const fusible = materials.get('Interfacing fabric');
  if (fusible) fusible.spec = 'Fusible interfacing for the jogger pocket welts';
  const waist = notions.get('Waist elastic');
  if (waist) {
    waist.spec = 'Fit elastic to the wearer and allow for the joined ends';
    waist.quantity = 'One waist loop';
  }
  if (pieces.some((p) => p.name === 'Joggers · Cuff'))
    notions.set('Ankle elastic', {
      item: 'Ankle elastic',
      spec: 'Fit each ankle and check it opens over the heel',
      quantity: 'Two ankle loops',
    });
  const combined: UniversalPatternBundle = {
    ...lead,
    id: crypto.randomUUID(),
    title: spec.objectName,
    category: spec.category,
    subSilhouette: spec.subSilhouette,
    draftSpec: structuredClone(spec),
    pieces,
    constructionGraph: { version: 1, sizes: [graph] },
    searchCitations: [...sources.values()],
    techPack: {
      ...pack,
      fabricSummary:
        spec.fabricType +
        '. Use stretch ribbing for the hoodie cuff and waistband, pocket lining where selected, and elastic for the jogger waistband and any ankle casings.',
      cuttingInstructions: [...cutting],
      assemblySteps: steps,
      materials: [...materials.values()],
      notions: [...notions.values()],
    },
  };
  applyGraphDrawings(combined, graph);
  return combined;
}
