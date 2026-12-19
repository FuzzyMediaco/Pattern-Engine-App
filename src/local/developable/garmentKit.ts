import type {AssemblyStep,ConfirmedDraftSpec,PatternPiece,TechPack,UniversalPatternBundle} from '../../types/pattern';
import {rim,type GraphBuilder} from '../graphBuilder';
import {certify,updateLocalGuide} from '../construction';
import type {Surface} from '../../stitch/trouserBlock';

export const mm=(n:number)=>+n.toFixed(2)+' mm';
export function edge(s:Surface,copy:number,start:string,end=start){
  const a=s.ranges.get(start), b=s.ranges.get(end);
  if(!a||!b)throw Error('Missing '+start+' to '+end+' on '+s.piece.name+'.');
  return rim(s.piece.pieceKey,copy,a.start,b.end);
}

/** Single measured garment. Allowance, cutting layout, marks and ordered step
 * dependencies are written from the same graph as the seam checks. */
export function garmentKit(spec:ConfirmedDraftSpec,pieces:PatternPiece[],notions:TechPack['notions'],cutting:string[]){
  const steps:AssemblyStep[]=[];
  const level=spec.proficiencyLevel??4;
  const step=(title:string,instruction:string,...stock:Surface[])=>{
    const used=stock.length?stock.map(s=>s.piece):pieces;
    steps.push({stepNumber:steps.length+1,title,instruction,piecesUsed:used.map(p=>p.name),
      pieceKeysUsed:used.map(p=>p.pieceKey),diagramSvg:''});
    return title;
  };
  function build(declare:(graph:GraphBuilder)=>void) {
    if(spec.gradingStyle!=='single-size')throw Error('Draft one measured body at a time for this construction.');
    const pack:UniversalPatternBundle={
      id:'pat_'+crypto.randomUUID(),title:spec.objectName,category:'Clothing',subSilhouette:spec.subSilhouette,
      draftSpec:spec,unitSystem:spec.unitSystem,primaryColor:spec.primaryColor,sourceType:spec.sourceType,
      baseSize:spec.baseSize,proficiencyLevel:level,seamAllowanceMm:spec.seamAllowanceMm,
      availableSizes:[spec.baseSize],driveReferencesUsed:[],searchCitations:[],pieces,
      validation:{passed:false,maxDeltaMm:0,symbolCompletenessScore:0,seamParityChecks:[],summaryNotes:[]},
      createdAt:new Date().toISOString(),techPack:{
        fabricSummary:spec.fabricType,estimatedYardage:'',materials:[],notions,
        cuttingInstructions:[spec.targetDimensionsSummary,spec.additionalNotes,
          'Print at actual size. Check the 100 mm square. Transfer all balance and fastening marks. Seams include '+mm(spec.seamAllowanceMm)+' unless marked otherwise.',
          ...cutting,...pieces.map(p=>p.name+' · Cut '+p.cutQty+(p.mirror?' mirrored':'')+' from '+p.fabricZone.toLowerCase()+'. '+p.sewingNotes)],
        cuttingLayoutSvg:'',assemblySteps:steps,
      },
    };
    return updateLocalGuide(certify(pack,[{size:spec.baseSize,spec}],false,declare),level);
  }
  return {step,build};
}
