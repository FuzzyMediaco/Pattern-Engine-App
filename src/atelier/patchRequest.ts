import type {GarmentPlan} from '../ai/garmentPlan';

// Limit a pocket qualifier to its own clause. A silk jacket lining or a
// cotton pocket bag does not determine the fabric behind an outside patch.
export function requestedPatch(text:string){
  const clauses=text.toLowerCase().replaceAll('-',' ').split(/[.;,!\n]|\band\b/);
  const pocket=clauses.filter(c=>/\b(?:patch(?:es)?|pockets?)\b/.test(c)&&
    !(/\b(?:inside|interior|zipper|welt|inseam|slash)\b/.test(c)&&!/\bpatch(?:es)?\b/.test(c)));
  const slanted=pocket.some(c=>/\b(?:slant(?:ed|ing)?|angled|diagonal|sloping) (?:patch |hand |front |outside |outer |entry |mouth ){0,3}(?:patch(?:es)?|pockets?)\b|\b(?:patch(?:es)?|pockets?)\b.{0,25}\b(?:slant(?:ed|ing)?|angled|diagonal|sloping)\b/.test(c));
  const level=pocket.some(c=>/\b(?:straight|square|horizontal|level) (?:top|mouth|opening|patch|pocket)/.test(c));
  const backed=pocket.find(c=>/\b(?:backed|lined) (?:slanted |angled |patch |hand |front |outside |outer ){0,4}(?:patch(?:es)?|pockets?)\b|\b(?:patch(?:es)?|pockets?) (?:backing|lining|backed|lined|with (?:a |cotton |poplin |silk |linen ){0,3}(?:backing|lining))\b/.test(c));
  const unbacked=pocket.some(c=>/\b(?:unlined|unbacked|single layer) (?:slanted |patch |hand |front ){0,3}(?:patch(?:es)?|pockets?)\b|\b(?:patch(?:es)?|pockets?) (?:unlined|unbacked|without backing|no backing)\b/.test(c));
  const fabric=backed?.match(/\b(?:backed|lined|backing|lining) (?:with|in|by|of) (?:a |lightweight )?([a-z ]+)/)?.[1]??
    backed?.match(/\b(poplin|silk|linen|cotton) (?:backed|lined|backing|lining)/)?.[1]??'';
  const backing:GarmentPlan['patchBacking']=!backed||unbacked?undefined:
    /poplin/.test(fabric)?'poplin':/silk/.test(fabric)?'silk':/linen/.test(fabric)?'linen':/cotton/.test(fabric)?'cotton':'woven';
  return {slanted,level,backing,unbacked,remove:pocket.some(c=>/\b(?:no|remove|without|omit) (?:the )?(?:\w+ ){0,3}pockets?\b/.test(c))};
}

export function applyPatchRequest(shape:GarmentPlan,text:string,prior?:GarmentPlan){
  const r=requestedPatch(text);
  if(r.remove){shape.pockets='none';return;}
  const slope=r.slanted||(!r.level&&prior?.slantedMouth);
  const backing=r.unbacked?undefined:r.backing??prior?.patchBacking;
  if(!slope&&!backing)return;
  if(slope&&r.unbacked)throw Error('A slanted patch needs a turned backing to finish its diagonal. Choose a backing or use a straight hemmed mouth.');
  shape.pockets='patch';
  if(slope)shape.slantedMouth=true;
  shape.patchBacking=backing??'poplin';
}
