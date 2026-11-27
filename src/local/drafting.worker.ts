import type { ConfirmedDraftSpec, UniversalPatternBundle } from '../types/pattern';
import { draftLocalPattern, updateLocalGuide } from './construction';

export type DraftJob =
  | { type: 'draft'; spec: ConfirmedDraftSpec }
  | { type: 'guide'; pattern: UniversalPatternBundle; level: number };

self.onmessage = (event: MessageEvent<DraftJob>) => {
  try {
    const job = event.data;
    const pattern =
      job.type === 'draft' ? draftLocalPattern(job.spec) : updateLocalGuide(job.pattern, job.level);
    self.postMessage({ pattern });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to draft this construction.',
    });
  }
};
