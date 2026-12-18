import {lengthMm,lengthQuantity,normalizeFractions,namedLength} from '../local/intakeDimensions';
import type {UnitSystem} from '../types/pattern';
import type {TrouserPlan} from './plan';

// Relative edits must name the property in the same clause. A change in one
// measured object is never a change to its container or a neighbouring piece.
const number=String.raw`(${lengthQuantity})\s*[- ]?(mm\b|cm\b|inches|inch|in\b|["″])`;
const plus='(?:add|increase|lengthen|extend|raise|expand|widen|larger|wider|higher|longer|thicker|more|extra|deeper)';
const minus='(?:subtract|reduce|shorten|lower|decrease|less|narrow|narrower|smaller|shorter|thinner)';
const signs='('+plus+'|'+minus+')';
const mm=(n:number)=>Math.round(n*1000)/1000;
export function cleanLength(input:string){
 return normalizeFractions(input.replace(/\b(?:one[- ]?)?half[- ](?:an? )?inch/gi,'0.5 inch').replace(/\b(?:an?|one) inch/gi,'1 inch'));
}
export function editAmount(text:string,units:UnitSystem){
 const s=cleanLength(text);
 const a=new RegExp(String.raw`(?:by\s+)?(${lengthQuantity})\s*(mm|cm|inches|inch|in\b|["″])`,'i').exec(s);
 return a?lengthMm(a[1],a[2],units):undefined;
}
export function change(text:string, names:string, previous:number, units:UnitSystem){
 const k='(?:'+names+')';
 const source=cleanLength(text);
 for(const clause of source.split(/[,;!?]|\b(?:and|but|while|keep(?:ing)?|without)\b/i)){
  if(!new RegExp('\\b'+k+'\\b','i').test(clause))continue;
  for(const [pattern,s,n] of [
    [signs+'\\s+(?:(?:the|my|both|each|one|a|an) )?'+k+'\\s+(?:by )?'+number,1,2],
    [signs+'\\s+'+number+'\\s+(?:(?:of|to|on|from|for|at|in|around) )?(?:(?:the|my|each|both) )?'+k,1,2],
    [k+'\\s+(?:by )?'+number+'\\s+'+signs,3,1],
    [number+'\\s+'+signs+'\\s+'+k,3,1],
    [k+'\\s+'+signs+'\\s+(?:by )?'+number,1,2]
  ] as const){
    const match=new RegExp('\\b'+pattern,'i').exec(clause);
    if(!match)continue;
    const sign=new RegExp('^'+minus+'$','i').test(match[s])?-1:1;
    return mm(previous+sign*lengthMm(match[n],match[n+1],units));
  }
 }
}
export function measurement(text:string,names:string,previous:number,units:UnitSystem){
 return change(text,names,previous,units)??namedLength(cleanLength(text),names,units);
}

// At a new band height we only move estimated landmarks. Keep any supplied
// values intact, and explicitly flag that they need a new measurement.
export function positionAt(t:TrouserPlan,position:TrouserPlan['position']){
 if(t.position===position)return t;
 const rises={under:[0,0],natural:[32,20],over:[80,50]};
 const next={...t,position};
 for(const [i,key] of (['frontRise','backRise'] as const).entries()){
  if(!t.confirmed.includes(key))next[key]+=rises[position][i]-rises[t.position][i];
 }
 const check=['frontRise','backRise','band'].filter(k=>t.confirmed.includes(k));
 if(check.length)next.recheck=check;
 return next;
}

export function checkPosition(t:TrouserPlan){
 return ['band','frontRise','backRise'].some(k=>t.recheck?.includes(k));
}
