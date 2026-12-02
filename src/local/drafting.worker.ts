import { executeDraft, type DraftJob } from './draftJob';

self.onmessage = (event: MessageEvent<DraftJob>) => {
  try {
    self.postMessage({ pattern: executeDraft(event.data) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to draft this construction.',
    });
  }
};
self.postMessage({ ready: true });
