import {placeRing,placeCushion} from './placement';
import type {UniversalPatternBundle} from '../types/pattern';

self.onmessage=({data}:MessageEvent<UniversalPatternBundle>)=>{
  try {
    const result=placeRing(data);
    self.postMessage({result,cushion:placeCushion(data)});
  } catch(error) {
    self.postMessage({error:error instanceof Error ? error.message : 'Drape calculation failed.'});
  }
};
