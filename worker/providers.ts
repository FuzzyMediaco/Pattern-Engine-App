import { z } from 'zod';
import type { ProviderUsage, VisionImage } from '../src/ai/protocol';
import { ShapeError, validateModelOutput } from './models';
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
  anthropicWorkspaceId?: string;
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

async function classifyFailure(response: Response, provider: Provider) {
  const name = provider === 'openai' ? 'OpenAI' : 'Anthropic';
  // Error messages may repeat private prompts. Translate only recognized
  // provider conditions; neither raw text nor credentials enter the UI/logs.
  const error = await response.json().then(value=>z.object({error:z.object({
    code:z.string().nullish(), type:z.string().optional(), message:z.string().optional(),
  })}).safeParse(value).data?.error).catch(()=>undefined);
  const code = error?.code ?? error?.type;
  const insufficientCredit = code === 'credit_balance_exhausted' || (provider === 'anthropic' &&
    /^your credit balance is too low to access the anthropic api\b/i.test(error?.message ?? ''));
  if (insufficientCredit) return {reason:'credit_balance',status:402,
    message:name+' reports that its API account has no available credit. The owner can add API credits in billing. Your draft was kept.'};
  if (code==='insufficient_quota') return {reason:'quota',status:429,
    message:name+' reports that its API account has reached its billing quota. The owner can check its limits. Your draft was kept.'};
  if (response.status===400 && /\bschema is too complex\b/i.test(error?.message??''))
    return {reason:'schema_complexity',status:503,message:name+' rejected the studio’s structured response format. Your draft was kept. Continue offline while the integration is updated.'};
  if (response.status===400 && provider==='anthropic' &&
      error?.message?.includes('anthropic-workspace-id') && error.message.includes('not scoped to a workspace'))
    return {reason:'missing_workspace',status:503,message:'The Anthropic key needs a workspace. The owner can configure ANTHROPIC_WORKSPACE_ID in the Worker.'};
  if (response.status===401) return {reason:'authentication',status:503,message:name+' rejected the configured API key. Your draft was kept.'};
  if (response.status===403 || response.status===404) return {reason:'access',status:503,
    message:name+' did not grant this API key access to the selected model. Your draft was kept.'};
  if (response.status===402) return {reason:'billing',status:402,message:name+' requires attention to its billing account. Your draft was kept.'};
  if (response.status===429) return {reason:'rate_limit',status:429,
    message:name+' reached its rate or billing limit. Your draft was kept.'};
  return {reason:'provider_failure',status:502,
    message:name+' could not complete this request. Your draft was kept.'};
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
    // Organization-scoped Developer keys require the target workspace.
    // Workspace-scoped keys already carry it. Never accept a browser override.
    if (calls.anthropicWorkspaceId) headers.set('anthropic-workspace-id',calls.anthropicWorkspaceId);
  }
  const endpoint = provider==='openai' ? 'https://api.openai.com/v1/responses' : 'https://api.anthropic.com/v1/messages';
  const response = await (calls.fetcher ?? fetch)(endpoint,{method:'POST',headers,body,signal,redirect:'manual'});
  if (!response.ok) {
    const failure = await classifyFailure(response,provider);
    const id = response.headers.get('request-id') ?? response.headers.get('x-request-id');
    const requestId = id && /^[a-zA-Z0-9_-]{1,120}$/.test(id) ? id : undefined;
    console.log(JSON.stringify({event:'external-ai-http',provider,status:response.status,reason:failure.reason,requestId}));
    throw new ExternalProviderError(failure.status,failure.message);
  }
  const result = readEnvelope(provider,await response.json());
  if (result.input !== undefined && result.output !== undefined) await settle(result.input,result.output);
  let decoded: unknown;
  let invalidProgram=false;
  if(result.done) {
    let outer:unknown;
    try {
      outer=JSON.parse(result.text);
      decoded=decode(outer);
    } catch(error) {
      // A complete outer turn can have a malformed string-encoded tool.
      // Use the existing single, separately metered schema repair for this
      // specific case. Never pass raw provider text or parser details back.
      invalidProgram=error instanceof SyntaxError && typeof outer==='object' &&
        !!outer && Object.hasOwn(outer,'concept');
    }
  }
  const checked = validateModelOutput(schema,decoded);
  calls.observe({model,resolvedModel:result.model,inputTokens:result.input,outputTokens:result.output},checked.success);
  if (!checked.success) {
    if(invalidProgram)
      throw new ConstructionResponseError(['concept.tool (encode one complete JSON object with balanced brackets and no trailing commas)']);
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
