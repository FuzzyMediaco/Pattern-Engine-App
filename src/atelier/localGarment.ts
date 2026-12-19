import {jacketFinish} from './jacketFinish';
import {applyPatchRequest} from './patchRequest';
import {bomberBodyText,sizeBomber} from './bomberFit';
import {change} from '../stitch/changes';
import {styleShift} from './localVariation';
import { buildCloudSpec } from '../ai/compile';
import { blocks, garmentMeasurementsSchema, type GarmentMeasurements, type GarmentPlan } from '../ai/garmentPlan';
import type { Proposal } from '../ai/protocol';
import { namedLength } from '../local/intakeDimensions';
import type { ConfirmedDraftSpec, UnitSystem } from '../types/pattern';

export const bodyFields: Record<keyof GarmentMeasurements, string> = {
  bust:'(?<!front )(?:chest|bust)(?: circumference)?',
  waist:'(?<!to )waist(?: circumference)?',
  hip:'(?<!to )hips?(?: circumference)?',
  shoulder:'shoulders?|shoulder width|shoulder to shoulder',
  arm:'(?<!upper )arm length|shoulder to wrist',
  wrist:'(?<!to )wrist(?: circumference)?',
  waistToHip:'waist to hip',
  bustToWaist:'bust to waist',
  shoulderToWaist:'shoulder to waist',
  upperArm:'upper arm|biceps?',
  handCircumference:'hand circumference',
  frontBustArc:'front bust arc',
};

