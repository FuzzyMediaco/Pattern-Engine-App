import {settleSeam, type Handle} from './clothSeam';

import {triangulateSeam, type SeamOutline} from './clothMesh';

self.onmessage = ({data}: MessageEvent<{outline: SeamOutline; handle: Handle}>) => {
  try {
    const rig = triangulateSeam(data.outline);
    const result = {...settleSeam(rig, data.handle), rig};
    self.postMessage({result}, {transfer: result.frames.map((frame) => frame.buffer)});
  } catch {
    self.postMessage({error: 'This seam cannot be simulated. Use the highlighted drawing below.'});
  }
};
