import type {PatternPiece} from '../../types/pattern';
import {line,measureRef,rim,traceRef,type GraphBuilder} from '../graphBuilder';
import {offsetBoundaries} from '../offsetBoundaries';
import {containsPlacement} from '../surfaceContainment';
import type {Design} from './design';
import {pt,sampleGeometry} from './geometry';

type Onlay=NonNullable<Design['cad']>['onlays'][number];

export function cadOnlayTitle(placement:Onlay) {
  return 'Topstitch '+placement.piece+' on '+placement.host;
}

export function declareCadOnlays(g:GraphBuilder,design:Design) {
  for (const placement of design.cad?.onlays??[]) {
    const part=g.p(placement.piece),host=g.p(placement.host);
    const cut=(piece:PatternPiece)=>piece.geometry&&sampleGeometry(piece.geometry).ranges;
    const ranges=cut(part);
    if(!ranges || !cut(host) || part.cutQty!==1 || host.cutQty!==1)
      throw Error('A topstitched layer needs one authored front and one authored host face.');
    const step=cadOnlayTitle(placement);
    const [dx,dy]=placement.offset;
    // Check the full translated perimeter, with real allowance clearance before
    // the closest host seam. A straight chord may bridge a concave boundary.
    const target=part.verticesMm.map(p=>pt(dx+p.x,dy+p.y));
    const required=offsetBoundaries(target,Array.from({length:target.length},()=>4),new Set());
    if(!containsPlacement(host.verticesMm,[...required,required[0]],.05))
      throw Error(part.name+' needs to fit entirely inside '+host.name+' with at least 4 mm of clearance to its stitch line.');
    if(placement.openingEdge!==undefined && !ranges.has('e'+placement.openingEdge))
      throw Error(part.name+' needs a real numbered opening edge.');
    for(const [id,{start,end}] of ranges){
      const source=rim(part.pieceKey,0,start,end);
      if(id==='e'+placement.openingEdge){
        if(measureRef(source,part)<40)throw Error(part.name+' needs an opening at least 40 mm wide.');
        g.finish(source,'hem','Fold pocket opening',step,20);
        g.opening('Access to '+part.name,[source],measureRef(source,part),step);
      } else {
        const mark=traceRef(source,part).map(p=>pt(dx+p.x,dy+p.y));
        g.join(placement.piece+'-'+id,source,line(host.pieceKey,0,mark),step,
          {orientation:'same',overlay:'b',registerEnds:true,insertion:'Topstitch the folded edge over its placement line.'});
      }
    }
  }
}
