import {pt,translateGeometry,type Geometry} from './geometry';
import {outline,straight} from './setInBlock';

// Spread the two halves without scaling either one. Retain every original
// collar, armhole and waistband rail and assign the four new edges to the tuck.
export function spreadBack(back:Geometry,intakeMm:number):Geometry{
  const after=back.edges.findIndex(e=>e.id==='hemRight')+1;
  if(!after||back.edges[after]?.id!=='hemLeft'||back.edges.at(-1)?.id!=='neckLeft')
    throw Error('The lining needs a complete back with a center neck and hem.');
  const d=intakeMm/2,hem=back.edges[after-1].to;
  if(Math.abs(hem.x-back.start.x)>.01)throw Error('Align the center back before adding a straight pleat.');
  const right=translateGeometry(back,d,0),left=translateGeometry(back,-d,0);
  return outline(right.start,[
    ...right.edges.slice(0,after),
    straight('pleatHemRight',pt(hem.x,hem.y)),straight('pleatHemLeft',left.edges[after-1].to),
    ...left.edges.slice(after),
    straight('pleatNeckLeft',pt(back.start.x,back.start.y)),straight('pleatNeckRight',right.start),
  ]);
}
