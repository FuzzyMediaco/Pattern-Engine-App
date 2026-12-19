import {sizeBomberAccess,turnClause} from './bomberAccess';
import type {Design} from '../local/developable/design';
import {sizeBomberTrim} from './bomberTrim';
import type {GarmentMeasurements,GarmentPlan} from '../ai/garmentPlan';
import {blocks} from '../ai/garmentPlan';
import {bomberIds,bomberNeckDrop} from '../local/developable/bomber';
import {namedLength} from '../local/intakeDimensions';
import {change,cleanLength} from '../stitch/changes';
import type {UnitSystem,UniversalPatternBundle as Pattern} from '../types/pattern';

const sleeveNames='(?:finished )?(?:sleeves?(?: length)?|length of (?:the )?sleeves?|shoulder to (?:finished )?cuff)';
const sleeveWord=/\b(?:sleeves?|shoulder to (?:finished )?cuff)\b/i;
const bodyLength='shoulder to hem|(?:jacket|garment|body) length';
const bodyClause=new RegExp('\\b(?:'+bodyLength+'|(?:shorten|lengthen|extend) (?:the )?(?:body|jacket)|(?:body|jacket) (?:longer|shorter))\\b','i');
const clauses=(text:string)=>text.split(/[,;!?]|\b(?:and|but|while|without|keeping)\b/i);
const normal=(text:string)=>cleanLength(text).replace(/([a-z])-(?=[a-z])/gi,'$1 ').replace(/\b(?:just|only)\s+/gi,'');

// A sleeve, pocket or zipper measurement never doubles as shoulder to hem.
export function bomberBodyText(text:string){
  return clauses(text).filter((part,i,all)=>!(turnClause(part,all[i-1])||/\b(?:pockets?|window|opening|turning|gap|facings?|zip(?:per)?|cuffs?|sleeves?|arm length|ribbing|collar|tabs?|waistband)\b/i.test(part)||
    /\bshoulder to wrist\b/i.test(part))||bodyClause.test(part)).join(', ');
}

function sleeveTarget(request:string,units:UnitSystem,current:number){
  const text=clauses(normal(request)).filter(part=>sleeveWord.test(part)&&!/\b(?:cap|pitch|notch|balance|gap|opening|turning|lining seam)\b/i.test(part)).join(', ');
  if(!text)return;
  const amount=change(text,sleeveNames,current,units)??namedLength(text,sleeveNames,units);
  if(amount!==undefined)return amount;
  if(/\b(?:lengthen|longer|extend|shorten|shorter)\b/i.test(text)){
    if(/\d/.test(text))throw Error('Specify sleeve length from shoulder to cuff, or give the change in mm, cm or inches.');
    return current+(/\b(?:shorten|shorter)\b/i.test(text)?-25:25);
  }
}

export function sleeveOnly(request:string){
  const text=normal(request);
  return sleeveWord.test(text)&&/\b(?:length|lengthen|longer|extend|shorten|shorter|mm|cm|inches|inch|in)\b/i.test(text)&&
    !clauses(text).some(part=>!/\b(?:keep|unchanged|same|preserve|fixed|leave)\b/i.test(part)&&
      (bodyClause.test(part)||/\b(?:chest|bust|waist|hem sweep|pockets?|cuff depth|collar height|zipper|ribbing|ease)\b/i.test(part)));
}

const zipNames='(?:(?:separating |open ended |open end |cent(?:er|re) |front |jacket |main ){1,4}zip(?:per)?(?: length)?|zip(?:per)?(?: length)?)';
export function separatingZip(request:string,units:UnitSystem){
  const parts=clauses(normal(request)).map(part=>part
    .replace(/\bzip(?:per)? (?=top ?stitch|edge ?stitch)/gi,'')
    .replace(/\b(?:pocket|inside|interior|inner) (?:pocket )?zip(?:per)?(?: length)?/gi,'')
    .replace(/\bzip(?:per)?(?:ed)? (?:inside |inner )?pocket\b/gi,''));
  return namedLength(parts.join(', '),zipNames,units);
}

function ribPercent(text:string,category:'stretch'|'recovery'){
  text=text.replace(/\b(tested|working|crosswise|reliable|recoverable) (rib(?:bing|bed)?) (stretch(?:ed)?)\b/gi,'$2 $1 $3');
  const amount='(\\d+(?:\\.\\d+)?)\\s*(?:%|percent\\b)';
  const feature=category==='recovery'?'(?:recovery|recovered|recovers)':'(?:(?:crosswise|tested|reliable|recoverable|working) )*stretch(?:ed)?';
  const number=text.match(new RegExp(amount+'\\s*(?:rib(?:bed|bing)? )?'+feature+'\\b','i'))?.[1]??
    text.match(new RegExp('\\b'+feature+'(?: of| at| to| is)?\\s*[:=]?\\s*'+amount,'i'))?.[1]??
    (category==='stretch'?text.match(new RegExp(amount+'\\s*rib(?:bing|bed)?\\b(?! recovery)','i'))?.[1]:undefined);
  if(number===undefined)return;
  const value=Number(number);
  if(category==='stretch'&&(value<15||value>100))throw Error('Use 15–100% recoverable stretch for this rib knit. Verify it on a swatch.');
  return value;
}

