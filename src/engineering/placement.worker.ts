import {solvePlacement} from './placement';
import type {UniversalPatternBundle} from '../types/pattern';

self.onmessage=({data}:MessageEvent<UniversalPatternBundle>)=>{
  self.postMessage({phase:'solving'});
  try {
    self.postMessage(solvePlacement(data));
  } catch(error) {
    self.postMessage({error:error instanceof Error ? error.message : 'Drape calculation failed.'});
  }
};
