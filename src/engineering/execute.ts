import {readDiagnostic} from './diagnostic';
import {conceptSchema,type Concept} from '../atelier/contract';
import {construct,type Inputs} from '../atelier/construct';
import {programInput,type buildProgram} from './workspace';

export async function executeDesign(original:Concept,input:Inputs,signal:AbortSignal) {
  signal.throwIfAborted();
  if(original.tool.method!=='program'||typeof Worker==='undefined')return construct(original,input);
  const concept=conceptSchema.parse({...original,...input.locks});
  const worker=new Worker(new URL('./compile.worker.ts',import.meta.url),{type:'module'});
  let cleanup=()=>{};
  try {
    return await new Promise<ReturnType<typeof buildProgram>>((resolve,reject)=>{
      const abort=()=>reject(signal.reason);
      const timeout=setTimeout(()=>reject(new Error('Split the construction into fewer operations.')),6500);
      cleanup=()=>{clearTimeout(timeout);signal.removeEventListener('abort',abort)};
      signal.addEventListener('abort',abort,{once:true});
      worker.onerror=()=>reject(new Error('The design workspace could not start. Reopen the studio to retry.'));
      worker.onmessage=({data})=>data.spec&&data.concept?resolve(data):reject(readDiagnostic(data.error||'Check the panel plan.',data.report));
      worker.postMessage({concept,...programInput(input)});
    });
  }finally{cleanup();worker.terminate()}
}
