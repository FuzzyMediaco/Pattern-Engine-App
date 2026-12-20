import {resolveBand} from '../engineering/bandAttachment';
import {resolvePrimaryColorHex} from '../local/geometryTools';
import bodies from '../../docs/qa/campaign-bodies.json';
import type {ConfirmedDraftSpec,UnitSystem,UniversalPatternBundle} from '../types/pattern';
import {namedLength} from '../local/intakeDimensions';
import {change,cleanLength,measurement} from '../stitch/changes';
import {pants,resolvePlan,type Actions} from '../stitch/actions';
import type {StitchPlan} from '../stitch/plan';
import {skirtFit,skirtLandmarks,skirtSpans} from '../stitch/sizing';
import {styleShift} from './localVariation';

type Kind='measured-skirt'|'tailoring';
type Suggestion={operations?:Actions,height?:number,easePercent?:number,lengthBonusPercent?:number,material?:string,allowance?:number};
type Fields=Record<string,number>;
type Options=NonNullable<ConfirmedDraftSpec['options']>;

export const suitRequest=/\b(?:(?:3|three|two|2)[ -]?(?:piece|pc)\s+(?:\w+ ){0,4}suit|(?:tailored |lounge |business |formal |wedding |full |men'?s |women'?s )?suit(?!\s+(?:jacket|coat|pants|trousers|vest|bag|case|cover|carrier|fabric)))\b/i;
const vests=/\b(?:waistcoats?|(?:dress |tailored |suit )vest)\b/i;
const coats=/\b(?:(?:tailored|suit|dinner|sports?) (?:coat|jacket)|blazer|jaeger)\b/i;
const skirtWord=/\bskirt\b/i;
const unrelated=/\b(?:equipment|ottoman|faucet|awning|sidewall|drape|table|drip|draft skirt|furniture|tree skirt|bed skirt|suit bag|swim|space|wet|track|jump|ghillie|hazmat|flight|racing|ski|rain|snow|diving)\b/i;

export function wearableKind(text:string):Kind|undefined {
  if(unrelated.test(text))return;
  if(skirtWord.test(text)&&!/\bvent\b/i.test(text)&&!/\b(?:gathered|elastic|pull[ -]on|pencil|fitted (?:pencil )?skirt|sandy|pleated|wrap|tiered|mermaid|bias[ -]cut)\b/i.test(text))return 'measured-skirt';
  if(coats.test(text)||vests.test(text)||suitRequest.test(text)&&!/\b(?:to|will|would|could|does|can|should) suit\b/i.test(text))return 'tailoring';
}

const bodyNames={
  waist:'(?<!to )(?<!back )(?<!finished )waist(?! (?:to (?![0-9])|ease|height|band|adjustment|travel|length|position|seam))(?: circumference)?',
  hip:'(?<!to )(?<!full )(?<!finished )(?:full )?hips?(?! (?:drop|ease|height|to (?![0-9])))(?: circumference)?',
  waistToHip:'waist to (?:full )?hips?|hip drop',
  waistToFloor:'waist to floor',
  waistToKnee:'waist to knee',
};
const suitNames={
  waist:bodyNames.waist,hips:bodyNames.hip,waistToHips:bodyNames.waistToHip,
  chest:'(?<!to )(?:chest|bust)(?! ease)(?: circumference)?',neck:'neck(?: circumference)?',
  shoulderToShoulder:'shoulder to shoulder|shoulder width|across shoulders',
  shoulderToWrist:'shoulder to wrist|(?:arm|sleeve) length',shoulderToElbow:'shoulder to elbow',
  biceps:'biceps?|upper arm',wrist:'(?<!to )wrist(?: circumference)?',shoulderSlope:'shoulder slope',
  waistToArmpit:'waist to armpit',hpsToBust:'(?:high )?shoulder to (?:bust|chest)',hpsToWaistBack:'(?:high )?shoulder to (?:back )?waist',
  seat:'(?:full )?seat(?! ease)',thigh:'(?:upper )?thigh(?: circumference)?',inseam:'inseam|inside leg',
  frontRise:'front rise',backRise:'back rise',band:'(?:trouser |pants )?band circumference',
};

