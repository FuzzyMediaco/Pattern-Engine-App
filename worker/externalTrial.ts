import type {TrialTransfer} from './trialTransfer';
import type {AccountUsage} from './accounts';
// Provider prices are integer USD millionths per token at the Standard global
// endpoints. No paid tools, cache writes, fast lanes or regional surcharges.
// https://developers.openai.com/api/docs/pricing.md
// https://platform.claude.com/docs/en/about-claude/pricing
export type ExternalModelId = 'gpt-6.2-sol' | 'claude-sonnet-5-5';
export const trialLimitMicroUsd = 50_000_000;

export interface ExternalTrialEnv {
  EXTERNAL_AI_TRIAL_ENABLED?: string;
  EXTERNAL_AI_TRIAL_TOKEN?: string;
  EXTERNAL_AI_TRIAL_CARRYOVER?: string;
  EXTERNAL_AI_PAUSED_PROVIDER?: string;
}

type ExternalProvider = 'openai' | 'anthropic';

export function billingPaused(env: ExternalTrialEnv, provider: ExternalProvider): boolean {
  const configured = env.EXTERNAL_AI_PAUSED_PROVIDER?.trim().toLowerCase();
  if (!configured) return false;
  // An invalid operator setting must never allow unexpected charges.
  return configured !== 'openai' && configured !== 'anthropic' || configured === provider;
}

interface TrialLedger {
  reserveExternal(amountMicroUsd: number, opening?: TrialTransfer|null, usage?:AccountUsage): Promise<string | null>;
  settleExternal(id: string, amountMicroUsd: number): Promise<boolean>;
}

export class ExternalTrialError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function externalTrialConfigured(env: ExternalTrialEnv): boolean {
  return env.EXTERNAL_AI_TRIAL_ENABLED === 'true' && Boolean(
    env.EXTERNAL_AI_TRIAL_TOKEN && /^[A-Za-z0-9._~-]{32,512}$/.test(env.EXTERNAL_AI_TRIAL_TOKEN)
  );
}

export async function externalTrialAuthorized(request: Request, env: ExternalTrialEnv): Promise<boolean> {
  return externalTrialConfigured(env) && trialPassMatches(request,env);
}

export async function trialPassMatches(request: Request, env: ExternalTrialEnv): Promise<boolean> {
  if (!/^[A-Za-z0-9._~-]{32,512}$/.test(env.EXTERNAL_AI_TRIAL_TOKEN ?? '')) return false;
  const value = request.headers.get('Authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9._~-]{32,512})$/i.exec(value);
  if (!match) return false;
  const encode = (s: string) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey('raw', encode(env.EXTERNAL_AI_TRIAL_TOKEN!), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
  const signature = await crypto.subtle.sign('HMAC', key, encode(env.EXTERNAL_AI_TRIAL_TOKEN!));
  return crypto.subtle.verify('HMAC', key, signature, encode(match[1]));
}

// Reserve the full input context even for small requests. Tokenizers, image
// tiling and structured-output schemas can change the number of billed tokens.
// Price actual small inputs conservatively at uncached standard rates. If
// length is over our deliberately low short-context cutoff, use long pricing.
function price(model: ExternalModelId, inputs: number, outputs: number): number {
  if (model === 'gpt-6.2-sol' && inputs > 16_000) return inputs*4 + outputs*15;
  return inputs*2 + outputs*10;
}
const inputCeilings: Record<ExternalModelId, number> = {
  'gpt-6.2-sol': 1_050_000,
  'claude-sonnet-5-5': 1_000_000,
};

export async function reserveExternalTrial(budget: TrialLedger, model: ExternalModelId, maxOutputTokens: number, opening: TrialTransfer|null = null, usage?:AccountUsage) {
  if (!Object.hasOwn(inputCeilings,model) || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 128_000)
    throw new ExternalTrialError(503, 'External AI needs a supported model and a bounded output.');
  const inputCeiling = inputCeilings[model];
  const reservation = await budget.reserveExternal(price(model,inputCeiling,maxOutputTokens),opening,usage);
  if (!reservation) throw new ExternalTrialError(429, usage
    ? 'This service has reached its available usage budget or call limit.' : 'The owner trial has reached its available budget or call limit.');
  return async (inputTokens: number, outputTokens: number) => {
    if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
        !Number.isSafeInteger(outputTokens) || outputTokens < 0)
      throw new ExternalTrialError(502, 'The provider did not return usable token counts. The full reservation was retained.');
    // Even a receipt exceeding the originally specified maxima is charged in
    // full. The database then freezes new reservations until manually audited.
    const actual = price(model,inputTokens,outputTokens);
    if (!Number.isSafeInteger(actual) || !(await budget.settleExternal(reservation,actual)))
      throw new ExternalTrialError(502, 'The provider usage receipt could not be reconciled.');
  };
}
