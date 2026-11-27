import DraftWorker from './drafting.worker?worker&inline';
import type { UniversalPatternBundle } from '../types/pattern';
import type { DraftJob } from './drafting.worker';

// A large made-to-measure draft can take several seconds. Keep the studio responsive.
export function runDraftJob(job: DraftJob, signal: AbortSignal): Promise<UniversalPatternBundle> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new DraftWorker();
    const cleanup = () => {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Draft cancelled', 'AbortError'));
    };
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data.error) reject(new Error(data.error));
      else resolve(data.pattern);
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || 'The local drafting worker could not start.'));
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      worker.postMessage(job);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
