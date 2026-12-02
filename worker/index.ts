import { designRequestSchema, intakeDecisionSchema, planForMethod, type Proposal } from '../src/ai/protocol';
import { callModel, intakePrompt, models, planPrompt, reviewerOutput, reviewPrompt, ShapeError, type AiBinding, type Model } from './models';
import { InferenceBudget } from './budget';
import { isBoundedJpeg } from './images';
import { buildCloudSpec, checkBrief } from '../src/ai/compile';

export { InferenceBudget };
interface Env {
  ASSETS: Fetcher;
  AI: AiBinding;
  AI_BUDGET: DurableObjectNamespace<InferenceBudget>;
  // Only set after confirming Cloudflare enforces zero overage at account level.
  AI_FREE_PLAN_CONFIRMED?: string;
}
const maxBytes = 950_000;
const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function parseBody(request: Request) {
  if (Number(request.headers.get('content-length')) > maxBytes)
    throw new RequestError(413, 'The design request is too large. Crop or remove a photo.');
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'A design request is required.');
  const decoder = new TextDecoder();
  let size = 0, data = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new RequestError(413, 'The design request is too large. Crop or remove a photo.');
    }
    data += decoder.decode(value, { stream: true });
  }
  let body: unknown;
  try { body = JSON.parse(data + decoder.decode()); }
  catch { throw new RequestError(400, 'This design request is not valid JSON.'); }
  const checked = designRequestSchema.safeParse(body);
  if (!checked.success) throw new RequestError(400, 'This design request has unsupported values or attachments.');
  if (checked.data.photos.length && !checked.data.photoConsent)
    throw new RequestError(403, 'Reference photos need your permission before cloud analysis.');
  const images = checked.data.stage === 'review' ? [...checked.data.photos,...checked.data.renders] : checked.data.photos;
  if (!images.every(image => isBoundedJpeg(image.base64)))
    throw new RequestError(400, 'Use a valid JPEG reference or assembly view up to 512 pixels wide and high.');
  return checked.data;
}

