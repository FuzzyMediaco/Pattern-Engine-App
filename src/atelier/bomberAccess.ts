import type {GarmentPlan} from '../ai/garmentPlan';
import {standardGap} from '../local/developable/bomberAccess';
import type {Design} from '../local/developable/design';
import {lengthQuantity} from '../local/intakeDimensions';
import {change,cleanLength} from '../stitch/changes';
import type {UnitSystem} from '../types/pattern';
import {exact} from './bomberTrim';

const clean=(text:string)=>cleanLength(text).replace(/([a-z])-(?=[a-z])/gi,'$1 ')
  .replace(/\s+/g,' ').replace(/\bsewn in\b/gi,'sew in');
const clauses=(text:string)=>text.split(/[,;!?]|\.(?=\s|$)|\b(?:and|but|while)\b/i);
const facing=/\bfacings?\b/i;
const support=/\b(?:interfac(?:e[ds]?|ing)|fus(?:e[ds]?|ing|ible)|reinforc(?:e[d]?|ement)|stabili[sz](?:e[d]?|er)|support(?:ed)?|unsupported)\b/i;
const opening=/\b(?:turning|turn through|for turning|to turn|bagging out|turn inside out|turn (?:the |it )?(?:lining|jacket|shell) through)\b/i;
const seam=/\b(?:underarm|sleeves?|side seam|lining)\b/i;
const quantity='('+lengthQuantity+')[ -]*(mm\\b|cm\\b|inches|inch|in\\b|[\"″])';
const gapNames='(?:(?:left|right|turning|lining|sleeve|underarm|side|seam|access|turn through) ){0,6}(?:gap|opening)(?: length)?';
export function turnClause(part:string,previous?:string):boolean{
  if(/\b(?:pocket|patch|window|bag backing)\b/i.test(part)&&!/\b(?:lining|sleeve|side seam)\b/i.test(part))return false;
  if(previous&&/^\s*(?:make|set|change|increase|decrease|widen|narrow|shorten|lengthen) it\b/i.test(part)&&turnClause(previous))return true;
  return (opening.test(part)&&/\b(?:open(?:ing)?|gap|unsewn|unstitched|through|leave)\b/i.test(part))||
    (seam.test(part)&&(/\bgap\b/i.test(part)||/\bopening\b/i.test(part)&&/\b(?:lining|side seam)\b/i.test(part))&&
      !/\b(?:pocket|window|zipper|collar|neck|hand|cuff)\b/i.test(part))||
    /\b(?:lengthen|shorten|move|change|increase|reduce|widen|narrow) (?:the )?gap\b/i.test(part);
}

export function accessOnly(source:string){
  const text=clean(source);
  return (clauses(text).some(part=>turnClause(part))||facing.test(text)&&support.test(text))&&
    !/\b(?:chest|bust|waist|hip|hem sweep|body length|jacket length|sleeve length|oversized|unlined|add (?:a |the )?lining|pockets?|collar|fabric|colour|color)\b/i.test(text);
}

export function sizeBomberAccess(plan:GarmentPlan,old:GarmentPlan|undefined,source:string,units:UnitSystem,previous?:Design['bomber']){
  const text=clean(source),parts=clauses(text);
  const turn=parts.filter((part,i)=>turnClause(part,parts[i-1]))
    .map(part=>part.replace(/\b(make|set|change|increase|decrease|widen|narrow|shorten|lengthen) it\b/i,'$1 the turning opening')).join(', ');
  if(turn&&plan.lining==='unlined')throw Error('Add a lining before choosing a lining turning opening.');
  if(plan.lining!=='unlined'){
    if(turn&&/\b(?:no|without|omit|remove) (?:the |a )?(?:turning |lining )?(?:gap|opening)\b/i.test(turn)&&
        !/\b(?:instead|move|through)\b/i.test(turn))
      throw Error('Keep one turning opening for the bagged lining. Choose the sleeve or the lining side seam.');
    const current=old?.turningGapMm??previous?.turningGapMm??standardGap;
    const measure=turn
      .replace(new RegExp('\\bfrom '+quantity+' to ','gi'),'to ')
      .replace(new RegExp('\\badd (?='+quantity+' (?:'+gapNames+')\\b)','gi'),'leave ')
      .replace(new RegExp('\\bleave '+quantity+' of (?:the )?((?:[a-z]+ ){1,6})(?:unsewn|unstitched|open)\\b','gi'),'leave $1 $2 gap in $3')
      .replace(/\bopen for (?=\d)/gi,'gap ')
      .replace(/\b(?:unsewn|unstitched|open) (?:in|on|at|for)\b/gi,' gap in')
      .replace(/\b(?:gap|opening) (?:for turning )?(?:in|on|at) (?:the )?(?:[a-z]+ ){1,5}(?=(?:to |by |of )?\d)/gi,'gap ');
    const length=change(measure,gapNames,current,units)??exact(measure,gapNames,units)??old?.turningGapMm;
    if(length!==undefined){
      if(!Number.isFinite(length)||length<50||length>500)
        throw Error('Use a turning gap between 50 and 500 mm. Check the bulk of the actual layers on a sample.');
      plan.turningGapMm=length;
    }
    const target=turn.replace(/\bfrom (?:the )?(?:[a-z]+ ){1,5}?to\b/gi,'to')
      .replace(/\b(?:instead of|rather than|not) .*/i,'');
    const chosen=/\bside(?: seam| lining)?\b/i.test(target)?'side':/\b(?:sleeve|underarm)\b/i.test(target)?'sleeve':old?.turningSeam;
    const hand=/\bright\b/i.test(target)?'right':/\bleft\b/i.test(target)?'left':old?.turningSide;
    if(chosen)plan.turningSeam=chosen;
    if(hand)plan.turningSide=hand;
  }
  const part=parts.find(c=>facing.test(c)&&support.test(c))??
    (old?.facingInterfacing&&old.facingInterfacing!=='none'?
      parts.find(c=>/\binterfacing\b/i.test(c)&&!/\b(?:collar|window|pocket)\b/i.test(c)):undefined);
  if(part){
    const wanted=part.replace(/\b(?:instead of|rather than|not) .*/i,'')
      .replace(/^.*\breplace\b.*\bwith\b/i,'').replace(/^.*\bfrom\b.*\bto\b/i,'');
    if(/\b(?:no|without|remove|drop|omit|skip|unsupported|uninterfaced)\b/i.test(wanted))plan.facingInterfacing='none';
    else if(/\b(?:sew in|non ?fusible|baste|hand sewn)\b/i.test(wanted))plan.facingInterfacing='sew-in';
    else if(/\bfus(?:e[ds]?|ing|ible)\b/i.test(wanted))plan.facingInterfacing='fusible';
    else plan.facingInterfacing=old?.facingInterfacing?.endsWith('sew-in')?'sew-in':'fusible';
    const nonwoven=/\bnon ?woven\b/i.test(wanted)||!/\bwoven\b/i.test(wanted)&&old?.facingInterfacing?.startsWith('nonwoven');
    if(nonwoven&&plan.facingInterfacing!=='none')
      plan.facingInterfacing=plan.facingInterfacing==='sew-in'?'nonwoven-sew-in':'nonwoven-fusible';
  }else if(old?.facingInterfacing)plan.facingInterfacing=old.facingInterfacing;
}
