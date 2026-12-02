import {appendageAnchor,appendageStation, flankStations, type Appendage} from '../local/developable/appendage';
import type {Loft} from '../local/developable/loft';
import {limbFootprint,limbSizing} from './appendageLayout';
import type {BriefChecks,Proposal,SavedDesign} from './protocol';

type Surface=Extract<Proposal['shape'],{kind:'surface'}>;
type Limb=Surface['limbs'][number];
type Axis=1|2;
export class SilhouetteConflict extends Error {}

/** A seated ellipsoid has two planar caps. Retain both cap diameters and
 * station heights from the proposed construction. The cap radius determines
 * where a unit sphere was sliced. A sphere seen between those two planes has
 * diameter 2H/(top-bottom). Scale its section radii to the sampled equator. */
function ellipsoid(stations:Surface['stations'],axis:Axis) {
  const widest=Math.max(...stations.map(s=>s[axis]));
  const radius=(index:number)=>Math.min(.98,stations[index][axis]/widest);
  const bottom=-Math.sqrt(1-radius(0)**2),top=Math.sqrt(1-radius(stations.length-1)**2);
  const radii=stations.map(s=>Math.sqrt(1-(bottom+(top-bottom)*s[0])**2));
  const peak=Math.max(...radii);
  return {radii:radii.map(r=>r/peak),diameterRatio:2*peak/(top-bottom),widest};
}

function curveBody(plan:Proposal,shape:Surface,locks:SavedDesign['locks'],adjust:boolean) {
  let changed=false;
  for(const axis of [1,2] as const){
    const key=axis===1?'width':'depth';
    const {radii,diameterRatio,widest}=ellipsoid(shape.stations,axis);
    if(shape.stations.some((s,i)=>Math.abs(s[axis]/widest-radii[i])>.045)) {
      if(!adjust)throw Error('The requested broad, round shell narrows too early. Shape the middle and upper rings from a rounded profile between its actual base and crown.');
      for(const [i,s] of shape.stations.entries())s[axis]=radii[i];
      changed=true;
    }
    const size=diameterRatio*plan.dimensions.height;
    // Width and depth can differ slightly for a broad rather than perfectly
    // spherical design. An explicitly supplied envelope always has priority.
    if(locks[key]!==undefined && plan.dimensions[key]<size*.84)
      throw new SilhouetteConflict('At your confirmed '+key+' this body would be oval. Keep that measurement and use an oval shell, or pick a wider measurement for a round shell?');
    if(plan.dimensions[key]<size*.94 && locks[key]===undefined){
      if(!adjust)throw Error('The proposed '+key+' makes the requested broad shell too elongated.');
      if(size>1800)throw new SilhouetteConflict('A round shell at this height exceeds the supported width. Would you prefer a shorter height or a narrower oval shell?');
      plan.dimensions[key]=size;
      changed=true;
    }
  }
  return changed;
}

/** Inward travel along the neutral seam, excluding its terminal cap so a
 * wide rounded nose alone cannot satisfy the requested bent shaft. */
export function returnTowardRoot(form:Appendage) {
  const tip=appendageStation(form,1);
  let outerX=tip.center.x;
  for(let i=0;i<=flankStations;i++)outerX=Math.max(outerX,appendageStation(form,i/flankStations).center.x);
  return outerX-tip.center.x;
}

function chooseInwardBend(loft:Loft,limb:Limb,adjust:boolean,explicitAngle:boolean) {
  const {form}=limbSizing(loft,limb,5);
  const target=.085*limb.reach;
  const hasReturn=(option:Appendage)=>returnTowardRoot(option)+.001>=target;
  if (!adjust) {
    if (!hasReturn(form)) throw Error(limb.name+' needs a visible inward return as well as an upward bend.');
    return false;
  }
  if (explicitAngle && !hasReturn(form))
    throw new SilhouetteConflict('At that angle the tips will still point outward or barely turn back. Keep your specified angle or increase the bend until the tips visibly return toward the body?');

  const safelyDevelops=(option:Limb)=>{
    try { limbFootprint(loft,option,5); }
    catch { return false; }
    return true;
  };
  if (hasReturn(form) && safelyDevelops(limb)) return false;
  if (explicitAngle) return false;
  // A short, padded arm may need to start bending earlier. Walk both
  // development profiles at their smallest useful angles, leaving the
  // supplied reach, stuffed width, root geometry and height intact.
  for (const curlAtTip of [!!limb.curlAtTip,!limb.curlAtTip]) {
    const proposed=Math.abs(limb.curl);
    let minimum=91;
    while (minimum<=155 && !hasReturn({...form,curlAtTip,curlDegrees:minimum})) minimum++;
    const preferred=Math.max(minimum,Math.ceil(proposed));
    for (const degrees of new Set([preferred,minimum])) {
      const option={...limb,curlAtTip,curl:degrees};
      if (degrees<=155 && safelyDevelops(option)) {
        limb.curl=degrees;
        limb.curlAtTip=curlAtTip;
        return true;
      }
    }
  }
  return false; // Let the caller ask the planner for a physically different proposal.
}

function filledTargets(plan:Proposal,limb:Limb) {
  const body=Math.min(plan.dimensions.width,plan.dimensions.depth);
  // A filled section's circumference is twice its total lay-flat skin width.
  // These working proportions define "thick" for this draft. They can be
  // replaced by user-supplied measurements or slimmer design choices.
  const flat=(diameter:number)=>Math.PI*diameter/2;
  const minRoot=flat(Math.min(.12*body,.18*limb.reach));
  const minShoulder=flat(Math.max(.21*body,.30*limb.reach));
  const minTip=flat(Math.max(.083*body,.115*limb.reach));
  const safeTip=limb.curlPlane==='upright'?16:12;
  const minMouth=Math.max(minRoot,2+safeTip+(minTip-safeTip)/.85);
  return {minMouth,minShoulder,minTip};
}

