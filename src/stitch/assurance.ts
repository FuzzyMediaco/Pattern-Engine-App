import {hasBottle} from './carryChoice';
import {flatRefillLimitMm,type StitchPlan} from './plan';
import type {ConfirmedDraftSpec} from '../types/pattern';
import type {Design} from '../local/developable/design';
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

// Separate turned faces have no overlay operation. Require matching, fully
// sewn outlines and a real opening in their shared perimeter. The draft and
// simulator independently verify turning clearance and seam registration.
export function turnedPair(d:Design){
 const face=d.panels.find(p=>p.material==='Main'||p.material==='Contrast');
 const back=d.panels.find(p=>p.material==='Lining');
 if(!face||!back||d.panels.length!==2||d.fill||d.finishes.length||
    face.quantity!==1||back.quantity!==1||face.mirror||back.mirror||
    JSON.stringify(face.form)!==JSON.stringify(back.form)||
    !d.joins.some(j=>j.turningGapMm))return false;
 const edges=d.drafting?.inspection?.find(r=>r.panel===face.id)?.intervals
   .filter(e=>e.name===e.edge&&!e.through).map(e=>e.name);
 if(!edges?.length)return false;
 const remaining=new Set(edges);
 for(const j of d.joins){
  const [a,b]=j.a.panel===face.id?[j.a,j.b]:[j.b,j.a];
  if(a.panel!==face.id||b.panel!==back.id||a.copy||b.copy||j.mode!=='match'||
     j.overlay||j.zipperMm||j.orientation!=='same'||a.edge!==b.edge||a.through!==b.through||
     a.window||b.window||a.walk||b.walk)return false;
  const i=edges.indexOf(a.edge),end=edges.indexOf(a.through??a.edge);
  if(i<0||end<i)return false;
  for(let k=i;k<=end;k++)if(!remaining.delete(edges[k]))return false;
 }
 return remaining.size===0;
}
export const attachedLining=(d:Design)=>turnedPair(d)||
 d.panels.some(p=>p.material==='Lining'&&d.joins.some(j=>j.overlay&&j.a.panel===p.id));

