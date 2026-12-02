import { z } from 'zod';
import type { ProviderUsage, VisionImage } from '../src/ai/protocol';
import { ShapeError } from './models';
import { providerSchema } from './providerSchema';

export const externalModels = {
  openai: 'gpt-6.2-sol',
  anthropic: 'claude-sonnet-5-5',
} as const;
type Provider = keyof typeof externalModels;
type ModelId = typeof externalModels[Provider];
type Prompt = {system:string;text:string};

export interface ExternalCalls {
  key: string;
  provider: Provider;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  reserve: (model:ModelId,maximum:number)=>Promise<(input:number,output:number)=>Promise<void>>;
  observe: (usage:ProviderUsage,valid:boolean)=>void;
}

const blocks = z.array(z.object({type:z.string(),text:z.string().optional()}));
const count = z.number().int().nonnegative();
const openaiEnvelope = z.object({
  model:z.string(), status:z.string(),
  output:z.array(z.object({type:z.string(),content:blocks.optional()})),
  usage:z.object({input_tokens:count,output_tokens:count}).optional(),
});
const anthropicEnvelope = z.object({
  model:z.string(), stop_reason:z.string(), content:blocks,
  usage:z.object({input_tokens:count,output_tokens:count,cache_creation_input_tokens:count.optional(),cache_read_input_tokens:count.optional()}).optional(),
});

function payload(provider: Provider, prompt: Prompt, photos: VisionImage[], schema: object, maximum: number) {
  if (provider === 'openai') return {
    model:externalModels.openai, store:false, service_tier:'default', prompt_cache_options:{mode:'explicit'}, reasoning:{effort:'low'}, max_output_tokens:maximum,
    instructions:prompt.system, input:[{role:'user',content:[
      {type:'input_text',text:prompt.text},
      ...photos.map(image=>({type:'input_image',image_url:'data:image/jpeg;base64,'+image.base64,detail:'high'})),
    ]}], text:{format:{type:'json_schema',name:'pattern_engine_design',strict:true,schema}},
  };
  return {
    model:externalModels.anthropic, max_tokens:maximum, system:prompt.system,
    output_config:{effort:'low',format:{type:'json_schema',schema}},
    messages:[{role:'user',content:[
      ...photos.map(image=>({type:'image',source:{type:'base64',media_type:'image/jpeg',data:image.base64}})),
      {type:'text',text:prompt.text},
    ]}],
  };
}

function readEnvelope(provider: Provider, raw: unknown) {
  if (provider === 'openai') {
    const result = openaiEnvelope.parse(raw);
    const text = result.output.filter(block=>block.type==='message').flatMap(block=>block.content ?? [])
      .filter(block=>block.type==='output_text').map(block=>block.text).join('');
    return {model:result.model, done:result.status==='completed', text,
      input:result.usage?.input_tokens, output:result.usage?.output_tokens};
  }
  const result = anthropicEnvelope.parse(raw);
  // These requests never enable cache creation; retain the reservation if
  // unexpected cache-writing charges would require a different rate.
  const usage = result.usage?.cache_creation_input_tokens ? undefined : result.usage;
  return {model:result.model,done:result.stop_reason==='end_turn',
    text:result.content.filter(block=>block.type==='text').map(block=>block.text).join(''),
    input:usage && usage.input_tokens + (usage.cache_read_input_tokens ?? 0),output:usage?.output_tokens};
}

export class ExternalProviderError extends Error {
  constructor(readonly status:number, message:string) { super(message); }
}

export class ConstructionResponseError extends ShapeError {
  constructor(readonly locations: string[]) { super('The proposal contains invalid construction values.'); }
}

/** Same-schema server-side inference. No retries, provider switch, or outbound
 * tool execution in this adapter. Each invocation is charged to the shared trial. */
export async function callExternalModel<T>(calls: ExternalCalls, schema: z.ZodType<T>, prompt: Prompt,
  images: VisionImage[], maximum: number): Promise<T> {
  const {provider,key,signal} = calls;
  const model = externalModels[provider];
  const {wire,decode} = providerSchema(schema,provider);
  const body = JSON.stringify(payload(provider,prompt,images,wire,maximum));
  if (!key || signal?.aborted) throw Error('External provider unavailable.');
  const settle = await calls.reserve(model,maximum);
  const headers = new Headers({'content-type':'application/json'});
  if (provider==='openai') headers.set('authorization','Bearer '+key);
  else {
    headers.set('x-api-key',key);
    headers.set('anthropic-version','2023-06-01');
  }
  const endpoint = provider==='openai' ? 'https://api.openai.com/v1/responses' : 'https://api.anthropic.com/v1/messages';
  const response = await (calls.fetcher ?? fetch)(endpoint,{method:'POST',headers,body,signal,redirect:'manual'});
  if (!response.ok) {
    // Provider bodies can echo user content. Keep only the numeric status.
    const id = response.headers.get('request-id') ?? response.headers.get('x-request-id');
    const requestId = id && /^[a-zA-Z0-9_-]{1,120}$/.test(id) ? id : undefined;
    console.log(JSON.stringify({event:'external-ai-http',provider,status:response.status,requestId}));
    if ([401,402,403,404].includes(response.status))
      throw new ExternalProviderError(503,'The selected provider could not use its configured API key, model or billing account.');
    if (response.status===429)
      throw new ExternalProviderError(429,'The selected provider reached its rate or billing limit. Your draft was kept.');
    throw new ExternalProviderError(502,'The selected provider could not complete this request. Your draft was kept.');
  }
  const result = readEnvelope(provider,await response.json());
  if (result.input !== undefined && result.output !== undefined) await settle(result.input,result.output);
  let decoded: unknown;
  if (result.done) {
    try { decoded = decode(JSON.parse(result.text)); } catch { /* A refusal or truncation is not a plan. */ }
  }
  const checked = schema.safeParse(decoded);
  calls.observe({model,resolvedModel:result.model,inputTokens:result.input,outputTokens:result.output},checked.success);
  if (!checked.success) {
    if (result.done && decoded !== undefined) {
      // Give a retry only field paths and validation codes, never untrusted
      // free-form text from a rejected response.
      const locations = checked.error.issues.slice(0,5).map(issue=>issue.path.join('.') + ' (' + issue.code + ')');
      throw new ConstructionResponseError(locations);
    }
    throw new ShapeError('The provider returned an incomplete or invalid design.');
  }
  return checked.data;
}