/** Apply the maker's part measurements once, after the planner has proposed
 * a block and before drafting either the shell or the inside layer. */
export function sizeBomber(shape:GarmentPlan,body:GarmentMeasurements,old:GarmentPlan|undefined,
  request:string,units:UnitSystem,lockedLength?:number,measuredArm?:number,prior?:Design['bomber']){
  const text=normal(request);
  for(const [key,label] of [['cuffDepthMm','cuff depth'],['waistbandDepthMm','waistband depth'],['collarHeightMm','collar height']] as const){
    const supplied=namedLength(text,label,units);
    if(supplied!==undefined)shape[key]=supplied;
  }
  sizeBomberTrim(shape,old,text,units,prior);
  sizeBomberAccess(shape,old,text,units,prior);
  const target=sleeveTarget(text,units,old?.sleeveLengthMm??body.arm);
  const sleeve=target??(measuredArm!==undefined||/\b(?:arm length|shoulder to wrist)\b/i.test(text)?undefined:old?.sleeveLengthMm);
  if(sleeve!==undefined)shape.sleeveLengthMm=sleeve;
  const rib=/\b(?:rib|ribbing|ribbed|stretch(?:ed)?|recover(?:y|ed|s)|cuffs?)\b/i.test(text);
  // A named recovery-rib stock with a single stretch rating is different
  // from a measured percentage of extension recovered in a swatch test.
  const stock=clauses(text).filter(c=>!/\b(?:waist ?band|waist rib(?:bing)?|rib band) (?:working )?stretch\b/i.test(c)).join(', ');
  const fabricStock=!/\b(?:swatch|test(?:ed)?|measured|stretch(?:ed)?)\b/i.test(stock)
    ?stock.replace(/(\d+(?:\.\d+)?\s*(?:%|percent))\s+recovery rib\b/gi,'$1 recoverable stretch rib'):stock;
  const recovery=(rib?ribPercent(fabricStock,'recovery'):undefined)??old?.ribRecoveryPercent;
  const stretch=(rib?ribPercent(fabricStock,'stretch'):undefined)??old?.ribStretchPercent;
  const thickness=(rib?namedLength(text,'(?:cuff |rib |ribbing )?thickness|thick',units):undefined)??old?.cuffThicknessMm;
  if(recovery!==undefined)shape.ribRecoveryPercent=recovery;
  if(stretch!==undefined)shape.ribStretchPercent=stretch;
  if(thickness!==undefined)shape.cuffThicknessMm=thickness;
  const zipper=separatingZip(text,units)??old?.zipperMm;
  if(zipper===undefined)return;
  shape.zipperMm=zipper;
  const neck=bomberNeckDrop(body.shoulder);
  const stop=shape.lengthMm-neck-zipper;
  if(stop>=5-1e-6&&stop<=30+1e-6)return;
  if(lockedLength!==undefined||namedLength(text,bodyLength,units)!==undefined||
      /\b(?:preserve|keep|fixed|unchanged)\b.{0,30}\b(?:body|jacket|length)\b/i.test(text))
    throw Error('A '+zipper+' mm separating zipper needs a shoulder-to-hem length of '+(zipper+neck+5).toFixed(1)+'–'+
      (zipper+neck+30).toFixed(1)+' mm. Revise the locked length or choose a different zipper.');
  shape.lengthMm=Number((zipper+neck+5).toFixed(6));
}

export function assertBomberRevision(before:Pattern,after:Pattern,request:string){
  const previous=before.draftSpec?.cloudDesign;
  const old=previous?.proposal.shape;
  if(old?.kind!=='garment'||old.style!=='bomber')return;
  const desired=sleeveTarget(request,after.unitSystem,old.sleeveLengthMm??previous?.garmentMeasurements?.arm??blocks[old.block].arm);
  if(desired===undefined)return;
  const height=(key:string)=>{
    const points=after.pieces.find(piece=>piece.pieceKey===key)?.verticesMm.map(p=>p.y);
    if(!points?.length)throw Error('The revised jacket is missing its sleeve or cuff.');
    return Math.max(...points)-Math.min(...points);
  };
  const sleeveKeys=[bomberIds.sleeve,...(after.pieces.some(p=>p.pieceKey===bomberIds.liningSleeve)?[bomberIds.liningSleeve]:[])];
  for(const key of sleeveKeys){
    const measured=height(key)+height(bomberIds.cuff)/2;
    if(Math.abs(measured-desired)>.1)
      throw Error('The finished sleeve measures '+measured.toFixed(1)+' mm. Change both sleeve layers to reach '+desired+' mm at the folded cuff.');
  }
  if(sleeveOnly(request)&&before.pieces.some(old=>{
    if(sleeveKeys.some(key=>old.pieceKey===key))return false;
    const p=after.pieces.find(piece=>piece.pieceKey===old.pieceKey);
    return p?.pathD!==old.pathD||p.seamAllowancePathD!==old.seamAllowancePathD;
  }))throw Error('A sleeve-only revision must preserve the body, cuff and all other jacket pieces.');
}
