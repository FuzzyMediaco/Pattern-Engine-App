import {z} from 'zod';
import type {Order} from '../atelier/session';
import {conceptSchema,revisionSchema,designState} from '../atelier/contract';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

// A measured checkpoint can resume drafting, never issue or bypass a check.
// No provider envelope, attachment, acceptance ticket or private tracing data.
const stageSchema=z.object({
  pass:z.number().int().min(1).max(8),steps:z.number().int().min(1).max(5),
  call:z.number().int().min(1).max(8),draft:conceptSchema,measurements:z.string().max(3400),
  observations:designState.shape.observations,feedback:z.string().max(1450),
}).strict().refine(s=>s.draft.tool.method==='program'&&s.steps<=s.pass&&s.call===s.pass&&
  s.pass-s.steps<4&&s.measurements.startsWith('{"candidate":"measure-only"'));
export type StageCheckpoint=z.infer<typeof stageSchema>;
const resumeSchema=z.object({
  checkpoint:stageSchema.optional(),
  id:z.uuid(),at:z.number().int(),provider:z.enum(['anthropic','openai']),units:z.enum(['mm','cm','in']),
  selected:z.string().max(300).optional(),prior:z.string().max(220).optional(),text:z.string().max(1500),turns:revisionSchema.shape.turns
}).strict();
function key(workspace:Order['workspace']){return 'atelier:active:'+ (workspace??'owner')}
// No uploaded files, consent, generated images, secrets or raw responses in
// the recovery journal. The parent is always reopened from the user's library.
export function rememberJob(order:Order){
  if(order.workspace===null)return;
  if(order.blind||!order.provider||!order.id||order.replan||order.entry.sharePriorWith||order.prior?.atelier?.privateContour||
      order.prior?.atelier?.source==='drawing'||order.carry||order.edit||order.entry.photos.length||order.entry.sketch){
    // The newest turn supersedes an older recoverable job even if this one
    // cannot be journalled safely. Never offer to resume stale user text.
    forgetJob(order.workspace);
    return;
  }
  try {
    sessionStorage.setItem(key(order.workspace),JSON.stringify({id:order.id,at:Date.now(),provider:order.provider,units:order.units,
      checkpoint:order.checkpoint,prior:order.prior?.id,selected:order.selected,text:order.entry.text,turns:order.turns}));
  }catch{/* Private mode can deny tab storage. Drafting still works. */}
}
export function saveMeasuredStage(order:Order,stage:StageCheckpoint){
  if(order.workspace==null||!order.id||order.blind||order.replan||order.entry.sharePriorWith||
    order.entry.photos.length||order.entry.sketch||order.prior?.atelier?.privateContour||
    order.prior?.atelier?.source==='drawing'||order.carry||order.edit)return;
  try{
    const slot=key(order.workspace),saved=resumeSchema.parse(JSON.parse(sessionStorage.getItem(slot)??'null'));
    if(saved.id!==order.id||saved.provider!==order.provider||saved.prior!==order.prior?.id)return;
    const checkpoint=stageSchema.parse(stage);
    sessionStorage.setItem(slot,JSON.stringify({...saved,checkpoint}));
  }catch{/* No persistent fallback for disabled session storage. */}
}
export function forgetJob(workspace:Order['workspace'],id?:string){
  if(workspace===null)return;
  try{
    const current=JSON.parse(sessionStorage.getItem(key(workspace))??'null');
    if(current&&(!id||current.id===id))sessionStorage.removeItem(key(workspace));
  }catch{/* Ignore disabled storage. */}
}
export function interruptedJob(workspace:Order['workspace'],items:Pattern[]):Order|undefined{
  if(workspace===null)return;
  try{
    const raw=sessionStorage.getItem(key(workspace));if(!raw)return;
    const j=resumeSchema.parse(JSON.parse(raw));
    const prior=items.find(x=>x.id===j.prior);
    if((!!j.prior&&!prior)||prior?.atelier?.privateContour||prior?.atelier?.source==='drawing'||Date.now()-j.at>20*60_000||Date.now()<j.at||items.some(p=>p.atelier?.record?.request===j.id)){
      forgetJob(workspace,j.id);return;
    }
    return {id:j.id,...(j.checkpoint?{checkpoint:j.checkpoint}:{}),selected:j.selected,entry:{text:j.text,photos:[]},turns:j.turns,prior,units:j.units,provider:j.provider,workspace};
  }catch{return}
}

// Stable 128-bit per-provider request key. A transport retry of the same
// step must be recognized independently of any other call in this project.
export async function turnKey(requestId:string,n:number){
  const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(requestId+'|'+n)));
  b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  return Array.from(b.slice(0,16),(x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('');
}
