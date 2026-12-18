import {closedSpan} from './sizing';
import type {TrouserPlan} from './plan';

/** All distances are seam-line mm. Travel is the total of two independent sides.
 * The cloth ring is dimensioned for putting the trousers on with both ends free.
 * Slot pitch controls nominal extension only, never unmeasured elastic tension. */
export function waistPlan(t:TrouserPlan) {
  const closed=t.band+20,depth=40,travel=t.travel,pitch=t.pitch;
  const steps=Math.round(travel/(2*pitch));
  if(t.adjuster==='none'){
    if(travel!==0) throw Error('A fixed band needs zero adjustment travel. Choose fabric tabs for adjustable trousers without elastic.');
    if(closed<t.seat+50)throw Error('A fixed woven opening cannot pass over the seat. Choose releasable side tabs or a larger band.');
  } else {
    if(!(steps>=1 && steps<=15 && Math.abs(2*steps*pitch-travel)<.0001))
      throw Error('Set the total adjustment to a whole number of paired intervals of '+2*pitch+' mm. Check both tapes before cutting.');
    if(t.adjuster==='tabs' && pitch<20)throw Error('Give the fabric tab buttonholes at least 20 mm of spacing.');
  }
  // Tabs need a visible fold even in the loosest buttoned position.
  const released=Math.max(t.seat+50,closed+travel)+(t.adjuster==='tabs'?24:0);
  const front=closed*.5, rear=released-front;
  const take=(released-closed)/2,button=26,anchor=take+60;
  const settings=Array.from({length:steps+1},(_,i)=>{
    const pull=Math.max(0,take-i*pitch);
    return closedSpan([front,rear],[pull,pull],t.band).finishedMm;
  });
  if(Math.abs(settings[0]-closed)>.001||Math.abs(settings[settings.length-1]-closed-travel)>.001)
    throw Error('The back band cannot open to both requested settings. Check the two release lengths.');
  const elasticWidth=20,slotStart=7,slotEnd=33;
  const pathMin=(closed-front)/2+button,pathMax=pathMin+travel/2;
  // Keep 20 mm accessible past the exit with both ends released, even when
  // the extra dressing reserve exceeds the longest paired setting.
  const tail=20+Math.max(0,rear/2-pathMax);
  const elasticCut=pathMax+15+tail,tabWidth=26,tabLength=anchor+button-take+travel/2+18;
  const shieldLength=button+travel/2+tail+10;
  const requiredStretchPct=100*(rear/2/pathMin-1);
  if(t.adjuster==='buttons'){
    if(shieldLength>front/2-5)throw Error('The two button covers would overlap. Reduce travel or use outside tabs.');
    if(rear>2.05*(closed-front))throw Error('The back would bunch too tightly for the channels. Widen the fitted band or split the release into pleats.');
    if(t.recoveryPct!==undefined && t.recoveryPct<95)throw Error('The elastic recovered less than 95%. Retest another tape or switch to nonelastic tabs.');
  }
  const extension=t.testedStretchPct===undefined?null:pathMin*t.testedStretchPct/100;
  return {front,rear,depth,closed,released,travel,pitch,settings,take,button,anchor,tabLength,tabWidth,
    elasticWidth,elasticCut,tail,shieldLength,slotStart,slotEnd,pathMin,pathMax,extension,
    // Measuring stretch only gives a material upper bound, not a safe wearing pressure.
    reachAtFirst:extension===null?null:Math.min(released,closed+2*extension),
    requiredStretchPct:Math.max(0,requiredStretchPct)};
}
export type WaistPlan=ReturnType<typeof waistPlan>;
