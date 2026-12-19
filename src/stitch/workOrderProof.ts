import type { AssemblyStep, ConstructionSize, UniversalPatternBundle as Pattern } from '../types/pattern';
import { draftComponents } from '../local/developable/draft';
import { GraphBuilder } from '../local/graphBuilder';
import { instructionAtLevel } from '../local/skillGuide';
import { canonicalJson } from './issue';
import { operationBinding } from './operationBinding';
import { constructionTimeline, copyId, type Timeline } from './timeline';
import { orderAssemblySteps } from './workOrder';

const unsafe='These operations share a sewn layer or need an earlier step. Keep the original sewing order.';
const stale='Rebuild the ordered instructions from the original steps, seams and openings.';
const same=(a:unknown,b:unknown)=>canonicalJson(a)===canonicalJson(b);

// Once two panels are joined, working on one can require access to the
// other. Conservatively treat all copies of the joined panels as one unit.
// A swap is valid only if every pair that changes order is independent.
function checkAccess(original:AssemblyStep[],next:AssemblyStep[],graph:ConstructionSize,actions:Timeline) {
  const connected=new Map<string,Set<string>>();
  const layers=(key:string)=>connected.get(key)??new Set([key]);
  const positions=new Map(next.map((s,i)=>[s.title,i]));
  const resources=original.map((step,index)=>{
    const involved=new Set(step.pieceKeysUsed);
    const joins=graph.joins.filter(j=>j.step===step.title);
    for(const j of joins){involved.add(j.a.piece);involved.add(j.b.piece);}
    for(const o of graph.openings)if(o.step===step.title)for(const r of o.refs)involved.add(r.piece);
    for(const f of graph.finishes)if(f.step===step.title)involved.add(f.ref.piece);
    for(const action of actions.actions)if(action.lessonIndex===index) {
      for(const copy of action.copies)involved.add(copy.piece.pieceKey);
      if(action.opening)involved.add(action.opening.copy.piece.pieceKey);
    }
    const used=new Set([...involved].flatMap(k=>[...layers(k)]));
    for(const j of joins){
      const joined=new Set([...layers(j.a.piece),...layers(j.b.piece)]);
      for(const k of joined)connected.set(k,joined);
    }
    return {position:positions.get(step.title)!,used};
  });
  for(const [i,a] of resources.entries())for(const b of resources.slice(i+1)){
    if(a.position<b.position)continue;
    if(!a.used.size||!b.used.size||[...a.used].some(k=>b.used.has(k)))throw Error(unsafe);
  }
}

// The written order may change, but the executable sewing plan still needs
// every motion, on the same copies, with the same prerequisites and paths.
function checkActions(original:Timeline,next:Timeline) {
  const fault=original.problems[0]??next.problems[0];
  if(fault)throw Error('Verify the sewing actions before moving them. '+fault);
  const steps=new Map(original.list.map(l=>[l.id,l]));
  const seen=new Set<string>();
  for(const lesson of next.list){
    const old=steps.get(lesson.id);
    if(!old||old.title!==lesson.title||!same(old.requires,lesson.requires)||lesson.requires.some(id=>!seen.has(id)))
      throw Error(unsafe);
    seen.add(lesson.id);
  }
  const actions=new Map(original.actions.map(a=>[a.id,a]));
  const done=new Set<string>();
  for(const action of next.actions){
    const old=actions.get(action.id);
    if(!old||done.has(action.id)||action.requires.some(id=>!done.has(id))||
      !same(old.requires,action.requires)||old.kind!==action.kind||old.join?.id!==action.join?.id||
      !same(old.copies.map(copyId),action.copies.map(copyId))||!same(old.paths,action.paths)||
      original.list[old.lessonIndex]?.id!==next.list[action.lessonIndex]?.id)throw Error(unsafe);
    done.add(action.id);
  }
  if(done.size!==original.actions.length||seen.size!==original.list.length)throw Error(unsafe);
}

function verify(pattern:Pattern) {
  const spec=pattern.draftSpec,graph=pattern.constructionGraph?.sizes.find(g=>g.size===pattern.baseSize);
  if(!spec||!graph||spec.constructionId!=='components'||graph.brief.options?.workOrder!==spec.options?.workOrder)
    throw Error(stale);
  // Replay the authored source without the preference. A saved permutation
  // is not its own evidence that an operation can be moved safely.
  const options={...spec.options};
  delete options.workOrder;
  const {bundle,declare}=draftComponents({...spec,options});
  const raw=bundle.techPack.assemblySteps;
  const builder=new GraphBuilder(bundle.pieces,raw,bundle.draftSpec!,pattern.baseSize);
  declare(builder);
  for(const key of ['joins','finishes','openings'] as const)if(!same(builder.data[key],graph[key]))throw Error(stale);
  const ordered=orderAssemblySteps(spec,bundle.pieces,raw);
  const stored=pattern.techPack.assemblySteps;
  if(ordered.length!==stored.length)throw Error(stale);
  for(const [i,step] of ordered.entries()){
    const actual=stored[i];
    const joins=graph.joins.filter(j=>j.step===step.title);
    const keys=new Set([...(step.pieceKeysUsed??[]),...joins.flatMap(j=>[j.a.piece,j.b.piece])]);
    for(const f of graph.finishes)if(f.step===step.title)keys.add(f.ref.piece);
    if(actual.title!==step.title || actual.stepNumber!==i+1 ||
      (actual.sourceInstruction??actual.instruction)!==step.instruction ||
      actual.sourceInstruction!==undefined && actual.instruction!==instructionAtLevel(step.instruction,step.title,pattern.proficiencyLevel) ||
      !same(actual.pieceKeysUsed,[...keys]) || !same(actual.piecesUsed,[...keys].map(k=>builder.p(k).name)) ||
      !same(actual.joinIds,joins.map(j=>j.id)) || !same(actual.binding,operationBinding(step,graph)))throw Error(stale);
  }
  const byTitle=new Map(stored.map(s=>[s.title,s]));
  const original=raw.map((s,i)=>({...byTitle.get(s.title)!,stepNumber:i+1}));
  const before=constructionTimeline({...pattern,techPack:{...pattern.techPack,assemblySteps:original}});
  for(const size of pattern.constructionGraph!.sizes)checkAccess(original,stored,size,before);
  checkActions(before,constructionTimeline(pattern));
}

// Export and guide rendering can ask for the same proof several times.
// Key by all replay inputs so in-place corrections or damage invalidate it.
const checked=new WeakMap<Pattern,{inputs:string}>();
export function workOrderProblem(pattern:Pattern):string|undefined {
  if(pattern.draftSpec?.options?.workOrder===undefined)return;
  const inputs=JSON.stringify([pattern.baseSize,pattern.proficiencyLevel,pattern.draftSpec,
    pattern.pieces,pattern.constructionGraph,pattern.techPack.assemblySteps]);
  if(checked.get(pattern)?.inputs===inputs)return;
  try{verify(pattern);checked.set(pattern,{inputs});}
  catch(error){return error instanceof Error?error.message:stale;}
}
