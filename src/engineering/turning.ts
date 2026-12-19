import {DraftConstraint} from './diagnostic';
import type {ProgramTool} from './programSchema';

// Preliminary passability bound for folded fabric. A slot of length L
// opens to at most 2L perimeter. Model a rounded bundle made of the measured
// swatch stack around the widest rigid item (or the turning tool), plus the
// seam allowance. A bulky item may still need a real turning sample.
export function gapPlan(panel:string,index:number,lengths:number[],allowance:number,
  input:ProgramTool['turning'],filled:boolean,automatic:boolean,requested?:number){
  const best=Math.max(0,...lengths);
  const reserve=Math.max(6,Math.ceil(allowance*.9));
  const space=Math.min(500,Math.floor(best-2*reserve));
  const minStack=input?.stackMm??(filled?4:2);
  const rigid=Math.max(input?.toolDiameterMm??18,input?.largestRigidMm??0);
  const diameter=rigid+2*minStack;
  const minimum=Math.max(50,Math.ceil(Math.PI*diameter/2+Math.max(allowance,6)));
  const ideal=Math.max(minimum,Math.min(180,Math.round(best*(filled?.42:.31))));
  const size=automatic?Math.min(ideal,space):requested!;
  // Legacy programs that specify an actual gap keep their previous anchor
  // margins unless a swatch is supplied. An explicit gap is never shortened.
  const useBounds=automatic||!!input;
  const required=useBounds?minimum:50;
  const available=useBounds?space:Math.min(500,best-12);
  if(size<required||size>available||available<required){
    const measured=size<required?size:available;
    const expected=size<required?required:size;
    throw new DraftConstraint('Choose a turning gap on '+panel+' with at least '+required+
      ' mm clear. The usable seam permits '+Math.max(0,+available.toFixed(2))+' mm after anchoring.',{
      operation:'access',index,constraint:'turning-gap',piece:panel,unit:'mm',rails:[],
      actual:Math.max(0,measured),expected,choices:['Place the gap on a longer matched seam away from corners.',
        'Attach the rigid component after turning, or open a separate seam in the lining.']});
  }
  return {size,reserve:useBounds?reserve:6};
}
