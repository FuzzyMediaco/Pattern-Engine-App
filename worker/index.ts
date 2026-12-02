import { designRequestSchema, intakeDecisionSchema, planForMethod, type Proposal } from '../src/ai/protocol';
import { callModel, intakePrompt, models, planPrompt, reviewerOutput, reviewPrompt, ShapeError, type AiBinding, type Model } from './models';
import { InferenceBudget } from './budget';
import { isBoundedJpeg } from './images';
import { explicitBriefChecks, preservePreviousChecks } from '../src/ai/briefConstraints';
import { buildCloudSpec, checkBrief, checkRevisionPlausibility, normalizeSectionHeights, reconcileAttachmentBanks, reconcileEyePair, restoreConfirmedDimensions, restoreUnrequestedBodyDimensions, reconcileExplicitChoices, reconcilePolygonCorners } from '../src/ai/compile';

export { InferenceBudget };
interface Env {
  ASSETS: Fetcher;
  AI: AiBinding;
  AI_BUDGET: DurableObjectNamespace<InferenceBudget>;
  // Set only when the owner has authorized the model spending limit.
  AI_SPEND_CAP_ENABLED?: string;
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
    const enabled = env.AI_SPEND_CAP_ENABLED === 'true' && Boolean(env.AI && env.AI_BUDGET);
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
        const intakeModel: Model = data.photos.length ? models.vision : models.routine;
        const prompt = intakePrompt(data.context);
        const decision = await callModel(env.AI,intakeModel,intakeDecisionSchema,prompt,data.photos,380,reserve,observe);
        // The models sometimes emit cover-only fields on an otherwise valid
        // plush response (and vice versa). They are outside this operation's
        // vocabulary, so discard them while retaining all applicable checks.
        if (decision.method === 'surface') {
          delete decision.checks.enclosureBase;
          delete decision.checks.reinforce;
          delete decision.checks.corners;
        } else if (decision.method === 'enclosure') {
          delete decision.checks.appendageCount;
          delete decision.checks.minReachToHeight;
          delete decision.checks.maxReachToHeight;
          delete decision.checks.widestSection;
          delete decision.checks.embroideryCount;
          delete decision.checks.eyeCount;
          delete decision.checks.pairedEyes;
          delete decision.checks.hasSmile;
          delete decision.checks.roundEnds;
          delete decision.checks.contrastUnderside;
        }
        const method = decision.method;
        if (method === 'question' || method === 'unsupported') {
          return json({stage:'plan',model:intakeModel.id,result:{kind:method,
            message: decision.message || 'Describe the essential construction or choose a supported panel assembly.',
            choices: decision.choices,grounding:decision.grounding}});
        }
        decision.checks = preservePreviousChecks(data.context.request,data.context.prior,
          explicitBriefChecks(data.context.request,decision.checks));
        const context = { ...data.context, grounding: decision.grounding };
        const schema = planForMethod(method);
        let model = data.photos.length ? models.vision : models.complex;
        let result = await callModel(env.AI,model,schema,planPrompt(context,undefined,method,decision.checks),data.photos,3800,reserve,observe);
        for (let attempt = 0; attempt <= 2; attempt++) {
          try {
            const restored = restoreConfirmedDimensions(result.proposal,context.locks,context.units);
            if (restored.length) result.changes = [...restored,...result.changes].slice(0,6);
            const choices = reconcileExplicitChoices(result.proposal,decision.checks,context.locks,context.units);
            if (choices.length) result.changes = [...choices,...result.changes].slice(0,6);
            const preserved = restoreUnrequestedBodyDimensions(result.proposal,context.prior?.proposal,context.request,context.units);
            if (preserved.length) result.changes = [...preserved,...result.changes].slice(0,6);
            if (normalizeSectionHeights(result.proposal))
              result.changes = ['Adjusted the section heights to the specified body height.', ...result.changes].slice(0,6);
            checkRevisionPlausibility(result.proposal,context.prior?.proposal,context.request);
            checkBrief(result.proposal,decision.checks);
            buildCloudSpec({version:1,proposal:result.proposal,locks:context.locks,grounding:result.grounding},context.units,'prompt');
            break;
          } catch (error) {
            let finding = error instanceof Error ? error.message : 'The proposed geometry could not be developed.';
            if (/requested face has .* polygon corners/.test(finding)) {
              const adjustment = reconcilePolygonCorners(result.proposal,decision.checks);
              if (adjustment) {
                result.changes = [adjustment,...result.changes].slice(0,6);
                try {
                  checkBrief(result.proposal,decision.checks);
                  buildCloudSpec({version:1,proposal:result.proposal,locks:context.locks,grounding:result.grounding},context.units,'prompt');
                  break;
                } catch (remaining) { finding = remaining instanceof Error ? remaining.message : finding; }
              }
            }
            if (/Place one visible eye on each side/.test(finding)) {
              const adjustment = reconcileEyePair(result.proposal,decision.checks);
              if (adjustment) {
                result.changes = [adjustment,...result.changes].slice(0,6);
                // Run all other geometry checks against the adjusted plan.
                try {
                  checkBrief(result.proposal,decision.checks);
                  buildCloudSpec({version:1,proposal:result.proposal,locks:context.locks,grounding:result.grounding},context.units,'prompt');
                  break;
                } catch (remaining) {
                  finding = remaining instanceof Error ? remaining.message : finding;
                }
              }
            }
            if (/needs more stitching room next to its attachment/.test(finding) &&
                !/\b(?:narrower|smaller|slimmer)\b[^.!?]{0,20}\b(?:base|bottom)\b/i.test(context.request)) {
              const adjustment = reconcileAttachmentBanks(result.proposal,decision.checks,context.units);
              if (adjustment) {
                result.changes = [adjustment,...result.changes].slice(0,6);
                break;
              }
            }
            if (attempt === 2) throw new RequestError(422,finding);
            model = models.complex;
            result = await callModel(env.AI,model,schema,planPrompt(context,{
              proposal:result.proposal,findings:[finding],
            },method,decision.checks),[],3800,reserve,observe);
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
          [], 3800, reserve, observe);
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
