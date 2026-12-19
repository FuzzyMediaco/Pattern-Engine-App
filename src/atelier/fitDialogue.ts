import type {ConfirmedDraftSpec} from '../types/pattern';
import type {Order} from './session';
import {normalizeFractions} from '../local/intakeDimensions';

// Ask about one body landmark at a time. A retail size is not a tape
// measurement. The question accompanies the draft so the wearer can still
// explore its shape and materials without a tape.
const prompts={
  chest:'What is your chest circumference, measured around the fullest part over a light shirt?',
  bust:'What is your bust circumference at the fullest part?',
  waist:'What is your waist circumference around your natural waist?',
  hips:'What is your full hip circumference at the widest part?',
  shoulder:'What is your shoulder width, from shoulder point to shoulder point across the back?',
  sleeve:'What is your shoulder to wrist length with your elbow slightly bent?',
  length:'What is your waist to hem length, measured from the top of the waistband?',
};
type Field=keyof typeof prompts;
const sizingHint=/\b(?:size\s*(?:\d+|[xsml]+\b)|\d\d\s*(?:r|l|s|reg(?:ular)?|long|short)\b|weigh(?:s|t)?|lbs?|pounds?|kg|fit me|my size|my measurements|my height|made to measure|custom fit|pregnant)\b|\d\s*['′]\s*\d/i;

export function unconfirmedFit(spec?:ConfirmedDraftSpec):Field|undefined {
  if(!spec)return;
  if(spec.constructionId==='tailoring'||spec.constructionId==='measured-skirt'){
    const seen=new Set(String(spec.options?.confirmedFields??'').split(','));
    if(spec.constructionId==='tailoring'){
      if(!spec.options?.jacket&&!spec.options?.waistcoat)return;
      if(!seen.has('chest'))return 'chest';
      if(!seen.has('waist'))return 'waist';
      if(!seen.has('shoulderToShoulder'))return 'shoulder';
      if(spec.options.jacket&&!seen.has('shoulderToWrist'))return 'sleeve';
    }else{
      if(!seen.has('waist'))return 'waist';
      if(!seen.has('hip'))return 'hips';
      if(!spec.options?.lengthConfirmed)return 'length';
    }
  }
  const garment=spec.cloudDesign;
  if(garment?.proposal.shape.kind==='garment'){
    const seen=new Set(garment.garmentMeasuredFields);
    if(!seen.has('bust'))return garment.proposal.shape.style==='bomber'?'chest':'bust';
    if(!seen.has('waist'))return 'waist';
    if(!seen.has('hip'))return 'hips';
    if(garment.proposal.shape.style==='bomber'){
      if(!seen.has('shoulder'))return 'shoulder';
      if(!seen.has('arm'))return 'sleeve';
    }
  }
}

export function fitNote(summary:string,spec:ConfirmedDraftSpec|undefined,request:string,answer:boolean){
  if(!answer&&!sizingHint.test(request))return summary;
  const key=unconfirmedFit(spec);
  if(!key)return summary;
  const tail=(answer?'Some dimensions still use the sample.':'I used a sample size for the unmeasured areas.')+' '+prompts[key];
  const lead=summary.replace(/\s*Check the sample measurements before cutting\.?/i,'').trim();
  return lead.slice(0,1499-tail.length)+(lead?' ':'')+tail;
}

// Accept a short numeric answer only to the matching question recorded
// on this exact active issue. A fresh project or pasted conversation cannot
// silently set a body measurement. Keep the typed wording in the transcript.
export function fitAnswer(order:Order){
  const {entry,prior,turns}=order,last=turns.at(-1);
  if(order.edit||entry.photos.length||entry.sketch||!prior?.atelier||last?.by!=='studio'||
    last.text!==prior.atelier.turns.at(-1)?.text)return;
  const key=unconfirmedFit(prior.draftSpec);
  if(!key||!last.text.endsWith(prompts[key]))return;
  const m=normalizeFractions(entry.text.trim()).match(/^(?:it(?:'s| is)|mine is)?\s*(\d{1,4}(?:\.\d+|\s+\d+\/\d+)?\s*(?:inches|in|inch|mm|cm|["″]))[.!]?$/i);
  if(!m)return;
  const field=key==='shoulder'?'shoulder width':key==='sleeve'?'shoulder to wrist':key==='length'?'waist to hem':key;
  return field+' '+m[1];
}
