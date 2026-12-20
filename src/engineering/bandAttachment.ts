import type {Actions} from '../stitch/actions';
import {measurement} from '../stitch/changes';
import {strip,type Surface} from '../stitch/trouserBlock';
import type {ConfirmedDraftSpec} from '../types/pattern';
import {FeatureWork} from './featureWork';
import {makeTab} from './mechanisms';

type Options=NonNullable<ConfirmedDraftSpec['options']>;
type Settings={travel:number;pitch:number};
const minPitch=14;
export const adjustmentRequest=/\b(?:adjustable|expandable|adjustment|adjustability|expand(?:s|ing)? with|flex[- ]?waist|side tabs?|button tabs?|snap tabs?)\b/i;
export const removeTabs=/\b(?:without|remove|no|omit|drop|take off) (?:the |any |both )?(?:adjustment|adjustable|side|button|snap)?\s*tabs?\b|\bfixed (?:waist|band|waistband)\b/i;

export function readAdjustment(o:Options):Settings|undefined{
  if(o.bandTravelMm===undefined&&o.bandPitchMm===undefined)return;
  const travel=Number(o.bandTravelMm),pitch=Number(o.bandPitchMm);
  const count=travel/(2*pitch);
  if(!Number.isFinite(count)||!Number.isFinite(travel)||travel<2*minPitch||travel>240||
    pitch<minPitch||!Math.round(count)||Math.abs(count-Math.round(count))>1e-6)
    throw Error('The two tabs split the total adjustment equally. Use 28–240 mm total and space buttonholes at least 14 mm apart in whole intervals on each side.');
  return {travel,pitch};
}

// Both spoken and provider edits settle in the same persistent dimensions.
// The fitted circumference stays at the smallest stop. The opened strip
// and everything sewn to it need extra cloth, never negative wearer ease.
export function resolveBand(spec:ConfirmedDraftSpec,text:string,fields:Record<string,number>,ops:Actions=[]){
  const o=spec.options!, units=spec.unitSystem;
  if(ops.some(a=>!['side-tabs','pitch','travel'].includes(a.op)||((a.op==='side-tabs')!==(a.mm===null)))||
     new Set(ops.map(a=>a.op)).size!==ops.length)throw Error('A folded band takes side tabs, their total travel and a button pitch.');
  const prior=readAdjustment(o);
  if(removeTabs.test(text)||fields.bandTravelMm===0){
    delete o.bandTravelMm;delete o.bandPitchMm;delete o.bandPitchConfirmed;
    return;
  }
  if(!prior&&!adjustmentRequest.test(text)&&!ops.length&&!fields.bandTravelMm)return;
  const given=(name:string)=>ops.find(a=>a.op===name)?.mm??undefined;
  const amount=measurement(text,'(?:total |overall |waist |waistband |band )?(?:travel|adjustment(?: range| travel)?|expansion|adjustability)',prior?.travel??0,units);
  const explicit=fields.bandPitchMm??measurement(text,'(?:buttonhole |button |hole |tab )?(?:pitch|spacing)',prior?.pitch??0,units);
  const travel=fields.bandTravelMm??amount??(prior&&!/travel|adjustment|range|expand|more room/i.test(text)?prior.travel:given('travel'))??prior?.travel??80;
  const pitch=explicit??(o.bandPitchConfirmed?prior?.pitch:undefined)??given('pitch');
  const auto=travel/(2*Math.max(1,Math.round(travel/40),Math.ceil(travel/70)));
  o.bandTravelMm=travel;
  // Do not alter explicit hole spacing. Choose whole intervals if a
  // planner supplied an incompatible suggestion for an unconfirmed pitch.
  o.bandPitchMm=pitch??auto;
  o.bandPitchConfirmed=explicit!==undefined||o.bandPitchConfirmed===true;
  try{readAdjustment(o)}catch(e){
    if(o.bandPitchConfirmed)throw e;
    o.bandPitchMm=travel/(2*Math.max(1,Math.floor(travel/36)));
    readAdjustment(o);
  }
}

// Adapt an actual single folded strip to the same measured surface tools
// available on arbitrary AI-authored panels. The outer half is the whole
// placement domain, so hardware cannot silently straddle the fold.
export function pairedBand(host:Surface,size:string,allowance:number,plan:Settings){
  const {piece}=host;
  const {widthMm:width,heightMm:height,pieceKey:id}=piece;
  if(piece.cutQty!==1||piece.verticesMm.length!==4||
     piece.verticesMm.some(({x,y},i)=>x!==[0,width,width,0][i]||y!==[0,0,height,height][i]))
    throw Error('Register a straight unfolded strip with a continuous outer face before placing the tabs.');
  const depth=height/2;
  if(depth<34)throw Error('The button and anchor pads need at least 34 mm of finished band depth.');
  const work=new FeatureWork({version:1,panels:[{id,label:piece.name,quantity:1,material:'Main',
    form:{kind:'panel',width,height:depth,corner:0}}],joins:[],finishes:[]},allowance,{width,height:depth,depth:0});
  for(const [i,fraction] of [.25,.75].entries()){
    makeTab(work,{kind:'tab',panel:id,copy:1,centerMm:width*fraction,
      widthMm:18,travelMm:plan.travel/2,pitchMm:plan.pitch,fastener:'button',
      hardwareMm:10,overlapMm:32},i+1,true);
  }
  const parts=work.panels.map(p=>{
    if(p.form.kind!=='panel')throw Error('Attach the tabs using measured straight strips.');
    const support=p.material==='Interfacing';
    return strip(size,p.id,p.label,p.form.width,p.form.height,p.quantity,
      support?'Cut on the printed line with no seam allowance. Centre one pad behind each anchor.':
        'Transfer the stitching box and every buttonhole. Finish the edges, turn the allowances under and topstitch.',support);
  });
  const all=[host,...parts];
  function add(phase:'before'|'after',step:(title:string,text:string,...stock:Surface[])=>string){
    work.steps(phase,(title,text,keys)=>step(title,text,...keys.map(k=>all.find(s=>s.piece.pieceKey===k)!)));
  }
  return {work,parts,add};
}
