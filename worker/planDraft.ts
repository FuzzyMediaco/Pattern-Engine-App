import {buildCloudSpec} from '../src/ai/compile';
import type {Context, SavedDesign} from '../src/ai/protocol';
import {draftComponents} from '../src/local/developable/draft';
import {GraphBuilder} from '../src/local/graphBuilder';

/** Move real seam declaration into the repair loop. A proposal may have a
 * valid envelope and still fail when an opening or paired edge is located. */
export function verifyPlanDraft(design:SavedDesign,units:Context['units']) {
  const input=buildCloudSpec(design,units,'prompt');
  if (!input.componentDesign) return;
  const {bundle,spec,declare}=draftComponents(input);
  const graph=new GraphBuilder(bundle.pieces,bundle.techPack.assemblySteps,spec,bundle.baseSize);
  declare(graph);
  if (graph.data.blockers.length) throw Error(graph.data.blockers[0]);
}
