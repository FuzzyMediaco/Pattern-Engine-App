// Live, synthetic ATELIER QA only. The sandboxed Worker receives dummy keys.
// The only code with access to real credentials is this fixed-endpoint adapter.
// In addition to Worker limits, a persistent ledger reserves before each call.
// Unknown receipts remain held. Use one ledger across all runs.
import {voiceDuration,maxVoiceBytes} from '../src/ai/voicePcm.ts';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {externalModels} from '../worker/providers.ts';
const directory=resolve(process.env.HOME,'.pattern-engine');
const endpoints={openai:'https://api.openai.com/v1/responses',anthropic:'https://api.anthropic.com/v1/messages'};
// Owner-authorized cumulative ATELIER II evaluation. Includes all ATELIER I
// charges. The live Worker has separate account and spending controls.
const budget=60_000_000;
const rollingCalls=720;
export function meterLedger(){
  mkdirSync(directory,{mode:0o700,recursive:true});
  const db=new DatabaseSync(resolve(directory,'atelier-synthetic-20261219.sqlite'));
  db.exec('PRAGMA busy_timeout=4000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,at INTEGER,provider TEXT,hold INTEGER,actual INTEGER,http INTEGER,info TEXT)');
  function totals(){
    return db.prepare('SELECT count(*) AS calls,COALESCE(SUM(actual),0) AS settled,COALESCE(SUM(CASE WHEN actual IS NULL THEN hold ELSE 0 END),0) AS held,COALESCE(SUM(at>? OR (http IS NULL AND at>?)),0) AS recent FROM calls').get(Date.now()-3600000,Date.now()-3600000);
  }
  const rows=()=>db.prepare('SELECT at,provider,hold,actual,http,info FROM calls ORDER BY at').all().map(r=>({...r,info:JSON.parse(r.info)}));
  return {db,totals,rows};
}
export async function liveAdapter(){
  if(process.env.ATELIER_LIVE_QA!=='synthetic-only')throw Error('Live QA requires explicit opt-in.');
  const {db,totals}=meterLedger();
  if(!process.env.OPENAI_API_KEY||!process.env.ANTHROPIC_API_KEY)throw Error('Missing provider bindings.');
  let workspace=process.env.ANTHROPIC_WORKSPACE_ID;
  const anthropic={'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'};
  if(!workspace){
    try{
      const r=await fetch('https://api.anthropic.com/v1/organizations/workspaces?include_default=true&limit=25',
        {headers:anthropic,signal:AbortSignal.timeout(10_000),redirect:'error'});
      if(r.ok)workspace=(await r.json()).data?.find(w=>w.name==='Default')?.id;
    }catch{/* Workspace-scoped key. */}
  }
  if(workspace)anthropic['anthropic-workspace-id']=workspace;
  const denied=reason=>Response.json({error:{code:reason}},{status:429});
  function reserve(id,at,provider,hold,info){
    if(/^[a-f0-9-]{36}$/.test(process.env.ATELIER_TRIAL_ID??''))info.session=process.env.ATELIER_TRIAL_ID;
    db.exec('BEGIN IMMEDIATE');
    try{
      const usage=totals();
      if(usage.settled+usage.held+hold>budget||usage.recent>=rollingCalls||
        db.prepare('SELECT COUNT(*) AS n FROM calls WHERE http IS NULL AND at>?').get(at-120000).n>=4)return false;
      db.prepare('INSERT INTO calls(id,at,provider,hold,info) VALUES(?,?,?,?,?)').run(id,at,provider,hold,JSON.stringify(info));
      return true;
    } finally{db.exec('COMMIT')}
  }
  return async function outbound(request){
    // Only the synthetic voice fixture can enable this separately budgeted
    // endpoint. Rebuild multipart data with no original client metadata.
    const speech='https://api.openai.com/v1/audio/transcriptions';
    if(request.method==='POST'&&request.url===speech&&process.env.ATELIER_VOICE_TEST==='synthetic'){
      const form=await request.formData(),file=form.get('file');
      if(form.get('model')!=='gpt-transcribe'||!file||file.type!=='audio/wav'||file.size>maxVoiceBytes)return denied('scope');
      const audio=await file.arrayBuffer();
      const duration=voiceDuration(audio);
      const info={model:'gpt-transcribe',step:'transcribe',bytes:file.size,duration};
      const id=crypto.randomUUID(),at=Date.now();
      const safe=new FormData();
      safe.append('file',new File([audio],'voice.wav',{type:'audio/wav'}));
      safe.append('model',info.model);
      safe.append('prompt','A sewing design brief. Preserve the spoken numbers, units and colors. Transcribe only what is audible.');
      for(const term of ['plush','gusset','seam allowance','bodice','waistband'])safe.append('keywords[]',term);
      if(!reserve(id,at,'openai',4500,info))return denied('local-cap');
      let status=0,actual=null;
      try{
        const r=await fetch(speech,{method:'POST',headers:{authorization:'Bearer '+process.env.OPENAI_API_KEY},
          body:safe,redirect:'error',signal:AbortSignal.timeout(60000)});
        status=r.status;
        const raw=await r.json(),s=raw.usage?.seconds;
        if(raw.usage?.type==='duration'&&Number.isFinite(s)&&s>0&&s<=60)actual=Math.ceil(s)*75;
        return Response.json(raw,{status});
      }catch{return Response.json({error:{code:'transport'}},{status:502});}
      finally{
        info.ms=Date.now()-at;
        db.prepare('UPDATE calls SET http=?,actual=?,info=? WHERE id=?').run(status,actual,JSON.stringify(info),id);
      }
    }
    const provider=Object.keys(endpoints).find(k=>request.url===endpoints[k]);
    if(!provider||request.method!=='POST')return new Response(null,{status:403});
    const body=await request.json(), open=provider==='openai', max=open?body.max_output_tokens:body.max_tokens;
    const parts=(open?body.input:body.messages)?.[0]?.content;
    if(!Array.isArray(parts)||parts.length>5||body.tools||body.model!==externalModels[provider]||
       !Number.isInteger(max)||max<1||max>5400||open&&(body.service_tier!=='default'||body.store!==false))return denied('scope');
    const text=parts.find(p=>['input_text','text'].includes(p.type))?.text;
    if(!text||typeof text!=='string')return denied('scope');
    const state=JSON.parse(text);
    if(state.version!==1||state.engineering!==1)return denied('scope');
    const images=parts.filter(p=>p.type==='input_image'||p.type==='image');
    if(parts.length!==images.length+1||images.some(p=>(p.image_url??p.source?.data??'').length>180100))return denied('scope');
    const json=JSON.stringify(body),bytes=Buffer.byteLength(json);
    if(bytes>800000)return denied('scope');
    // Byte upper bound for text. Allocate an additional 8192 per image and
    // framing, always price at long-context rates; no discount assumptions.
    const bound=bytes+8192*(images.length+1),hold=bound*(open?4:2)+max*(open?15:10);
    const id=crypto.randomUUID(),at=Date.now();
    const info={model:body.model,mode:state.blind?'blank':'normal',step:state.evidence?'review':'plan',
      briefHash:createHash('sha256').update(state.brief).digest('hex').slice(0,16),bytes,images:images.length};
    if(!reserve(id,at,provider,hold,info))return denied('local-cap');
    let status=0,actual=null;
    try{
      const headers={'content-type':'application/json',...(open?{authorization:'Bearer '+process.env.OPENAI_API_KEY}:anthropic)};
      const response=await fetch(endpoints[provider],{method:'POST',headers,body:json,redirect:'error',signal:AbortSignal.timeout(69_000)});
      status=response.status;
      const raw=await response.json();
      const usage=raw.usage,input=usage?.input_tokens+(usage?.cache_read_input_tokens??0),output=usage?.output_tokens;
      if(Number.isSafeInteger(input)&&input>=0&&input<=bound&&Number.isSafeInteger(output)&&output>=0&&output<=max&&!usage.cache_creation_input_tokens){
        actual=open&&input>16000?input*4+output*15:input*2+output*10;
        Object.assign(info,{input,output});
      }else {
        // Provider errors can echo a prompt or credentials. Persist only
        // coarse fixed diagnostic classes, even in synthetic trials.
        const cause=String(raw.error?.message??'').slice(0,1200);
        info.reason=/schema.{0,30}(?:complex|compilation|too large)|grammar.{0,20}(?:state|complex)/i.test(cause)?'schema-complexity':
          /optional propert|optional field/i.test(cause)?'schema-optionals':
          /anyOf|union types?/i.test(cause)?'schema-union':
          /unsupported keyword|unrecognized keyword|unsupported constraint|additionalProperties/i.test(cause)?'schema-keywords':
          /schema/i.test(cause)?'schema':/workspace/i.test(cause)?'workspace':
          /credit|balance/i.test(raw.error?.message)?'billing':status===429?'rate':status===401?'access':'unsettled';
      }
      return Response.json(raw,{status});
    }catch{return Response.json({error:{code:'transport'}},{status:502})}
    finally{
      info.ms=Date.now()-at;
      db.prepare('UPDATE calls SET http=?,actual=?,info=? WHERE id=?').run(status,actual,JSON.stringify(info),id);
    }
  };
}
if(process.argv[1]?.endsWith('atelier-meter.mjs')){
  const {totals,rows}=meterLedger();
  console.log(JSON.stringify({budget,units:'microUSD',...totals(),rows:rows()}));
}
