import type { ComponentForm, Design, Endpoint } from './design';
import type { DartDef } from '../../types/pattern';
import { type Edge, type Geometry, pt } from './geometry';

type Fitted = Extract<ComponentForm, { kind: 'fitted-panel' }>;
const line = (id: string,x:number,y:number): Edge => ({ id, kind:'line', to:pt(x,y) });

export function fittedPanel(f: Fitted): { geometry: Geometry; dart: DartDef } {
  const waist = f.finishedWaist + f.dartIntake;
  if (waist + 4 >= f.finishedHip || f.hem > f.finishedHip + 120)
    throw Error('Waist plus dart intake must be narrower than the hip. Check the finished widths and wearing ease.');
  if (f.dartDepth >= f.hipDrop-8 || f.opening >= f.length-30 || f.length < f.hipDrop+40)
    throw Error('Give the dart, closure and hip line separate space above the hem.');
  const dartCenter = waist * 0.43;
  const left = dartCenter-f.dartIntake/2, right = dartCenter+f.dartIntake/2;
  if (left < 24 || waist-right < 24) throw Error('The dart needs at least 24 mm of waist on each side.');
  const dart = { leg1:pt(left,0), leg2:pt(right,0), tip:pt(dartCenter,f.dartDepth) };
  return {
    geometry: {version:1,start:pt(0,0),edges:[
      line('waistStart',left,0),line('dartIntake',right,0),line('waistEnd',waist,0),
      {id:'upperSide',kind:'cubic',control1:pt(waist,f.hipDrop*0.3),
        control2:pt(f.finishedHip,f.hipDrop*0.66),to:pt(f.finishedHip,f.hipDrop)},
      {id:'lowerSide',kind:'quadratic',control:pt(f.finishedHip,(f.hipDrop+f.length)/2),to:pt(f.hem,f.length)},
      line('hem',0,f.length),line('centerLower',0,f.opening),line('centerUpper',0,0),
    ]},
    dart,
  };
}

export interface FitDimensions {
  bodyWaist: number;
  bodyHip: number;
  waistEase: number;
  hipEase: number;
  length: number;
  hipDrop: number;
  zipper: number;
  confirmed: boolean;
}

export function fittedSkirt(d: FitDimensions): Design {
  if (d.bodyWaist <= 0 || d.bodyHip <= d.bodyWaist || d.waistEase < 12 || d.hipEase < 35)
    throw Error('Enter a measured waist and hip, with at least 12 mm waist ease and 35 mm hip ease for woven fabric.');
  const waist=(d.bodyWaist+d.waistEase)/4, hip=(d.bodyHip+d.hipEase)/4;
  const dartIntake=Math.min(34,(hip-waist)*0.5);
  if (dartIntake < 5) throw Error('These measurements need a narrower dart or another fit. Check the waist and hip values.');
  const form:Fitted={
    kind:'fitted-panel',finishedWaist:waist,finishedHip:hip,hem:hip,
    length:d.length,hipDrop:d.hipDrop,dartIntake,dartDepth:Math.min(110,d.hipDrop-18),opening:d.zipper,
  };
  const panels=([
    ['front','Front quarter'],['back','Back quarter'],
  ] as const).map(([id,label]) => ({ id,label,quantity:2,mirror:true,material:'Main' as const,form }));
  const pair=(panel:string,copy:number,edge:string):Endpoint=>({panel,copy,edge});
  const match=(a:Endpoint,b:Endpoint):Design['joins'][number] => ({a,b,orientation:'same',mode:'match'});
  const joins:Design['joins']=[
    {...match(pair('back',0,'centerUpper'),pair('back',1,'centerUpper')),zipperMm:d.zipper},
    match(pair('back',0,'centerLower'),pair('back',1,'centerLower')),
    ...['centerUpper','centerLower'].map(edge=>match(pair('front',0,edge),pair('front',1,edge))),
    ...[0,1].flatMap(copy=>['upperSide','lowerSide'].map(edge=>match(pair('front',copy,edge),pair('back',copy,edge)))),
  ];
  const finishes:Design['finishes']=panels.flatMap(panel=>[0,1].flatMap(copy=>[
    ...['waistStart','waistEnd'].map(edge=>({edge:pair(panel.id,copy,edge),treatment:'bind' as const,allowanceMm:0})),
    {edge:pair(panel.id,copy,'hem'),treatment:'hem' as const,allowanceMm:28},
  ]));
  return {version:1,panels,joins,finishes,fit:{kind:'woven-skirt',...d}};
}
