import type { ConfirmedDraftSpec, UniversalPatternBundle } from '../types/pattern';
import { draftLocalPattern, updateLocalGuide } from './construction';

export type DraftJob =
  | { type: 'draft'; spec: ConfirmedDraftSpec }
  | { type: 'guide'; pattern: UniversalPatternBundle; level: number };

export function executeDraft(job: DraftJob): UniversalPatternBundle {
  return job.type === 'draft' ? draftLocalPattern(job.spec) : updateLocalGuide(job.pattern, job.level);
}
