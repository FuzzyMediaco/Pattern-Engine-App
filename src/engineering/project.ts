import {z} from 'zod';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';
import type {Locks,Revision} from '../atelier/contract';
import {issueCode,canonicalJson,paperFacts} from '../stitch/issue';
import {inventory} from '../stitch/assurance';
import {measureRef} from '../local/graphBuilder';

const key=z.string().min(1).max(600);
const value=z.number().finite().min(-30000).max(30000);
const fact=z.object({id:key,scope:z.enum(['body','design','finished','component','cut']),target:value,
  source:z.enum(['confirmed','sample','derived']),locked:z.boolean(),tolerance:z.number().nonnegative().max(100).optional()}).strict();
export const jobPhase=z.enum(['plan','inspect','solve','repair','verify','issue']);
export const entrySchema=z.object({phase:jobPhase,call:z.number().int().min(0).max(32),result:z.string().max(200)}).strict();
export const recordSchema=z.object({
  version:z.literal(3), units:z.literal('mm'), request:z.uuid(), brief:z.string().max(1500),
  state:z.enum(['working','issued']), pose:z.enum(['sewn','technical','unavailable','pending']),
  issue:z.string().max(60), paper:key.optional(), measurements:z.array(fact).max(512),
  parts:z.array(z.object({id:key,material:key,quantity:z.number().int().positive(),copies:z.array(key).max(512),
    fold:z.boolean(),mirror:z.boolean()}).strict()).max(512),
  evidence:z.array(z.object({requirement:key,parts:z.array(key).max(512),joins:z.array(key).max(2048),
    actions:z.array(z.number().int()).max(300)}).strict()).max(512),
  items:z.array(z.object({anchor:key,copies:z.array(key).max(4096)}).strict()).max(512).optional(),
  checks:z.array(z.object({kind:key,part:key,fromMm:value,toMm:value,clearanceMm:value}).strict()).max(128).optional(),
  history:z.array(entrySchema).max(48), parentIssue:key.optional()
}).strict();
export type ProjectRecord=z.infer<typeof recordSchema>;
export type ProjectEvent=z.infer<typeof entrySchema>;
export const turnKind=z.enum(['new','question','alternative','correction','edit']);
export function intentOf(text:string,prior:boolean):z.infer<typeof turnKind>{
  if(/^(?:please\s+)?(?:what (?:is|are|does|should|do|size|fabric)|why (?:is|are|did)|how (?:do|much|many|can|should)|can you explain|explain|where (?:is|do))\b/i.test(text.trim())&&!/\b(?:wrong|isn.t|that.s not|what the)\b/i.test(text))return 'question';
  if(!prior)return 'new';
  if(/\b(?:different|alternative|another|new take|redo|try again|don.t like)\b/i.test(text))return 'alternative';
  if(/\b(?:wrong|not what|that.s not|doesn.t look|fix|missing|instead|forgot|what the)\b/i.test(text))return 'correction';
  return 'edit';
}

// The original graph stays authoritative. Copies and requirement references
// point into that graph without serializing geometry a second time.
function inventoryFor(p:Pattern,locks:Locks){
  const s=p.draftSpec;
  const size=p.constructionGraph?.sizes[0];
  const parts=p.pieces.map(piece=>({id:piece.pieceKey,material:piece.materialSpec||piece.materialGroup||piece.fabricZone,
    quantity:piece.cutQty,fold:piece.cutOnFold,mirror:piece.mirror,copies:Array.from({length:piece.cutQty},(_,i)=>piece.pieceKey+'#'+(i+1))}));
  const measurements:ProjectRecord['measurements']=[];
  for(const k of ['width','height','depth'] as const){
    const target=locks[k]??s?.scaleMm[k];
    if(target!=null)measurements.push({id:k,scope:'design',target,source:locks[k]!=null?'confirmed':'sample',locked:locks[k]!=null});
  }
  for(const [k,target] of Object.entries(s?.measurements??{})){
    const locked=!!s?.cloudDesign?.garmentMeasuredFields?.some(id=>id===k)||String(s?.options?.confirmedFields??'').split(',').includes(k);
    measurements.push({id:'body/'+k,scope:'body',target,source:locked?'confirmed':'sample',locked});
  }
  const evidence:ProjectRecord['evidence']=[];
  const links=(id:string,ids:string[])=>{
    const active=new Set(ids);
    const seams=(size?.joins??[]).filter(j=>active.has(j.a.piece)||active.has(j.b.piece));
    const associated=new Set(seams.map(j=>j.id));
    const actions=p.techPack.assemblySteps.filter(s=>s.pieceKeysUsed?.some(x=>active.has(x))||s.joinIds?.some(x=>associated.has(x))||seams.some(j=>j.step===s.title)).map(s=>s.stepNumber);
    evidence.push({requirement:id,parts:[...active],joins:[...associated].slice(0,2048),actions});
  };
  for(const [i,m] of (size?.measures??[]).entries()){
    if(measurements.length>=512||evidence.length>=440)break;
    const id='measure/'+i+'/'+m.label.slice(0,500);
    measurements.push({id,scope:'finished',target:m.targetMm,source:'derived',locked:false});
    links(id,m.span?[m.span.piece]:m.terms.map(t=>t.ref.piece));
  }
  for(const part of parts)if(evidence.length<512)links('cut/'+part.id,[part.id]);
  return {parts,measurements,evidence};
}