export const wearableLabel:Record<string,string>={
  bandTravelMm:'Total band adjustment',bandPitchMm:'Buttonhole spacing per tab',
  waist:'Waist',hip:'Full hip',hips:'Full hip',waistToHip:'Waist to full hip',waistToHips:'Waist to full hip',
  waistToFloor:'Waist to floor',waistToKnee:'Waist to knee',length:'Waist to hem',bandDepthMm:'Band depth',
  hipEaseMm:'Hip ease',waistEaseMm:'Waist ease',hemSweepMm:'Hem sweep',openingMm:'Zipper length',
  seamAllowanceMm:'Seam allowance',fabricWidthMm:'Usable fabric width',hpsToWaistBack:'High shoulder to back waist',
  hpsToBust:'High shoulder to bust',waistToArmpit:'Waist to armpit',shoulderToShoulder:'Shoulder width',
  shoulderSlope:'Shoulder slope (°)',shoulderToWrist:'Shoulder to wrist',shoulderToElbow:'Shoulder to elbow',
  band:'Band circumference',seat:'Full seat',thigh:'Upper thigh',inseam:'Inseam',frontRise:'Front rise',backRise:'Back rise',
  chestEase:'Jacket chest ease (%)',waistEase:'Jacket waist ease (%)',hipsEase:'Jacket hip ease (%)',lengthBonus:'Jacket length bonus (%)',
  vestEaseMm:'Waistcoat chest ease',vestWaistEaseMm:'Waistcoat waist ease',trouserEaseMm:'Seat ease',trouserHemMm:'Leg opening',
  leftLapelMm:'Left lapel extension',rightLapelMm:'Right lapel extension',buttons:'Jacket buttons',
  trouserTravelMm:'Total adjustment',trouserPitchMm:'Hole spacing per tab',
};

// A woven office trouser has release pleats and a nonelastic tab by default.
// Explicit choices and an existing pair take precedence over defaults.
export const officeTrousers=(text:string)=>pants.test(text)&&/\b(?:office|workwear|business|formal|dress|smart|tailored)\b/i.test(text);
export function resolveTrousers(request:string,units:UnitSystem,prior?:StitchPlan,operations:Actions=[],manual?:StitchPlan){
  const text=request.replace(/\b(?:adjustability|adjustable range|adjustment travel|adjustment span|range of adjustment)\b/gi,'adjustment')
    .replace(/\b(?:overall|total) (adjustment|travel) (?:by )?/gi,'$1 ')
    .replace(/\b(?:under|below)(?: the)? bump (?=\d)/gi,'under-bump circumference ');
  if(!prior?.trousers&&officeTrousers(text)&&!/\b(?:elastic|stretch band)\b/i.test(text)&&!manual){
    operations=[...operations.filter(a=>a.op!=='button-elastic'&&a.op!=='side-tabs'),{op:'side-tabs',mm:null}];
  }
  if(prior?.trousers&&!manual){
    // On a travel-only edit, the planner can echo unrelated defaults.
    // Preserve the registered fabric mechanism, leg opening and seat ease.
    const travelOnly=/\b(?:adjustment|travel)\b/i.test(text)&&
      !/\b(?:replace|switch|instead|elastic|side tabs?|over bump|under bump)\b/i.test(text);
    if(travelOnly)operations=operations.filter(a=>a.op==='travel'||a.op==='pitch'&&/pitch|spacing/i.test(text));
  }
  return resolvePlan('trouser',text,units,prior,operations,manual);
}

export const shellFabrics=['wool','linen','cotton','denim','twill','satin','taffeta'];
export const itemFabrics=[...shellFabrics,'silk'];
const woven='(?:'+shellFabrics.join('|')+')';
const shadeHex:Record<string,string>={'deep blue':'#183E7A','dark blue':'#192E52','navy blue':'#273752','royal blue':'#3059B4',
  'sky blue':'#88AACB','forest green':'#316563','deep green':'#1E503E','burgundy':'#782D45'};
const shade='(?:'+Object.keys(shadeHex).join('|')+'|navy|tan|blue|black|grey|gray|charcoal|red|green|purple|white|cream|gold|teal|olive|sage|brown|camel|ivory|emerald|plum|beige|#[0-9a-f]{6})';
const itemNames={jacket:'(?:jacket|blazer)',waistcoat:'(?:waistcoat|vest)',trousers:'(?:trousers|pants|slacks)'};
export type ShellOverrides=Partial<Record<keyof typeof itemNames,string>>;

