import type { AssemblyStep, ConfirmedDraftSpec, PatternPiece, UniversalPatternBundle as Pattern } from '../types/pattern';
import { canonicalJson } from './issue';

type Preference = readonly [string, string];
const command = /^(?:(?:please|then|and)\s+)*(?:sew|stitch|assemble|do|work on|complete|put|move|schedule|prepare|finish|attach)\s+(.+?)\s+(before|after)\s+(.+)$/i;
const keep = /^keep (?:the )?(?:rest(?: of (?:this|the|my) [\w-]+)?|everything else|all other details)(?: unchanged| the same| as is)?$/i;

function subject(text:string) {
  return text.toLowerCase().replace(/["“”]/g,'').replace(/^(?:sewing|stitching|assembling|doing|completing|attaching|working on) /,'')
    .replace(/^(?:the |my )/,'').replace(/\s+/g,' ').trim();
}

// Extract only deliberate sequencing commands. Leave dimensional and material
// edits in the ordinary design path, even when they share the same message.
function requested(text:string) {
  const clauses=text.trim().split(/\.(?=\s|$)|[!?;\n]+|(?:,\s*|\s+and\s+)(?=(?:then |please )?(?:sew|stitch|assemble|move|keep)\b)/i)
    .map(s=>s.trim()).filter(Boolean);
  const requests:Preference[]=[];
  const rest:string[]=[];
  for(const clause of clauses){
    const match=clause.match(command);
    if(!match){rest.push(clause);continue;}
    const a=subject(match[1]), b=subject(match[3]);
    if(!a || !b || a.length>140 || b.length>140 || /\b(?:before|after)\b/.test(a+' '+b))
      throw Error('Name two parts or two step titles and give their sewing order.');
    requests.push(match[2].toLowerCase()==='before'?[a,b]:[b,a]);
  }
  if(requests.length>1)throw Error('Set one pair of sewing operations at a time so I can check the dependencies.');
  return {preference:requests[0] as Preference|undefined,pure:rest.every(c=>keep.test(c))&&requests.length===1,rest};
}

export function onlyWorkOrder(request:string):boolean {
  return requested(request).pure;
}

// Names mentioned only as scheduling targets must not add a new pocket,
// change a lining or override an earlier choice of material.
export function constructionRequest(text:string):string {
  const parsed=requested(text);
  return parsed.preference?parsed.rest.join('. '):text;
}

export function workOrderSpec(spec:ConfirmedDraftSpec,request:string,prior?:ConfirmedDraftSpec):ConfirmedDraftSpec {
  const {preference}=requested(request);
  const related=prior?.constructionId===spec.constructionId && prior?.options?.atelierKind===spec.options?.atelierKind;
  const value=preference?JSON.stringify(preference):spec.options?.workOrder??(related?prior?.options?.workOrder:undefined);
  if(value===undefined)return spec;
  if(spec.constructionId!=='components')
    throw Error('I can only reorder steps when I can verify their independent panel operations.');
  if(typeof value!=='string'||value.length>512)throw Error('Shorten the step titles for the sewing order.');
  if(spec.options?.workOrder===value)return spec;
  return {...spec,options:{...spec.options,workOrder:value}};
}

function preferenceFor(spec:ConfirmedDraftSpec):Preference|undefined {
  const data=spec.options?.workOrder;
  if(data===undefined)return;
  let value:unknown;
  try{value=typeof data==='string'&&data.length<=512?JSON.parse(data):null;}
  catch{throw Error('Restore the two parts selected for the sewing order.');}
  if(!Array.isArray(value)||value.length!==2||value.some(x=>typeof x!=='string'||!x.trim()||x.length>140))
    throw Error('Restore the two parts selected for the sewing order.');
  return [value[0],value[1]];
}

// Independent JavaScript runtimes can differ in the last digits of sampled
// curves. Keep the exact saved points for an order-only edit when every
// path, dimension, copy, label and other value is unchanged. This runs
// before the normal export checks. An actual geometric edit never qualifies.
export function retainOrderGeometry(prior:Pattern,next:Pattern):void {
  if(!next.draftSpec?.options?.workOrder || !prior.validation.passed || !next.validation.passed)return;
  function equivalent(left:unknown,right:unknown,key=''):boolean {
    if(left===right)return true;
    if(typeof left==='number'&&typeof right==='number')
      return (key==='x'||key==='y')&&Math.abs(left-right)<1e-9;
    if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false;
    const a=left as Record<string,unknown>,b=right as Record<string,unknown>;
    return [...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>equivalent(a[k],b[k],k));
  }
  if(equivalent(prior.pieces,next.pieces))next.pieces=structuredClone(prior.pieces);
}

export function verifiedOrderChange(prior:Pattern,next:Pattern,request:string):boolean {
  if(!onlyWorkOrder(request)||!prior.validation.passed||!next.validation.passed||!next.draftSpec)return false;
  const spec=next.draftSpec;
  if(spec.constructionId!=='components'||spec.options?.workOrder!==JSON.stringify(requested(request).preference))return false;
  const old=prior.techPack.assemblySteps, now=next.techPack.assemblySteps;
  if(old.length!==now.length||!old.some((step,i)=>step.title!==now[i].title))return false;
  const expected=orderAssemblySteps(spec,prior.pieces,old);
  const facts=(steps:AssemblyStep[])=>steps.map(s=>[s.stepNumber,s.title,s.sourceInstruction??s.instruction,s.pieceKeysUsed,s.joinIds,s.binding]);
  const operations=(pattern:Pattern)=>pattern.constructionGraph?.sizes.map(g=>[g.size,g.joins,g.finishes,g.openings,g.measures]);
  return !!prior.constructionGraph && canonicalJson(operations(prior))===canonicalJson(operations(next)) &&
    canonicalJson(facts(expected))===canonicalJson(facts(now)) &&
    canonicalJson(prior.pieces)===canonicalJson(next.pieces) &&
    canonicalJson(prior.techPack.notions)===canonicalJson(next.techPack.notions) &&
    canonicalJson(prior.techPack.materials)===canonicalJson(next.techPack.materials);
}

type Group={start:number;end:number};
const words=(value:string)=>value.toLowerCase().replace(/[-·]/g,' ').replace(/\b(?:the|a|an)\b/g,' ')
  .replace(/\b(outer|external|exterior)\b/g,'outside').replace(/\b(inner|internal|interior)\b/g,'inside')
  .replace(/\b(zip|zipped|zippered)\b/g,'zipper').replace(/\b(\w{2,}[^s\W])s\b/g,'$1').replace(/\s+/g,' ').trim();
const key=(g:Group)=>g.start+'-'+g.end;

// A name selects a complete subassembly only when a dedicated part lives
// through a single uninterrupted run. Shared hosts (e.g. a long-lived
// lining panel) supply context, never extra operations to move.
function selectGroup(target:string,pieces:PatternPiece[],steps:AssemblyStep[]):Group {
  const requested=words(target);
  const titles=steps.flatMap((s,i)=>words(s.title)===requested?[i]:[]);
  if(titles.length===1)return {start:titles[0],end:titles[0]};
  const content=requested.split(' ');
  const counts:Record<string,number>={one:1,two:2,both:2,three:3,four:4};
  const qty=Object.hasOwn(counts,content[0])?counts[content[0]]:(/^\d+$/.test(content[0])?Number(content[0]):undefined);
  if(qty!==undefined)content.shift();
  const qualifiers=['inside','outside','left','right'];
  const names=content.filter(x=>!qualifiers.includes(x));
  const groups=new Map<string,Group>();
  for(const piece of pieces) {
    if(qty!==undefined && piece.cutQty!==qty)continue;
    const label=words(piece.name).split(' ');
    if(!names.length || names.some(x=>!label.includes(x)))continue;
    const indices=steps.flatMap((s,i)=>s.pieceKeysUsed?.includes(piece.pieceKey) &&
      s.pieceKeysUsed.length<pieces.length?[i]:[]);
    if(!indices.length || indices.at(-1)!-indices[0]+1!==indices.length)continue;
    const group={start:indices[0],end:indices.at(-1)!};
    const used=new Set(indices.flatMap(i=>steps[i].pieceKeysUsed!));
    const hosts=pieces.filter(p=>used.has(p.pieceKey)&&steps.some((s,i)=>(i<group.start||i>group.end)&&
      s.pieceKeysUsed?.includes(p.pieceKey)&&s.pieceKeysUsed.length<pieces.length));
    if(['inside','outside'].some(side=>content.includes(side)&&!label.includes(side)&&
      (!hosts.length||hosts.some(p=>p.fabricZone!==(side==='inside'?'Lining':'Main')))))continue;
    if(['left','right'].some(side=>content.includes(side)&&!label.includes(side)&&
      !(piece.cutQty===1&&(steps[group.start].sourceInstruction??steps[group.start].instruction).toLowerCase().replaceAll("'",'’').includes('wearer’s '+side+' '))))continue;
    groups.set(key(group),group);
  }
  if(groups.size===1)return [...groups.values()][0];
  // Accept abbreviated step names such as “shell shoulders” only when
  // they identify one unambiguous authored operation.
  if(!groups.size){
    const matches=steps.flatMap((s,i)=>words(s.title).replace(/^(?:join|stitch|sew|prepare|assemble|apply|form) /,'')===requested?[i]:[]);
    if(matches.length===1)return {start:matches[0],end:matches[0]};
  }
  throw Error('I could not identify one complete operation for “'+target+'”. Use the two exact step titles or name the two separate parts.');
}

/** Schedule before the graph is bound, so component program replay, the
 * numbered guide, diagrams and lessons all see the same authored steps.
 * Full graph and physical action dependencies are certified afterwards. */
export function orderAssemblySteps(spec:ConfirmedDraftSpec,pieces:PatternPiece[],steps:AssemblyStep[]):AssemblyStep[] {
  const preference=preferenceFor(spec);
  if(!preference)return steps;
  const [first,last]=preference.map(name=>selectGroup(name,pieces,steps));
  if(first.end<last.start)return steps;
  if(first.start<=last.end)throw Error('Those operations overlap. Keep the steps for each part together.');
  const prefix=steps.slice(0,last.start),a=steps.slice(last.start,last.end+1);
  const middle=steps.slice(last.end+1,first.start),b=steps.slice(first.start,first.end+1);
  const suffix=steps.slice(first.end+1);
  const independent=(left:AssemblyStep[],right:AssemblyStep[])=>{
    const parts=new Set(left.flatMap(s=>s.pieceKeysUsed??[]));
    return right.every(s=>s.pieceKeysUsed?.length && s.pieceKeysUsed.every(k=>!parts.has(k)));
  };
  const fail='These steps use the same part or a prerequisite seam. Keep the original order.';
  if(!independent(a,b) || [...a,...b,...middle].some(s=>!s.pieceKeysUsed?.length) ||
    steps.some(s=>/\bstep\s*#?\d+\b/i.test(s.sourceInstruction??s.instruction)))throw Error(fail);
  const canAdvance=independent(middle,b),canDelay=independent(middle,a);
  if(!canAdvance&&!canDelay)throw Error(fail);
  const changed=canAdvance&&canDelay?[...b,...middle,...a]:canAdvance?[...b,...a,...middle]:[...middle,...b,...a];
  return [...prefix,...changed,...suffix].map((s,i)=>({...s,stepNumber:i+1}));
}
