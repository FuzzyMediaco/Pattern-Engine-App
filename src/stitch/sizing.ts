// Finished circumference at a defined cross-section. Lengths are seam-line
// widths of individual physical copies, prior to fastening or taking up folds.
export function closedSpan(widths:number[],takeups:number[],bodyMm:number){
 if(!widths.length||widths.some(n=>!Number.isFinite(n)||n<=0)||takeups.some(n=>!Number.isFinite(n)||n<0)||!Number.isFinite(bodyMm)||bodyMm<=0)
  throw Error('Check the actual seam spans, overlap and body measurement.');
 const span=widths.reduce((a,b)=>a+b,0)-takeups.reduce((a,b)=>a+b,0);
 if(span<=0)throw Error('The closure consumes the entire opening.');
 return {finishedMm:span,easeMm:span-bodyMm};
}