// Resolve actual item boundaries from the seam graph, including repeated
// copies and separately worn layers. Names are never used as a classifier.
export function itemEvidence(p:Pattern){
  const graph=p.constructionGraph?.sizes[0];
  const handle=(id:string,n:number)=>id+'#'+(n+1);
  const copies=p.pieces.flatMap(c=>Array.from({length:c.cutQty},(_,i)=>handle(c.pieceKey,i)));
  const edges=new Map(copies.map(id=>[id,new Set<string>()]));
  for(const {a,b} of graph?.joins??[]){
    const x=handle(a.piece,a.copy),y=handle(b.piece,b.copy);
    if(!edges.has(x)||!edges.has(y))continue;
    edges.get(x)!.add(y);edges.get(y)!.add(x);
  }
  const seen=new Set<string>();
  const items=[];
  const anchors=(graph?.separateItems??[]).map(r=>handle(r.piece,r.copy));
  for(const anchor of [copies[0],...anchors,...copies]){
    if(!anchor||!edges.has(anchor)||seen.has(anchor))continue;
    const group=[anchor];
    seen.add(anchor);
    for(const part of group)for(const neighbour of edges.get(part)!)if(!seen.has(neighbour)){
      seen.add(neighbour);group.push(neighbour);
    }
    items.push({anchor,copies:group.sort()});
  }
  const checks=(p.draftSpec?.componentDesign?.motion??[]).map(m=>({
    kind:m.kind,part:handle(m.panel,m.copy),fromMm:m.minMm,toMm:m.maxMm,clearanceMm:m.clearanceMm
  }));
  return {items,checks};
}

export function buildRecord(p:Pattern,meta:Revision,request:string,brief:string,state:ProjectRecord['state'],
  pose:ProjectRecord['pose'],history:ProjectEvent[],prior?:Pattern):ProjectRecord{
  return recordSchema.parse({version:3,units:'mm',request,brief,state,pose,history:history.slice(-48),
    issue:issueCode(p),paper:paperFacts(p),parentIssue:prior?.atelier?.record?.issue,...inventoryFor(p,meta.locks),...itemEvidence(p)});
}

// Older v1/v2 projects stay readable. Derive a record in memory only, never
// change a saved file until the maker edits it.
export function projectRecord(p:Pattern){
  if(!p.atelier)return;
  return p.atelier.record??buildRecord(p,p.atelier,p.atelier.project,p.atelier.turns.find(x=>x.by==='maker')?.text??'',
    p.atelier.check?.verdict==='revise'?'working':'issued','pending',[]);
}
export function projectProblems(p:Pattern){
  const m=p.atelier,r=m?.record;
  if(r?.pose==='unavailable'||r?.pose==='technical')return ['Review the unresolved assembly before cutting. The pieces remain available in Pattern.'];
  if(m?.check?.verdict==='revise'||r?.state==='working')return ['This working draft needs a correction before cutting. Open the last accepted revision or revise it.'];
  if(!r||!m)return [];
  // Import can rename the project to avoid a duplicate ID. Only normalize
  // that system suffix, retaining the source title for paper comparison.
  const title=p.title.replace(/(?: \(copy\))+$/,'');
  const same=r.issue===issueCode(p)||title!==p.title&&r.issue===issueCode({...p,title});
  if(!same || (r.paper!==undefined && r.paper!==paperFacts(p)))return ['The pieces, supplies or directions changed after review. Rebuild this revision before cutting.'];
  if(r.items||r.checks){
    const proof=itemEvidence(p);
    if(canonicalJson(proof)!==canonicalJson({items:r.items,checks:r.checks}))
      return ['The item connections or hardware positions changed after review. Rebuild the draft before cutting.'];
  }
  const actual=inventoryFor(p,m.locks);
  if(canonicalJson(actual)!==canonicalJson({parts:r.parts,measurements:r.measurements,evidence:r.evidence}))
    return ['The saved measurements or seam references have changed. Rebuild the project before printing.'];
  return [];
}