function thickness(plan:Proposal,limb:Limb,loft:Loft,adjust:boolean) {
  const part=limbSizing(loft,limb,5);
  const {minMouth,minShoulder,minTip}=filledTargets(plan,limb);
  if(minMouth>part.maxRoot+.001 || minShoulder>200 || minTip>120)
    throw new SilhouetteConflict('The attachment under '+limb.name+' is too narrow for the requested thick taper. Would you prefer a broader base, fewer attachments, or a slimmer limb?');
  let changed=false;
  if(part.mouth<minMouth-.001){
    if(!adjust)throw Error(limb.name+' is too narrow at the stitched root for the requested fullness.');
    limb.root=Math.min(1,(minMouth-part.safeRoot)/(part.maxRoot-part.safeRoot));
    changed=true;
  }
  const updated=limbSizing(loft,limb,5);
  const actualShoulder=2*appendageStation(updated.form,.22).halfWidth;
  if(actualShoulder+.001<minShoulder){
    if(!adjust)throw Error(limb.name+' needs more sewn circumference through its shoulder.');
    limb.shoulderMm=minShoulder;
    changed=true;
  }
  if(updated.tip+.001<minTip){
    if(!adjust)throw Error(limb.name+' tapers too sharply for the requested filled thickness.');
    limb.tip=Math.min(.85,(minTip-updated.safeTip)/(Math.min(120,updated.mouth-2)-updated.safeTip));
    changed=true;
  }
  return changed;
}

export function applySilhouette(plan:Proposal,checks:BriefChecks,locks:SavedDesign['locks'],
  makeLoft:(plan:Proposal,surface:Surface)=>Loft,adjust:boolean,request='') {
  const shape=plan.shape,changes:string[]=[];
  if(shape.kind!=='surface' || !(checks.broadRoundBody || checks.thickLimbs || checks.inwardLimbTips))return changes;
  const explicitCap=/\b(?:base|crown|cap)\s+(?:diameter|width|girth|circumference)\s+(?:of\s+)?\d|\d+(?:\.\d+)?\s*(?:mm|cm|inch(?:es)?|[″"])\s+(?:wide\s+)?(?:base|crown|cap)\b/i.test(request);
  if(checks.broadRoundBody){
    try {
      if(curveBody(plan,shape,locks,adjust&&!explicitCap))changes.push('Rounded the shell through the middle and upper sections between the base and crown.');
    } catch(error){
      if(explicitCap)throw new SilhouetteConflict('Your end-cap measurement affects the fitted round profile. Keep that cap with the current silhouette, or change the cap and round out the whole body?');
      throw error;
    }
  }
  let loft=makeLoft(plan,shape);
  let filled=false,bent=false;
  if(checks.inwardLimbTips && adjust)for(const limb of shape.limbs){
    if(limb.curlPlane!=='upright'){limb.curlPlane='upright';bent=true;}
  }
  if(checks.thickLimbs && adjust && !explicitCap && !/\b(?:preserve|keep|retain|unchanged)\b[^.!?]{0,18}\b(?:base|bottom|attachment ring)\b/i.test(request)) {
    // Open only the estimated attachment ring as far as the requested root
    // diameters need. Leave both outer measurements and all anchor fractions
    // intact. The two reinforced 12 mm runs must still fit beside each slot.
    let scale=1;
    for(const limb of shape.limbs){
      const {bank}=appendageAnchor(loft,limb.sector,limb.center);
      const room=filledTargets(plan,limb).minMouth+24;
      scale=Math.max(scale,room/(2*Math.min(limb.center,1-limb.center)*bank));
    }
    const base=shape.stations[0],limit=(checks.roundEnds||checks.broadRoundBody) ? .8 : 1;
    if(scale>1.00001 && Math.max(base[1],base[2])*scale<limit-.0001) {
      base[1]*=scale*1.00001;base[2]*=scale*1.00001;
      if(checks.broadRoundBody)curveBody(plan,shape,locks,true);
      loft=makeLoft(plan,shape);
      changes.push('Widened the lower attachment ring enough for the requested roots and two reinforced joins beside each opening.');
    }
  }
  const explicitAngle=/\d+(?:\.\d+)?\s*(?:°|degrees?\b)/i.test(request);
  const explicitLimbSize=/\d+(?:\.\d+)?\s*(?:inches|inch|in\b|cm\b|mm\b|["″])\s*(?:in\s+)?(?:diameter|thick(?:ness)?|around|girth)|(?:shoulder|tip|root|limb|arm)\s+(?:diameter|girth|thickness)\s+(?:of\s+)?\d/i.test(request);
  for(const limb of shape.limbs){
    if(checks.inwardLimbTips && limb.curlPlane!=='upright') {
      if(!adjust)throw Error('The requested inward and raised tips need registered upright skins.');
      limb.curlPlane='upright';bent=true;
    }
    if(checks.thickLimbs) {
      try {filled=thickness(plan,limb,loft,adjust&&!explicitLimbSize)||filled;}
      catch(error){if(explicitLimbSize)throw new SilhouetteConflict('The specified limb measurement and requested fullness conflict. Which finished diameter should control the arm?');throw error;}
    }
    if(checks.inwardLimbTips) bent=chooseInwardBend(loft,limb,adjust,explicitAngle)||bent;
  }
  if(filled)changes.push('Increased the cut widths to give the filled roots, shoulders and tapered tips the requested thickness.');
  if(bent)changes.push('Curved the registered quarter skins upward and back so their tips return at least 8.5% of each arm’s reach.');
  return changes;
}
