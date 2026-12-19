import type {UniversalPatternBundle as Pattern,ConfirmedDraftSpec} from '../types/pattern';
import {canonicalJson} from '../stitch/issue';
import {exportBlockers} from '../utils/exportReadiness';
import {buildRecord,projectProblems} from './project';
import {compileProgram} from './program';

export const reissuedGuide='I updated the sewing guide and rechecked the matching cuts. Use the new guide and check the supplies before continuing.';

// An older compiler can differ by floating-point roundoff or revised sewing
// directions. A 1e-7 mm comparison here only selects candidates for a new
// issue. The new issue must pass all current checks without any exemptions.
const compare=(x:unknown)=>canonicalJson(JSON.parse(JSON.stringify(x,(_,v)=>
  typeof v==='number'&&Math.abs(v)<100000?Math.round(v*1e7)/1e7:v)));
function evidence(p:Pattern) {
  const d=structuredClone(p.draftSpec!.componentDesign!);
  if(d.drafting)d.drafting.resources.expandedBytes=0;
  for(const join of d.joins)delete join.instruction;
  return compare({
    design:d,cuts:p.pieces,plan:p.draftSpec?.stitch,materials:p.techPack.materials,
    steps:p.techPack.assemblySteps.map(s=>[s.title,s.stepNumber,s.pieceKeysUsed,s.joinIds]),
    graph:p.constructionGraph?.sizes.map(g=>[g.size,g.joins,g.finishes,g.openings,g.measures,g.separateItems,g.brief.fabricWidthMm])
  });
}

type Redraft=(spec:ConfirmedDraftSpec)=>Promise<Pattern>;
// Re-open a reviewed project after a compiler change. Never edit the saved
// record or replace a pending, damaged or manually altered revision.
export async function refreshGuide(p:Pattern,draft:Redraft):Promise<Pattern|undefined>{
  const s=p.draftSpec,m=p.atelier,r=m?.record,program=s?.componentDesign?.drafting;
  if(!s||!m||!r||!program||r.state!=='issued'||r.pose!=='sewn'||!r.paper||!p.validation.passed||
    s.options?.atelierKind!=='program'||s.constructionId!=='components'||m.current?.tool.method!=='program')return;
  try{
    if(projectProblems(p).length||!exportBlockers(p).length)return;
    const spec=structuredClone(s);
    spec.componentDesign=compileProgram(program.source,{...s.scaleMm,depth:s.scaleMm.depth??0},spec.seamAllowanceMm,spec.fabricType);
    const fresh=await draft(spec);
    if(!fresh.validation.passed||fresh.baseSize!==p.baseSize||fresh.title!==p.title||
      fresh.proficiencyLevel!==p.proficiencyLevel||evidence(p)!==evidence(fresh))return;
    const {assemblyStatus,prepareAssembly}=await import('../utils/assemblyPreview');
    await prepareAssembly(fresh);
    if(assemblyStatus(fresh).kind!=='sewn')return;
    const meta=fresh.atelier=structuredClone(m);
    meta.parent=p.id;
    meta.repairs=[...m.repairs,reissuedGuide].slice(-12);
    meta.record=buildRecord(fresh,meta,crypto.randomUUID(),r.brief,'issued','sewn',
      [...r.history,{phase:'verify',call:0,result:'Recompiled unchanged physical cuts and their joins from issue '+r.issue+'.'}],p);
    // The operation order, physical pieces and joins were compared above.
    // Preserve progress without ever overwriting a local progress record.
    if(p.work)fresh.work=structuredClone(p.work);
    if(exportBlockers(fresh).length)return;
    return fresh;
  }catch{return}
}
