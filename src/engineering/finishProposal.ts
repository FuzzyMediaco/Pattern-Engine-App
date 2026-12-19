import {repairFaces} from './repairFaces';
import {compileProgram} from './programCompile';
import type {ProgramTool} from './programSchema';
import {DraftConstraint} from './diagnostic';
import {sampleGeometry} from '../local/developable/geometry';
import type {Concept,Locks} from '../atelier/contract';
import type {Design} from '../local/developable/design';

type Proposal=Concept & {tool:ProgramTool};
type Join=NonNullable<ProgramTool['joins']>[number];
// These are recorded *edits to the proposed program*. They do not run on
// imported, previously issued, hand-authored or manually patched geometry.
// Every proposed change goes back through the normal compiler and graph.
function pairedRims(tool:ProgramTool,id:string){
  const references=(tool.joins??[]).flatMap(j=>j.kind&&j.kind!=='match'?[]:[[j.a,j.b],[j.b,j.a]]);
  const other=(rim:string)=>references.find(([a])=>a===id+'.'+rim||a===id+'.1.'+rim)?.[1];
  const a=other('near'),b=other('far');
  return !!a&&!!b&&a!==b&&a.endsWith('.all')&&b.endsWith('.all');
}

function closeBand(tool:ProgramTool,error:unknown){
  if(!(error instanceof DraftConstraint))return;
  const {constraint,piece:id,rails,actual}=error.report;
  if(constraint!=='free-edge'||actual!==2||rails.length!==2)return;
  const wall=tool.panels.find(p=>p.id===id);
  if(wall?.form!=='band'||(wall.copies??1)!==1||wall.transforms||wall.shape||!pairedRims(tool,id))return;
  if(!['seamStart','seamEnd'].every(e=>rails.some(r=>r.handle===id+'.1.'+e)))return;
  if(Math.abs(rails[0].rawMm-rails[1].rawMm)>.001)return;
  return {a:id+'.seamStart',b:id+'.seamEnd',kind:'match' as const};
}

function needsOpening(e:unknown){
  if(e instanceof DraftConstraint)return e.report.constraint==='turning-gap';
  return e instanceof Error&&/^(?:A filled shell needs a closing turning gap|Leave a marked turning gap on a gore seam)/.test(e.message);
}

// A panel run can be named with a wildcard even when its other side
// has only one edge. Infer concatenation only from an explicitly joined
// ring of identical panels, never from a count or a title alone.
function closeContinuousRim(tool:ProgramTool,e:unknown,notes:string[]){
  if(!(e instanceof DraftConstraint)||e.report.constraint!=='paired-copies'||e.report.index===undefined||
     tool.groups?.length||tool.methods?.length||tool.calls?.length)return false;
  const sew=tool.joins?.[e.report.index];
  if(!sew||sew.chain||sew.gap!==undefined||sew.opening!==undefined||sew.zip!==undefined||
     sew.kind&&sew.kind!=='match'||!sew.b.endsWith('.all')||sew.b.includes('.*.'))return false;
  const [id,count,edge]=sew.a.split('.');
  if(count!=='*'||!['top','bottom'].includes(edge))return false;
  const panel=tool.panels.find(p=>p.id===id);
  if(!panel||!['rect','sector'].includes(panel.form)||(panel.copies??1)<2||panel.transforms||panel.shape)return false;
  const around=tool.joins?.find(j=>j.a===id+'.*.right'&&j.b===id+'.next.left'&&
    (!j.kind||j.kind==='match')&&(!j.orientation||j.orientation==='opposite'));
  if(!around)return false;
  sew.chain=edge==='top'?'copies':'reverse';
  notes.push('Walked the '+panel.copies+' joined edges of '+id+' in sequence against '+sew.b+'.');
  return true;
}

