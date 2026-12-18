import {certify,updateLocalGuide} from '../local/construction';
import type {ConfirmedDraftSpec,UniversalPatternBundle} from '../types/pattern';
import {trouserSchema,type TrouserPlan} from './plan';
import {trouserParts} from './trouserGraph';
import {GraphBuilder,drawingMarks} from '../local/constructionGraph';
import {canonicalJson} from './issue';
import {waistPlan} from './trouserWaist';

function details(m:TrouserPlan) {
  const w=waistPlan(m);
  const options={position:m.position,adjuster:m.adjuster};
  const measurements=Object.fromEntries(Object.entries(m).filter((e):e is [string,number]=>typeof e[1]==='number'));
  const closures=m.adjuster==='buttons'?['Twin buttonhole elastic channels','Two protected buttons']:
    m.adjuster==='tabs'?['Paired release pleats with woven tabs','Two side buttons']:['Fixed pull-on opening'];
  const notions=[
    {item:'Thread',spec:'Matching all-purpose sewing thread',quantity:'1 spool'},
    {item:'Tools',spec:'Machine, universal 80/12 needle, tape, chalk, pins, scissors and steam iron',quantity:'1 set'},
  ];
  if(m.adjuster!=='none')notions.push({item:'Buttons',spec:m.adjuster==='tabs'?'12 mm flat buttons. Test the 15 mm holes on scraps.':'Low-profile 12 mm buttons. Match the actual slots before buying.',quantity:'2 plus a spare'});
  if(m.adjuster==='buttons')notions.push(
    {item:'Buttonhole elastic',spec:w.elasticWidth+' mm wide, '+m.pitch+' mm pitch. Cut 2 × '+(+w.elasticCut.toFixed(2))+' mm after locating the first and last slots.',
      quantity:Math.ceil(w.elasticCut*2+2*m.pitch+150)+' mm including test piece'},
    {item:'Threading aid',spec:'Closed safety pin narrower than the exit slot',quantity:'1'});
  return {w,options,measurements,closures,notions};
}
export function draftTrousers(input:ConfirmedDraftSpec):UniversalPatternBundle {
  const m=trouserSchema.parse(input.stitch?.trousers);
  if(input.gradingStyle!=='single-size')throw Error('Draft each pair to its own body measurements.');
  if(!Number.isFinite(input.seamAllowanceMm)||input.seamAllowanceMm<6||input.seamAllowanceMm>15)
    throw Error('Use a 6–15 mm trouser seam allowance and test it on a scrap.');
  if(/knit|jersey|minky|fleece|felt/i.test(input.fabricType))throw Error('Choose a woven fabric with drape for these trousers.');
  const {w,options,measurements,closures,notions}=details(m);
  const sample=['seat','band','inseam','frontRise','backRise','thigh'].filter(k=>!m.confirmed.includes(k)||m.recheck?.includes(k));
  const status=sample.length?'Fitting sample. Confirm '+sample.map(k=>({band:'band circumference',frontRise:'front rise',backRise:'back rise'}[k]??k)).join(', ')+'.':'Measured fitting draft. Check a test pair before final fabric.';
  const level=input.proficiencyLevel??1;
  const spec:ConfirmedDraftSpec={...input,constructionId:'stitch-trousers',measurements,
    baseSize:input.baseSize||'Custom',proficiencyLevel:level,closures,
    options:{...input.options,...options},features:['Plain hems','Fitted front and back rise',...closures],
    targetDimensionsSummary:status+' Inseam '+m.inseam+' mm. Nominal band '+w.closed+'–'+(w.closed+w.travel)+' mm, opens to '+w.released+' mm.',
    scaleMm:{width:(m.seat+m.ease)/2,height:m.frontRise+m.inseam,depth:m.hem}};
  const {pieces,steps,declare,hip,thigh}=trouserParts(m,spec);
  const fabric=spec.fabricType==='twill'?'Soft woven lyocell or cotton twill':spec.fabricType+' suitable for woven trousers';
  const kit:UniversalPatternBundle={id:'pat_'+crypto.randomUUID(),draftSpec:spec,title:spec.objectName,category:'Clothing',
    subSilhouette:spec.subSilhouette,unitSystem:spec.unitSystem,primaryColor:spec.primaryColor,sourceType:spec.sourceType,
    baseSize:spec.baseSize,proficiencyLevel:level,seamAllowanceMm:spec.seamAllowanceMm,
    availableSizes:[spec.baseSize],driveReferencesUsed:[],searchCitations:[],pieces,
    validation:{passed:false,maxDeltaMm:0,symbolCompletenessScore:0,seamParityChecks:[],summaryNotes:[]},
    createdAt:new Date().toISOString(),
    techPack:{
      fabricSummary:fabric,estimatedYardage:'',materials:[{item:'Main fabric',spec:fabric,quantity:''}],notions,
      cuttingInstructions:[
        spec.targetDimensionsSummary,
        'Finished seat '+hip+' mm. Leg at fork '+(+thigh.toFixed(2))+' mm. Each hem '+m.hem+' mm.',
        'First buy practice cloth. Confirm the fit, sitting ease and recovery before buying final fabric. Allow extra length for shrinkage.',
        'Print at actual size. Measure the 100 mm test square first. Seams include '+spec.seamAllowanceMm+' mm, with 30 mm at both hems. Support is cut to size.',
        ...(m.adjuster==='buttons'?[w.reachAtFirst===null?'Stretch a marked 100 mm tape sample, then release and check recovery. Test at the loosest setting before cutting final cloth.':
          'At the first setting the tested stretch gives a theoretical upper span of '+(+w.reachAtFirst.toFixed(1))+' mm. This is not a comfort or tension recommendation. Unbutton to dress.']:[]),
        ...pieces.map(p=>p.name+' · Cut '+p.cutQty+(p.mirror?' mirrored':'')+'. '+p.sewingNotes)
      ],cuttingLayoutSvg:'',assemblySteps:steps,
    }};
  return updateLocalGuide(certify(kit,[{size:spec.baseSize,spec}],false,declare),level);
}

