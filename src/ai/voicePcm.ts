// One canonical audio container lets the Worker bound duration from the real
// samples before it reserves budget. No tags, caller filenames or extra chunks.
export const voiceSampleRate=16000;
export const maxVoiceSeconds=60;
export const maxVoiceBytes=44+2*voiceSampleRate*maxVoiceSeconds;

export function pcmVoice(channels:Float32Array[]):ArrayBuffer {
  const n=channels[0]?.length;
  if(!n||n<voiceSampleRate/4||n>voiceSampleRate*maxVoiceSeconds||channels.some(c=>c.length!==n))
    throw Error('Choose a recording between a quarter second and one minute.');
  const bytes=new ArrayBuffer(44+2*n),v=new DataView(bytes);
  const tag=(offset:number,s:string)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
  tag(0,'RIFF');v.setUint32(4,36+n*2,true);tag(8,'WAVE');tag(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,voiceSampleRate,true);v.setUint32(28,2*voiceSampleRate,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,n*2,true);
  for(let i=0;i<n;i++){
    let mono=0;
    for(const c of channels)mono+=c[i];
    const s=Math.max(-1,Math.min(1,mono/channels.length));
    v.setInt16(44+2*i,Math.round(s*(s<0?32768:32767)),true);
  }
  return bytes;
}

export function voiceDuration(bytes:ArrayBuffer):number {
  const n=bytes.byteLength;
  const invalid=()=>new Error('Use a mono 16 kHz voice clip up to one minute. Select the recording in the studio again.');
  if(n>maxVoiceBytes||n<44+voiceSampleRate/2||(n-44)%2)throw invalid();
  const v=new DataView(bytes);
  const tag=(i:number)=>String.fromCharCode(...new Uint8Array(bytes,i,4));
  if(tag(0)!=='RIFF'||v.getUint32(4,true)!==n-8||tag(8)!=='WAVE'||tag(12)!=='fmt '||
    v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||
    v.getUint32(24,true)!==voiceSampleRate||v.getUint32(28,true)!==2*voiceSampleRate||
    v.getUint16(32,true)!==2||v.getUint16(34,true)!==16||tag(36)!=='data'||v.getUint32(40,true)!==n-44)throw invalid();
  return (n-44)/(2*voiceSampleRate);
}
