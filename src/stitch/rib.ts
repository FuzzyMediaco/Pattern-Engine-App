// Recovery is the percentage of the *extension* regained after release.
// Keep the same return threshold as the adjustable elastic band check.
export function ribRecoveryProblem(recovery?:number,stretch?:number){
  if(recovery===undefined)return;
  if(!Number.isFinite(recovery)||recovery<0||recovery>100)
    return 'Enter the percentage of extension recovered on release, between 0 and 100%.';
  if(recovery>=95)return;
  const result=stretch===undefined?'':' A 100 mm swatch stretched to '+(100+stretch)+
    ' mm would remain at '+Number((100+stretch*(1-recovery/100)).toFixed(2))+' mm after release.';
  return 'The rib recovers only '+recovery+'% of its extension.'+result+
    ' Choose another rib or retest a swatch before cutting. Enter working stretch and at least 95% recovery separately.';
}
