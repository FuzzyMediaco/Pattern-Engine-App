import {readAdjustment} from '../engineering/bandAttachment';
import type {ConfirmedDraftSpec,UniversalPatternBundle} from '../types/pattern';
import {measureRef} from '../local/graphBuilder';

// Finished circumference at a defined cross-section. Lengths are seam-line
// widths of individual physical copies, prior to fastening or taking up folds.
export function closedSpan(widths:number[],takeups:number[],bodyMm:number){
 if(!widths.length||widths.some(n=>!Number.isFinite(n)||n<=0)||takeups.some(n=>!Number.isFinite(n)||n<0)||!Number.isFinite(bodyMm)||bodyMm<=0)
  throw Error('Check the actual seam spans, overlap and body measurement.');
 const span=widths.reduce((a,b)=>a+b,0)-takeups.reduce((a,b)=>a+b,0);
 if(span<=0)throw Error('The closure consumes the entire opening.');
 return {finishedMm:span,easeMm:span-bodyMm};
}

type Body=Record<string,number>;
export const skirtLandmarks={
  mini:(m:Body)=>Math.round(m.waistToKnee*.69),
  knee:(m:Body)=>m.waistToKnee,
  midi:(m:Body)=>Math.round(m.waistToKnee+.5*(m.waistToFloor-m.waistToKnee)),
  maxi:(m:Body)=>m.waistToFloor-50,
  floor:(m:Body)=>m.waistToFloor,
};

export function skirtFit(spec:ConfirmedDraftSpec) {
  const body=spec.measurements!, o=spec.options!;
  const length=spec.scaleMm.height, band=Number(o.bandDepthMm), sweep=Number(o.hemSweepMm);
  const waist=body.waist+Number(o.waistEaseMm)+(readAdjustment(o)?.travel??0), hip=body.hip+Number(o.hipEaseMm);
  const drop=length-band, hipDrop=body.waistToHip-band, circle=o.circle===true;
  const opening=Number(o.openingMm), fabricWidth=Number(o.fabricWidthMm), sa=spec.seamAllowanceMm;
  if(![waist,hip,drop,hipDrop,sweep,band,opening,fabricWidth,sa,body.waistToKnee,body.waistToFloor].every(Number.isFinite))
    throw Error('Supply the waist, full hip, hip drop and finished length in the selected units.');
  if(body.waist<350||body.waist>1800||body.hip<450||body.hip>2000||hip<waist||
     hipDrop<70||hipDrop>350||body.waistToKnee<=body.waistToHip||body.waistToFloor<=body.waistToKnee)
    throw Error('Check the waist, hip and the vertical distances from the waist to each landmark.');
  if(band<20||band>65||Number(o.waistEaseMm)<12||Number(o.waistEaseMm)>120||Number(o.hipEaseMm)<35||Number(o.hipEaseMm)>250)
    throw Error('Use a 20–65 mm band, 12–120 mm waist ease and 35–250 mm hip ease for a woven skirt.');
  if(drop<hipDrop+75||length>1800||sa<6||sa>15||fabricWidth<450||fabricWidth>3500)
    throw Error('Leave at least 75 mm below the hip. Use 6–15 mm seam allowance and a usable fabric width of 450–3500 mm.');
  const zipRun=opening-band;
  if(zipRun<hipDrop+15||zipRun>=drop-40||waist+2*zipRun<body.hip+40)
    throw Error('The zipper must pass the full hip with room to dress, ending at least 40 mm above the hem.');
  const angle=circle?2*Math.PI:(sweep-hip)/(drop-hipDrop);
  const fullHip=circle?waist+angle*hipDrop:hip;
  if(fullHip<hip||angle<=0||angle>2*Math.PI+.00001||Math.abs((circle?waist+angle*drop:sweep)-sweep)>.01)
    throw Error('Check the hem sweep against the full hip and finished length. Use a wider hip or a longer skirt for that flare.');
  // Choose the smallest even number of balanced gores that fits the actual
  // stock width, with room for the angled seam and narrow rolled hem.
  let count=circle?6:4;
  const radius=sweep/angle;
  const width=()=>2*(radius+12)*Math.sin(angle/(2*count))+3*sa;
  while(count<16&&width()>fabricWidth)count+=2;
  if(width()>fabricWidth)throw Error('The flare is wider than the usable cloth even with 16 gores. Increase the fabric width or reduce the hem sweep.');
  return {length,band,waist,hip:fullHip,drop,hipDrop,opening,zipRun,sweep,count,circle,radius,angle:angle/count};
}

// Walk the registered waist intervals on the issued cuts. At the hip,
// intersect the stitch polygon itself, independent of the dimension label.
export function skirtSpans(pattern:UniversalPatternBundle){
  const gore=pattern.pieces.find(p=>p.pieceKey==='gore');
  const band=pattern.pieces.find(p=>p.pieceKey==='band');
  const joins=pattern.constructionGraph?.sizes[0].joins.filter(j=>j.a.piece==='gore'&&j.b.piece==='band');
  const spec=pattern.draftSpec!;
  if(!gore||!band||!joins||joins.length!==gore.cutQty||new Set(joins.map(j=>j.a.copy)).size!==gore.cutQty)
    throw Error('Attach each gore to its own waistband interval before checking the fit.');
  const waist=joins.reduce((total,j)=>total+measureRef(j.a,gore),0);
  const bandLength=joins.reduce((total,j)=>total+measureRef(j.b,band),0);
  const depth=spec.measurements!.waistToHip-Number(spec.options!.bandDepthMm);
  const points=gore.verticesMm;
  const y=Math.min(...points.map(p=>p.y))+depth;
  const widths:number[]=[];
  for(const [i,a] of points.entries()){
    const b=points[(i+1)%points.length];
    if((a.y<=y&&b.y>y)||(b.y<=y&&a.y>y))widths.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));
  }
  // On a full circle the hip station follows the concentric arc.
  const hip=spec.options!.circle?waist+2*Math.PI*depth:
    widths.length===2?Math.abs(widths[1]-widths[0])*gore.cutQty:NaN;
  if(![waist,bandLength,hip].every(Number.isFinite)||Math.abs(waist-bandLength)>1)
    throw Error('Check the skirt waist seam, matching band and full hip station.');
  return {waist,hip};
}
