import type {Design} from '../local/developable/design';
import type {GarmentPlan} from '../ai/garmentPlan';
import {lengthQuantity,lengthNumber,namedLength,normalizeFractions} from '../local/intakeDimensions';
import {change} from '../stitch/changes';
import type {UnitSystem} from '../types/pattern';

const tab='(?:(?:waistband|band|canvas|shell|woven|fabric) )*(?:end )?tabs?(?: width| length)?';
const collar='collar(?: ends?)? (?:set ?back|inset|offset)|inset (?:the )?collar(?: by)?|set (?:the )?collar back(?: by)?';
const capNames={
  frontCapEaseMm:'front (?:sleeve )?cap ease|(?:sleeve )?cap ease (?:at |in )?(?:the )?front',
  backCapEaseMm:'back (?:sleeve )?cap ease|(?:sleeve )?cap ease (?:at |in )?(?:the )?back',
  sleevePitchMm:'(?:sleeve |cap )?(?:pitch|balance) (?:notches?|marks?)(?: from (?:the )?underarm)?|(?:sleeve |cap )?notch distance',
};

// Preserve fractional-inch offsets to a micron. A pair of independent
// rounded ends otherwise changes a precisely specified neck allowance.
export function exact(text:string,names:string,units:UnitSystem){
  text=normalizeFractions(text);
  const label='(?:'+names+')';
  const amount='('+lengthQuantity+')[ -]*(mm\\b|cm\\b|inches|inch|in\\b|["″])';
  const match=new RegExp('\\b'+label+'\\b(?: of| at| to| is| by|:)?\\s*'+amount,'i').exec(text)??
    new RegExp('\\b'+amount+'\\s*(?:inset |wide )?'+label+'\\b','i').exec(text);
  if(!match)return namedLength(text,names,units);
  const unit=match[2].toLowerCase();
  return Math.round(lengthNumber(match[1])*(unit==='mm'?1:unit==='cm'?10:25.4)*1000)/1000;
}

function percent(text:string,property:string) {
  const prop='(?:waist ?band|waist rib(?:bing)?|rib band) (?:working )?'+property;
  const value='(\\d+(?:\\.\\d+)?)\\s*(?:%|percent\\b)';
  const n=new RegExp('\\b'+prop+'(?: of| to| at| is|:)?\\s*'+value,'i').exec(text)?.[1]??
    new RegExp(value+'\\s*'+prop+'\\b','i').exec(text)?.[1];
  return n===undefined?undefined:Number(n);
}

