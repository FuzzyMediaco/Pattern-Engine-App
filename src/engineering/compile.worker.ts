import {conceptSchema} from '../atelier/contract';
import {programSpec} from './workspace';

// Single request. The host owns the deadline and terminates this worker
// on completion or cancellation. The program can only access numeric inputs.
self.onmessage=({data}:MessageEvent)=>{
  try {
    const concept=conceptSchema.parse(data.concept);
    const spec=programSpec(concept,data.units,data.source,data.allowance);
    self.postMessage({spec});
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message.slice(0,420):'Check the panel program.'});
  }
};
