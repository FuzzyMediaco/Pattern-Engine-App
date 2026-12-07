import {buildCloudSpec,checkBrief} from '../src/ai/compile';
import type {BriefChecks,Context,SavedDesign} from '../src/ai/protocol';
import {applyGraphDrawings} from '../src/local/constructionGraph';
import {finalizeCertification,registerConstruction} from '../src/local/certification';
import {draftComponents} from '../src/local/developable/draft';
import {GraphBuilder} from '../src/local/graphBuilder';

export class AppendageCutError extends Error {
  constructor(message:string,readonly sector:number){super(message);}
}

/** Use the same drawn seam allowances and registered marks as the editor.
 * Stitch lines can pair exactly while the offset cut line still collapses. */
export function verifyPlanDraft(design:SavedDesign,units:Context['units']) {
  const input=buildCloudSpec(design,units,'prompt');
  if (!input.componentDesign) return;
  const {bundle,spec,declare}=draftComponents(input);
  const graph=new GraphBuilder(bundle.pieces,bundle.techPack.assemblySteps,spec,bundle.baseSize);
  declare(graph);
  if (graph.data.blockers.length) throw Error(graph.data.blockers[0]);
  if(spec.componentDesign?.cad || spec.componentDesign?.kernel){
    registerConstruction(bundle,graph);
    if(graph.data.blockers.length)throw Error(graph.data.blockers[0]);
    const certified=finalizeCertification(bundle);
    if(!certified.validation.passed)throw Error(certified.validation.blockers?.[0]??'The cut pattern did not pass the construction checks.');
    return certified;
  }
  applyGraphDrawings(bundle,graph.data);
  if(graph.data.blockers.length) {
    const invalid=bundle.pieces.find(piece=>!piece.seamAllowanceVerticesMm?.length);
    const bodyPanel=spec.componentDesign?.joins.find(join=>join.b.panel===invalid?.pieceKey &&
      join.b.edge==='root' && join.a.edge==='bottom')?.a.panel;
    const host=spec.componentDesign?.panels.find(panel=>panel.id===bodyPanel)?.form;
    if(host?.kind==='loft-sheet')throw new AppendageCutError(graph.data.blockers[0],host.sector);
    throw Error(graph.data.blockers[0]);
  }
  return bundle;
}

/** Preserve the component, root, cut widths and approved measurements while
 * looking for more cutting clearance in an estimated bend on a new design. */
export function fitEstimatedBend(design:SavedDesign,units:Context['units'],checks:BriefChecks,request:string,error:unknown) {
  if(!(error instanceof AppendageCutError) || /\d+(?:\.\d+)?\s*(?:°|degrees?\b)/i.test(request))return;
  const proposal=structuredClone(design.proposal);
  if(proposal.shape.kind!=='surface')return;
  const limb=proposal.shape.limbs.find(part=>part.sector===error.sector);
  if(!limb?.curl)return;
  const original=limb.curl;
  for(const fraction of [.8,.6,.4]) {
    limb.curl=original*fraction;
    try {
      checkBrief(proposal,checks,design.locks);
      verifyPlanDraft({...design,proposal},units);
      return {proposal,note:'Eased the bend on '+limb.name+' from '+Math.abs(original)+'° to '+
        Number(Math.abs(limb.curl).toFixed(1))+'° to keep a continuous cutting line. Its length and attachment are unchanged.'};
    } catch {
      // The chosen allowance still needs a complete, non-crossing outline.
    }
  }
}
