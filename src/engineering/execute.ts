import {conceptSchema,type Concept} from '../atelier/contract';
import {construct,type Inputs} from '../atelier/construct';
import type {ConfirmedDraftSpec} from '../types/pattern';
import {novice} from '../stitch/actions';

export async function executeDesign(original:Concept,input:Inputs,signal:AbortSignal) {
  signal.throwIfAborted();
  if(original.tool.method!=='program'||typeof Worker==='undefined')return construct(original,input);
  const concept=conceptSchema.parse({...original,...input.locks});
  if(concept.operations?.length) throw Error('Custom panels need explicit joins for each feature.');
  delete concept.operations;
  const worker=new Worker(new URL('./compile.worker.ts',import.meta.url),{type:'module'});
  let cleanup=()=>{};
  try {
    const spec=await new Promise<ConfirmedDraftSpec>((resolve,reject)=>{
      const abort=()=>reject(signal.reason);
      const timeout=setTimeout(()=>reject(new Error('Split the construction into fewer operations.')),6500);
      cleanup=()=>{clearTimeout(timeout);signal.removeEventListener('abort',abort)};
      signal.addEventListener('abort',abort,{once:true});
      worker.onerror=()=>reject(new Error('The design workspace could not start. Reopen the studio to retry.'));
      worker.onmessage=({data})=>data.spec?resolve(data.spec):reject(new Error(data.error||'Check the panel plan.'));
      worker.postMessage({concept,units:input.units,source:input.source,allowance:input.allowance});
    });
    spec.proficiencyLevel=novice.test(input.request)?1:input.prior?.proficiencyLevel??4;
    return {spec,concept,notes:[] as string[]};
  }finally{cleanup();worker.terminate()}
}
