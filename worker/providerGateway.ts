/** Both hosted entry points spend through the original provider Worker's
 * pinned Durable Object. Production has neither external model secret. */
const productionOrigin = 'https://pattern-engine.fuzzymedia.workers.dev';
const providerOrigin = 'https://pattern-engine-provider-trial.fuzzymedia.workers.dev';

/** Trust a custom domain only after an operator binds it to this Worker.
 * Version previews and the provider service never act as a production proxy. */
export function isProductionStudio(url: URL, customOrigin?: string) {
  return url.origin === productionOrigin || Boolean(customOrigin &&
    url.protocol === 'https:' && !url.port && url.origin === customOrigin &&
    !url.hostname.endsWith('.workers.dev') && !url.hostname.endsWith('.pages.dev'));
}

type ProviderRoute = '/api/design' | '/api/design/status' | '/api/design/trial-budget' | '/api/design/transcribe';
const secureResponse = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export async function forwardProviderRequest(request: Request, service: Fetcher | undefined, route: ProviderRoute, customOrigin?: string, design?: unknown) {
  if (!service) return secureResponse({ error: 'The private design service is unavailable.' }, 503);
  const writes = route === '/api/design' || route === '/api/design/transcribe';
  const url = new URL(request.url);
  if (!isProductionStudio(url,customOrigin) || request.method !== (writes ? 'POST' : 'GET') ||
      (writes && request.headers.get('origin') !== url.origin))
    return secureResponse({ error: 'Use the Pattern Engine workspace to submit this request.' }, 403);

  const headers = new Headers();
  const authorization = request.headers.get('authorization');
  if (authorization && /^Bearer [A-Za-z0-9._~-]{32,512}$/i.test(authorization)) headers.set('authorization', authorization);
  let body: BodyInit | undefined;
  if (writes) {
    if (!headers.has('authorization')) return secureResponse({ error: 'Unlock the private provider trial.' }, 403);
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

export async function productionProviderStatus(request: Request, service: Fetcher | undefined, cloudflare: boolean, customOrigin?: string) {
  const response = await forwardProviderRequest(request, service, '/api/design/status',customOrigin);
  // Keep the on-device/native workflows usable even when the separate service
  // is unavailable. Private flags are filtered by its authenticated handler.
  if (!response.ok) return secureResponse(cloudflare ? { enabled: true, providers: ['cloudflare'] } : { enabled: false });
  try {
    const value: {providers?: unknown;trialAvailable?: boolean;pausedProviders?: unknown;transcriptionAvailable?: boolean} = await response.json();
    const external = (list: unknown) => Array.isArray(list) ? list.filter(id => id === 'openai' || id === 'anthropic') : [];
    const providers = [...(cloudflare ? ['cloudflare'] : []), ...external(value.providers)];
    const paused = external(value.pausedProviders);
    return secureResponse({ enabled: providers.length > 0, providers, trialAvailable: value.trialAvailable === true,
      ...(paused.length ? { pausedProviders: paused } : {}),
      ...(value.transcriptionAvailable === true ? { transcriptionAvailable: true } : {}) });
  } catch {
    return secureResponse(cloudflare ? { enabled: true, providers: ['cloudflare'] } : { enabled: false });
  }
}
