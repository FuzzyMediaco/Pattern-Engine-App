import type {ConfirmedDraftSpec as Spec} from '../types/pattern';
import {bayWanted,routeWanted} from './actions';

// Recognize the carrier independently of its contents. No insert is allowed
// to silently choose a different host, even on an otherwise valid revision.
export function carrier(text:string){
 const subject=text.split(/\b(?:with|featuring|that has|containing|including|holding|equipped|fitted with)\b/i)[0];
 const match=(s:string)=>/\b(?:backpack|daypack|rucksack|knapsack)s?\b/i.test(s)?'backpack' as const:
  /\b(?:tote|diaper bag|nappy bag|shopper)s?\b/i.test(s)?'tote' as const:
  /\bpouch(?:es)?\b/i.test(s)?'pouch' as const:undefined;
 return match(subject)??match(text);
}
export const unsupportedCarrier=/\b(?:arm[- ]?band|sling|vest|duff(?:el|le)|wallet|jacket|parka|chair|ottoman|awning|table|harness|belt|apron|trousers?|pants|bike frame)\b/i;
export const mountedPort=(s:string)=>/\b(?:panel[- ]?mount(?:ed)?|bulkhead|permanent(?:ly)? wired|fixed (?:electrical )?socket|sewn[- ]?(?:in )?(?:usb[- ]?c )?(?:port|socket)|two (?:usb[- ]?c )?ports?)\b/i.test(s)&&!/(?:instead|use|accept|choose) (?:a )?removable (?:usb[- ]?c )?(?:lead|cable|pass)/i.test(s);
export const portHelp='That socket needs its mounting template and clearance for both plugs. I can draft a faced opening with a removable USB-C cable and a battery sleeve. Say “use a removable cable” with your bag type to choose that option.';
export function carriedSize(text:string){
 // Plug and cell dimensions are unrelated to exterior dimensions.
 return text.replace(/\b(?:bottle|grip|insulation|connector|plug|charger|battery|bend|cable|opening|divider|compartment|power bank)\b[^.,;!?]*(?=[,;.!?]|$)/gi,'');
}
export function mechanismGap(spec:Spec,text:string){
 const p=spec.stitch;
 if(p?.trousers){
  const missing:string[]=[];
  if(/\b(?:ankle|hem) (?:draw[- ]?(?:cords?|strings?)|casings?)\b/i.test(text))missing.push('an ankle casing and cord exits');
  if(/\b(?:zip fly|zipper fly|fly front|pleated front)\b/i.test(text))missing.push('a shaped front closure or pleat');
  if(/\bpockets?\b/i.test(text)&&!/\b(?:no|without|omit|remove) (?:the )?pockets?/i.test(text))missing.push('a pocket opening and bags');
  if(/\b(?:no elastic|non[- ]elastic|without elastic|side tabs?)\b/i.test(text)&&p.trousers.adjuster!=='tabs')missing.push('a fully woven tab and pleat mechanism');
  if(missing.length)return {available:'adjustable trousers with plain hems',missing};
 }
 if(!(p?.route||p?.bays||spec.cloudDesign?.proposal.shape.kind==='bag'))return;
 const target=carrier(text);
 const missing:string[]=[];
 if(target&&spec.constructionId!==target&&/^(?:(?:please )?(?:make|build|design|sew|draft|create) |an? )/i.test(text))missing.push('the requested '+target+' body');
 if(mountedPort(text))missing.push('the socket mounting template and connector clearances');
 if(routeWanted.test(text)&&!p?.route&&!/remove|without|omit/i.test(text))missing.push('a serviceable cable path and exit');
 if(bayWanted.test(text)&&!p?.bays&&!/remove|without|omit/i.test(text))missing.push('a sized bottle sleeve');
 if(/\bdividers?\b/i.test(text)&&!p?.bays?.divider&&!/remove|without|omit|no divider/i.test(text))missing.push('a fitted divider and its attachments');
 if(/\b(?:removable|detachable) (?:\w+ )?pouch\b/i.test(text)&&spec.constructionId!=='pouch')missing.push('a separate detachable pouch');
 if(missing.length)return {available:'a lined '+spec.constructionId+' with optional removable inserts',missing};
}

// A battery sleeve or a wipe opening cannot fulfill a second exterior pocket.
export function extraPocketText(text:string){
 return text.replace(/\b(?:insulated(?: (?:bottle|drink|cup))?|bottle|cup|battery|charger|cable|power[- ]bank|wipes?|tissue) (?:storage )?pockets?\b/gi,'')
   .replace(/\b(?:no|without|omit|remove)(?: the| any)? (?:front |patch )?pockets?\b/gi,'');
}
export const extraPocket=(text:string)=>/\bpockets?\b/i.test(extraPocketText(text));
