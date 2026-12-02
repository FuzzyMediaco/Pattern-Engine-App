import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pcmVoice,voiceDuration,voiceSampleRate} from '../src/ai/voicePcm';
import {transcribeVoice} from '../worker/transcription';

const key='fixture',url='https://studio.example/api/design/transcribe';
const headers={Origin:new URL(url).origin,'Content-Type':'audio/wav','X-Pattern-Engine-Audio-Consent':'openai'};
const data=pcmVoice([new Float32Array(voiceSampleRate*1.25).fill(.4),new Float32Array(voiceSampleRate*1.25).fill(.2)]);
const request=(a=data,h:Record<string,string>=headers)=>new Request(url,{method:'POST',headers:h,body:a});
const noLedger={reserveExternal:async()=>{throw Error('Should reject before money moves');},settleExternal:async()=>false};
test('PCM downmix retains the physical duration and refuses files whose metadata could hide the actual billable length',()=>{
  assert.equal(voiceDuration(data),1.25);
  assert.ok(Math.abs(new DataView(data).getInt16(44,true)/32767-.3)<.001);
  for(const [offset,value] of [[22,2],[24,8000],[32,4],[40,2]] as const) {
    const corrupt=data.slice(0);new DataView(corrupt).setUint32(offset,value,true);
    assert.throws(()=>voiceDuration(corrupt),/voice clip/);
  }
  assert.throws(()=>pcmVoice([new Float32Array(voiceSampleRate*61)]),/one minute/);
});
test('an accepted clip sends only the new recording to OpenAI and reconciles model-reported seconds on the existing ledger',async()=>{
  let reserved=0,settled=0;
  const ledger={reserveExternal:async (v:number)=>{reserved=v;return 'reservation';},settleExternal:async(_id:string,v:number)=>{settled=v;return true;}};
  const fetcher=async (endpoint:RequestInfo|URL,init?:RequestInit)=>{
    assert.equal(endpoint,'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(init?.redirect,'manual');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer '+key);
    const form=init?.body as FormData;
    assert.deepEqual([...new Set(form.keys())],['file','model','prompt','keywords[]']);
    assert.deepEqual(form.getAll('keywords[]'),['plush','gusset','seam allowance','bodice','waistband']);
    assert.doesNotMatch(String(form.get('prompt')),/octopus|twelve|cream/i);
    assert.equal(form.get('model'),'gpt-transcribe');
    const file=form.get('file') as File;
    assert.equal(file.name,'voice.wav');assert.equal(voiceDuration(await file.arrayBuffer()),1.25);
    assert.equal(reserved,4500);
    return Response.json({text:'  A fitted cover.  ',usage:{type:'duration',seconds:1.25}});
  };
  const reply=await transcribeVoice(request(),key,ledger,null,fetcher);
  assert.deepEqual(reply,{text:'A fitted cover.',provider:'openai',model:'gpt-transcribe'});
  assert.equal(settled,150);
});
test('absent consent, cross-origin uploads, malformed audio and exhausted budget cannot reach the model',async()=>{
  for(const req of [request(data,{...headers,'X-Pattern-Engine-Audio-Consent':'anthropic'}),
    request(data,{...headers,Origin:'https://elsewhere.example'}),request(data.slice(0,40))]){
    await assert.rejects(()=>transcribeVoice(req,key,noLedger,null),/Allow OpenAI|voice clip/);
  }
  await assert.rejects(()=>transcribeVoice(request(),key,{...noLedger,reserveExternal:async()=>null},null,
    async()=>{throw Error('Must never call inference');}),/shared owner trial budget/);
});
test('a transcript without duration or an interrupted upstream keeps its bounded reservation',async()=>{
  const ledger={reserveExternal:async()=>'r',settleExternal:async()=>{throw Error('Unknown cost cannot be released');}};
  const result=await transcribeVoice(request(),key,ledger,null,async()=>Response.json({text:'A pillow.'}));
  assert.equal(result.text,'A pillow.');
  await assert.rejects(()=>transcribeVoice(request(),key,ledger,null,async()=>Response.json({},{status:429})),/OpenAI could not transcribe/);
});