// A clockwise perimeter walks each bottom edge right to left. If the right
// side is sewn to the next copy's left, the next bottom must therefore be
// on the previous copy. Recognize only a full, uniformly reversed cycle.
// Retain the first named corner. Never sort arbitrary or incomplete lists.
function orientContinuousRims(t:ProgramTool,request:string,notes:string[]){
  if(t.groups?.length||t.methods?.length||t.calls?.length||t.states?.length||t.features?.length||
     /\b(?:twist\w*|spiral|rotate\w*|stagger\w*|offset|registration|numbered|copy order)\b/i.test(request))return;
  for(const j of t.joins??[]){
    if(!j.chain||j.kind&&j.kind!=='match'||j.orientation==='same'||j.notches?.length||
       !j.b.endsWith('.all')||j.b.includes('.*.'))continue;
    const [id,key,edge]=j.a.split('.');
    if(edge!=='bottom'&&edge!=='top')continue;
    const p=t.panels.find(p=>p.id===id);
    if(!p||p.form!=='rect'||p.transforms||p.shape||!p.copies||p.copies<3)continue;
    const n=p.copies;
    if(!t.joins?.some(s=>s.a===id+'.*.right'&&s.b===id+'.next.left'&&
       (!s.kind||s.kind==='match')&&s.orientation!=='same'&&!s.chain&&
       s.opening===undefined&&s.zip===undefined&&s.gap===undefined))continue;
    const step=edge==='bottom'?1:-1;
    if(key==='*'){
      if(j.chain!==(step===1?'copies':'reverse'))continue;
      j.chain=step===1?'reverse':'copies';
    }else{
      const refs=j.chain.split(',');
      const start=Number(key)-1;
      if(refs.length!==n-1||!Number.isInteger(start)||start<0||start>=n||
         !refs.every((r,i)=>r===id+'.'+((start+step*(i+1)+n)%n+1)+'.'+edge))continue;
      j.chain=refs.reverse().join(',');
    }
    notes.push('Reversed the '+edge+' walk on '+id+' to follow the joined corners of the adjacent panels.');
  }
}

function finish(tool:ProgramTool,compile:(t:ProgramTool)=>Design,request:string,notes:string[],initial:boolean){
  let failure:unknown;
  try{return compile(tool)}catch(e){failure=e}
  for(let i=0;i<2&&closeContinuousRim(tool,failure,notes);i++){
    try{return compile(tool)}catch(e){failure=e}
  }
  const repaired=initial&&repairFaces(tool,failure,compile,request,notes);
  if(repaired)return repaired;
  // No inferred pairing on loose faces, individual subgraphs, hemmed pieces
  // or intentional slits. A derived sidewall may have a single return seam.
  if(!tool.fill||tool.groups?.length||tool.finishes?.length||tool.methods?.length||
      /\b(?:leave (?:it |the .{1,38} )?open|unsewn|unstitched|open base|open bottom|removable cover)\b/i.test(request))
    throw failure;
  const closure=closeBand(tool,failure);
  if(closure){
    tool.joins=[...tool.joins??[],closure];
    notes.push('Joined the two measured ends of '+closure.a.split('.')[0]+' to close its perimeter.');
    try{return compile(tool)}catch(e){failure=e}
  }
  if(!needsOpening(failure)||!tool.joins||/\b(?:turning (?:gap|opening)|stuffing (?:gap|opening)|leave a gap|opening for (?:stuffing|turning))\b/i.test(request))
    throw failure;
  const gaps=tool.joins.filter(row=>row.gap!==undefined);
  if(gaps.length>1||gaps.some(row=>row.gap!=='auto'))throw failure;
  // Prefer the last long seam. Ask the actual compiler for clear access and
  // keep its original error if no verified alternative fits. Never reduce
  // a gap, reposition an authored stop, or erase a missing seam.
  const eligible=(row:Join)=>row.gap===undefined&&row.opening===undefined&&row.zip===undefined&&
    !row.notches?.length&&(row.kind===undefined||row.kind==='match');
  const options=tool.joins.map((row,i)=>({row,i})).reverse().filter(x=>eligible(x.row))
    .sort((x,y)=>Number(y.row.a.endsWith('.all')||y.row.b.endsWith('.all'))-Number(x.row.a.endsWith('.all')||x.row.b.endsWith('.all')));
  for(const {row,i} of options.slice(0,4)){
    const candidate=structuredClone(tool);
    for(const sew of candidate.joins!)delete sew.gap;
    candidate.joins![i].gap='auto';
    try{
      const design=compile(candidate);
      if(!design.joins.some(j=>j.turningGapMm))continue;
      tool.joins=candidate.joins;
      notes.push((gaps.length?'Moved':'Placed')+' the turning opening on '+row.a+' to clear the seam ends.');
      return design;
    }catch(e){if(!needsOpening(e))throw e}
  }
  throw failure;
}

