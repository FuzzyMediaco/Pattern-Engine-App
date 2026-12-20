import type {Concept} from '../atelier/contract';
import type {ProgramTool} from './programSchema';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

// An exact adjustment to an existing closure can keep every control point.
// Only move within the same pair of physical pieces and the same match
// orientation. Never move a named closure, hardware, an anchor or a notch.
export function openingRevision(prompt:string,source?:Concept){
  if(!source||source.tool.method!=='program')return;
  const request=/^(?:please\s+)?(?:increase|extend|decrease|shorten|set|change|resize|reduce|make)\s+(?:only\s+)?(?:(?:the|my|this)\s+)?turning\s+(?:opening|gap)(?:\s+(?:length|size))?\s+(?:to\s+)?(\d+(?:\.\d+)?)\s*(mm|cm|inches|in|inch|["″])\s*[.,!]?(?:\s*keep (?:the rest|everything else|the outline|the size|the shape)(?: unchanged| the same)?[.!]?)?$/i.exec(prompt.trim());
  if(!request)return;
  const length=Number(request[1])*(request[2].toLowerCase()==='mm'?1:request[2].toLowerCase()==='cm'?10:25.4);
  if(length<=0||length>500)return;
  const joins=source.tool.joins??[];
  const gaps=joins.filter(j=>j.gap!=null);
  if(gaps.length!==1||gaps[0].gap===length)return;
  const original=gaps[0];
  const simple=(j:typeof original)=>!j.chain&&!j.notches&&!j.opening&&!j.zip&&j.at==null&&
    (!j.kind||j.kind==='match')&&!j.ratio&&(!j.a.includes('*')&&!j.b.includes('*'))&&
    !j.a.includes('.next.')&&!j.b.includes('.next.');
  if(!simple(original))return;
  const base=(key:string)=>key.slice(0,key.lastIndexOf('.'));
  const eligible=joins.filter(j=>simple(j)&&j.orientation===original.orientation&&
    base(original.a)===base(j.a)&&base(original.b)===base(j.b));
  // Stable order. First preserve the original location, then try other
  // confirmed edge pairs. The compiler walks the curves with the actual
  // allowances, ply thickness, anchors and clearance for every candidate.
  return [original,...eligible.filter(j=>j!==original)].slice(0,12).map(j=>{
    const concept=structuredClone(source);
    const rows=(concept.tool as ProgramTool).joins!;
    delete rows[joins.indexOf(original)].gap;
    rows[joins.indexOf(j)].gap=length;
    return {concept,length,relocated:j!==original};
  });
}

export function verifyOpening(before:Pattern,after:Pattern,requested:number){
  const physical=after.draftSpec?.componentDesign?.joins.filter(j=>j.turningGapMm!=null);
  if(physical?.length!==1||Math.abs(physical[0].turningGapMm!-requested)>.01||
      before.pieces.length!==after.pieces.length||before.pieces.some((p,i)=>{
        const q=after.pieces[i];
        return p.pieceKey!==q.pieceKey||p.cutQty!==q.cutQty||p.pathD!==q.pathD||p.seamAllowancePathD!==q.seamAllowancePathD;
      }))throw Error('Keep the same cutting and stitching outlines and measure the requested turning length.');
}
