import type {ConfirmedDraftSpec as Spec} from '../types/pattern';
import {hasBottle,hasWipes,insertRequest,separateRefill} from './carryChoice';
import {routeWanted} from './actions';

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
export const twoEndedCable=(s:string)=>/\b(?:lead|cable|usb[- ]?c)\b/i.test(s)&&
 /\b(?:(?:two|both|2|pair of) (?:[\w-]+ ){0,3}(?:ports?|exits?|openings?)|between .{0,35}ports|two[- ]ended|extension (?:lead|cable))\b/i.test(s);
const textilePassage=(s:string)=>twoEndedCable(s)&&/\b(?:removable|detachable|unplug|wash(?:ing)?|extension|textile|pass[- ]through)\b/i.test(s);
const acceptsPassage=(s:string)=>/\b(?:instead (?:use )?|(?:use|accept|choose) (?=[^.!?]*\binstead\b))(?:a )?removable (?:usb[- ]?c )?(?:lead|cable|pass)/i.test(s);
export const mountedPort=(s:string)=>!acceptsPassage(s)&&(/\b(?:panel[- ]?mount(?:ed)?|bulkhead|permanent(?:ly)? wired|(?:fixed|rigid|integrated|built[- ]in|sewn(?:[- ]?in)?) (?:electrical |usb[- ]?c )?(?:ports?|sockets?)|(?:usb[- ]?c |electrical )sockets?)\b/i.test(s)||
 /\btwo (?:usb[- ]?c )?ports?\b/i.test(s)&&!textilePassage(s));
export function hasCableRun(spec:Spec){
 const model=spec.componentDesign;
 if(!model?.motion)return false;
 const ports=model.motion.filter(m=>m.kind==='leadPort'&&m.apertureMm&&m.hardwareMm&&m.hardwareDepthMm&&
   m.checks?.length===5&&m.checks.every(c=>c.clearanceMm>=0));
 return model.motion.some(m=>m.kind==='cable'&&m.apertureMm&&m.overlapMm&&m.anchorMm)&&
   !!model.features?.some(f=>f.kind==='cableRun'&&ports.some(a=>a.panel===f.panel&&
     (!f.copy||a.copy===f.copy-1)&&a.hardwareDepthMm===f.plugLengthMm&&
     ports.some(b=>b.panel===a.panel&&b.copy===a.copy&&b.axis[0]===a.axis[0]&&
       b.hardwareDepthMm===f.returnLengthMm&&Math.abs(b.axis[1]-a.axis[1]-f.portSpacingMm)<.01)));
}
export const portHelp='That socket needs its mounting template and clearance for both plugs. I can draft a faced opening with a removable USB-C cable and a battery sleeve. Say “use a removable cable” with your bag type to choose that option.';
export function carriedSize(text:string){
 // Plug and cell dimensions are unrelated to exterior dimensions.
 return separateRefill(text).carrier.replace(/\b(?:bottle|wipes?|refill|grip|insulation|connector|plug|charger|battery|bend|cable|opening|divider|compartment|power bank)\b[^.,;!?]*(?=[,;.!?]|$)/gi,'');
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
 const run=hasCableRun(spec);
 if(mountedPort(text))return {available:'a removable lead through fabric openings',missing:['the socket mounting template and connector clearances']};
 if(twoEndedCable(text)&&!run&&!/\b(?:omit|without|remove) (?:the )?(?:extension|cable|lead)\b/i.test(text))
   return {available:'a measured removable extension',missing:['two reinforced ports and a releasable cable sleeve']};
 if(!(run||p?.route||p?.bays||spec.cloudDesign?.proposal.shape.kind==='bag'))return;
 const target=carrier(text);
 const missing:string[]=[];
 if(target&&spec.constructionId!==target&&/^(?:(?:please )?(?:make|build|design|sew|draft|create) |an? )/i.test(text))missing.push('the requested '+target+' body');
 if(routeWanted.test(text)&&!p?.route&&!run&&!/remove|without|omit/i.test(text))missing.push('a serviceable cable path and exit');
 const wanted=insertRequest(text);
 if(wanted.bottle&&!hasBottle(p?.bays))missing.push('a sized bottle sleeve');
 if(wanted.wipes&&!hasWipes(p?.bays))missing.push('a refill pocket and dispensing window');
 if(wanted.divider&&!p?.bays?.divider)missing.push('a fitted divider and its attachments');
 if(/\b(?:removable|detachable) (?:\w+ )?pouch\b/i.test(text)&&spec.constructionId!=='pouch')missing.push('a separate detachable pouch');
 if(missing.length)return {available:'a lined '+spec.constructionId+' with optional removable inserts',missing};
}

// Consume only the insert noun phrase. A second, genuinely independent
// pocket in the same sentence still requires its own opening and cuts.
const refillName=String.raw`(?:(?:wet|baby)[- ])?(?:wipes?|tissues?|refill)(?:[- ](?:pack(?:et)?|refill|dispens(?:ing|er)|access|holder|storage|pull[- ]through)){0,3}`;
const namedRefillPocket=new RegExp(String.raw`\b(?:${refillName}|dispens(?:ing|er)|(?:pack|packet) of (?:wet )?wipes?)[- ]pockets?\b`,'gi');
const pocketForContents=new RegExp(String.raw`\bpockets? (?:sized |designed |made )?(?:for|to (?:hold|load|fit)) (?:(?:an?|the|my|your|each|removable|sealed|small|medium|large|slim|wet|baby) ){0,5}(?:${refillName}|(?:pack|packet) of (?:wet |baby )?wipes?|bottles?|power bank|battery)\b`,'gi');
export function extraPocketText(text:string){
 const tuple=separateRefill(text).tuple;
 return (tuple?text.replace(tuple,' '):text).replace(/\s+/g,' ')
   .replace(pocketForContents,'')
   .replace(namedRefillPocket,'')
   .replace(/\bpockets? with (?:a |an )?(?:faced )?(?:wipes? |tissue |refill )?dispensing (?:window|slot|opening)\b/gi,'')
   .replace(/\b(?:insulated(?: (?:bottle|drink|cup))?|bottle|cup|battery|charger|cable|power[- ]bank) (?:storage )?pockets?\b/gi,'')
   .replace(/\b(?:no|without|omit|remove)(?: the| any)? (?:other |extra |front |patch )?pockets?\b/gi,'');
}
export const extraPocket=(text:string)=>/\bpockets?\b/i.test(extraPocketText(text));
