import {useEffect,useRef,useState} from 'react';
import { Mic, Send, Square, Upload, X } from 'lucide-react';
import {maxVoiceSeconds,pcmVoice,voiceDuration,voiceSampleRate} from '../ai/voicePcm';
import { IconButton } from './StudioControls';

type Props={
  serviceName:string;
  transcribe:(clip:ArrayBuffer,signal:AbortSignal)=>Promise<string>;
  insert:(text:string)=>void;
};

async function localClip(file:Blob) {
  if(file.size>8*1024*1024)throw Error('Choose a recording under 8 MB and up to one minute long.');
  const decoder=new OfflineAudioContext(1,1,voiceSampleRate);
  let decoded:AudioBuffer;
  try{decoded=await decoder.decodeAudioData(await file.arrayBuffer());}
  catch{throw Error('This browser could not read the audio. Try a WAV or a fresh recording.');}
  if(decoded.sampleRate!==voiceSampleRate||decoded.duration>maxVoiceSeconds)throw Error('Choose a clip up to one minute long.');
  return pcmVoice(Array.from({length:decoded.numberOfChannels},(_,c)=>decoded.getChannelData(c)));
}

export function VoiceClip({serviceName,transcribe,insert}:Props) {
  const [state,setState]=useState<'idle'|'loading'|'recording'|'sending'>('idle');
  const [clip,setClip]=useState<ArrayBuffer>(),[error,setError]=useState('');
  const recording=useRef<MediaRecorder|null>(null),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const uploading=useRef<AbortController|null>(null),attempt=useRef(0),picker=useRef<HTMLInputElement|null>(null);
  function clearRecorder(){
    clearTimeout(timer.current);
    const active=recording.current;
    if(active){active.onstop=null;active.ondataavailable=null;if(active.state!=='inactive')active.stop();active.stream.getTracks().forEach(t=>t.stop());}
    recording.current=null;
  }
  useEffect(()=>()=>{attempt.current++;clearRecorder();uploading.current?.abort();},[]);
  async function prepare(file:Blob,version:number){
    setState('loading');setClip(undefined);setError('');
    try{const decoded=await localClip(file);if(version===attempt.current)setClip(decoded);}
    catch(e){if(version===attempt.current)setError((e as Error).message);}
    finally{if(version===attempt.current)setState('idle');}
  }
  async function record(){
    const version=++attempt.current;
    setState('loading');setError('');setClip(undefined);
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(version!==attempt.current){stream.getTracks().forEach(t=>t.stop());return;}
      const rec=new MediaRecorder(stream),chunks:Blob[]=[];
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.onstop=()=>{
        clearRecorder();
        if(version===attempt.current)void prepare(new Blob(chunks,{type:rec.mimeType}),version);
      };
      rec.onerror=()=>{clearRecorder();if(version===attempt.current){setError('The recording stopped. Try a file or record again.');setState('idle');}};
      recording.current=rec;rec.start();setState('recording');
      timer.current=setTimeout(()=>{if(rec.state==='recording')rec.stop();},55_000);
    } catch{
      stream?.getTracks().forEach(t=>t.stop());clearRecorder();
      if(version===attempt.current){setState('idle');setError('Microphone unavailable. Choose an existing audio file or allow microphone access in this browser.');}
    }
  }
  async function upload(){
    if(!clip)return;
    const version=++attempt.current,controller=new AbortController();
    uploading.current=controller;setState('sending');setError('');
    try{const text=await transcribe(clip,controller.signal);if(attempt.current===version)insert(text);}
    catch(e){if(!controller.signal.aborted&&attempt.current===version)setError((e as Error).message);}
    finally{if(attempt.current===version){setState('idle');uploading.current=null;}}
  }
  return <div className="space-y-2 text-xs text-ink" onDragOver={event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  }} onDrop={event => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file && state === 'idle') void prepare(file, ++attempt.current);
  }}>
    <p>Record or choose up to one minute. The clip stays here until you send it to OpenAI. Check measurements and colors in the editable transcript before sending your brief to {serviceName}.</p>
    <div className="flex flex-wrap items-center gap-2">
      <input type="file" accept="audio/*" aria-label="Choose voice recording" ref={picker} hidden onChange={e=>{
        const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void prepare(f,++attempt.current);
      }}/>
      {!clip&&state!=='recording'&&<>
        {typeof MediaRecorder!=='undefined'&&!!navigator.mediaDevices?.getUserMedia&&<IconButton label="Record a clip" disabled={state!=='idle'} onClick={()=>void record()}><Mic aria-hidden /></IconButton>}
        <IconButton label="Choose audio" disabled={state!=='idle'} onClick={()=>picker.current?.click()}><Upload aria-hidden /></IconButton>
      </>}
      {state==='recording'&&<IconButton label="Finish recording" onClick={()=>recording.current?.stop()}><Square aria-hidden /></IconButton>}
      {clip&&<><span>{voiceDuration(clip).toFixed(1)} seconds</span>
        <IconButton label="Send clip to OpenAI" tone="primary" disabled={state!=='idle'} onClick={()=>void upload()}><Send aria-hidden /></IconButton>
        <IconButton label={state==='sending'?'Cancel transcription':'Remove recording'} onClick={()=>{attempt.current++;uploading.current?.abort();setClip(undefined);setState('idle');setError('');}}><X aria-hidden /></IconButton></>}
    </div>
    <span role="status">{state==='loading'?'Preparing microphone or audio…':state==='recording'?'Recording on this device…':state==='sending'?'OpenAI is transcribing…':''}</span>
    {error&&<p role="alert" className="text-urgent">{error}</p>}
  </div>;
}