function selectCloth(text:string,options:Options,materials:ShellOverrides={}){
  const material='(?:'+itemFabrics.join('|')+')';
  const cloth='(?:('+shade+') +)?('+material+')(?: +suiting)?(?! +lining)\\b';
  let scoped=false;
  for(const [item,names] of Object.entries(itemNames)){
    const key=item+'Fabric',value=materials[item as keyof ShellOverrides];
    const pattern=new RegExp('(?:^|(?<=\\s))'+cloth+' (?:(?:for|on) (?:the )?)?'+names+'\\b(?! lining)|\\b'+names+
      '(?: shell| fabric| material| shell fabric)? (?:in |to |of |from |made (?:of|from) )?'+cloth,'gi');
    text=text.replace(pattern,(_match,beforeColor,before,afterColor,after)=>{
      options[key]=(before??after).toLowerCase();
      const name=(beforeColor??afterColor)?.toLowerCase();
      if(name){
        options[item+'Color']=shadeHex[name]??resolvePrimaryColorHex(name);
        options[item+'Shade']=name;
      }
      scoped=true;
      return '';
    });
    if(value!==undefined){
      if(value&&!itemFabrics.includes(value))throw Error('Choose a woven fabric for the '+item+'.');
      if(value)options[key]=value;
      else {delete options[key];delete options[item+'Color'];delete options[item+'Shade']}
    }
  }
  return {text,scoped};
}

const round=(x:number)=>Math.round(x*1000)/1000;
const clamped=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max));
const correction=/\b(?:not a|isn.t|doesn.t look|what the (?:heck|hell)|wrong|redo|try again|real|actual)\b/i;
const landmarks:Record<keyof typeof skirtLandmarks,RegExp>={
  mini:/\b(?:mini|above (?:the )?knee|short skirt)\b/i,
  floor:/\b(?:floor[- ]length|floor sweeping|to (?:the )?floor)\b/i,
  midi:/\b(?:midi|mid[- ]calf|tea[- ]length)\b/i,
  maxi:/\b(?:maxi|ankle[- ]length|long skirt|down to (?:my |the )?ankles?)\b/i,
  knee:/\b(?:knee[- ]length|at (?:the )?knee)\b/i,
};
export const skirtLengthNames='(?:finished )?waist to (?:finished )?hem(?: measurement| length)?|(?:finished |skirt |overall )length|(?<!zipper )(?<!zip )(?<!band )(?<!hem )length|long|(?:finished )?drop to hem';
export const skirtText=(text:string)=>cleanLength(text).replace(/(\D)-(?!\d)/g,'$1 ').replace(/\bfrom (?:the |my )?waist to (?:the |my )?(?:finished )?hem\b/gi,'waist to hem');

export function skirtLengthText(text:string){
  return text.split(/[,;!?]|\b(?:and|but|while)\b/i)
    .filter(clause=>!/\b(?:zip(?:per)?|opening|band|waistband|sweep|flare|allowance)\b/i.test(clause)||
      /\b(?:waist to (?:finished )?hem|(?:skirt|finished|overall) length)\b/i.test(clause))
    .join(', ').replace(/\b(lengthen|shorten) (?=(?:by )?\d)/i,'$1 skirt ');
}

// A planner can choose a sample within a landmark's range. Never let a
// generic model height relabel a knee-length cut as floor or ankle length.
function matchesLandmark(landmark:keyof typeof skirtLandmarks,height:number,body:Fields){
  const at=skirtLandmarks[landmark](body);
  if(landmark==='mini')return height<body.waistToKnee-50;
  if(landmark==='midi')return height>body.waistToKnee+50&&height<body.waistToFloor-110;
  return Math.abs(height-at)<=(landmark==='maxi'?65:landmark==='floor'?25:50);
}

