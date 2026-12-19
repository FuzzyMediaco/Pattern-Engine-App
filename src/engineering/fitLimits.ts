import {lapDimensions} from './wrapClosure';
import type {Design} from '../local/developable/design';
import type {UnitSystem} from '../types/pattern';
import {namedLength} from '../local/intakeDimensions';

// Preserve the unit of a measurement group. If units switch, require the
// number itself to carry a unit. Body girths are lower bounds, not negative
// ease authorizations. Never infer them from stature or body weight.
export function fitLimits(request:string,units:UnitSystem){
  const measurements:{label:string;mm:number}[]=[];
  if(/\b(?:negative ease|compression fit|stretch to fit|reduce by|shorten by)\b/i.test(request))return measurements;
  for(const clause of request.split(/[;!?\n]|\.(?!\d)/)){
    const used=new Set<UnitSystem>();
    for(const unit of clause.matchAll(/\d\s*(cm|mm|inches|inch|in|["″])(?=\s|[,.)]|$)/gi))
      used.add(/^(cm|mm)$/i.test(unit[1])?unit[1].toLowerCase() as UnitSystem:'in');
    for(const m of clause.matchAll(/\b(wrist|bicep[s]?|forearm|thigh|ankle|calf|hip[s]?|waist|bust|chest|upper arm|widest (?:part|point)|narrowest (?:part|point)|small(?:er)? end|large(?:r)? end|(?:top|bottom|base|maximum|minimum) (?:rim|circumference|girth))(?: circumference| measures?| is| of| at)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(cm|mm|inches|inch|in|["″])?(?![\dA-Za-z])/gi)){
      if((used.size>1&&!m[3])||!used.size&&!m[3]&&+m[2]<1)continue;
      const value=namedLength('girth '+m[2]+' '+(m[3]??''),'girth',[...used][0]??units);
      if(value!==undefined&&value>=40&&value<=3200)measurements.push({label:m[1],mm:value});
    }
  }
  return measurements;
}

export function checkLapFit(design:Design,request:string,units:UnitSystem) {
  const wraps=lapDimensions(design);
  if(wraps.length!==1)return;
  const {panel,closedTopMm,closedBottomMm}=wraps[0];
  const limits=fitLimits(request,units).sort((a,b)=>a.mm-b.mm);
  if(!limits.length)return;
  const max=limits.at(-1)!;
  const min=limits[0];
  const problem=max.mm>Math.max(closedTopMm,closedBottomMm)+.5?max:
    limits.length>=2&&min.mm>Math.min(closedTopMm,closedBottomMm)+.5?min:null;
  if(problem)throw Error('After fastening '+panel+' measures '+closedTopMm+' and '+closedBottomMm+
    ' mm around. The '+problem.label+' requires at least '+problem.mm+' mm. Use form lap with finished [top girth,bottom girth,axial height] including ease. Do not add the overlap yourself.');
}
