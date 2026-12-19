import type {GarmentPlan} from '../../ai/garmentPlan';
import type {GraphBuilder} from '../graphBuilder';
import type {ConstructionRef} from '../../types/pattern';
import type {Design} from './design';
import type {Geometry} from './geometry';
import {edgeLength} from './setInBlock';

type Bomber=NonNullable<Design['bomber']>;
export const standardGap=155;

export function turningAccess(plan:GarmentPlan,lining:Geometry,sleeve:Geometry){
  if(plan.lining==='unlined'){
    if(plan.turningGapMm!==undefined||plan.turningSeam||plan.turningSide)
      throw Error('Choose a lining to leave a turning opening in a side or sleeve seam.');
    return;
  }
  const turningSeam=plan.turningSeam??'sleeve',turningSide=plan.turningSide??'left';
  const run=turningSeam==='sleeve'?edgeLength(sleeve,'underarmFront'):edgeLength(lining,'side');
  // Leave an anchor for backstitching on each side of the opening. A
  // curved side seam is walked along its stitching, not between endpoints.
  const max=Math.min(500,Math.floor((run-20)*100)/100);
  const turningGapMm=plan.turningGapMm??Math.min(standardGap,Math.floor(max));
  if(!Number.isFinite(turningGapMm)||turningGapMm<50||turningGapMm>max)
    throw Error('The '+turningSeam+' lining seam measures '+run.toFixed(1)+' mm. Use a turning opening of 50–'+max+' mm to leave 10 mm of stitching at each end, or change the seam.');
  return {turningGapMm,turningSeam,turningSide};
}

export function gapLocation(b:Bomber){
  const seam=b.turningSeam==='side'?'lining side seam':'sleeve lining underarm seam';
  return (b.turningSide??'left')+' '+seam;
}

export function measureAccess(g:GraphBuilder,b:Bomber,a:ConstructionRef,mate:ConstructionRef,gap:number){
  const location=gapLocation(b);
  g.dimension('Turning opening on '+location,gap,[{ref:a}]);
  g.dimension('Paired edge of '+location+' opening',gap,[{ref:mate}]);
  g.dimension('Free perimeter before closing '+location,2*gap,[{ref:a},{ref:mate}]);
  if(b.turningGapMm!==undefined&&Math.abs(b.turningGapMm-gap)>.001)
    g.block('Rebuild the turning marks for the selected lining opening.');
}

export function facingPreparation(mode:NonNullable<Bomber['facingInterfacing']>){
  const cloth=mode.startsWith('nonwoven-')?'nonwoven':'woven';
  if(mode.endsWith('fusible'))return {
    operation:'Fuse the front facing supports',
    instruction:'Fuse one matching support to the wrong side of each facing. Test a scrap first. Align the neckline, hem and zipper marks. Use a press cloth and the maker’s heat and time settings. Lift between presses and let both facings cool flat.',
    material:'Lightweight '+cloth+' fusible interfacing',
    note:'Cut a mirrored pair. Keep the adhesive face against the wrong side of each facing.',
  };
  if(mode.endsWith('sew-in'))return {
    operation:'Baste the front facing supports',
    instruction:'Baste one matching support to the wrong side of each facing. Align the neckline, hem and zipper marks, then hand baste inside the allowances. Treat each pair as one layer. Grade the support after sewing to reduce bulk.',
    material:'Lightweight '+cloth+' sew-in interfacing',
    note:'Cut a mirrored pair in the marked direction. Baste inside the seam allowances.',
  };
}
