import {checkLapFit,fitLimits} from './fitLimits';
import {draftComponents} from '../local/developable/draft';
import {GraphBuilder} from '../local/graphBuilder';
import {instructionAtLevel} from '../local/skillGuide';
import {canonicalJson} from '../stitch/issue';
import type {UniversalPatternBundle} from '../types/pattern';
import {compileProgram} from './program';
import {programPlan} from './workspace';

const equal=(a:unknown,b:unknown)=>canonicalJson(a)===canonicalJson(b);

/** Regenerate actual joins and supplies from the operation inputs. Merely
 * checking the cached graph would accept the deletion of a surface seam,
 * an extra cutting guide, or a stale slider after a change in hinge width. */
export function programFeatureBlockers(p:UniversalPatternBundle):string[]{
  const spec=p.draftSpec,design=spec?.componentDesign;
  if(!spec||!design||(!design.features&&!design.drafting)||spec.constructionId!=='components'||spec.options?.atelierKind!=='program')
    return ['Restore the panel program and parent cuts before exporting.'];
  const errors:string[]=[];
  try{
    // Both copies of a serialized graph can be modified together. Replay
    // the bounded source with the current dimensions and re-run the solver.
    if(design.drafting){
      const {width,height,depth}=spec.scaleMm;
      const replay=compileProgram(design.drafting.source,{width,height,depth:depth??0},spec.seamAllowanceMm,spec.fabricType);
      if(!equal(replay,design))errors.push('The saved cuts or checks differ from the panel program. Recompile the current revision.');
    }
    if(!equal(programPlan(design.features),spec.stitch))errors.push('The saved operations differ from the lining, window or insert measurements.');
    if(design.features?.some(f=>f.kind==='wrapClosure')){
      const measurements=(p.atelier?.turns??[]).filter(t=>t.by==='maker').map(t=>t.text)
        .filter(text=>fitLimits(text,spec.unitSystem).length);
      // Keep a previous two-rim minimum across edits to fabric and hardware.
      // A new explicit pair supersedes it, e.g. a different wearer.
      const pair=measurements.filter(t=>fitLimits(t,spec.unitSystem).length>=2).at(-1);
      if(pair)checkLapFit(design,pair,spec.unitSystem);
      if(measurements.length&&measurements.at(-1)!==pair)checkLapFit(design,measurements.at(-1)!,spec.unitSystem);
    }
    const actual=p.constructionGraph?.sizes.find(s=>s.size===p.baseSize);
    if(!actual)return ['Restore the construction graph for the working size.'];
    const {bundle,declare}=draftComponents(spec);
    const graph=new GraphBuilder(bundle.pieces,bundle.techPack.assemblySteps,spec,p.baseSize);
    declare(graph);
    for(const key of ['joins','finishes','openings','measures','separateItems'] as const)
      if(!equal(graph.data[key],actual[key]))errors.push('Rebuild the attachment '+key+' from the current cuts.');
    if(!equal(bundle.techPack.notions,p.techPack.notions))errors.push('Update the hardware list for the current attachments.');
    for(const piece of bundle.pieces){
      const stored=p.pieces.find(q=>q.pieceKey===piece.pieceKey);
      if(!stored||stored.materialGroup!==piece.materialGroup||stored.materialSpec!==piece.materialSpec)
        errors.push('Restore the assigned material for '+piece.name+'.');
    }
    const steps=p.techPack.assemblySteps;
    if(steps.length!==bundle.techPack.assemblySteps.length||bundle.techPack.assemblySteps.some((s,i)=>
      s.title!==steps[i].title||!equal(s.pieceKeysUsed,steps[i].pieceKeysUsed)||s.instruction!==steps[i].sourceInstruction||
      instructionAtLevel(s.instruction,s.title,p.proficiencyLevel)!==steps[i].instruction))
      errors.push('Restore the verified attachment order and opening instructions.');
  }catch(e){errors.push(e instanceof Error?e.message:'Recompile the attachment program.')}
  return errors;
}
