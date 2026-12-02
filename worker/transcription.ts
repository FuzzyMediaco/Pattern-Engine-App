import {maxVoiceBytes,voiceDuration} from '../src/ai/voicePcm';
import {ExternalTrialError} from './externalTrial';
import type {TrialTransfer} from './trialTransfer';

export const transcriptModel='gpt-transcribe';
// Official model card: https://developers.openai.com/api/docs/models/gpt-transcribe
// Duration pricing is $0.0045/minute. Reserve an entire minute before upload.
const minuteMicroUsd=4500;
interface Ledger {
  reserveExternal(amount:number,opening:TrialTransfer|null):Promise<string|null>;
  settleExternal(id:string,amount:number):Promise<boolean>;
}

export async function transcribeVoice(request:Request,key:string,budget:Ledger,opening:TrialTransfer|null,fetcher:typeof fetch=fetch) {
  if(request.headers.get('origin')!==new URL(request.url).origin ||
    request.headers.get('X-Pattern-Engine-Audio-Consent')!=='openai')
    throw new ExternalTrialError(403,'Allow OpenAI to transcribe this specific voice clip.');
  if(request.headers.get('content-type')!=='audio/wav')throw new ExternalTrialError(415,'Select a voice recording in the workspace.');
  if(!request.body||Number(request.headers.get('content-length'))>maxVoiceBytes)
    throw new ExternalTrialError(413,'Choose a voice clip up to one minute.');
  const reader=request.body.getReader(),buffer=new Uint8Array(maxVoiceBytes);
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(size+value.byteLength>maxVoiceBytes){await reader.cancel();throw new ExternalTrialError(413,'Choose a voice clip up to one minute.');}
    buffer.set(value,size);size+=value.byteLength;
  }
  const bytes=buffer.buffer.slice(0,size);
  try {voiceDuration(bytes);} catch(e){throw new ExternalTrialError(400,(e as Error).message);}
  if(request.signal.aborted)throw new ExternalTrialError(408,'The transcription was cancelled.');
  const form=new FormData();
  form.append('file',new File([bytes],'voice.wav',{type:'audio/wav'}));
  form.append('model',transcriptModel);
  // Static terms only. Do not upload the project, reference, an expected
  // measurement, or a guessed subject alongside the consented recording.
  form.append('prompt','A sewing design brief. Preserve the spoken numbers, units and colors. Transcribe only what is audible.');
  for(const term of ['plush','gusset','seam allowance','bodice','waistband'])form.append('keywords[]',term);
  const id=await budget.reserveExternal(minuteMicroUsd,opening);
  if(!id)throw new ExternalTrialError(429,'The shared owner trial budget is unavailable for transcription.');
  const response=await fetcher('https://api.openai.com/v1/audio/transcriptions',{
    method:'POST',headers:{Authorization:'Bearer '+key},body:form,redirect:'manual',signal:request.signal,
  });
  if(!response.ok){
    throw new ExternalTrialError(response.status===429?429:502,'OpenAI could not transcribe this clip. You can still type or use on-device dictation.');
  }
  const data=await response.json() as {text?:unknown;usage?:{type?:string;seconds?:number}};
  const seconds=data.usage?.seconds;
  const metered=data.usage?.type==='duration'&&typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>0&&seconds<=60;
  if(metered){
    // Round up to the next complete billed second, never above the reservation.
    const charged=Math.ceil(seconds)*minuteMicroUsd/60;
    await budget.settleExternal(id,charged);
  }
  console.log(JSON.stringify({event:'design-transcription',provider:'openai',model:transcriptModel,usageSeconds:metered?seconds:null}));
  if(typeof data.text!=='string'||!data.text.trim()||data.text.length>12000)
    throw new ExternalTrialError(422,'No usable speech was returned. Try a clearer clip or type the description.');
  return {text:data.text.trim(),provider:'openai',model:transcriptModel};
}