function skirt(spec:ConfirmedDraftSpec,text:string,prior:ConfirmedDraftSpec|undefined,variation:number,hint:Suggestion,fields:Fields){
  const m=spec.measurements!, o=spec.options!, unit=spec.unitSystem;
  const old=prior?.options;
  const dimension=(key:string,names:string,fallback:number)=>{
    const before=Number(old?.[key]??fallback);
    return round(fields[key]??measurement(text,names,before,unit)??before);
  };
  o.bandDepthMm=dimension('bandDepthMm','(?:waist)?band (?:depth|height|width)',35);
  o.waistEaseMm=dimension('waistEaseMm','waist ease',20);
  o.hipEaseMm=dimension('hipEaseMm','(?:full )?hip ease',hint.easePercent?clamped(Math.round(m.hip*hint.easePercent/100),35,150):50);
  resolveBand(spec,text,fields,hint.operations);
  const travel=Number(o.bandTravelMm??0);
  const waist=m.waist+o.waistEaseMm+travel, hip=m.hip+o.hipEaseMm;
  const before=prior?.scaleMm.height;
  const lengthText=skirtLengthText(text);
  const requested=fields.length??(before?change(lengthText,'(?:skirt|finished|overall) length|length|it|skirt|waist to hem',before,unit):undefined)
    ??namedLength(lengthText,skirtLengthNames,unit);
  const wanted=(Object.keys(landmarks) as (keyof typeof landmarks)[]).find(key=>landmarks[key].test(text.replace(/waist to floor/gi,'')));
  const relative=/\b(?:lengthen|longer|extend the length)\b/i.test(lengthText)?80:/\b(?:shorten|shorter)\b/i.test(lengthText)?-80:0;
  const landmark=wanted??(old?.landmark as keyof typeof landmarks|undefined)??'knee';
  const changedLandmark=wanted&&wanted!==old?.landmark;
  const changedProfile=/waist to (?:knee|floor)/i.test(text)||fields.waistToKnee!==undefined||fields.waistToFloor!==undefined;
  if(before&&old?.lengthConfirmed&&changedLandmark&&requested===undefined&&!matchesLandmark(landmark,before,m))
    throw Error('The locked '+before+' mm waist-to-hem length conflicts with the new hem position. Enter a revised finished length.');
  o.landmark=landmark;
  o.lengthConfirmed=requested!==undefined||old?.lengthConfirmed===true;
  const suggestion=!prior&&hint.height&&hint.height>m.waistToHip+75&&hint.height<=1800&&
    (!wanted||matchesLandmark(landmark,hint.height,m))?hint.height:undefined;
  const keep=before&&(o.lengthConfirmed||!changedLandmark&&!changedProfile);
  const height=round(requested??(relative&&before?before+relative:undefined)??
    (keep?before!:suggestion??skirtLandmarks[landmark](m)));
  if(wanted&&requested!==undefined&&!matchesLandmark(landmark,height,m)&&
     String(o.confirmedFields).split(',').includes(landmark==='mini'||landmark==='knee'?'waistToKnee':'waistToFloor'))
    throw Error('That finished length conflicts with the measured '+landmark+' position. Check the hem length and body landmark.');
  const access=Math.ceil(Math.max(m.waistToHip+35,(m.hip+40-waist)/2+o.bandDepthMm+10)/10)*10;
  const zip=fields.openingMm??measurement(text,'(?:zip(?:per)?|opening)(?: length)?',Number(old?.openingMm??access),unit);
  o.openingConfirmed=zip!==undefined||old?.openingConfirmed===true;
  o.openingMm=round(zip??(o.openingConfirmed?Number(old!.openingMm):access));
  const natural=hip+Math.max(180,Math.round((height-m.waistToHip)*1.18));
  const modelSweep=hint.lengthBonusPercent===undefined?natural:Math.max(hip+160,hip*(1+hint.lengthBonusPercent/100));
  const previous=Number(old?.hemSweepMm??modelSweep);
  const flareText=text.split(/[,;!?]|\b(?:and|but|while)\b/i).filter(clause=>
    /\b(?:flare|sweep|hem|fuller|flowier)\b/i.test(clause)||!/\b(?:zip(?:per)?|band|waistband|waist|hip|opening|ease)\b/i.test(clause)).join(', ');
  const more=/\b(?:fuller|flouncier|flowier|wider|widen|more (?:volume|flare|flared|swing)|increase (?:the )?flare|add (?:some )?flare|change (?:the )?flare)\b/i.test(flareText);
  const less=/\b(?:narrower|narrow|less (?:volume|flare|flared)|reduce (?:the )?flare|slimmer)\b/i.test(flareText);
  const direction=less?-1:more||prior&&correction.test(text)?1:styleShift(variation);
  const target=fields.hemSweepMm??change(flareText,'(?<!to )hem',previous,unit)??measurement(flareText,'(?:hem )?(?:sweep|flare)|hem circumference',previous,unit);
  const explicitCircle=/\b(?:full )?circle\b/i.test(text)&&!/\b(?:half|quarter|not a) circle\b/i.test(text);
  o.circle=explicitCircle||!!old?.circle&&target===undefined&&!direction&&!/a[- ]line/i.test(text);
  const full=waist+2*Math.PI*(height-o.bandDepthMm);
  if(explicitCircle&&target!==undefined&&Math.abs(target-full)>1)
    throw Error('A full circle fixes the hem sweep from waist and length. Use a gored flare for a different sweep.');
  const maxSweep=hip+2*Math.PI*(height-m.waistToHip);
  const styled=direction?clamped(previous*(1+.24*direction),hip+60,maxSweep):undefined;
  o.hemSweepMm=round(o.circle?full:target??styled??(old?.circle||!prior&&wanted?natural:previous));
  spec.scaleMm={width:hip/Math.PI,height,depth:hip*.82/Math.PI};
  const fit=skirtFit(spec);
  spec.scaleMm.width=round(fit.hip/Math.PI);
  spec.scaleMm.depth=round(spec.scaleMm.width*.82);
  const title={mini:'Mini',knee:'Knee-length',midi:'Midi',maxi:'Maxi',floor:'Floor-length'}[landmark];
  spec.objectName=(!wanted&&!matchesLandmark(landmark,height,m)?'Measured':title)+(fit.circle?' circle skirt':' skirt');
  spec.subSilhouette=fit.circle?'Full circle with a fitted waistband':'Shaped hip and a flared A-line hem';
  spec.targetDimensionsSummary='Waist to hem '+height+' mm including the '+fit.band+' mm band. Finished waist '+(travel?round(fit.waist-travel)+'–':'')+fit.waist+' mm, full hip '+round(fit.hip)+' mm, hem sweep '+fit.sweep+' mm. '+fit.count+' gores and a '+fit.opening+' mm zipper.';
  spec.closures=['Concealed zipper through waistband'];
  spec.features=[fit.count+' joined gores','Supported folded band','Narrow hem'];
  if(travel){
    spec.features.push('Two button tabs with '+travel+' mm total adjustment');
    spec.closures.push('Paired side tabs · '+round(Number(o.bandPitchMm))+' mm between buttonholes');
  }
}