async function hash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
}
const planHash = (proposal: Proposal) => hash(JSON.stringify(proposal));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const enabled = env.AI_FREE_PLAN_CONFIRMED === 'true' && Boolean(env.AI && env.AI_BUDGET);
    if (url.pathname === '/api/design/status' && request.method === 'GET') return json({ enabled });
    if (url.pathname !== '/api/design' || request.method !== 'POST') return json({ error: 'Route unavailable.' }, 404);
    if (!enabled) return json({ error: 'Cloud AI is unavailable here. Offline drafting is available.' }, 503);
    try {
      if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json'))
        throw new RequestError(403, 'Use the Pattern Engine workspace to submit a design.');
      const data = await parseBody(request);
      // Worker IP is a rate key. The quota database receives a daily pseudonym only.
      const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const owner = await hash(new Date().toISOString().slice(0,10) + ':' + address);
      const budget = env.AI_BUDGET.getByName('pattern-engine-inference');
      const reserve = async (neurons: number) => {
        if (request.signal.aborted) throw new RequestError(408, 'The design request was canceled.');
        const date = Math.floor(Date.now()/86_400_000);
        if (!(await budget.reserve(owner, neurons))) throw new RequestError(429, 'Cloud AI has reached its usage limit. Try again later or use offline drafting.');
        return (used: number) => budget.reconcile(date,neurons,used);
      };
      const observe: Parameters<typeof callModel>[7] = (usage, valid) => {
        console.log(JSON.stringify({ event: 'design-inference', stage: data.stage, ...usage, valid }));
      };

      if (data.stage === 'plan') {
        if (!data.context.request && !data.photos.length) throw new RequestError(400, 'Describe the design or add a reference.');
        let intakeModel: Model = data.photos.length ? models.vision : models.routine;
        const prompt = intakePrompt(data.context);
        const incompatible = (decision: typeof intakeDecisionSchema._output) => {
          const checks = decision.checks;
          return decision.method === 'surface'
            ? checks.enclosureBase !== undefined || checks.reinforce !== undefined || checks.corners !== undefined
            : decision.method === 'enclosure' &&
                (checks.appendageCount !== undefined || checks.minReachToHeight !== undefined || checks.maxReachToHeight !== undefined);
        };
        let decision = await callModel(env.AI,intakeModel,intakeDecisionSchema,prompt,data.photos,380,reserve,observe);
        if (incompatible(decision) && !data.photos.length) {
          intakeModel = models.complex;
          decision = await callModel(env.AI,intakeModel,intakeDecisionSchema,prompt,[],380,reserve,observe);
        }
        if (incompatible(decision))
          throw new RequestError(422,'The model returned checks for a different construction. State the shell or cover features you want to keep.');
        const method = decision.method;
        if (method === 'question' || method === 'unsupported') {
          return json({stage:'plan',model:intakeModel.id,result:{kind:method,
            message: decision.message || 'Describe the essential construction or choose a supported panel assembly.',
            choices: decision.choices,grounding:decision.grounding}});
        }
        const context = { ...data.context, grounding: decision.grounding };
        const schema = planForMethod(method);
        let model = data.photos.length ? models.vision : models.complex;
        let result = await callModel(env.AI,model,schema,planPrompt(context,undefined,method,decision.checks),data.photos,2100,reserve,observe);
        try {
          checkBrief(result.proposal,decision.checks);
          buildCloudSpec({version:1,proposal:result.proposal,locks:context.locks,grounding:result.grounding},context.units,'prompt');
        } catch (error) {
          const finding = error instanceof Error ? error.message : 'The proposed geometry could not be developed.';
          model = models.complex;
          result = await callModel(env.AI,model,schema,planPrompt(context,{
            proposal:result.proposal,findings:[finding],
          },method,decision.checks),[],2100,reserve,observe);
          try {
            checkBrief(result.proposal,decision.checks);
            buildCloudSpec({version:1,proposal:result.proposal,locks:context.locks,grounding:result.grounding},context.units,'prompt');
          } catch (repairError) {
            throw new RequestError(422, repairError instanceof Error ? repairError.message :
              'The proposal needs different measurements or a supported sewing interface.');
          }
        }
        const ticket = await budget.issue(owner, await planHash(result.proposal),0,JSON.stringify(decision.checks));
        return json({ stage:'plan', model: model.id, result, ticket });
      }

      const phase = await budget.claim(data.ticket, owner, await planHash(data.proposal));
      if (phase === null) throw new RequestError(409, 'This design review has expired or already run.');
      const {round, checks} = phase;
      const constraints = JSON.parse(checks);
      const model = models.vision;
      const result = await callModel(env.AI, model, reviewerOutput, reviewPrompt(data.context, data.proposal, data.renders.length),
        [...data.renders, ...data.photos], 500, reserve, observe);
      if (round || result.verdict !== 'revise') return json({ stage: 'review', result, model: model.id });

      // The review step names a discrepancy. Ask once for a correction, which
      // must be drafted and validated by the client before its separate review.
      let replacement: Proposal | undefined;
      try {
        const correction = await callModel(env.AI, models.complex, planForMethod(data.proposal.shape.kind),
          planPrompt(data.context, { proposal: data.proposal, findings: result.findings },data.proposal.shape.kind,constraints),
          [], 2100, reserve, observe);
        checkBrief(correction.proposal,constraints);
        replacement = correction.proposal;
      } catch {
        console.log(JSON.stringify({ event: 'design-correction-unavailable' }));
      }
      const ticket = replacement ? await budget.issue(owner, await planHash(replacement),1,checks) : undefined;
      return json({ stage:'review', result, model: model.id, replacement, ticket });
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      if (error instanceof ShapeError) return json({ error: 'The model returned an incomplete design. Try a smaller change or use the component studio.' }, 502);
      console.log(JSON.stringify({ event: 'design-provider-error' }));
      return json({ error: 'Cloudflare inference is temporarily unavailable. Your draft was kept.' }, 502);
    }
  }
} satisfies ExportedHandler<Env>;
