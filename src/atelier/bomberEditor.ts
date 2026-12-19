import type {GarmentPlan} from '../ai/garmentPlan';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import {bomberIds as ids} from '../local/developable/bomber';
import {edgeLength} from '../local/developable/setInBlock';

const dimensions=['sleeveLengthMm','sleevePitchMm','frontCapEaseMm','backCapEaseMm',
  'collarSetbackMm','waistTabWidthMm','ribStretchPercent'] as const;
export const bandMethods={
  auto:'Fit to waist',bandLengthMm:'Rib length',bandReductionPercent:'Reduction',bandWorkingPercent:'Working stretch',
} as const;
export type BandMethod=keyof typeof bandMethods;
export type TabFabric=NonNullable<GarmentPlan['waistTabFabric']>;
export type BomberEdit=Pick<GarmentPlan,typeof dimensions[number] | 'waistTabFabric'> & {
  band?:{method:BandMethod;value:number};
};

// Older saved projects have geometry but no declared pitch, cap ease or
// waistband measurements. Read the cuts without writing defaults to them.
export function bomberControls(p:Pattern){
  const b=p.draftSpec?.componentDesign?.bomber,shape=p.draftSpec?.cloudDesign?.proposal.shape;
  if(!b||shape?.kind!=='garment'||shape.style!=='bomber')return;
  const panel=(key:string)=>p.pieces.find(pc=>pc.pieceKey===key);
  const f=panel(ids.front)?.geometry,r=panel(ids.back)?.geometry,s=panel(ids.sleeve)?.geometry;
  const band=panel(ids.band);
  if(!f||!r||!s||!band)return;
  const front=edgeLength(f,'armhole'),back=edgeLength(r,'armholeRight');
  const span=b.bandSpanMm??shape.hemSweepMm,rib=b.bandLengthMm??band.widthMm;
  const method:BandMethod=shape.bandLengthMm!==undefined?'bandLengthMm':
    shape.bandWorkingPercent!==undefined?'bandWorkingPercent':shape.bandReductionPercent!==undefined?'bandReductionPercent':'auto';
  return {
    method,
    sleeveLengthMm:b.sleeveLengthMm??s.edges.find(e=>e.id==='wrist')!.to.y+(shape.cuffDepthMm??58),
    sleevePitchMm:b.sleevePitchMm??Math.round(Math.min(front,back)*.43),
    frontCapEaseMm:b.frontCapEaseMm??Math.max(0,edgeLength(s,'capFront')-front),
    backCapEaseMm:b.backCapEaseMm??Math.max(0,edgeLength(s,'capBack')-back),
    collarSetbackMm:b.collarSetbackMm??0,
    waistTabWidthMm:b.waistTabWidthMm??0,waistTabFabric:b.waistTabFabric??'shell',
    ribStretchPercent:b.ribStretchPercent,
    bandLengthMm:rib,bandReductionPercent:100*(1-rib/span),bandWorkingPercent:100*(span/rib-1),
  };
}
type Controls=NonNullable<ReturnType<typeof bomberControls>>;

export function bomberEdit(initial:Controls,fields:Record<string,number>,method:BandMethod,cloth:TabFabric){
  const result:BomberEdit={};
  for(const key of dimensions){
    if(fields[key]!==undefined)result[key]=Math.round(fields[key]*1000)/1000;
  }
  if((result.waistTabWidthMm??initial.waistTabWidthMm)>0&&cloth!==initial.waistTabFabric)result.waistTabFabric=cloth;
  if(method!==initial.method||fields[method]!==undefined)
    result.band={method,value:method==='auto'?0:fields[method]??initial[method]};
  if(Object.keys(result).length)return result;
}

export function applyBomberEdit(shape:GarmentPlan,edit:BomberEdit){
  const {band,...measurements}=edit;
  Object.assign(shape,measurements);
  if(!shape.waistTabWidthMm)delete shape.waistTabFabric;
  if(!band)return;
  delete shape.bandWorkingPercent;
  delete shape.bandLengthMm;
  delete shape.bandReductionPercent;
  if(band.method==='auto')return;
  const value=band.value;
  if(band.method==='bandLengthMm')shape.bandLengthMm=Math.round(value*1000)/1000;
  else {
    if(value<0||value>(band.method==='bandWorkingPercent'?100:50))
      throw Error('Use a reduction from 0 to 50% or a working stretch from 0 to 100%.');
    shape[band.method]=value;
  }
}
