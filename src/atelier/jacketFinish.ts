import type {GarmentMeasurements,GarmentPlan} from '../ai/garmentPlan';
import {change,cleanLength} from '../stitch/changes';
import type {UnitSystem} from '../types/pattern';
import {exact} from './bomberTrim';

const pleat='(?:(?:cent(?:er|re) )?back (?:lining )?(?:ease )?|lining (?:back )?(?:ease )?|ease )pleat';
const bars='(?:pocket )?bar ?tacks?(?: length)?';

// Intake means the extra flat width, twice the depth of the finished tuck.
// Keep these dimensions in the saved proposal so a subsequent fit edit can
// reproduce the cut without interpreting the original prose again.
export function jacketFinish(shape:GarmentPlan,body:GarmentMeasurements,text:string,units:UnitSystem,old?:GarmentPlan){
  const request=cleanLength(text).replace(/([a-z])-(?=[a-z])/gi,'$1 ');
  const mentioned=(names:string)=>new RegExp('\\b(?:'+names+')\\b','i').test(request);
  const omitted=(names:string)=>mentioned('(?:without|remove|no|omit) (?:the |a )?(?:'+names+')');
  const defaultEase=Math.max(24,Math.min(44,2*Math.round(body.bust*.016)));
  const priorEase=old?.lining==='unlined'||old?.backPleatMm===0&&mentioned(pleat)?undefined:old?.backPleatMm;
  const dimension=(source:string,names:string,previous:number|undefined)=>
    (previous===undefined?undefined:change(source,names,previous,units))??exact(source,names,units);
  const depth=dimension(request,pleat+' depth|deep '+pleat,priorEase===undefined?undefined:priorEase/2);
  const specified=depth===undefined?dimension(request,pleat+'(?: intake)?',priorEase):depth*2;
  const remove=omitted(pleat);
  if(shape.lining==='unlined'&&mentioned(pleat)&&!remove)throw Error('Choose a lined jacket for a back lining pleat.');
  const amount=remove||shape.lining==='unlined'?0:specified??priorEase??defaultEase;
  if(amount!==0&&(amount<12||amount>80))throw Error('Use 12–80 mm total extra width for the back lining pleat, or omit it.');
  // A saved project may predate one or all of these details. Applying a
  // trim edit must not add a new cut or sewing operation as a side effect.
  const previous=old?.style==='bomber'?old:undefined;
  if(!previous||previous.backPleatMm!==undefined||mentioned(pleat))shape.backPleatMm=amount;
  if(!previous||previous.neckStaystitch!==undefined||mentioned('stay ?stitch(?:ing)?'))
    shape.neckStaystitch=omitted('(?:neck(?:line)? )?stay ?stitch(?:ing)?')?false:
    mentioned('stay ?stitch(?:ing)?')||old?.neckStaystitch!==false;
  const finish='(?:front |separating )?(?:zipper|zip) top ?stitch(?:ing)?|front (?:edge )?top ?stitch(?:ing)?';
  const offset=omitted(finish)?0:dimension(request,finish,old?.zipperTopstitchMm)??old?.zipperTopstitchMm??6;
  if(offset!==0&&(offset<2||offset>12))throw Error('Topstitch 2–12 mm from the front zipper edge, or omit the stitching.');
  if(!previous||previous.zipperTopstitchMm!==undefined||mentioned(finish))shape.zipperTopstitchMm=offset;
  if(shape.pockets!=='none'&&(!previous||previous.pockets==='none'||previous.pocketTackMm!==undefined||mentioned(bars))){
    // A count of bar tacks is not a length. Keep the default unless the
    // maker supplies a size or a named edit.
    const size=request.replace(/\b\d+\s+(?=(?:pocket )?bar ?tacks\b)/gi,'');
    const tack=dimension(size,bars,old?.pocketTackMm)??old?.pocketTackMm??10;
    if(tack<5||tack>18)throw Error('Choose 5–18 mm for the length of a pocket bar tack.');
    shape.pocketTackMm=tack;
  }
}
