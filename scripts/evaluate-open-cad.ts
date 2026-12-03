/** Exercise the real Worker with an isolated ledger and actual inference.
 * Use only the curated QA inputs and licensed references. No production writes. */
import {appendFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {z} from 'zod';
import {readLocks} from '../src/ai/client';
import {buildCloudSpec} from '../src/ai/compile';
import {sameDraftGeometry} from '../src/ai/draftComparison';
import {planReplySchema,type Context,type VisionImage} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import type {ConfirmedDraftSpec} from '../src/types/pattern';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';

const {values}=parseArgs({options:{
  provider:{type:'string'}, out:{type:'string'}, references:{type:'string'},
  ids:{type:'string'}, kernel:{type:'boolean'}, trace:{type:'boolean'}, corpus:{type:'string',default:'docs/qa/open-cad/briefs.json'},
  from:{type:'string',default:'1'}, to:{type:'string',default:'60'},
  concurrency:{type:'string',default:'1'}, 'max-usd':{type:'string'},
}});
const {provider,out}=values;
const maximumUsd=Number(values['max-usd']);
const concurrency=Number(values.concurrency);
const start=Number(values.from),stop=Number(values.to);
if((provider!=='openai'&&provider!=='anthropic')||!out||!Number.isFinite(maximumUsd)||maximumUsd<=0||maximumUsd>50||
  !Number.isInteger(start)||!Number.isInteger(stop)||start<1||stop>60||stop<start||
  !Number.isInteger(concurrency)||concurrency<1||concurrency>4)
  throw Error('Pass --provider openai|anthropic, --out, --max-usd in (0,50], and an optional --from/--to range or --concurrency (1–4).');
const openai=provider==='openai';
const key=openai?process.env.OPENAI_API_KEY:process.env.ANTHROPIC_API_KEY;
const workspace=process.env.ANTHROPIC_WORKSPACE_ID;
if(!key)throw Error('Set the selected provider credential as an environment variable.');

const corpus=z.object({examples:z.array(z.object({
  title:z.string(),family:z.string(),mode:z.string(),brief:z.string(),revision:z.string(),
})).min(1).max(60)}).parse(JSON.parse(readFileSync(values.corpus!,'utf8')));
const ids=values.ids?.split(',').map(id=>id.trim().padStart(2,'0'));
const fixtures=corpus.examples.slice(start-1,stop).map((item,i)=>({...item,id:String(i+start).padStart(2,'0')}))
  .filter(item=>!ids||ids.includes(item.id));
if(!fixtures.length || ids?.some(id=>!fixtures.some(item=>item.id===id)))throw Error('Some requested fixture IDs are outside the selected range.');
mkdirSync(out,{recursive:true});
if(existsSync(resolve(out,'sessions.jsonl'))||existsSync(resolve(out,'calls.jsonl')))
  throw Error('Use a new output directory to keep the spend receipts and outcomes for one run together.');
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const append=(name:string,data:unknown)=>appendFileSync(resolve(out,name),JSON.stringify(data)+'\n');
const pass=crypto.randomUUID();
const endpoint='http://localhost/api/design';
const upstream=openai?'https://api.openai.com/v1/responses':'https://api.anthropic.com/v1/messages';
const limitMicroUsd=Math.floor(maximumUsd*1_000_000);
let charged=0,held=0,stopRequests=false;
const script=(await build({entryPoints:['worker/index.ts'],write:false,bundle:true,format:'esm',
  platform:'browser',external:['cloudflare:workers'],target:'es2022',logLevel:'silent'})).outputFiles[0].text;
const createRuntime=()=>new Miniflare(convertV4MiniflareOptions({
  modules:true,
  script,
  compatibilityDate:'2026-11-27',
  bindings:{EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:pass,
    ...(values.kernel&&{CAD_KERNEL_TRIAL_ENABLED:'true'}),
    ...(openai?{OPENAI_API_KEY:key}:{ANTHROPIC_API_KEY:key,...(workspace&&{ANTHROPIC_WORKSPACE_ID:workspace})})},
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
  outboundService:async request=>{
    if(request.url!==upstream||request.method!=='POST')return Response.json({error:{code:'unexpected-target'}},{status:403});
    const raw=await request.text();
    const body=JSON.parse(raw);
    const max=Number(openai?body.max_output_tokens:body.max_tokens);
    if(!Number.isSafeInteger(max)||max<1||max>128_000)
      return Response.json({error:{code:'invalid-token-limit'}},{status:400});
    const reserve=openai?4_200_000+15*max:2_000_000+10*max;
    while (!stopRequests && charged+reserve<=limitMicroUsd && charged+held+reserve>limitMicroUsd)
      await new Promise(resolve=>setTimeout(resolve,100));
    if(stopRequests||charged+held+reserve>limitMicroUsd){
      append('calls.jsonl',{status:429,reason:'QA budget',charged,held});
      return Response.json({error:{code:'qa-budget'}},{status:429});
    }
    held+=reserve;
    try{
      const res=await fetch(upstream,{method:'POST',headers:request.headers,body:raw,
        redirect:'error',signal:AbortSignal.timeout(90_000)});
      const text=await res.text();
      const receipt=JSON.parse(text),usage=receipt.usage;
      if (values.trace && res.ok) {
        const response=openai
          ? receipt.output?.filter((block:{type:string})=>block.type==='message').flatMap((block:{content?:unknown[]})=>block.content??[])
          : receipt.content;
        const detail=body.input?.[0]?.content?.[0]?.text??body.messages?.[0]?.content?.at(-1)?.text;
        const prompt=typeof detail==='string' && detail.trimStart().startsWith('{')?JSON.parse(detail):null;
        // The trace is local QA evidence limited to curated design fixtures.
        // Provider headers, credentials and image bytes are excluded.
        append('trace.jsonl',{diagnostic:prompt?.diagnostic,stage:prompt?.compiled?'audit':prompt?.checkpoint?'draft':'brief',response});
      }
      const input=usage?.input_tokens+(usage?.cache_read_input_tokens??0),output=usage?.output_tokens;
      if(Number.isSafeInteger(input)&&input>=0&&Number.isSafeInteger(output)&&output>=0&&!usage.cache_creation_input_tokens){
        const actual=openai&&input>16_000?input*4+output*15:input*2+output*10;
        held-=reserve;
        charged+=actual;
        if(actual>reserve)stopRequests=true;
      }else stopRequests=true;
      append('calls.jsonl',{status:res.status,model:body.model,input,output,charged,held,
        failure:receipt.error?.type??receipt.error?.code});
      return new Response(text,{status:res.status,headers:{'content-type':'application/json'}});
    }catch{
      stopRequests=true;
      append('calls.jsonl',{status:502,reason:'Provider transport or unreadable receipt',charged,held});
      return Response.json({error:{code:'qa-transport'}},{status:502});
    }
  },
}));

function photos(id:string):VisionImage[]{
  if(!values.references)return [];
  const dir=values.references;
  return [id,id+'-2',id+'-3'].map(key=>resolve(dir,key+'.jpg')).filter(existsSync)
    .map(path=>({mimeType:'image/jpeg',base64:readFileSync(path).toString('base64')}));
}

async function turn(runtime:Miniflare,context:Context,images:VisionImage[],file:string){
  const start=performance.now();
  const response=await runtime.dispatchFetch(endpoint,{method:'POST',
    headers:{origin:'http://localhost',authorization:'Bearer '+pass,'content-type':'application/json'},
    body:JSON.stringify({stage:'plan',provider,context,photos:images,photoConsent:images.length>0,
      ...(values.kernel&&{kernel:{id:crypto.randomUUID(),action:'run'}})})});
  const raw=await response.json();
  const parsed=planReplySchema.safeParse(raw);
  const result=parsed.data?.result;
  const record={status:response.status,elapsedMs:Math.round(performance.now()-start),outcome:result?.kind??'error',
    reason:result&&result.kind!=='plan'?(result.diagnostics??[result.message]):!parsed.success&&raw&&typeof raw==='object'&&'error' in raw?raw.error:undefined};
  if(result?.kind!=='plan')return {record,spec:undefined,draft:undefined};
  const spec=buildCloudSpec({version:1,provider,proposal:result.proposal,locks:context.locks,
    model:parsed.data?.model,grounding:result.grounding},context.units,'prompt');
  const draft=draftLocalPattern(spec);
  const blockers=exportBlockers(draft);
  writeFileSync(resolve(out,file+'.json'),JSON.stringify(draft));
  if(!blockers.length)writeFileSync(resolve(out,file+'.svg'),buildStandaloneSvg(draft,{multiSize:false,showSeamAllowance:true}));
  return {record:{...record,method:result.proposal.shape.kind,pieces:draft.pieces.length,blockers},spec,draft};
}

let attempted=0;
try{
  // Each short batch uses a separate local account simulation. The same outer
  // ledger bounds paid provider calls across all batches and their revisions.
  const batchSize=7;
  for(let start=0;start<fixtures.length&&!stopRequests;start+=batchSize) {
    const runtime=createRuntime();
    const batch=fixtures.slice(start,start+batchSize);
    let cursor=0;
    try{
      await Promise.all(Array.from({length:concurrency},async()=>{
        while(cursor<batch.length&&!stopRequests){
          const fixture=batch[cursor++];
          attempted++;
          const images=photos(fixture.id),record:Record<string,unknown>={id:fixture.id,provider,
            title:fixture.title,family:fixture.family,referenceCount:images.length};
          try{
            const context:Context={request:fixture.brief,units:'mm',history:[],locks:readLocks(fixture.brief)};
            const first=await turn(runtime,context,images,fixture.id);
            record.initial=first.record;
            if(first.draft&&first.spec&&!stopRequests){
              const spec:ConfirmedDraftSpec=first.spec;
              const changed=await turn(runtime,{...context,request:fixture.revision,locks:readLocks(fixture.revision,spec),
                history:[{role:'user',text:fixture.brief.slice(0,600)}],prior:spec.cloudDesign},[],fixture.id+'-revision');
              record.revision={...changed.record,geometryChanged:changed.draft?!sameDraftGeometry(first.draft,changed.draft):undefined};
            }
          }catch(error){
            record.error=error instanceof Error?error.message:'Quality check failed.';
          }
          append('sessions.jsonl',record);
        }
      }));
    }finally{await runtime.dispose();}
  }
}finally{
  writeFileSync(resolve(out,'summary.json'),JSON.stringify({selected:fixtures.length,attempted,charged,held,limitMicroUsd},null,2)+'\n');
}
