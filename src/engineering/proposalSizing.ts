import type {ProgramTool} from './programSchema';
import type {Concept,Locks} from '../atelier/contract';
import {DraftConstraint} from './diagnostic';
import {completeProposal} from './finishProposal';
import {layerDepth,minimumHem} from './turnDepth';

type Proposal=Concept & {tool:ProgramTool};

import {axis,matched,asksForFit} from './fitSeams';

// Protect explicitly specified hem depths and all previous revisions.
// The finishing turn is outside the stitch line. It never enlarges a body.
function fitTurnUps(t:ProgramTool,allowance:number,request:string,notes:string[]){
  if(/\b(?:allowances?|hems?|turn[- ]?ups?)\b/i.test(request)&&/\d|\b(?:narrow|tiny|half|quarter|inch|centimet\w*|millimet\w*)\b/i.test(request))return;
  for(const f of t.finishes??[]){
    if(f.how!=='hem'||typeof f.allowance==='string')continue;
    const p=t.panels.find(p=>p.id===f.edge.split('.')[0]);
    if(!p||p.shape)continue;
    let stack=0;
    for(const l of t.features??[]){
      if(l.panel&&l.panel!==p.id)continue;
      if(l.kind==='lining'||l.kind==='padding'||l.kind==='interfacing'){
        if(typeof l.thicknessMm==='string')return;
        stack+=layerDepth(l.kind,l.thicknessMm);
      }
    }
    const required=minimumHem(stack);
    if((f.allowance??allowance)>=required||required>35)continue;
    f.allowance=required;
    notes.push('Allowed '+required+' mm on '+f.edge+' to turn the hem without reducing the finished size.');
  }
}

function freeDimension(c:Proposal,e:unknown,locks:Locks,request:string){
  if(!(e instanceof DraftConstraint))return;
  const {index,operation,constraint,rails}=e.report;
  if(index===undefined||operation!=='join'||constraint!=='length'||rails.length!==2)return;
  const j=c.tool.joins?.[index];
  if(!j||!matched(j)||j.chain||j.notches||j.zip!==undefined||j.gap!==undefined||j.opening!==undefined)return;
  const [x,y]=rails.map(r=>r.finishedMm);
  if(Math.abs(x-y)>.2*Math.min(x,y))return;
  const options=[];
  for(const [i,ref] of [j.a,j.b].entries()){
    const p=c.tool.panels.find(p=>p.id===ref.split('.')[0]);
    if(!p||p.id===rails[1-i].handle.split('.')[0]||asksForFit(p))continue;
    const k=axis(p,ref);
    if(k===undefined)continue;
    const v=p.size![k];
    if(typeof v!=='number'||Math.abs(rails[i].rawMm-v)>.001||
      [c.width,c.height,c.depth,...Object.values(locks)].some(n=>Math.abs(n-v)<.1))continue;
    // Be conservative even with unit-free or shorthand measurements.
    if([...request.matchAll(/\d+(?:\.\d+)?/g)].some(([s])=>[1,10,25.4,1000].some(f=>Math.abs(+s*f-v)<.5)))continue;
    options.push({p,k,ref,mate:rails[1-i]});
  }
  return options.length===1?options[0]:undefined;
}

/** Transactional, one optional retry. Only an unambiguous unanchored literal
 * on an initial generated proposal is eligible. Never change the caller's
 * program or notes if revalidation fails. */
export function sizeProposal(c:Proposal,locks:Locks,request:string,allowance:number,notes:string[],initial:boolean){
  const t=c.tool;
  if(!initial||t.groups?.length||t.methods?.length||t.calls?.length||t.constraints?.length||t.variables?.length)
    return completeProposal(c,locks,request,allowance,notes,initial);
  const edits:string[]=[];
  const trial=structuredClone(c);
  fitTurnUps(trial.tool,allowance,request,edits);
  function issue(proposal:Proposal){
    const changes:string[]=[];
    const design=completeProposal(proposal,locks,request,allowance,changes,true);
    Object.assign(c.tool,proposal.tool);
    notes.push(...edits,...changes);
    return design;
  }
  try{return issue(structuredClone(trial))}catch(e){
    const edit=freeDimension(trial,e,locks,request);
    if(!edit)throw e;
    edit.p.size![edit.k]='fit()';
    edits.push('Matched '+edit.ref+' to '+edit.mate.handle+' at '+edit.mate.finishedMm+' mm. Resizing now walks this seam again.');
    try{return issue(trial)}catch{throw e}
  }
}
