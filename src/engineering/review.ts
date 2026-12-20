import type {UniversalPatternBundle as Pattern,Point2D} from '../types/pattern';
import {cordMeasurements} from './drawcord';
import {lapDimensions} from './wrapClosure';
import {sewingEvidence} from '../ai/sewingEvidence';
import {constructionDifference} from './difference';
import {turnedPair} from '../stitch/assurance';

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

// A truncated join sample can hide an entire interface. In a dense
// assembly keep the complete adjacency table whenever it fits, with
// one indexed row per pair of masters and counts of physical joins.
function seamMap(result:Pattern){
  const graph=result.constructionGraph?.sizes.find(g=>g.size===result.baseSize);
  if(!graph||!graph.joins.length)return;
  const index=new Map(result.pieces.map((p,i)=>[p.pieceKey,i+1]));
  const pairs=new Map<string,number[]>();
  for(const join of graph.joins){
    const a=index.get(join.a.piece),b=index.get(join.b.piece);
    if(!a||!b)return;
    const i=Math.min(a,b),j=Math.max(a,b),key=i+'-'+j;
    const row=pairs.get(key)??[i,j,0];
    row[2]++;
    pairs.set(key,row);
  }
  return [...pairs.values()];
}

// Compare stitch and cutting bounds in one coordinate system. A turned
// edge projects outside the finished silhouette. Do not ask a vision model
// to guess that hidden material from a shaded garment thumbnail.
function measuredEdges(result:Pattern){
  const d=result.draftSpec?.componentDesign;
  if(!d?.drafting||result.pieces.length>6)return;
  function bounds(points:Point2D[]){
    if(!points.length)return;
    const x=points.map(p=>p.x),y=points.map(p=>p.y);
    return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)].map(v=>+v.toFixed(2));
  }
  const edges=result.pieces.map(p=>{
    const rows=d.finishes.filter(f=>f.edge.panel===p.pieceKey);
    const treatment=[...new Set(rows.map(f=>
      [f.edge.edge+(f.edge.through?':'+f.edge.through:''),f.treatment,f.allowanceMm??''].join(' ')))];
    return {id:p.pieceKey,stitch:bounds(p.verticesMm),cut:bounds(p.seamAllowanceVerticesMm??[]),treatment};
  });
  return JSON.stringify(edges).length<=1100?edges:undefined;
}

export function reviewPacket(result:Pattern,message:string){
  const joins=result.constructionGraph?.sizes.find(g=>g.size===result.baseSize)?.joins.length??0;
  const inventory=result.pieces.map(p=>[p.name,p.cutQty]);
  const notions=result.techPack.notions.map(n=>[n.item,n.quantity]);
  const d=result.draftSpec?.componentDesign;
  const rows=d&&lapDimensions(d);
  const closed=rows?.length?{fastenedRims:rows.slice(0,4)}:{};
  const links=seamMap(result);
  const dyes=Object.fromEntries(Object.entries(result.draftSpec?.options??{}).filter(([k,v])=>
    /^shade[A-Z]/.test(k)&&typeof v==='string'&&v.length<=24));
  if(d?.undersideColor&&result.draftSpec?.options?.atelierKind==='program'){
    if(result.pieces.some(p=>p.fabricZone==='Contrast'))dyes.shadeContrast=d.undersideColor;
    else if(result.pieces.some(p=>p.fabricZone==='Lining'))dyes.shadeLining??=d.undersideColor;
  }
  const dyeInfo=Object.keys(dyes).length?{dyes}:{};
  const binding=result.techPack.notions.find(n=>n.item==='Bias binding');
  const cord=d?.drafting?.drawcord;
  const channel=cord?{drawcord:{...cordMeasurements(cord),
    path:'One continuous strip. Inset placement guides plus unmarked crossings over joins equal the finished coverage. Only the outlet is open.',
    display:'Fully released. Gathered fit is unverified.'}}:{};
  const measured={...(binding&&d?.drafting?{binding:{calculation:binding.spec,stock:binding.quantity}}:{}),...channel};
  // The concept envelope has a required third axis even for 2D panels.
  // Report the actual stock, shape landmarks and access for a checked
  // perimeter pair. Never convert its display extent into padded thickness.
  const turned=d&&turnedPair(d)&&result.pieces.length===2?
    {turnedSheet:{
      plies:result.pieces.map(p=>[p.pieceKey,p.fabricZone,p.cutQty]),
      turningGapsMm:d.joins.flatMap(j=>j.turningGapMm?[j.turningGapMm]:[]),
      fill:false,depthRole:'design parameter, no spacer or gusset',
      outlineAtEighthsMm:crossSections(result.pieces[0].verticesMm)
    }}:{};
  const shape={inventory,...measured,joins,...closed,...dyeInfo,...turned,edgesMm:measuredEdges(result)};
  const details={...shape,notions,designerMessage:message};
  const mechanisms=result.draftSpec?.stitch;
  // Omission is explicit, so a reviewer cannot interpret an elided list as
  // proof that a closure or other notion has not been specified.
  const info={...channel,...closed,...turned,inventoryCount:inventory.length,notionCount:notions.length,joins,partial:true};
  const full=sewingEvidence(result);
  for(const option of [
    {...details,mechanisms,review:full,links},
    {...details,mechanisms,links},{...details,links},{...shape,notions,links},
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
