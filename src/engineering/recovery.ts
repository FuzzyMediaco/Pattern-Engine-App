import {interruptedJob} from './checkpoint';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {Concept} from '../atelier/contract';
import type {Order} from '../atelier/session';

// A service retry is the same billable request. An explicit maker decision
// to ask for a different construction begins a new, separately metered job.
// Keep these separate even if the user has not changed the text.
const recovery={
 schema:['I couldn’t read a complete pattern from the designer.', 'The last proposal could not be decoded. Use one compact, complete construction. Omit unnecessary fields and alternatives. Check every handle before responding.'],
 access:['I couldn’t find enough room to open or turn this design.', 'Replan how each component opens, turns and closes. Derive a usable access path from the material and hardware.'],
 joining:['Some pieces still wouldn’t sew together cleanly.', 'Plan a new seam network. Name mating edges before defining copies, derive dimensions from the walked partner and finish the entire free perimeter.'],
 fit:['I couldn’t make those proportions work together.', 'Keep confirmed dimensions fixed. Rework the ease or placement of the seams rather than rescaling the entire design.'],
 shape:['I couldn’t get a clean cutting outline for every piece.', 'Preserve the intended silhouette. Try another way of developing it, leaving space between bends for the allowance.'],
 general:['I couldn’t verify all the pieces of this design.', 'Plan a different way to build the same object. Retain every required function and confirmed measurement.'],
} as const;
type Cause=keyof typeof recovery;
export function constructionCause(issue:string):Cause{
 if(/turning|turn through|closure|zipper|opening|access|hardware|lap bank/i.test(issue))return 'access';
 if(/seam|join|edge|connect|paired|copy|detached|panel\.|gather/i.test(issue))return 'joining';
 if(/offset|outline|boundar|corner|curve|cross|intersect/i.test(issue))return 'shape';
 if(/dimension|circumference|size|ease|clearance|waist|hip|rise|height/i.test(issue))return 'fit';
 return 'general';
}
// Session-only evidence from a failed plan. No submitted assets, account
// credentials, model replies, billing keys or persistent solution writes.
export type RepairMemo={
 provider:NonNullable<Order['provider']>; prior?:string; units:Order['units'];
 workspace:Order['workspace']; blind:boolean; problem:string; inspection?:string; proposal?:Concept;
};
export function canResumePlan(order:Order,memo?:RepairMemo):memo is RepairMemo{
 return !!memo&&memo.provider===order.provider&&memo.workspace===order.workspace&&
   memo.prior===order.prior?.id&&memo.units===order.units&&memo.blind===!!order.blind&&
   !order.entry.photos.length&&!order.entry.sketch&&!order.entry.sharePriorWith&&!order.edit&&
   !order.prior?.atelier?.privateContour&&order.prior?.atelier?.source!=='drawing';
}
export class ConstructionHold extends Error{
 constructor(readonly causeId:Cause,prior:boolean,readonly memo?:RepairMemo){
  super(recovery[causeId][0]+(prior?' Your saved version is unchanged.':' I kept your request.'));
  this.name='ConstructionHold';
 }
}
export function replanDirection(id:Cause){return recovery[id][1]}
export function retryOrder(order:Order,error:unknown,library:Pattern[]=[]):Order{
 if(error instanceof ConstructionHold&&order.provider&&!order.edit)
   return {...order,id:undefined,checkpoint:undefined,replan:error.causeId,
     rejectedPlan:canResumePlan(order,error.memo)?error.memo:undefined};
 // The async designer journals measured steps without mutating the order
 // that the Retry button holds. Carry the latest one through rememberJob.
 if(order.workspace==null||!order.id||!order.provider||order.edit||order.replan||order.blind||
    order.entry.photos.length||order.entry.sketch||order.entry.sharePriorWith||order.carry)return order;
 const saved=interruptedJob(order.workspace,library);
 if(saved?.id!==order.id||!saved.checkpoint||saved.provider!==order.provider||
    saved.prior?.id!==order.prior?.id||saved.entry.text!==order.entry.text||
    saved.units!==order.units||saved.selected!==order.selected)return order;
 return {...order,checkpoint:saved.checkpoint};
}

// Carry only an explicitly relative text follow-up from an unissued draft.
// Never silently re-share a photo, outline, another project's saved history
// or a request that the maker sent to a different provider.
export function recoverFollowup(next:Order,held?:Order):Order{
  if(!held?.replan||held.provider!==next.provider||held.prior?.id!==next.prior?.id||
      held.units!==next.units||held.edit||next.edit||held.entry.photos.length||next.entry.photos.length||
      held.entry.sketch||next.entry.sketch||held.entry.sharePriorWith||next.entry.sharePriorWith||
      held.prior?.atelier?.privateContour||held.prior?.atelier?.source==='drawing')return next;
  const current=next.entry.text.trim(),previous=held.entry.text.trim();
  if(!previous||!current||/\b(new (?:project|design|item)|start over|from scratch)\b/i.test(current))return next;
  const rejectedPlan=canResumePlan({...next,workspace:next.workspace??held.workspace},held.rejectedPlan)?held.rejectedPlan:undefined;
  if(current===previous)return {...next,replan:held.replan,...(rejectedPlan&&{rejectedPlan})};
  if(!/^(?:please\s+)?(?:(?:try|do)(?: it| that)? again|another way|yes|fix (?:it|that)|just do it|keep (?:it|the|that)|make (?:it|that|the same)|change (?:it|the)|but |can you instead)\b/i.test(current))return next;
  const text=previous+'\nRevision to that request — '+current;
  if(text.length>1500)return next;
  return {...next,entry:{...next.entry,text},replan:held.replan,...(rejectedPlan&&{rejectedPlan})};
}
