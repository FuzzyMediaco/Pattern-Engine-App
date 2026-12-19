import {DraftConstraint} from './diagnostic';
import {buildProgram} from './workspace';

// Single request. The host owns the deadline and terminates this worker
// on completion or cancellation. The program can only access numeric inputs.
self.onmessage=({data}:MessageEvent)=>{
  try {
    self.postMessage(buildProgram(data.concept,data));
  }catch(e){
    self.postMessage({report:e instanceof DraftConstraint?e.report:undefined,error:e instanceof Error?e.message.slice(0,420):'Check the panel program.'});
  }
};
