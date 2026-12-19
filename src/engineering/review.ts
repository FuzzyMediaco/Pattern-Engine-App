import type {UniversalPatternBundle as Pattern,Point2D} from '../types/pattern';
import {lapDimensions} from './wrapClosure';
import {sewingEvidence} from '../ai/sewingEvidence';
import {constructionDifference} from './difference';

// Sample the first and last intersection of a vertical line with the actual
// stitch polygon. Profiles are relative to its uppermost point in mm. The
// reference frame is never a screen crop, shadow or a seam-allowance box.
export function crossSections(points:Point2D[]){
  if(points.length<3)return;
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys);
  const width=right-left;
  if(width<.001)return;
  const samples=Array.from({length:7},(_,j)=>{
    const x=left+width*(j+1)/8;
    let lo=Infinity,hi=-Infinity;
    for(let k=0;k<points.length;k++){
      const a=points[k],b=points[(k+1)%points.length];
      if((a.x<=x)===(b.x<=x))continue;
      const y=a.y+(x-a.x)*(b.y-a.y)/(b.x-a.x);
      lo=Math.min(lo,y);hi=Math.max(hi,y);
    }
    return [lo,hi].map(y=>Number.isFinite(y)?+(y-top).toFixed(2):null);
  });
  return {upper:samples.map(s=>s[0]),lower:samples.map(s=>s[1])};
}
export function comparisonReport(current:Pattern,previous?:Pattern){
  if(!previous)return;
  const before=previous.draftSpec,after=current.draftSpec;
  const delta=constructionDifference(previous,current);
  const profiles=[];
  if(after?.componentDesign?.drafting){
    const old=new Map(previous.pieces.map(p=>[p.pieceKey,p]));
    for(const p of current.pieces){
      const prior=old.get(p.pieceKey);
      if(!prior)continue;
      const a=crossSections(prior.verticesMm),b=crossSections(p.verticesMm);
      if(JSON.stringify(a)!==JSON.stringify(b))profiles.push({piece:p.pieceKey,accepted:a,proposed:b});
      if(profiles.length===3)break;
    }
  }
  const compact=(spec:typeof before)=>spec&&{
    designMm:spec.scaleMm,summary:spec.targetDimensionsSummary.slice(0,260),
    landmarks:spec.options?.landmark,
    opening:spec.componentDesign?.motion?.map(m=>[m.kind,m.maxMm]).slice(0,4)};
  return {accepted:compact(before),proposed:compact(after),delta,profilesAtEighthsMm:profiles};
}

export function reviewPacket(result:Pattern,message:string){
  const joins=result.constructionGraph?.sizes[0]?.joins.length??0;
  const inventory=result.pieces.map(p=>[p.name,p.cutQty]);
  const notions=result.techPack.notions.map(n=>[n.item,n.quantity]);
  const d=result.draftSpec?.componentDesign;
  const rows=d&&lapDimensions(d);
  const closed=rows?.length?{fastenedRims:rows.slice(0,4)}:{};
  const shape={inventory,joins,...closed};
  const details={...shape,notions,designerMessage:message};
  const mechanisms=result.draftSpec?.stitch;
  // Omission is explicit, so a reviewer cannot interpret an elided list as
  // proof that a closure or other notion has not been specified.
  const info={...closed,inventoryCount:inventory.length,notionCount:notions.length,joins,partial:true};
  const full=sewingEvidence(result);
  for(const option of [
    {...details,mechanisms,review:full},{...details,mechanisms},details,
    {...shape,notions},{...shape,...info,notions:notions.map(v=>v[0])},
    {...info,notions,inventory:inventory.slice(0,8)},{...info,notions:notions.slice(0,8)},
    info
  ]){
    const json=JSON.stringify(option);
    if(json.length<=3000)return json;
  }
  throw Error('The design could not be summarized for review.');
}