/** Rebuild from the stored measurements. Changes to a closure, tape pitch,
 * turned hem or layer must not leave an older paper issue eligible to cut. */
export function trouserBlockers(pattern:UniversalPatternBundle) {
  const spec=pattern.draftSpec;
  if(!spec?.stitch?.trousers&&spec?.constructionId!=='stitch-trousers')return [];
  const stale='The trouser measurements, adjustment marks or supplies changed. Re-draft this pair before printing.';
  try{
    const m=trouserSchema.parse(spec.stitch?.trousers), {options,measurements,closures,notions}=details(m);
    if(spec.constructionId!=='stitch-trousers'||spec.options?.position!==options.position||spec.options?.adjuster!==options.adjuster||
      JSON.stringify(closures)!==JSON.stringify(spec.closures)||
      Object.entries(measurements).some(([k,v])=>spec.measurements?.[k]!==v)||
      JSON.stringify(pattern.techPack.notions)!==JSON.stringify(notions))return [stale];
    const {pieces,steps,declare}=trouserParts(m,spec);
    const graph=new GraphBuilder(pieces,steps,spec,spec.baseSize);
    declare(graph);
    const actualGraph=pattern.constructionGraph?.sizes[0];
    if(!actualGraph||canonicalJson(graph.data.joins)!==canonicalJson(actualGraph.joins)||
      canonicalJson(graph.data.finishes)!==canonicalJson(actualGraph.finishes)||
      canonicalJson(graph.data.measures)!==canonicalJson(actualGraph.measures)||
      canonicalJson(graph.data.openings)!==canonicalJson(actualGraph.openings))return [stale];
    const expected=drawingMarks(graph.data,pieces);
    if(pieces.length!==pattern.pieces.length || pieces.some(piece=>{
      const actual=pattern.pieces.find(p=>p.pieceKey===piece.pieceKey);
      const marks=canonicalJson(expected.get(piece.pieceKey));
      return !actual||piece.pathD!==actual.pathD||piece.cutQty!==actual.cutQty||
        piece.mirror!==actual.mirror||actual.cutOnFold||piece.fabricZone!==actual.fabricZone||
        piece.sewingNotes!==actual.sewingNotes||canonicalJson(actual.constructionMarks)!==marks||
        canonicalJson(actual.gradedContours[0].constructionMarks)!==marks;
    })||steps.length!==pattern.techPack.assemblySteps.length||steps.some((s,i)=>{
      const step=pattern.techPack.assemblySteps[i];
      return step.title!==s.title||(step.sourceInstruction??step.instruction)!==s.instruction;
    }))return [stale];
    return [];
  }catch{return [stale];}
}