function tailoring(spec:ConfirmedDraftSpec,text:string,prior:ConfirmedDraftSpec|undefined,variation:number,hint:Suggestion,fields:Fields){
  const o=spec.options!, old=prior?.options, m=spec.measurements!, units=spec.unitSystem;
  const all=/\b(?:3|three)[ -]?(?:piece|pc)\b/i.test(text);
  const suit=all||suitRequest.test(text);
  const waistcoat=vests.test(text)||/\bvest\b/i.test(text);
  const jacket=coats.test(text)||/\bjacket\b/i.test(text);
  o.jacket=!!old?.jacket||suit||jacket||!waistcoat&&!prior;
  o.waistcoat=!!old?.waistcoat||waistcoat||all;
  o.trousers=!!old?.trousers||suit||/\b(?:trousers|pants|slacks)\b/i.test(text);
  if(/\b(?:remove|omit|drop|without) (?:the )?(?:waistcoat|vest)\b/i.test(text))o.waistcoat=false;
  if(/\b(?:remove|omit|drop|without) (?:the )?(?:trousers|pants|slacks)\b/i.test(text))o.trousers=false;
  if(/\b(?:remove|omit|drop|without) (?:the )?(?:jacket|blazer)\b/i.test(text))o.jacket=false;
  if(!o.jacket&&!o.waistcoat&&!o.trousers)throw Error('Keep at least one garment on the body profile.');
  const reshape=!!old?.jacket&&jacket&&correction.test(text)&&!/\blapels?\b/i.test(text);
  const fitDirection=/\b(?:looser|roomier|relaxed fit|more relaxed)\b/i.test(text)?1:
    /\b(?:slimmer|more fitted|closer fit|take in)\b/i.test(text)||reshape?-1:0;
  const percent=(key:string,name:string,fallback:number,range:[number,number],shift=0)=>{
    const prior=Number(old?.[key]??fallback);
    const pattern='(?<!waistcoat )(?<!vest )(?:jacket )?'+name;
    const requested=text.match(new RegExp('\\b'+pattern+'(?: of| to| at| is)?\\s*(\\d+(?:\\.\\d+)?)\\s*%','i'))?.[1]??
      text.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*%\\s*'+pattern+'\\b','i'))?.[1];
    const n=fields[key]??(requested===undefined?clamped(prior+shift,...range):Number(requested));
    if(!Number.isFinite(n)||n<range[0]||n>range[1])throw Error('Use '+range[0]+'–'+range[1]+'% for '+name+'.');
    return n;
  };
  const shift=styleShift(variation);
  o.chestEase=percent('chestEase','chest ease',clamped(hint.easePercent??10,8,20),[8,20]);
  o.waistEase=percent('waistEase','waist ease',16,[8,25],jacket||!waistcoat?fitDirection*2:0);
  o.hipsEase=percent('hipsEase','hip ease',12,[8,20]);
  const longer=/\b(?:longer|lengthen) (?:the )?jacket|jacket (?:a little )?longer\b/i.test(text);
  const shorter=/\b(?:shorter|shorten) (?:the )?jacket|jacket (?:a little )?shorter\b/i.test(text);
  o.lengthBonus=shift&&o.jacket?Math.round(19+6*shift):percent('lengthBonus','length bonus',clamped(hint.lengthBonusPercent??19,10,25),[10,25],longer?3:shorter?-3:0);
  o.buttons=String(fields.buttons??text.match(/\b([123])[ -]buttons?\b/i)?.[1]??old?.buttons??'2');
  if(!/^[123]$/.test(o.buttons))throw Error('Choose one, two or three jacket buttons.');
  for(const name of ['left','right']){
    const key=name+'LapelMm';
    const before=Number(old?.[key]??0);
    const clauses=text.split(/[,;!?]|\b(?:and|but|while)\b/i);
    const phrase=clauses.find(clause=>{
      if(!/\blapels?\b/i.test(clause))return false;
      const namedSide=/\bright(?: hand)? lapel|lapel on (?:the )?right/i.test(clause)?'right':
        /\b(?:left(?: hand)?|one|a) lapel|lapel on (?:the )?left/i.test(clause)?'left':undefined;
      return !namedSide||namedSide===name;
    })?.replace(/\bone lapel\b/i,'the lapel').replace(/lapel on (?:the )?(?:right|left)/i,'lapel');
    const amount=phrase&&change(phrase,'(?:(?:left|right)(?: hand)? )?lapels?',before,units);
    const sign=phrase&&/widen|wider|broader|expand|wide\b/i.test(phrase)?1:phrase&&/narrow|slimmer|reduce/i.test(phrase)?-1:0;
    o[key]=round(fields[key]??(typeof amount==='number'?amount:before+sign*(sign>0?10:5)));
    if(o[key]<-8||o[key]>35)throw Error('Keep each lapel extension between −8 and 35 mm to clear the gorge and chest pocket.');
  }
  const fit=(key:string,names:string,base:number)=>round(fields[key]??measurement(text,names,Number(old?.[key]??base),units)??Number(old?.[key]??base));
  o.vestEaseMm=fit('vestEaseMm','(?:waistcoat|vest) (?:chest )?ease',52);
  o.vestWaistEaseMm=fit('vestWaistEaseMm','(?:waistcoat|vest) waist ease',44);
  o.trouserEaseMm=fit('trouserEaseMm','seat ease',75);
  o.trouserHemMm=fit('trouserHemMm','(?:one )?leg opening|trouser hem(?: circumference)?',420);
  o.trouserPitchMm=fit('trouserPitchMm','(?:tab |button |hole )?(?:pitch|spacing)',20);
  o.trouserTravelMm=fit('trouserTravelMm','(?:trouser |waist |total )?(?:travel|adjustment(?: range)?)',80);
  if(o.jacket&&o.waistcoat&&(m.chest*o.chestEase/100<o.vestEaseMm+12||m.waist*o.waistEase/100<o.vestWaistEaseMm+12))
    throw Error('Leave room over the waistcoat. Increase jacket chest or waist ease, or reduce the matching waistcoat ease.');
  spec.scaleMm={width:round((m.chest*(1+o.chestEase/100))/Math.PI),height:o.trousers?m.inseam+m.frontRise:m.hpsToWaistBack+(o.jacket?m.waistToHips:90),depth:m.hips/Math.PI};
  spec.objectName=o.jacket&&o.trousers?(o.waistcoat?'Three-piece suit':'Two-piece suit'):o.jacket?(o.waistcoat?'Jacket and waistcoat':'Tailored suit jacket'):o.waistcoat?(o.trousers?'Waistcoat and trousers':'Tailored waistcoat'):'Tailored trousers';
  spec.subSilhouette=[o.jacket&&'Canvas-supported jacket',o.waistcoat&&'fitted waistcoat',o.trousers&&'creased trousers with woven side tabs'].filter(Boolean).join(' · ');
  spec.features=[...(o.jacket?['Lapel facings','Hair canvas','Vented back','Two-piece sleeves','Full lining','Welt and patch pockets']:[]),
    ...(o.waistcoat?['Shaped V front','Pointed waist','Lining and support']:[]),...(o.trousers?['Fitted rise','Woven adjustment tabs']:[])];
  spec.closures=[...(o.jacket?[o.buttons+' jacket buttons']:[]),...(o.waistcoat?['Waistcoat buttons']:[]),...(o.trousers?['Buttoned trouser tabs']:[])];
  spec.targetDimensionsSummary=spec.subSilhouette+'. Shared '+spec.baseSize+' measurements.'+
    (o.jacket?' Jacket ease '+o.chestEase+'% chest and '+o.waistEase+'% waist. Lapel extensions '+o.leftLapelMm+' mm left and '+o.rightLapelMm+' mm right.':'')+
    (o.waistcoat?' Waistcoat ease '+o.vestEaseMm+' mm chest and '+o.vestWaistEaseMm+' mm waist.':'')+
    (o.trousers?' Confirm seat, band, thigh, both rises and inseam before final fabric.':'');
}

