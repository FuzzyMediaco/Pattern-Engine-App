import {z} from 'zod';

const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const transferSchema = z.object({
  version:z.literal(1),
  sourceSha256:z.string().regex(/^[a-f0-9]{64}$/),
  target:z.enum(['pattern-engine-provider-trial.fuzzymedia.workers.dev','pattern-engine.fuzzymedia.workers.dev']),
  calls:money, billedMicroUsd:money, heldMicroUsd:money, disputed:z.boolean(),
}).strict();
export type TrialTransfer = z.infer<typeof transferSchema>;

/** Undefined means the trial cannot run. A new unseeded budget is permitted
 * only inside the local test Worker. Hosted activation needs a sealed source. */
export function trialOpening(url: URL, serialized?: string): TrialTransfer|null|undefined {
  if (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !serialized) return null;
  if (!serialized || url.protocol!=='https:' || url.port || url.username || url.password) return;
  try {
    const parsed=transferSchema.safeParse(JSON.parse(serialized));
    if (parsed.success && parsed.data.target===url.hostname && !parsed.data.disputed &&
        Number.isSafeInteger(parsed.data.billedMicroUsd+parsed.data.heldMicroUsd)) return parsed.data;
  } catch { /* Invalid operator configuration disables external calls. */ }
}