// When a supplied silhouette is bounded by two identical faces and their
// developed perimeter, a Bezier control box is not its actual size. Affinely
// fit only literal line/Bezier coordinates. Expressions, arcs, shaped seams,
// graded variables and explicit edge dimensions must remain authored.
function sizeProfile(c:Proposal,design:Design,locks:Locks,request:string){
  const t=c.tool;
  if(t.panels.length!==2||t.groups?.length||t.methods?.length||t.states?.length||
     t.lets||t.variables?.length||t.constraints?.length||t.pocket||
     t.features?.some(f=>!['padding','lining','interfacing'].includes(f.kind))||
     /\b(?:chord|radius|diameter|notch|seam length|scale 1|exact coordinates)\b/i.test(request))return;
  const wall=t.panels.find(p=>p.form==='band');
  const face=t.panels.find(p=>p.id===wall?.profile);
  if(!wall||!face||!pairedRims(t,wall.id)||face.copies!==2||face.form!=='path'||!face.points||
     face.transforms||face.shape||wall.transforms||wall.shape||
     face.points.some(p=>p.length===5||p.some(v=>typeof v!=='number')))return;
  const base=design.panels.find(p=>p.id===face.id)?.form;
  if(base?.kind!=='outline')return;
  const outline=sampleGeometry(base.geometry).points;
  const x=outline.map(p=>p.x),y=outline.map(p=>p.y);
  const min=[Math.min(...x),Math.min(...y)];
  const actual=[Math.max(...x)-min[0],Math.max(...y)-min[1]];
  const scale=[locks.width,locks.height].map((locked,i)=>
    locked!==undefined&&Math.abs(actual[i]-locked)>.5?locked/actual[i]:1);
  if(scale.every(s=>s===1))return;
  if(scale.some(s=>s<.75||s>1.33))throw Error('The actual face measures '+actual.map(v=>v.toFixed(2)).join(' × ')+
    ' mm. Redraw its outline to meet the confirmed dimensions.');
  face.points=face.points.map(row=>row.map((v,i)=>Number(((Number(v)-min[i%2])*scale[i%2]).toFixed(5))));
  return {face:face.id,scale};
}

// A turned, linked contour has one shared seam footprint. Its peak can
// lie between two endpoints. Fit only the locked axes of a literal path.
// Opening widths stay in physical units and the entire program is rechecked.
function sizeLinkedSheet(c:Proposal,design:Design,locks:Locks,request:string){
  const t=c.tool;
  if(t.panels.length!==2||!design.joins.some(j=>j.turningGapMm)||
     t.groups||t.methods||t.calls||t.features||t.fill||t.pocket||t.states||t.variables||t.constraints||
     // A literal stock or seam constant cannot change the contour. Leave
     // calculated bindings to their author and recheck equation-based work.
     Object.values(t.lets??{}).some(v=>typeof v!=='number')||
     t.panels.some(p=>p.form!=='path'||p.transforms||p.shape||p.mirror||(p.copies??1)!==1)||
     t.joins?.some(j=>j.notches||j.zip!==undefined||j.opening!==undefined||j.chain||j.kind&&j.kind!=='match')||
     /\b(?:chord|radius|diameter|notch|seam length|scale 1|exact coordinates|base (?:length|width))\b/i.test(request))return;
  const back=t.panels.find(p=>p.profile&&p.material==='Lining');
  const face=t.panels.find(p=>p.id===back?.profile);
  if(!back||!face||face.profile||face.material&&face.material!=='Main')return;
  const form=design.panels.find(p=>p.id===face.id)?.form;
  if(form?.kind!=='outline')return;
  const path=sampleGeometry(form.geometry).points;
  const span=(k:'x'|'y')=>Math.max(...path.map(p=>p[k]))-Math.min(...path.map(p=>p[k]));
  const factors=[span('x'),span('y')].map((mm,i)=>{
    const target=i===0?locks.width:locks.height;
    return target!==undefined&&Math.abs(target-mm)>.05?target/mm:1;
  });
  if(factors.every(k=>k===1))return;
  if(factors.some(k=>k<.75||k>1.33))throw Error('Resize the actual stitch outline to the confirmed dimensions.');
  const coords:(string|number)[][]=[];
  if(face.points&&!face.points.some(p=>p.length===5))coords.push(...face.points);
  else if(face.start&&face.path){
    coords.push(face.start);
    for(const step of face.path){
      if(step.op==='line')coords.push(step.to);
      else if(step.op==='quadratic')coords.push(step.control,step.to);
      else if(step.op==='cubic')coords.push(step.control1,step.control2,step.to);
      else if(step.op==='polyline')coords.push(...step.points);
      else throw Error('Recheck the actual size of the linked seam against its locked dimensions.');
    }
  }else throw Error('Recheck the measured span of the linked profile.');
  if(coords.some(row=>row.some(x=>typeof x!=='number')))
    throw Error('Adjust the profile equation to meet the locked finished size.');
  for(const row of coords)row.forEach((x,i)=>{
    if(factors[i%2]!==1)row[i]=Number((Number(x)*factors[i%2]).toFixed(6));
  });
  return {face:face.id};
}