export function localGarment(style:GarmentPlan['style'], text:string, color:string, units:UnitSystem,
  prior:ConfirmedDraftSpec|undefined, variation:number) {
  const previous=prior?.cloudDesign;
  const plan=previous?.proposal;
  const old=plan?.shape.kind==='garment'?plan.shape:undefined;
  const measured:Partial<GarmentMeasurements>={};
  const parsed=text.replaceAll('-',' ');
  for(const key of Object.keys(bodyFields) as (keyof GarmentMeasurements)[]) {
    const value=namedLength(parsed,bodyFields[key],units);
    if(value!==undefined) measured[key]=value;
  }
  const block=old?.block??((measured.bust??0)>=1000||/\b(?:block B|large|XL)\b/i.test(text)?'B':'A');
  const large=block==='B';
  const body={...blocks[block],...previous?.garmentMeasurements,...measured};
  const parsedBody=garmentMeasurementsSchema.safeParse(body);
  if(!parsedBody.success)throw Error('Please check the '+parsedBody.error.issues[0].path.join(' ')+' measurement and units. These blocks use adult body measurements.');
  const garmentMeasuredFields=[...new Set([...(previous?.garmentMeasuredFields??[]),...Object.keys(measured) as (keyof GarmentMeasurements)[]])];
  const bomber=style==='bomber';
  const bodyRequest=bomber?bomberBodyText(parsed):parsed;
  const givenLength=namedLength(bodyRequest,'shoulder to hem|(?:jacket |garment |dress |finished )length|(?<!arm )(?<!sleeve )length|long',units);
  const relative=/\b(?:longer|lengthen|extend)\b/i.test(bodyRequest)?1:/\b(?:shorter|shorten|cropped)\b/i.test(bodyRequest)?-1:0;
  const changedLength=old?change(bodyRequest,'(?:jacket|coat|dress|garment|body|hem)(?: length)?|length|it',old.lengthMm,units):undefined;
  const length=changedLength??givenLength??(relative&&old?old.lengthMm+relative*(bomber?35:70):undefined);
  const locks={...previous?.locks,...(length!==undefined&&{height:length})};
  const lengthMm=locks.height??old?.lengthMm??(bomber?large?645:600:large?1450:1390);
  const direction=styleShift(variation);
  const roomy=/\b(?:roomier|relaxed|oversized|boxier|looser|bigger)\b/i.test(bodyRequest);
  const fitted=/\b(?:tighter|slimmer|closer|more fitted)\b/i.test(bodyRequest);
  const ease=(key:'bustEaseMm'|'waistEaseMm'|'hipEaseMm',field:string,base:number)=>namedLength(text,field+' ease',units)
    ??(roomy?base+(bomber?54:25):fitted?Math.round(base*.8):direction?Math.round(base*(1+.24*direction)):old?.[key]??base);
  const bustEaseMm=ease('bustEaseMm','(?:bust|chest)',bomber?160:large?60:50);
  const waistEaseMm=ease('waistEaseMm','waist',bomber?180:large?40:30);
  const hipEaseMm=ease('hipEaseMm','hip',bomber?80:large?90:55);
  const naturalSweep=bomber?Math.max(body.hip+hipEaseMm,body.waist+waistEaseMm,large?1130:1020):large?2200:1850;
  const fuller=/\b(?:more flare|fuller|broader|wider|more volume)\b/i.test(bodyRequest);
  const narrower=/\b(?:less flare|narrower|less volume)\b/i.test(bodyRequest);
  const sweep=namedLength(text,'hem sweep|hem circumference',units);
  const retainSweep=bomber&&old&&!fuller&&!narrower&&!direction&&
    body.hip===(previous?.garmentMeasurements??blocks[block]).hip&&
    body.waist===(previous?.garmentMeasurements??blocks[block]).waist&&
    hipEaseMm===old.hipEaseMm&&waistEaseMm===old.waistEaseMm;
  const hemSweepMm=sweep??(retainSweep?old.hemSweepMm:Math.ceil(Math.max(bomber?naturalSweep:body.hip+hipEaseMm+130,
    fuller?(old?.hemSweepMm??naturalSweep)*1.15:narrower?(old?.hemSweepMm??naturalSweep)*.84:
      direction?naturalSweep*(1+(bomber?.1:.22)*direction):old?.hemSweepMm??naturalSweep)));
  const shape:GarmentPlan={kind:'garment',style,block,lengthMm,bustEaseMm,waistEaseMm,hipEaseMm,hemSweepMm};
  if(bomber) {
    shape.lining=/\b(?:unlined|no lining|without (?:a |the )?lining)\b/i.test(text)?'unlined':/\blined?\b/i.test(text)?'full':old?.lining??'full';
    // An edit to the lining pocket does not create new exterior pieces.
    const outside=/\b(?:patch|outside|exterior|hand|front) pockets?\b|\b(?:add|give me|include) (?:a |two |both )?pockets?\b/i.test(text);
    shape.pockets=/\b(?:without|no|remove)(?: (?:the|any|patch))* pockets?\b/i.test(text)?'none':outside?'patch':old?.pockets??'patch';
    shape.collarHeightMm=namedLength(text,'collar height',units)??(direction?Math.round(37+10*direction):old?.collarHeightMm??38);
    shape.cuffDepthMm=namedLength(text,'cuff depth',units)??(direction?Math.round(63+15*direction):old?.cuffDepthMm??62);
    shape.waistbandDepthMm=namedLength(text,'waistband depth',units)??(direction?Math.round(60-16*direction):old?.waistbandDepthMm??60);
    applyPatchRequest(shape,text,old);
    jacketFinish(shape,body,text,units,old);
    sizeBomber(shape,body,old,text,units,locks.height,undefined,prior?.componentDesign?.bomber);
  } else {
    shape.paneling=/\bgored\b/i.test(text)?'gored':old?.paneling??'princess';
    shape.necklineDropMm=namedLength(text,'neckline drop',units)??(direction?Math.round(38+13*direction):old?.necklineDropMm??38);
    const prev=old?.overskirt;
    if((prev||/\b(?:mountains?|rocky|rockies|alpine|peaks?|overskirt|ridges?)\b/i.test(text))&&!/\b(?:without|no|remove)(?: the)? overskirt\b/i.test(text)) {
      const high=/\b(?:more|sharper|higher|deeper|bolder)\b/i.test(text);
      const dropMm=Math.min(1200,Math.round((lengthMm-body.shoulderToWaist)*(.85+direction*.08)));
      const ridgeMm=Math.min(450,Math.round(dropMm*.45),Math.round(dropMm*(high?.35:.24)),(prev?.ridgeMm??220)+(high?60:0));
      shape.overskirt={dropMm,ridgeMm,phase:((prev?.phase??0)+(high?.22:.1)+Math.abs(direction)*.24)%1,peaks:high?5:prev?.peaks??4};
      if(prev&&!variation&&!high&&!length&&!measured.shoulderToWaist) shape.overskirt={...prev};
    }
  }
  const shellText=bomber?text
    .replace(/\b(?:cotton|satin|linen|canvas|twill) (?:lining|lined|interior|collar|(?:for (?:the )?)?(?:waistband )?(?:end )?tabs?)\b/gi,'')
    .replace(/\btabs? (?:in |of |from )canvas\b/gi,''):text;
  const material=bomber && /\bcanvas\b/i.test(shellText)?'canvas':shellText.toLowerCase().match(/\b(?:linen|twill|wool|denim|taffeta|satin|cotton)\b/)?.[0] as Proposal['material']|undefined;
  const width=(body.bust+bustEaseMm)/Math.PI;
  return buildCloudSpec({version:1,proposal:{version:1,name:bomber?'Bomber jacket':shape.overskirt?'Alpine bridal gown':'Bridal slip dress',
    material:material??plan?.material??(bomber?'twill':'satin'),color,shape,dimensions:{width,height:shape.lengthMm,depth:width*.82}},
    grounding:{observations:[],uncertainties:['Check the sample block on the wearer before cutting the final fabric.']},
    ...(garmentMeasuredFields.length>0&&{garmentMeasurements:body,garmentMeasuredFields}),locks},units,'prompt',prior);
}
