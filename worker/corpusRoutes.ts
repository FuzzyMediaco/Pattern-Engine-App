import { z } from 'zod';
import type { CorpusSearchResult } from '../src/corpus/types';
import { commercialGateway, forwardProviderRequest, limitedBody } from './providerGateway';
import { bodyInputs, searchCorpus, type CorpusIndex, type CorpusRecord } from './corpusSearch';
import { corpusEvidence } from './corpusAssist';
import { generateCorpusDraft } from './corpusDraft';

const routeAsset='/_pattern-corpus/';
let pending:Promise<CorpusIndex>|undefined;
const searchRequest=z.object({description:z.string().trim().min(2).max(1200),measurements:z.string().trim().max(480)});
const draftRequest=searchRequest.extend({referenceId:z.string().regex(/^PE\d{3,4}$/),sizePercent:z.number().min(5).max(500).optional()});
const assistRequest=searchRequest.extend({provider:z.enum(['openai','anthropic'])});

const apiJson=(body:unknown,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
}});

const outputHeaders={'Content-Type':'image/svg+xml','Cache-Control':'private, no-store',
  'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'",
  'X-Content-Type-Options':'nosniff'};

class CorpusError extends Error {
  constructor(readonly status:number,message:string) {super(message);}
}

async function asset(assets: Fetcher, origin: string, file: string) {
  const response=await assets.fetch(new Request(origin+routeAsset+file));
  if (!response.ok) throw new CorpusError(503,'The pattern corpus is temporarily unavailable.');
  return response;
}

function corpusIndex(assets:Fetcher, origin:string) {
  pending??=(async()=>{
    const response=await asset(assets,origin,'index.json');
    const index=await response.json() as CorpusIndex;
    if (index.version!==1 || !Array.isArray(index.records) || index.records.length===0)
      throw new CorpusError(503,'The pattern corpus could not be opened.');
    return index;
  })().catch(error=>{pending=undefined;throw error;});
  return pending;
}

async function svgResponse(assets:Fetcher,origin:string,record:CorpusRecord) {
  if (!record.svg) return apiJson({error:'This record has no hosted SVG. Open its original publisher.'},404);
  const [shard,offset,length]=record.svg;
  const archive=new Uint8Array(await (await asset(assets,origin,'svg-'+shard+'.bin')).arrayBuffer());
  if (length<=0 || offset<0 || offset+length>archive.length) throw new Error('Invalid SVG archive offsets.');
  const svg=new Blob([archive.slice(offset,offset+length)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(svg,{headers:{...outputHeaders,'Content-Disposition':'attachment; filename="pattern-'+record.id+'.svg"'}});
}

export async function parseCorpusBody<T>(request:Request,schema:z.ZodType<T>,max=4096) {
  if (request.headers.get('origin')!==new URL(request.url).origin ||
    request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')
    throw new CorpusError(403,'Submit this request from the Pattern Engine studio.');
  const bytes=await limitedBody(request,max);
  if (!bytes) throw new CorpusError(413,'The pattern request is too large.');
  const result=schema.safeParse(await new Response(bytes).json().catch(()=>null));
  if (!result.success) throw new CorpusError(400,'Enter a description and optional measurements within the displayed limits.');
  return result.data;
}

export function corpusErrorResponse(error:unknown) {
  if (error instanceof CorpusError) return apiJson({error:error.message},error.status);
  return apiJson({error:'The pattern corpus could not complete this request. Try again shortly.'},503);
}

export async function corpusRoute(request:Request,env:{ASSETS:Fetcher;PRIVATE_DESIGN?:Fetcher;STUDIO_CUSTOM_ORIGIN?:string}) {
  const url=new URL(request.url);
  const {pathname,origin}=url;
  const download=/^\/api\/corpus\/reference\/(PE\d{3,4})$/.exec(pathname);
  const action=pathname.slice('/api/corpus/'.length);
  if (download ? request.method!=='GET' : request.method!=='POST' || !['search','draft','assist'].includes(action))
    return apiJson({error:'This corpus route is unavailable.'},404);
  const runId=crypto.randomUUID();
  const started=Date.now();
  let status=503;
  let matches:string[]=[];
  try {
    const cookie=request.headers.get('cookie');
    if (!cookie) throw new CorpusError(401,'Sign in to search the pattern corpus.');
    const session=await commercialGateway(new Request(origin+'/api/account/session',{headers:{cookie}}),
      env.PRIVATE_DESIGN,env.STUDIO_CUSTOM_ORIGIN);
    if (!session.ok) throw new CorpusError(503,'Could not confirm your Pattern Engine session.');
    if (!(await session.json() as {account?:unknown}).account)
      throw new CorpusError(401,'Sign in to search the pattern corpus.');
    if (download) {
      const index=await corpusIndex(env.ASSETS,origin);
      const record=index.records.find(r=>r.id===download[1]);
      if (!record) throw new CorpusError(404,'This reference was not found.');
      matches=[record.id];
      const response=await svgResponse(env.ASSETS,origin,record);
      status=response.status;
      return response;
    }

    const staged=action==='draft'
      ? {kind:'draft' as const,data:await parseCorpusBody(request,draftRequest)}
      : action==='assist'
        ? {kind:'assist' as const,data:await parseCorpusBody(request,assistRequest)}
        : {kind:'search' as const,data:await parseCorpusBody(request,searchRequest)};
    let measures;
    try { measures=bodyInputs(staged.data); }
    catch (e) { throw new CorpusError(400,e instanceof Error ? e.message : 'Check your measurements.'); }
    const index=await corpusIndex(env.ASSETS,origin);
    const ranked=searchCorpus(index,staged.data,measures);
    matches=ranked.map(m=>m.id);
    if (staged.kind==='assist') {
      const {data}=staged;
      const payload=corpusEvidence(data.provider,data.description,ranked);
      if (!payload.records.length) throw new CorpusError(422,'There is too little corpus evidence for an AI recommendation.');
      if (new TextEncoder().encode(JSON.stringify(payload)).byteLength>10_500)
        throw new CorpusError(422,'This result set has too much evidence for a single explanation.');
      const response=await forwardProviderRequest(request,env.PRIVATE_DESIGN,'/api/corpus/assist',
        env.STUDIO_CUSTOM_ORIGIN,payload,true);
      status=response.status;
      return response;
    }
    if (staged.kind==='draft') {
      const {data}=staged;
      const match=ranked.find(m=>m.id===data.referenceId);
      const record=index.records.find(r=>r.id===data.referenceId);
      if (!record || !match?.draft)
        throw new CorpusError(422,'This search does not support a verified author-preset draft for that reference.');
      try {
        const result=generateCorpusDraft(index,record,match.draft,data.sizePercent);
        status=200;
        matches=[record.id];
        return apiJson({...result,runId});
      } catch (e) {
        throw new CorpusError(422,e instanceof Error ? e.message : 'The author draft failed its print checks.');
      }
    }
    const response:CorpusSearchResult={version:index.sourceSha256.slice(0,12),total:index.records.length,runId,matches:ranked};
    status=200;
    return apiJson(response);
  } catch (error) {
    status=error instanceof CorpusError ? error.status : 503;
    return corpusErrorResponse(error);
  } finally {
    console.log(JSON.stringify({event:'corpus-pattern',runId,action:download?'reference':action,status,matches,ms:Date.now()-started}));
  }
}
