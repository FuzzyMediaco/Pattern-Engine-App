import {planCuttingLayout,materialGroup} from '../local/materialLayout';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

export function purchaseCheck(p:Pattern,rolls:Record<string,number>,shrink:number){
 return [...new Set(p.pieces.map(materialGroup))].map(zone=>{
  const width=rolls[zone]??Number(p.draftSpec?.options?.fabricWidthMm??1400);
  const pieces=p.pieces.filter(x=>materialGroup(x)===zone);
  const error=(problem:string)=>({zone,width,problem,length:0,ok:false});
  if(!(width>0&&width<=6000&&shrink>=0&&shrink<=40))return error('Check width and shrinkage.');
  const bad=pieces.find(x=>x.cutOnFold&&(!x.foldEdgeEnd||!x.foldEdgeStart)||
    Math.hypot(x.grainlineEnd.x-x.grainlineStart.x,x.grainlineEnd.y-x.grainlineStart.y)<.01);
  if(bad)return error('Check fold and grain on '+bad.name+'.');
  const result=planCuttingLayout(pieces,width)[0];
  for(const a of result.placements){
   const span=a.bounds.right-a.bounds.left;
   if(span>width+.001)return error(a.piece.name+' needs '+Math.ceil(span)+' mm usable width on grain. Choose a wider roll.');
  }
  return {zone,width,length:Math.ceil(result.lengthMm/(1-shrink/100)),ok:true,problem:''};
 });
}
