import type { ConstructionAction } from '../stitch/timeline';
import { copyId } from '../stitch/timeline';
import type { Point2D } from '../types/pattern';

export const matchKey='Match dot to dot and square to square. These symbols identify the same ends on both pieces.';

/** The timeline has already reversed the mating rail where the seam requires it.
 * Never infer a direction from the cut polygons. Avoid ambiguous symbols on a
 * closed rail, an onlay, a multi-join plate or a seam too short for the ink. */
export function markedEnds(actions:ConstructionAction[]) {
  const stitch=actions.filter(a=>a.join&&!a.temporary&&['sew','hand'].includes(a.kind));
  const pair=stitch[0];
  if(stitch.length!==1||pair.crossing||pair.incomplete||pair.join?.overlay||
    pair.copies.length!==2||pair.paths.length!==2||copyId(pair.copies[0])===copyId(pair.copies[1]))return;
  const ends=new Map<string,[Point2D,Point2D]>();
  for(const [index,copy] of pair.copies.entries()){
    const first=pair.paths[index][0],last=pair.paths[index].at(-1);
    const {widthMm,heightMm}=copy.piece;
    const scale=Math.min(138/Math.max(widthMm,1),91/Math.max(heightMm,1));
    if(!first||!last||Math.hypot(last.x-first.x,last.y-first.y)*scale<12)return;
    ends.set(copyId(copy),[first,last]);
  }
  return ends;
}

export function endpointMarks(points:[Point2D,Point2D]|undefined,scale:number){
  if(!points)return '';
  const [first,last]=points,r=3.2/scale;
  return '<g stroke="#fff" stroke-width="'+.95/scale+'" fill="#352338">'+
    '<circle cx="'+first.x+'" cy="'+first.y+'" r="'+r+'"/>'+
    '<rect x="'+(last.x-r)+'" y="'+(last.y-r)+'" width="'+2*r+'" height="'+2*r+'"/></g>';
}
