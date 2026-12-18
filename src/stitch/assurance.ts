import {hasBottle} from './carryChoice';
import {flatRefillLimitMm,type StitchPlan} from './plan';
import type {ConfirmedDraftSpec} from '../types/pattern';
import {z} from 'zod';

// Project v2 keeps a compact checklist separate from the geometry. Losing a
// feature in a damaged import must not make that feature's checks disappear.
export const feature=z.enum(['adjustable','woven-tabs','selectable-elastic','zip-pocket','shaped-collar','lining','removable-lead','insulated-bay','divider','wipe-pocket','wipe-gusset']);
export function inventory(p?:StitchPlan){
 const list:z.infer<typeof feature>[]=[];
 if(p?.trousers&&p.trousers.adjuster!=='none')list.push('adjustable',p.trousers.adjuster==='tabs'?'woven-tabs':'selectable-elastic');
 if(p?.window)list.push('zip-pocket');
 if(p?.collar&&p.collar!=='rib')list.push('shaped-collar');
 if(p?.lining)list.push('lining');
 if(p?.route)list.push('removable-lead');
 if(hasBottle(p?.bays))list.push('insulated-bay');
 if(p?.bays?.divider)list.push('divider');
 // Older v2 inventories predate the optional pocket and must reopen unchanged.
 if(p?.bays?.wipes===true){
  list.push('wipe-pocket');
  if((p.bays.wipeDepthMm??0)>flatRefillLimitMm)list.push('wipe-gusset');
 }
 return list;
}
export function verifyInventory(p:StitchPlan|undefined,expected:string[]|undefined){
 const actual=inventory(p);
 return !!expected&&actual.length===expected.length&&actual.every((entry,i)=>expected[i]===entry);
}

// Techniques which affect construction and cannot be fulfilled by a surface
// line or a caption alone. Ask before simplifying, even if the output passes
// every geometry test. These are positive requests, not catalog item names.
export function unsupportedTechnique(spec:ConfirmedDraftSpec,description:string){
 const s=spec.cloudDesign?.proposal.shape;
 const text=description.replace(/\b(?:no|not|omit|remove|without|skip|avoid|instead of|do not add)\b[^.,;!?]{0,56}/gi,'');
 const pending:string[]=[];
 if(/\b(?:stiffened|boned|boning|stiffeners?)\b/i.test(text))pending.push('shaped support and reinforcement');
 if(/\b(?:living hinges?|hinged|articulated|articulating|pivoting|opening shutters?|bellows[- ]shaped)\b/i.test(text))pending.push('a moving joint with checked travel');
 if(/\b(?:magnetic snaps?|magnets?|hook and eye|snap[- ](?:on|off|open))\b/i.test(text))pending.push('the fastener layout and reinforced anchor points');
 if(/\b(?:wearable|sewn|slide|slip|thread|feed|pass|through|protected|reinforced)\b.{0,45}\bslots?\b/i.test(text)&&!spec.stitch?.trousers&&
    !(spec.options?.atelierKind==='program'&&spec.componentDesign?.finishes.some(f=>f.treatment==='open'&&f.edge.window?.part==='opening')))pending.push('measured and faced slots');
 if(/\b(?:cords?|wires?|cables?) (?:sleeves?|exits?|ports?|channels?)\b|\b(?:opens?|opening) around .{0,32}(?:wire|cable)\b/i.test(text)&&!spec.stitch?.route)pending.push('a measured cable route and attachment');
 if(/\b(?:eyelets?|grommets?|rod pockets?|rods? in .{0,14}casings?|sewn casings?|tie cords?)\b/i.test(text))pending.push('channel dimensions and reinforced exits');
 if(/\b(?:back drawcord|ankle drawcords?|drawstrings?|drawcords?)\b/i.test(text)&&s?.kind!=='bag'&&!spec.stitch?.trousers&&!!spec.componentDesign?.freeform)pending.push('a casing and working cord path');
 if(/\b(?:leak[- ]?(?:proof|tray)|drain shield|waterproof seams?)\b/i.test(text))pending.push('a sealed layer and drainage details');
 if(/\b(?:quilted|batting)\b/i.test(text)&&s?.kind==='enclosure')pending.push('batting and quilting lines');
 if(/\b(?:zip|zipper|zippered)\b/i.test(text)&&s?.kind==='enclosure'&&s.base==='filled')pending.push('a removable opening with zipper tapes');
 if(/\b(?:tool roll|roll[- ]up)\b/i.test(text)&&s?.kind==='bag')pending.push('a roll-up body and tie positions');
 if(/\b(?:anchor loops?|attachment loops?)\b/i.test(text)&&s?.kind==='bag')pending.push('separate reinforced loop attachments');
 if(!pending.length)return;
 return {missing:pending,available:'the basic shape'};
}

// This is a UI rollout switch. Identity, provider quotas and authentication
// remain enforced by the Worker. It never controls access to the API.
export function mayWriteProject(mode:unknown,role:string|undefined){
 return !!role && (mode===undefined || mode==='all' || (mode==='owner' && role==='owner'));
}
