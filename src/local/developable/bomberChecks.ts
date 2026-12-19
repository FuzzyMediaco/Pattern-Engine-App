import type {GarmentPlan} from '../../ai/garmentPlan';
import type {ConstructionRef,UniversalPatternBundle as Pattern} from '../../types/pattern';
import {measureRef} from '../graphBuilder';
import {bomberIds as ids} from './bomber';
import {facingPreparation} from './bomberAccess';
import {zipperFinishStep} from './jacketDetails';

// Keep the editable plan, measured sewing paths and bill in agreement.
// Old projects without the new access fields keep their original checks.
export function bomberAccessProblems(p:Pattern,plan?:GarmentPlan){
  const design=p.draftSpec?.componentDesign,b=design?.bomber;
  if(!b)return [];
  const graph=p.constructionGraph?.sizes.find(g=>g.size===p.baseSize);
  const problems:string[]=[];
  const find=(key:string)=>p.pieces.find(c=>c.pieceKey===key);
  const index=(title:string)=>p.techPack.assemblySteps.findIndex(step=>step.title===title);
  const stock=find(ids.facingSupport);
  const mode=b.facingInterfacing??'none';
  const prep=facingPreparation(mode);
  const bill=p.techPack.materials.filter(m=>m.item==='Facing interfacing fabric');
  const supportError='Rebuild both mirrored facing supports and the matching interfacing supply before attaching the facings.';
  if(plan&&mode!==(plan.facingInterfacing??'none')||!prep&&(stock||bill.length))
    problems.push(supportError);
  if(prep){
    const host=find(ids.facing),seams=graph?.joins??[];
    const overlays=seams.filter(j=>j.a.piece===ids.facingSupport);
    const start=index(prep.operation);
    const edges=host?.geometry?.edges.length;
    if(!stock||!host||!edges||stock.cutQty!==2||!stock.mirror||stock.pathD!==host.pathD||
        stock.materialSpec!==prep.material||stock.materialGroup!=='Facing interfacing'||
        bill.length!==1||!bill[0].spec.startsWith(prep.material)||!(parseFloat(bill[0].quantity)>0)||
        start<0||overlays.length!==2*edges||[0,1].some(n=>overlays.filter(j=>j.a.copy===n).length!==edges)||
        overlays.some(j=>j.b.piece!==ids.facing||j.b.copy!==j.a.copy||j.orientation!=='same'||j.overlay!=='b'||
          j.step!==prep.operation||j.insertion!==prep.instruction)||
        seams.some(j=>!j.overlay&&(j.a.piece===ids.facing||j.b.piece===ids.facing)&&index(j.step)<=start))
      problems.push(supportError);
  }
  if(b.turningGapMm!==undefined||plan?.turningGapMm!==undefined||plan?.turningSeam||plan?.turningSide){
    const gapError='Recheck the turning opening on both lining edges. Turn and close it by hand after joining the shell and before topstitching.';
    const gaps=design!.joins.filter(j=>j.turningGapMm!==undefined);
    const source=gaps[0],wanted=b.turningGapMm,copy=b.turningSide==='right'?1:0,side=b.turningSeam==='side';
    if(!graph||!source||gaps.length!==1||wanted===undefined||source.turningGapMm!==wanted||
        plan?.turningGapMm!==undefined&&plan.turningGapMm!==wanted||
        plan?.turningSide&&plan.turningSide!==b.turningSide||plan?.turningSeam&&plan.turningSeam!==b.turningSeam||
        source.a.panel!==(side?ids.liningFront:ids.liningSleeve)||source.a.copy!==copy||
        source.b.panel!==(side?ids.liningBack:ids.liningSleeve)||source.b.copy!==(side?0:copy)){
      problems.push(gapError);
    }else{
      const id='S'+(design!.joins.indexOf(source)+1);
      const shut=graph.joins.find(j=>j.id===id+' gap');
      const opening=graph.openings.find(o=>o.label==='Turning opening '+id);
      const finish=zipperFinishStep(b);
      const matches=(ref:ConstructionRef)=>{
        const piece=find(ref.piece);
        if(!piece||ref.kind!=='rim')return false;
        try{return Math.abs(measureRef(ref,piece)-wanted)<.05;}catch{return false;}
      };
      const ref=opening?.refs[0];
      if(!shut||!opening||opening.step!==shut.step||opening.refs.length!==1||opening.minimumMm!==wanted||
          shut.a.piece!==source.a.panel||shut.a.copy!==copy||shut.b.piece!==source.b.panel||shut.b.copy!==source.b.copy||
          ref?.kind!=='rim'||shut.a.kind!=='rim'||ref.start!==shut.a.start||ref.end!==shut.a.end||
          ref.piece!==shut.a.piece||ref.copy!==shut.a.copy||!matches(shut.a)||!matches(shut.b)||
          index(shut.step)<0||graph.joins.some(j=>!j.overlay&&j!==shut&&index(j.step)>=index(shut.step))||
          finish&&index(shut.step)>=index(finish.title))
        problems.push(gapError);
    }
  }
  return problems;
}