// Techniques which affect construction and cannot be fulfilled by a surface
// line or a caption alone. Ask before simplifying, even if the output passes
// every geometry test. These are positive requests, not catalog item names.
export function unsupportedTechnique(spec:ConfirmedDraftSpec,description:string){
 const s=spec.cloudDesign?.proposal.shape;
 const text=description.replace(/\b(?:no|not|omit|remove|without|skip|avoid|instead of|do not add)\b[^.,;!?]{0,56}/gi,'');
 const pending:string[]=[];
 const program=spec.options?.atelierKind==='program'?spec.componentDesign:undefined;
 const operations=program?.features??[];
 const checked=(kind:NonNullable<NonNullable<typeof program>['motion']>[number]['kind'])=>
   program?.motion?.some(m=>m.kind===kind&&m.maxMm>m.minMm&&m.clearanceMm>=0&&
     m.positionsMm[0]===m.minMm&&m.positionsMm.at(-1)===m.maxMm&&
     program.panels.some(p=>p.id===m.panel&&p.quantity>m.copy));
 const support=program?.joins.some(j=>j.overlay&&program.panels.some(p=>p.id===j.a.panel&&p.material==='Interfacing'));
 const hinge=checked('hinge')&&operations.some(f=>f.kind==='zip'&&f.hingeMm)&&checked('zip');
 const fastening=(kind:'button'|'snap'|'buckle'|'elastic'|'cord')=>
   operations.some(f=>(f.kind==='tab'||f.kind==='placket'||f.kind==='wrapClosure')&&f.fastener===kind&&checked(f.kind==='tab'?kind:f.kind==='wrapClosure'?'lap':'placket'));
 const casing=program?.drafting?.drawcord||program?.drafting?.shaping?.some(s=>s.op==='casing')||fastening('cord')||fastening('elastic');
 if(/\b(?:boned|boning)\b/i.test(text)||/\b(?:stiffened|stiffeners?)\b/i.test(text)&&!support)
   pending.push('shaped support and reinforcement');
 if(/\b(?:articulated|articulating|pivoting|opening shutters?|bellows[- ]shaped)\b/i.test(text)||
    /\b(?:hinges?|hinged)\b/i.test(text)&&!hinge)pending.push('a moving joint with checked travel');
 if(/\b(?:magnetic snaps?|magnets?|hook and eye)\b/i.test(text)||/\bsnap[- ](?:on|off|open)\b/i.test(text)&&!fastening('snap'))
   pending.push('the fastener layout and reinforced anchor points');
 if(/\b(?:wearable|sewn|slide|slip|thread|feed|pass|through|protected|reinforced)\b.{0,45}\bslots?\b/i.test(text)&&!spec.stitch?.trousers&&
    !(program?.finishes.some(f=>f.treatment==='open'&&f.edge.window?.part==='opening')||checked('placket')||checked('port')||checked('leadPort')))
   pending.push('measured and faced slots');
 if(/\b(?:cords?|wires?|cables?) (?:sleeves?|exits?|ports?|channels?)\b|\b(?:opens?|opening) around .{0,32}(?:wire|cable)\b/i.test(text)&&!spec.stitch?.route&&!checked('leadPort')&&!fastening('cord'))pending.push('a measured cable route and attachment');
 if(/\b(?:eyelets?|grommets?|rod pockets?|rods? in .{0,14}casings?|tie cords?)\b/i.test(text)||
   /\bsewn casings?\b/i.test(text)&&!casing)pending.push('channel dimensions and reinforced exits');
 if(/\b(?:back drawcord|ankle drawcords?|drawstrings?|drawcords?)\b/i.test(text)&&s?.kind!=='bag'&&!spec.stitch?.trousers&&
   (spec.componentDesign?.freeform||program)&&!program?.drafting?.drawcord&&!fastening('cord'))pending.push('a casing and working cord path');
 if(program){
   const lined=attachedLining(program);
   if(/\bturn(?:ed|ing)? (?:it |the piece )?through (?:an? |the )?(?:gap|opening)\b/i.test(text)&&
      !program.joins.some(j=>j.turningGapMm))pending.push('a marked turning gap');
   const pocket=/\b(?:zip(?:per(?:ed)?)?|zipped)[ -](?:inside |internal |inner |patch |front )?pockets?\b|\bpockets? with (?:a )?(?:zip|zipper)\b/i;
   if(/\b(?:lined|lining)\b/i.test(text)&&!lined)pending.push('lining pieces attached to the parent seams');
   if(/\b(?:padding|padded|batting|wadding)\b/i.test(text)&&!operations.some(f=>f.kind==='padding')&&!program.fill)pending.push('a measured padding layer');
   if(/\b(?:interfacing|interlined|canvas layer)\b/i.test(text)&&!support)pending.push('an attached support layer');
   if(/\b(?:reinforced|reinforcement)\b/i.test(text)&&!support&&!program.panels.some(p=>p.material==='Interfacing'))
     pending.push('reinforcement attached to the host');
   if(/\b(?:zip|zipper|zippered|zipped|zips|zippers)\b/i.test(text)&&!checked('zip')&&!program.joins.some(j=>j.zipperMm)&&!spec.stitch?.window)
     pending.push('a measured zipper and stop positions');
   if(pocket.test(text)&&(!spec.stitch?.window||!checked('pocket')))pending.push('a pocket with a separate zipper');
   if(/\b(?:open |patch )pockets?\b/i.test(text)&&!program.patchPocket&&!operations.some(f=>f.kind==='pocket'))
     pending.push('an attached patch with a free mouth');
   if(/\bplackets?\b/i.test(text)&&!checked('placket'))pending.push('a placket and its matching flaps');
   if(/\b(?:snap tabs?|snaps?|snap fasteners?)\b/i.test(text)&&!fastening('snap')&&!spec.stitch?.route&&!hasBottle(spec.stitch?.bays))
     pending.push('snap stations with reinforced anchors');
   if(/\b(?:buttons?|buttonholes?)\b/i.test(text)&&!fastening('button'))pending.push('buttons and matching buttonholes');
   if(/\bbuckles?\b/i.test(text)&&!fastening('buckle'))pending.push('a buckle and sliding keeper');
   if(/\b(?:adjustable|side|adjustment) tabs?\b/i.test(text)&&!operations.some(f=>f.kind==='tab'))
     pending.push('a measured adjustment range and a reinforced tab');
   if(/\belastic (?:[a-z]+[ -]){0,2}(?:loops?|holders?)\b/i.test(text)&&!checked('loop'))
     pending.push('elastic keeper lengths, anchor marks and stretch checks');
   if(/\b(?:casing|casings)\b/i.test(text)&&!casing)pending.push('a turned channel with measured clearance');
 }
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