export function sizeBomberTrim(plan:GarmentPlan,old:GarmentPlan|undefined,source:string,units:UnitSystem,prior?:Design['bomber']){
  const text=normalizeFractions(source).replace(/([a-z])-(?=[a-z])/gi,'$1 ')
    .replace(/\s+/g,' ')
    .replace(/\b(?:waist|waistband) tab/gi,'waistband tab')
    .replace(/\b(?:set )?(?:the )?collar (?:starts?|ends?|endpoints?|set back|inset)(?: by| at)? (?=\d)/gi,'collar setback ')
    .replace(/\b(?:setback|inset) (?:at |on |for )?(?:both )?(?:ends of )?(?:the )?collar\b/gi,'collar setback')
    .replace(/\b(?:setback|inset) (?:of )?(\d+(?:[ ./]\d+)*[ -]*(?:mm|cm|inch(?:es)?|in|["″])) (?:at |on |for )?(?:both )?(?:ends of )?(?:the )?collar\b/gi,'collar setback $1')
    .replace(/\b(?:front )?collar(?: ends?)? (?:set back |inset )?(\d+(?:[ ./]\d+)*[ -]*(?:mm|cm|inch(?:es)?|in|["″])) (?:inset|setback|short|back|from)/gi,'collar setback $1 ')
    .replace(/\b(\d+(?:[ ./]\d+)*[ -]*(?:mm|cm|inch(?:es)?|in|["″])) (?:collar inset|inset collar|collar setback)/gi,'collar setback $1')
    .replace(/\b(?:asymmetric(?:al)? )?sleeve cap ease (?:of )?(\d+(?:\.\d+)?\s*(?:mm|cm|in)) (?:in )?front/gi,'front cap ease $1')
    .replace(/\b(pitch|balance) marks?(?: placed)? (\d+(?:\.\d+)?\s*(?:mm|cm|in)) from (?:the )?underarm/gi,'$1 marks $2')
    .replace(/\b(?:back|rear) of (?:the )?sleeve cap/gi,'back sleeve cap')
    .replace(/\bfront of (?:the )?sleeve cap/gi,'front sleeve cap');
  const setback=change(text,collar,old?.collarSetbackMm??0,units)??exact(text,collar,units);
  const remove=/\b(?:remove|no|without|omit) (?:the )?collar (?:inset|setback)|\bflush (?:collar|with the zipper)\b/i.test(text);
  const requested=/\b(?:collar (?:set ?back|inset|offset)|inset (?:the )?collar)\b/i.test(text);
  if(remove)plan.collarSetbackMm=0;
  else if(setback!==undefined||requested||old?.collarSetbackMm!==undefined)
    plan.collarSetbackMm=setback??old?.collarSetbackMm??10;
  const capEdit=/\b(?:asymmetric(?:al)?|uneven) (?:sleeve(?:s| cap)?|cap)|\b(?:sleeves?|cap) asymmetric(?:al)?\b/i.test(text);
  for(const [key,names] of Object.entries(capNames) as [keyof typeof capNames,string][]){
    const previous=old?.[key]??prior?.[key];
    const value=(previous!==undefined?change(text,names,previous,units):undefined)??exact(text,names,units)??
      (capEdit&&key!=='sleevePitchMm'?(key==='frontCapEaseMm'?2:7):old?.[key]);
    if(value!==undefined)plan[key]=value;
  }
  const mentioned=/\b(?:(?:waistband|band|canvas|shell|woven|fabric) (?:end )?tabs?|end tabs?|tab width)\b/i.test(text);
  const removeTabs=/\b(?:no|without|omit|remove|drop) (?:the |both )?(?:waistband |canvas |woven )*(?:end )?tabs?\b/i.test(text);
  if(removeTabs||old?.waistTabWidthMm===0&&!mentioned)plan.waistTabWidthMm=0;
  else if(mentioned||old?.waistTabWidthMm){
    // "Add 2 inch end tabs" installs a new pair. A change in width
    // relative to an installed tab is meaningful only once tabs exist.
    const named=text.replace(/\b[12] (?=(?:(?:waistband|band|canvas|woven|fabric) )*(?:end )?tabs?\b)/gi,'');
    const previous=old?.waistTabWidthMm||undefined;
    const relative=previous?change(named,tab,previous,units):undefined;
    plan.waistTabWidthMm=relative??exact(named,tab,units)??previous??32;
    plan.waistTabFabric=/\b(?:canvas (?:for (?:the )?)?(?:waistband )?(?:end )?tabs?|tabs? (?:in |of |from )canvas)\b/i.test(text)?'canvas':
      /\b(?:shell (?:fabric )?(?:for (?:the )?)?(?:waistband )?(?:end )?tabs?|tabs? (?:in |of |from )(?:the )?shell)\b/i.test(text)?'shell':old?.waistTabFabric??'shell';
  }
  const operating=percent(text,'stretch');
  const reduce=percent(text,'reduction')??text.match(/\brib(?:bing)? reduction(?: of| to|:)? (\d+(?:\.\d+)?)\s*%/i)?.[1]??text.match(/\breduce (?:the )?(?:waist ?band|waist ribbing) by (\d+(?:\.\d+)?)\s*%/i)?.[1];
  const lengthNames='(?:waist ?band rib(?:bing)?|waist rib(?:bing)?|rib band)(?: length)?|(?:relaxed )?waistband length';
  const knit=(prior?.bandLengthMm!==undefined?change(text,lengthNames,prior.bandLengthMm,units):undefined)??exact(text,lengthNames,units);
  if([operating,reduce,knit].filter(v=>v!==undefined).length>1)
    throw Error('Choose one way to size the rib waistband. Enter its relaxed length, reduction or working stretch.');
  if(operating!==undefined&&operating>100||reduce!==undefined&&Number(reduce)>50)
    throw Error('Specify a rib reduction up to 50% or a working stretch up to 100%. Check the actual knit before cutting.');
  if(operating!==undefined)plan.bandWorkingPercent=operating;
  else if(reduce!==undefined)plan.bandReductionPercent=Number(reduce);
  else if(knit!==undefined)plan.bandLengthMm=knit;
  else if(!/\breset (?:the )?(?:waist ?band|rib length|band reduction)\b/i.test(text)){
    if(old?.bandLengthMm!==undefined)plan.bandLengthMm=old.bandLengthMm;
    if(old?.bandWorkingPercent!==undefined)plan.bandWorkingPercent=old.bandWorkingPercent;
    if(old?.bandReductionPercent!==undefined)plan.bandReductionPercent=old.bandReductionPercent;
  }
}

// Keep the existing fitted block when a planner guesses new body fields
// during a narrow revision to the collar, sleeve registration or waistband.
export function trimOnly(request:string){
  const text=normalizeFractions(request).replace(/([a-z])-(?=[a-z])/gi,'$1 ');
  return /\b(?:tabs?|collar (?:set ?back|inset|offset)|inset (?:the )?collar|set (?:the )?collar back|cap ease|(?:asymmetric(?:al)?|uneven) (?:sleeve|cap)|(?:pitch|balance) (?:marks?|notches?)|waist ?band (?:reduction|stretch|length|rib(?:bing)?)|reduce (?:the )?waistband|rib band)\b/i.test(text)
    &&!/\b(?:chest|bust|waist|hips?|hem sweep|hem circumference|body length|jacket length|roomier|larger|longer|shorter|cuff depth|collar height|pockets?|lining|lengthen|shorten|unlined|change (?:the )?(?:colour|color|fabric)|(?:shell|body) fabric|corduroy collar)\b/i.test(text);
}
