import {outlinePenalty} from './reference';
import {programTool} from './programSchema';
import {constructionDifference} from './difference';
import type {Concept} from '../atelier/contract';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

// Alternatives share the maker's concept, dimensions, features and fabrics.
// Only the piece topology can change. A broken alternative must not invalidate a
// good primary program, or remove the requirement that caused the failure.
export function optionFor(primary:Concept,serialized:string):Concept {
  if(primary.tool.method!=='program'||serialized.length>6400)throw Error('Only vary a panel program.');
  const raw=JSON.parse(serialized);
  if(!raw || Array.isArray(raw)||typeof raw!=='object')throw Error('Expected panel definitions.');
  const tool=programTool.parse({method:'program',...raw});
  if(!!tool.fill!==!!primary.tool.fill)throw Error('Preserve the internal filling.');
  const kinds=(t:typeof tool)=>t.features?.map(f=>f.kind+(f.kind==='tab'?'/'+f.fastener:'')).sort()??[];
  const have=kinds(tool);
  for(const kind of kinds(primary.tool)){
    const at=have.indexOf(kind);
    if(at<0)throw Error('Restore the '+kind+' feature.');
    have.splice(at,1);
  }
  return {...primary,tool};
}

type Candidate={result:Pattern,index:number};
const area=(vertices:{x:number;y:number}[])=>Math.abs(vertices.reduce((s,p,i)=>{
  const q=vertices[(i+1)%vertices.length];
  return s+p.x*q.y-p.y*q.x;
},0))/2;

// Scores are explicit tradeoffs, never probabilities or a fit certificate.
// Only candidates which have already passed the independent checks compete.
export function tradeoffs(pattern:Pattern,request:string,observations:string[]){
  const pieces=pattern.pieces,g=pattern.constructionGraph?.sizes[0];
  const joins=g?.joins.length??0;
  const novice=/\b(beginner|novice|new (?:sewer|to sewing)|inexperienced|first time)\b/i.test(request);
  const unique=pieces.length;
  let stock=0,cloth=0;
  for(const p of pieces){
    const w=p.verticesMm.map(v=>v.x), h=p.verticesMm.map(v=>v.y);
    stock+=p.cutQty*(Math.max(...w)-Math.min(...w))*(Math.max(...h)-Math.min(...h));
    cloth+=p.cutQty*area(p.verticesMm);
  }
  const loss=stock>0?Math.max(0,1-cloth/stock):0;
  const openings=g?.openings?.length??0;
  // A front-view outline can suggest proportions. Never treat its pixels as
  // calibrated mm or compare a side image with an unrelated cut.
  const faces=pieces.filter(p=>p.fabricZone==='Main'&&p.widthMm<6*p.heightMm&&p.heightMm<6*p.widthMm);
  const face=(faces.length?faces:pieces).reduce((best,p)=>!best||area(p.verticesMm)>area(best.verticesMm)?p:best,pieces[0]);
  const shape=face?outlinePenalty(observations,face.verticesMm):0;
  const burden=joins+unique*.75;
  const score=+((novice?2:1)*burden+loss*7+shape*14-Math.min(openings,1)).toFixed(3);
  return {score,joins,unique,openings,offcutPct:Math.round(100*loss),shape};
}
export function rankCandidates<T extends Candidate>(rows:T[],request:string,observations:string[]){
  const distinct:T[]=[];
  for(const row of rows){
    if(distinct.every(d=>constructionDifference(d.result,row.result,true).changed))distinct.push(row);
  }
  return distinct.map(row=>({row,metrics:tradeoffs(row.result,request,observations)}))
    .sort((a,b)=>a.metrics.score-b.metrics.score||a.row.index-b.row.index);
}

// Score orders the work. It cannot overrule an unsolved seam graph. Only
// prepare the next candidate if the preferred one cannot be assembled.
// Each discarded result is still measured and reported to the maker's log.
export async function selectAssembled<T extends Candidate>(
  ranked:{row:T}[], signal:AbortSignal, note:(reason:string)=>void,
) {
  if(!ranked.length)throw Error('Supply a complete panel network before comparing assembly.');
  const {prepareAssembly,assemblyStatus}=await import('../utils/assemblyPreview');
  signal.throwIfAborted();
  let fallback:{row:T;assembly:ReturnType<typeof assemblyStatus>}|undefined;
  for(const {row} of ranked){
    await prepareAssembly(row.result,signal);
    signal.throwIfAborted();
    const assembly=assemblyStatus(row.result);
    if(assembly.kind==='sewn'&&!assembly.defects?.length)return {row,assembly};
    if(ranked.length>1)note('Option '+(row.index+1)+' · '+assembly.reason);
    if(!fallback||fallback.assembly.kind==='unavailable'&&assembly.kind==='technical')
      fallback={row,assembly};
  }
  // Caller holds the draft pending a sound pose. A technical layout is not
  // eligible to enter the assembled review path.
  return fallback!;
}
