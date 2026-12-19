import {locateRef,rim} from '../graphBuilder';
import type {PatternPiece} from '../../types/pattern';
import type {Endpoint} from './design';

/** Convert a walk fraction to a vertex station using the actual cut's
 * stitch-line arc length. Keep the two ends of a closed rim distinct. */
export function walkRange(endpoint:Endpoint,piece:PatternPiece,start:number,end:number){
  const walk=endpoint.walk;
  if(!walk)return {start,end};
  if(endpoint.window||!(walk.from>=0&&walk.from<walk.to&&walk.to<=1))
    throw Error('Give the opening and walked interval separate ordered edges.');
  const full=rim(endpoint.panel,endpoint.copy,start,end);
  const at=(t:number)=>t===0?start:t===1?end:locateRef(full,piece,t).index;
  return {start:at(walk.from),end:at(walk.to)};
}
