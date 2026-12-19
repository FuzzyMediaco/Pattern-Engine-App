import {z} from 'zod';
import type {Order} from '../atelier/session';
import {revisionSchema} from '../atelier/contract';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

const resumeSchema=z.object({
  id:z.uuid(),at:z.number().int(),provider:z.enum(['anthropic','openai']),units:z.enum(['mm','cm','in']),
  selected:z.string().max(300).optional(),prior:z.string().max(220).optional(),text:z.string().max(1500),turns:revisionSchema.shape.turns
}).strict();
function key(workspace:Order['workspace']){return 'atelier:active:'+ (workspace??'owner')}
// No uploaded files, consent, generated images, secrets or model responses in
// the recovery journal. The parent is always reopened from the user's library.
export function rememberJob(order:Order){
  if(order.workspace===null)return;
  if(!order.provider||!order.id||order.replan||order.entry.sharePriorWith||order.prior?.atelier?.privateContour||
      order.prior?.atelier?.source==='drawing'||order.carry||order.edit||order.entry.photos.length||order.entry.sketch){
    // The newest turn supersedes an older recoverable job even if this one
    // cannot be journalled safely. Never offer to resume stale user text.
    forgetJob(order.workspace);
    return;
  }
  try {
    sessionStorage.setItem(key(order.workspace),JSON.stringify({id:order.id,at:Date.now(),provider:order.provider,units:order.units,
      prior:order.prior?.id,selected:order.selected,text:order.entry.text,turns:order.turns}));
  }catch{/* Private mode can deny tab storage. Drafting still works. */}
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
    return {id:j.id,selected:j.selected,entry:{text:j.text,photos:[]},turns:j.turns,prior,units:j.units,provider:j.provider,workspace};
  }catch{return}
}

// Stable 128-bit per-provider request key. A transport retry of the same
// step must be recognized independently of any other call in this project.
export async function turnKey(requestId:string,n:number){
  const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(requestId+'|'+n)));
  b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  return Array.from(b.slice(0,16),(x,i)=>([4,6,8,10].includes(i)?'-':'')+x.toString(16).padStart(2,'0')).join('');
}