// A continuous band is walked in opposite directions on its two long
// edges. Sewing both identical faces with the same correspondence puts
// e.g. a tip on the front opposite the hollow on the back. On a plain
// two-copy proposal choose the coincident seam solution. Leave every
// authored stop, additional interval and intentional twist to the designer.
function alignProfileBand(t:ProgramTool,request:string,notes:string[]){
  if(!t.fill||t.panels.length!==2||t.groups?.length||t.methods?.length||t.states?.length||
     /\b(?:twist(?:ed)?|spiral|rotat\w*|stagger\w*|offset|asymmetric(?:al)? (?:seams?|registration)|misalign\w*)\b/i.test(request))return;
  const wall=t.panels.find(p=>p.form==='band');
  const face=t.panels.find(p=>p.id===wall?.profile);
  if(!wall||!face||face.copies!==2||face.form!=='path'||wall.transforms||wall.shape||face.transforms||face.shape||
      !pairedRims(t,wall.id))return;
  function partner(rim:string){
    const names=[wall!.id+'.'+rim,wall!.id+'.1.'+rim];
    const rows=(t.joins??[]).filter(j=>names.includes(j.a)||names.includes(j.b));
    if(rows.length!==1)return;
    const j=rows[0],ref=names.includes(j.a)?j.b:j.a;
    if(![face!.id+'.1.all',face!.id+'.2.all'].includes(ref)||j.zip||j.opening||
       j.gap!==undefined&&j.gap!=='auto'||j.notches?.length||j.kind&&j.kind!=='match')return;
    return j;
  }
  const a=partner('near'),b=partner('far');
  if(!a||!b||(a.orientation??'opposite')!==(b.orientation??'same'))return;
  if(b.orientation==='opposite')b.orientation='same';
  else a.orientation='opposite';
  notes.push('Reversed one seam walk on '+wall.id+' so both copies of '+face.id+' line up around the band.');
}

export function completeProposal(c:Proposal,locks:Locks,request:string,allowance:number,notes:string[],initial=true){
  const evaluate=(tool:ProgramTool)=>compileProgram(tool,c,allowance,c.material);
  alignProfileBand(c.tool,request,notes);
  orientContinuousRims(c.tool,request,notes);
  let result=finish(c.tool,evaluate,request,notes,initial);
  const layered=sizeLinkedSheet(c,result,locks,request);
  const fit=layered??sizeProfile(c,result,locks,request);
  if(fit){
    result=evaluate(c.tool);
    const face=result.panels.find(p=>p.id===fit.face)!.form;
    if(face.kind!=='outline')throw Error('Lost the calibrated face.');
    const outline=sampleGeometry(face.geometry).points;
    for(const [key,axis] of [['x','width'],['y','height']] as const){
      const target=locks[axis],values=outline.map(p=>p[key]);
      if(target!==undefined&&Math.abs(Math.max(...values)-Math.min(...values)-target)>.5)
        throw Error('Recheck the measured '+axis+' along the actual curve.');
    }
    notes.push(layered?'Fitted the actual curve to the confirmed size and rechecked both layers.':
      'Fitted the actual curve to the confirmed size and walked the matching strip again.');
  }
  return result;
}
