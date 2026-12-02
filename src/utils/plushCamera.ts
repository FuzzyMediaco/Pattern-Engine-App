import type {Design} from '../local/developable/design';
import {appendageAnchor} from '../local/developable/appendage';

/** Place the overview near the embroidered front and between the actual lower
 * attachments so that a lifted foreground limb doesn't point into the lens. */
export function plushCamera(design:Design|undefined) {
  const target=design?.lofts?.[0];
  if(design?.fill!=='loose-fiber' || !target)return {azimuth:.35,elevation:.35};
  const sides=new Map(design.panels.flatMap(p=>p.form.kind==='loft-sheet'?[[p.id,p.form.sector] as const]:[]));
  const attached=new Set(design.joins.flatMap(join=>{
    const sector=sides.get(join.a.panel);
    return sector!==undefined && sector>=0 && sector<target.sides && join.a.edge==='bottom' && join.a.window && join.b.edge==='root'?[sector]:[];
  }));
  if(attached.size<3)return {azimuth:.35,elevation:.35};
  const headings=Array.from(attached,sector=>{
    const {outward}=appendageAnchor(target,sector,.5);
    return Math.atan2(outward[0],outward[2]);
  });
  let best=-Infinity,azimuth=0;
  for(let degree=-25;degree<=25;degree++) {
    const angle=degree*Math.PI/180;
    const distances=headings.map(a=>Math.abs(Math.atan2(Math.sin(a-angle),Math.cos(a-angle))));
    const clearance=Math.min(Math.PI/4,...distances)-.12*Math.abs(angle-.14);
    if(clearance>best) {azimuth=angle;best=clearance;}
  }
  return {azimuth,elevation:.43};
}
