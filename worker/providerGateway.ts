/** Both hosted entry points spend through the original provider Worker's
 * pinned Durable Object. Production has neither external model secret. */
export const productionOrigin = 'https://pattern-engine.fuzzymedia.workers.dev';
export const providerOrigin = 'https://pattern-engine-provider-trial.fuzzymedia.workers.dev';

/** Trust a custom domain only after an operator binds it to this Worker.
 * Version previews and the provider service never act as a production proxy. */
export function isProductionStudio(url: URL, customOrigin?: string) {
  return url.origin === productionOrigin || Boolean(customOrigin &&
    url.protocol === 'https:' && !url.port && url.origin === customOrigin &&
    !url.hostname.endsWith('.workers.dev') && !url.hostname.endsWith('.pages.dev'));
}

type ProviderRoute = '/api/design' | '/api/design/status' | '/api/design/trial-budget' | '/api/design/transcribe' | '/api/corpus/assist';
const secureResponse = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export async function forwardProviderRequest(request: Request, service: Fetcher | undefined, route: ProviderRoute, customOrigin?: string, design?: unknown, accountRequired=false) {
  if (!service) return secureResponse({ error: 'The private design service is unavailable.' }, 503);
  const writes = route === '/api/design' || route === '/api/design/transcribe' || route === '/api/corpus/assist';
  const url = new URL(request.url);
  if (!isProductionStudio(url,customOrigin) || request.method !== (writes ? 'POST' : 'GET') ||
      (writes && request.headers.get('origin') !== url.origin))
    return secureResponse({ error: 'Use the Pattern Engine workspace to submit this request.' }, 403);

  const headers = new Headers();
  if (route !== '/api/design/trial-budget') forwardSession(request,headers);
  const authorization = request.headers.get('authorization');
  if (!accountRequired && authorization && /^Bearer [A-Za-z0-9._~-]{32,512}$/i.test(authorization)) headers.set('authorization', authorization);
  let body: BodyInit | undefined;
  if (writes) {
    if (!headers.has('authorization') && !headers.has('cookie'))
      return secureResponse({ error: accountRequired?'Sign in to Pattern Engine to continue.':'Unlock the private provider trial.' }, 403);
    headers.set('origin', providerOrigin);
    if (route === '/api/design/transcribe') {
      if (request.headers.get('content-type') !== 'audio/wav' ||
          request.headers.get('x-pattern-engine-audio-consent') !== 'openai')
        return secureResponse({ error: 'Consent to OpenAI transcription of this WAV recording is required.' }, 400);
      headers.set('content-type', 'audio/wav');
      headers.set('x-pattern-engine-audio-consent', 'openai');
      body = request.body ?? undefined;
    } else {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(design);
    }
  }

  try {
    const response = await service.fetch(providerOrigin + route, { method: request.method, headers, body,
      redirect: 'manual', signal: request.signal });
    if (response.status < 200 || response.status >= 300 && response.status < 400 ||
        !response.headers.get('content-type')?.includes('application/json'))
      return secureResponse({ error: 'The private design service returned an unexpected response.' }, 502);
    return new Response(response.body, { status: response.status, headers: {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return secureResponse({ error: 'The private design service could not be reached.' }, 503);
  }
}

export async function productionProviderStatus(request: Request, service: Fetcher | undefined, cloudflare: boolean, customOrigin?: string, accountRequired=false) {
  const response = await forwardProviderRequest(request, service, '/api/design/status',customOrigin,undefined,accountRequired);
  // Keep the on-device/native workflows usable even when the separate service
  // is unavailable. Private flags are filtered by its authenticated handler.
  if (!response.ok) return secureResponse(cloudflare ? { enabled: true, providers: ['cloudflare'] } : { enabled: false });
  try {
    const value: {providers?: unknown;trialAvailable?: boolean;pausedProviders?: unknown;transcriptionAvailable?: boolean;kernelTrial?: boolean} = await response.json();
    const external = (list: unknown) => Array.isArray(list) ? list.filter(id => id === 'openai' || id === 'anthropic') : [];
    const providers = [...(cloudflare ? ['cloudflare'] : []), ...external(value.providers)];
    const paused = external(value.pausedProviders);
    return secureResponse({ enabled: providers.length > 0, providers, trialAvailable: !accountRequired && value.trialAvailable === true,
      ...(paused.length ? { pausedProviders: paused } : {}),
      ...(value.kernelTrial === true && { kernelTrial: true }),
      ...(value.transcriptionAvailable === true ? { transcriptionAvailable: true } : {}) });
  } catch {
    return secureResponse(cloudflare ? { enabled: true, providers: ['cloudflare'] } : { enabled: false });
  }
}

const sessionName = '__Host-pe_studio';
const postAccountRoutes = new Set(['login','signup','logout','password','admin/complimentary','checkout','portal']);
const getAccountRoutes = new Set(['session','admin']);

function forwardSession(request: Request, headers: Headers) {
  const session = request.headers.get('cookie')?.split(';').map(part=>part.trim())
    .find(part => /^__Host-pe_studio=[0-9a-f]{64}$/.test(part));
  if (session) headers.set('cookie',session);
}

/** No unbounded clone, JSON reserialization or content decoding, including
 * on chunked webhook deliveries. Stripe signs the original payload bytes. */
export async function limitedBody(request: Request, maximum: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length')) > maximum) return null;
  if (!request.body) return new Uint8Array();
  const reader=request.body.getReader();
  const parts: Uint8Array[]=[];
  let used=0;
  try {
    for (;;) {
      const next=await reader.read();
      if (next.done) break;
      used+=next.value.length;
      if (used>maximum) {await reader.cancel();return null;}
      parts.push(next.value);
    }
  } finally {reader.releaseLock();}
  const all=new Uint8Array(used);
  let offset=0;
  for (const part of parts) {all.set(part,offset);offset+=part.length;}
  return all;
}

export async function commercialGateway(request: Request, service: Fetcher | undefined, customOrigin?: string) {
  const url=new URL(request.url);
  const route=url.pathname.slice('/api/account/'.length);
  const webhook=url.pathname==='/api/billing/webhook';
  const write=request.method==='POST';
  const account=url.pathname.startsWith('/api/account/') &&
    (write && postAccountRoutes.has(route) || request.method==='GET' && getAccountRoutes.has(route));
  if (!isProductionStudio(url,customOrigin) || !(account || webhook && write))
    return secureResponse({error:'Account action is unavailable.'},404);
  if (!service) return secureResponse({error:'The account service is unavailable.'},503);
  if (write && !webhook && request.headers.get('origin')!==url.origin)
    return secureResponse({error:'Open the Pattern Engine studio to continue.'},403);
  const headers=new Headers();
  const target=new URL(url.pathname,providerOrigin);
  if (webhook) {
    const sig=request.headers.get('stripe-signature');
    if (!sig || sig.length>16384) return secureResponse({error:'Invalid Stripe signature.'},400);
    headers.set('stripe-signature',sig);
  } else {
    forwardSession(request,headers);
    headers.set('x-pattern-engine-studio-origin',url.origin);
    if (write) headers.set('origin',providerOrigin);
    if (['login','signup','password'].includes(route) && request.headers.has('cf-connecting-ip'))
      headers.set('cf-connecting-ip',request.headers.get('cf-connecting-ip')!);
    if (route==='admin' && !write) for (const key of ['cursor','email']) {
      const value=url.searchParams.get(key);
      if (value) target.searchParams.set(key,value.slice(0,254));
    }
  }
  let body: Uint8Array | undefined;
  if (write) {
    const type=request.headers.get('content-type')?.split(';')[0]?.trim();
    if (type!=='application/json' && (webhook || request.body!==null))
      return secureResponse({error:'Use an application/json request.'},415);
    const bytes=await limitedBody(request,webhook?512*1024:4096);
    if (!bytes) return secureResponse({error:'This request exceeds its size limit.'},413);
    body=bytes;
    headers.set('content-type','application/json');
  }
  try {
    const r=await service.fetch(target.toString(),{method:request.method,headers,body,redirect:'manual',signal:request.signal});
    if (r.status<200 || r.status>=300 && r.status<400 || !r.headers.get('content-type')?.includes('application/json'))
      return secureResponse({error:'Invalid account service response.'},502);
    const output=new Headers({'Content-Type':'application/json','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'});
    // Reissue only the registered host-only HttpOnly session and known TTL.
    // Nothing from the backend can set another cookie or choose a Domain.
    if (r.ok && write && ['login','signup','logout','password'].includes(route)) {
      const setter=r.headers.get('set-cookie')||'';
      const token=/^__Host-pe_studio=([0-9a-f]{64}|);/.exec(setter);
      const clear=route==='logout' || route==='password';
      if (token && (clear===(token[1]==='')))
        output.set('Set-Cookie',sessionName+'='+token[1]+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(token[1]?'2592000':'0'));
    }
    return new Response(r.body,{status:r.status,headers:output});
  } catch {
    return secureResponse({error:'The account service could not be reached.'},503);
  }
}