function resolve(kind:Kind,request:string,color:string,units:UnitSystem,previous:ConfirmedDraftSpec|undefined,
  variation:number,block:'A'|'B'|undefined,hint:Suggestion,fields:Fields,materials?:ShellOverrides):ConfirmedDraftSpec {
  const prior=previous?.constructionId===kind?previous:undefined;
  const text=skirtText(request).replace(/\b\d+(?:\.\d+)?\s*(?:weeks?|lbs?|kg|pounds?|years?)\b/gi,'')
    .replace(/\b\d\s*['′]\s*\d+(?:\s*[\"″])?/g,'');
  // When the first actual chest arrives, fit the remaining unmeasured
  // reference values to the same block we would have used on first intake.
  // An already confirmed field is never exchanged for a block value.
  const firstChest=kind==='tailoring'&&prior&&!prior.options?.confirmedFields&&
    change(text,suitNames.chest,prior.measurements?.chest??900,units)===undefined
    ?(fields.chest??namedLength(text,suitNames.chest,units)):undefined;
  const reference=firstChest!==undefined?(firstChest>=1000?'B':'A'):prior?.baseSize==='Reference B'?'B':prior?'A':block??((namedLength(text,'chest|bust',units)??0)>=1000||/\b(?:block B|large|XL)\b/i.test(text)?'B':'A');
  const profile=bodies[reference], tailoringSet=kind==='tailoring';
  // Additional sample distances for fitting trousers are explicit examples.
  // No weight, height or guessed body proportions count as measurements.
  const base:Fields={...profile,waistToHip:profile.waistToHips,band:profile.waist,
    frontRise:profile.crossSeamFront,backRise:profile.crossSeam-profile.crossSeamFront,
    ...(reference==='A'?{thigh:565,inseam:745}:{thigh:650,inseam:840})};
  const confirmed=new Set(String(prior?.options?.confirmedFields??'').split(',').filter(Boolean));
  const measurements:Fields={};
  for(const [key,names] of Object.entries(tailoringSet?suitNames:bodyNames)){
    const before=firstChest===undefined?prior?.measurements?.[key]??base[key]:base[key];
    const parsed=key==='shoulderSlope'?text.match(/shoulder slope\s+(\d+(?:\.\d+)?)/i)?.[1]:undefined;
    const value=fields[key]??(key==='shoulderSlope'?parsed?Number(parsed):undefined:measurement(text,names,before,units));
    if(value!==undefined)confirmed.add(key);
    measurements[key]=round(value??before);
  }
  const o:Options={...prior?.options,atelierKind:kind,atelierVariant:variation||prior?.options?.atelierVariant||0,
    confirmedFields:[...confirmed].join(','),fabricWidthMm:fields.fabricWidthMm??namedLength(text,'(?:usable )?fabric width',units)??prior?.options?.fabricWidthMm??1500};
  const seam=fields.seamAllowanceMm??namedLength(text,'sa|seam allowances?',units)??hint.allowance??prior?.seamAllowanceMm??10;
  const {text:unscoped,scoped}=tailoringSet?selectCloth(text,o,materials):{text,scoped:false};
  // A shade in an item-specific request belongs only to that shell, even
  // when a planner echoes it as the suggested overall colour.
  if(scoped&&!new RegExp('(?:^|\\s)'+shade+'\\b','i').test(unscoped))
    color=prior?.primaryColor??'#334760';
  const fabric=unscoped.match(new RegExp('\\b'+woven+'\\b(?! lining)','i'))?.[0].toLowerCase()??
    (prior&&request?prior.fabricType:hint.material??prior?.fabricType)??(tailoringSet?'wool':'linen');
  if(!shellFabrics.includes(fabric))throw Error('Choose a woven fabric for this measured block.');
  const spec:ConfirmedDraftSpec={constructionId:kind,category:'Clothing',objectName:'',subSilhouette:'',targetDimensionsSummary:'',
    primaryColor:color,baseSize:'Reference '+reference,options:o,measurements,scaleMm:{width:0,height:0},
    seamAllowanceMm:seam,fabricType:fabric,gradingStyle:'single-size',unitSystem:units,sourceType:prior?.sourceType??'prompt',
    proficiencyLevel:prior?.proficiencyLevel??(tailoringSet?7:4),closures:[],additionalNotes:
      'Unconfirmed dimensions use sample '+reference+'. Check measurements on the wearer and sew a fitting sample first.'};
  if(tailoringSet)tailoring(spec,text,prior,variation,hint,fields);
  else skirt(spec,text,prior,variation,hint,fields);
  return spec;
}

export function measuredWearable(kind:Kind,request:string,color:string,units:UnitSystem,prior?:ConfirmedDraftSpec,
  variation=0,block?:'A'|'B',suggested:Suggestion={}){
  return resolve(kind,request,color,units,prior,variation,block,suggested,{});
}

export function adjustWearable(prior:ConfirmedDraftSpec,fields:Fields,color:string,material?:string,materials?:ShellOverrides){
  if(prior.constructionId!=='tailoring'&&prior.constructionId!=='measured-skirt')throw Error('Choose a measured garment.');
  return resolve(prior.constructionId,'',color,prior.unitSystem,prior,0,undefined,{material},fields,materials);
}

// A new sweep alone cannot satisfy a measured waist or hip correction.
export function assertSkirtRevision(before:UniversalPatternBundle,after:UniversalPatternBundle,request:string){
  const a=before.draftSpec,b=after.draftSpec;
  if(a?.constructionId!=='measured-skirt'||b?.constructionId!=='measured-skirt')return;
  const observed=skirtSpans(after),previous=skirtSpans(before);
  const target=skirtFit(b),text=skirtText(request);
  for(const key of ['waist','hip'] as const){
    const easeKey=key+'EaseMm',name=bodyNames[key];
    const body=measurement(text,name,a.measurements![key],b.unitSystem);
    const ease=measurement(text,key==='waist'?'waist ease':'(?:full )?hip ease',Number(a.options![easeKey]),b.unitSystem);
    if(body!==undefined&&Math.abs(b.measurements![key]-body)>.01||
        ease!==undefined&&Math.abs(Number(b.options![easeKey])-ease)>.01||
        Math.abs(observed[key]-target[key])>1)
      throw Error('The measured '+key+' does not match the requested body and ease. Check the '+key+' and its ease separately.');
    const action=new RegExp('\\b(widen|increase|expand|reduce|narrow|decrease) (?:the |my )?(?:'+name+')\\b','i').exec(text);
    if(action&&body===undefined){
      const sign=/widen|increase|expand/i.test(action[1])?1:-1;
      if(sign*(observed[key]-previous[key])<.1)
        throw Error('The '+key+' edge did not change as requested. Enter the new '+key+' circumference or ease.');
    }
  }
}
