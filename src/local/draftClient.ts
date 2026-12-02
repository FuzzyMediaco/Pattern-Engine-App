import DraftWorker from './drafting.worker?worker&inline';
import type { UniversalPatternBundle } from '../types/pattern';
import type { DraftJob } from './draftJob';

class WorkerUnavailable extends Error {}

function draftInWorker(job: DraftJob, signal: AbortSignal): Promise<UniversalPatternBundle> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let worker: Worker;
    try {
      worker = new DraftWorker();
    } catch {
      reject(new WorkerUnavailable());
      return;
    }
    const timeout = setTimeout(() => transportFailure(), 2500);
    const cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    const transportFailure = () => {
      cleanup();
      reject(new WorkerUnavailable());
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Draft cancelled', 'AbortError'));
    };
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        clearTimeout(timeout);
        try {
          worker.postMessage(job);
        } catch {
          transportFailure();
        }
        return;
      }
      cleanup();
      if (data.error) reject(new Error(data.error));
      else if (data.pattern) resolve(data.pattern);
      else reject(new WorkerUnavailable());
    };
    worker.onerror = transportFailure;
    worker.onmessageerror = transportFailure;
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function draftOnPage(job: DraftJob, signal: AbortSignal, progress: (stage: string) => void) {
  const pause = () => new Promise<void>(resolve => setTimeout(resolve, 32));
  signal.throwIfAborted();
  progress('Preparing to draft in this view…');
  const { executeDraft } = await import('./draftJob');
  await pause();
  signal.throwIfAborted();
  progress('Calculating and checking pieces…');
  await pause();
  signal.throwIfAborted();
  const result = executeDraft(job);
  await pause();
  signal.throwIfAborted();
  return result;
}

// Android Downloads can run the document while blocking blob Workers on the
// content provider origin. The same bundled solver remains available offline.
export async function runDraftJob(job: DraftJob, signal: AbortSignal, progress: (stage: string) => void = () => {}) {
  signal.throwIfAborted();
  if (globalThis.location?.protocol !== 'content:') {
    try {
      return await draftInWorker(job, signal);
    } catch (error) {
      if (!(error instanceof WorkerUnavailable)) throw error;
    }
  }
  return draftOnPage(job, signal, progress);
}