export function inspectDraft(p:Pattern){
  const g=p.constructionGraph?.sizes[0];
  const pieces=new Map(p.pieces.map(x=>[x.pieceKey,x]));
  const joins=g?.joins.map(j=>{
    const a=measureRef(j.a,pieces.get(j.a.piece)!), b=measureRef(j.b,pieces.get(j.b.piece)!);
    return [j.id,j.a.piece,j.b.piece,+a.toFixed(2),+b.toFixed(2),j.mechanics??'match',j.easeRatio];
  })??[];
  const mm=(n:number)=>Math.round(n*100)/100;
  const finish=g?.measures.map(d=>{
    const part=d.span&&pieces.get(d.span.piece);
    const axis=d.span?.axis==='width'?'x':'y';
    const sizes=part?.verticesMm.map(v=>v[axis]);
    const actual=sizes?Math.max(...sizes)-Math.min(...sizes):
      d.terms.reduce((s,t)=>s+measureRef(t.ref,pieces.get(t.ref.piece)!)*(t.factor??1),0);
    return [d.label,mm(actual),mm(d.targetMm),d.comparison];
  })??[];
  const openings=g?.openings.map(op=>{
    const segments=op.refs.map(ref=>measureRef(ref,pieces.get(ref.piece)!));
    return {name:op.label,totalMm:mm(segments.reduce((a,b)=>a+b,0)),minimumMm:mm(op.minimumMm),
      segmentsMm:segments.slice(0,16).map(mm),step:op.step};
  })??[];
  const verified=p.draftSpec?.componentDesign?.drafting;
  const intervals=verified?.inspection?.flatMap(part=>part.intervals.slice(0,12).map(d=>[part.panel,d.name,mm(d.mm),mm(d.foldedMm)]));
  return {parts:p.pieces.map(c=>[c.pieceKey,c.cutQty,c.fabricZone,+c.widthMm.toFixed(1),+c.heightMm.toFixed(1)]),
    features:inventory(p.draftSpec?.stitch),seams:joins,openings,finish,intervals,
    steps:p.techPack.assemblySteps.map(a=>[a.stepNumber,a.title])};
}

// Always transmit the complete length across consecutive segments before
// individual seam samples. Truncating the join list once made a 220 mm
// multi-part opening look like a 35 mm waistband slit.
export function inspectionText(p:Pattern,selected?:string){
  const d=inspectDraft(p);
  const order=<T extends unknown[]>(rows:T[])=>selected?[...rows].sort((a,b)=>Number(b.includes(selected))-Number(a.includes(selected))):rows;
  const spec=p.draftSpec;
  const body=spec?.measurements;
  const waistToFloor=body?.waistToFloor;
  const hem=d.finish.find(m=>/waist to finished hem/i.test(String(m[0])))?.[1];
  const landmarks=typeof hem==='number'&&typeof waistToFloor==='number'?
    {waistToKneeMm:body?.waistToKnee,waistToFloorMm:waistToFloor,finishedHemAboveFloorMm:Math.round(waistToFloor-hem),
      profile:String(spec?.options?.confirmedFields??'').split(',').includes('waistToFloor')?'measured':'sample'}:undefined;
  const {items,checks}=itemEvidence(p);
  const core={selected,landmarks,items:items.slice(0,8).map(i=>[i.anchor,i.copies.length]),travel:checks.slice(0,8),partCount:d.parts.length,seamCount:d.seams.length,features:d.features,
    openings:d.openings.slice(0,8),finishedMm:d.finish.slice(0,12)};
  for(const n of [20,10,5,2,0]){
    const report=JSON.stringify({...core,parts:order(d.parts).slice(0,n*2),seams:order(d.seams).slice(0,n),
      intervals:order(d.intervals??[]).slice(0,n),partial:n<Math.max(d.parts.length/2,d.seams.length)});
    if(report.length<=3400)return report;
  }
  return JSON.stringify({landmarks,partCount:d.parts.length,seamCount:d.seams.length,partial:true,
    openings:d.openings.slice(0,6).map(o=>[o.name.slice(0,60),o.totalMm,o.minimumMm]),finishedMm:d.finish.slice(0,6).map(r=>[String(r[0]).slice(0,60),...r.slice(1)])});
}
