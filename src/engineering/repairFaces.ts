import {DraftConstraint} from './diagnostic';
import type {ProgramTool} from './programSchema';
import type {Design} from '../local/developable/design';
import {buildForm} from '../local/developable/forms';
import {geometryPath} from '../local/developable/geometry';

type Join=NonNullable<ProgramTool['joins']>[number];
type Compile=(tool:ProgramTool)=>Design;
const corners=['topRight','bottomRight','bottomLeft','topLeft'];
const sides=['top','right','bottom','left'];

function ref(handle:string){
  const [id,key,tail]=handle.split('.');
  return {id,copy:tail?Number(key):1,edge:tail??key,part:id+'.'+(tail?key:'1')};
}

// Matching edge names alone prove neither the direction nor the shape.
// Compare the entire ordered, developed stitch paths after solving, including
// control points and radii. Keep this narrower than a tolerance-based join.
function coincident(design:Design,a:string,b:string){
  function outline(id:string){
    const form=design.panels.find(p=>p.id===id)?.form;
    if(form?.kind==='outline'||form?.kind==='panel')return buildForm(form).geometry;
  }
  const x=outline(a),y=outline(b);
  return !!x&&!!y&&x.edges.length===y.edges.length&&x.edges.every((e,i)=>e.id===y.edges[i].id)&&
    geometryPath(x)===geometryPath(y);
}

function pair(tool:ProgramTool,first:Join){
  const a=ref(first.a),b=ref(first.b);
  if(a.part===b.part||!a.copy||!b.copy)return;
  for(const {id} of [a,b]){
    const p=tool.panels.find(p=>p.id===id);
    if(!p||!['rect','path'].includes(p.form)||p.transforms||p.shape)return;
  }
  const rows=(tool.joins??[]).map((j,index)=>({j,index,x:ref(j.a),y:ref(j.b)})).filter(({x,y})=>
    x.part===a.part&&y.part===b.part||x.part===b.part&&y.part===a.part);
  if(rows.some(({j,x,y})=>x.part!==a.part||x.edge!==y.edge||x.edge.includes(':')||x.edge==='all'||
     j.kind&&j.kind!=='match'||j.orientation==='opposite'||j.notches||j.opening!==undefined||
     j.at!==undefined||j.ratio!==undefined))return;
  return {a,b,rows};
}

function align(joins:Join[],mates:NonNullable<ReturnType<typeof pair>>){
  // Copies of one pattern already have same-start registration by default.
  if(mates.a.id!==mates.b.id)for(const {index} of mates.rows)joins[index].orientation??='same';
}

// Close only the four missing quarter arcs between two faces which already
// have all four straight sides explicitly sewn to their exact counterparts.
function completeCorners(t:ProgramTool,e:DraftConstraint,compile:Compile,notes:string[]){
  const {rails,actual}=e.report;
  if(actual!==4||rails.length!==4)return;
  const part=ref(rails[0].handle).part;
  if(!corners.every(name=>rails.some(r=>r.handle===part+'.'+name)))return;
  const first=t.joins!.find(j=>j.kind!=='overlay'&&[j.a,j.b].some(h=>ref(h).part===part));
  if(!first)return;
  const mates=pair(t,first);
  if(!mates||mates.rows.length!==4||!sides.every(name=>mates.rows.some(r=>r.x.edge===name)))return;
  const {a,b}=mates;
  if(![a,b].every(r=>t.panels.some(p=>p.id===r.id&&p.form==='rect'&&p.size?.length===3)))return;
  const candidate=structuredClone(t);
  align(candidate.joins!,mates);
  for(const name of corners)candidate.joins!.push({a:a.part+'.'+name,b:b.part+'.'+name,orientation:'same'});
  const design=compile(candidate);
  if(!coincident(design,a.id,b.id))return;
  t.joins=candidate.joins;
  notes.push('Joined the four missing rounded corners of '+a.part+' and '+b.part+
    ' with matching starts around the identical outlines.');
  return design;
}

function moveAccess(t:ProgramTool,e:DraftConstraint,compile:Compile,request:string,notes:string[]){
  const {index,expected,rails}=e.report;
  if(index===undefined||rails.length!==2||t.joins!.filter(j=>j.gap!==undefined).length!==1)return;
  const source=t.joins![index];
  if(!source||typeof source.gap!=='number'||source.gap!==expected||source.zip!==undefined)return;
  const mates=pair(t,source);
  if(!mates||mates.rows.some(({j})=>j.zip!==undefined))return;
  const {a,b,rows}=mates;
  const named=(edge:string)=>new RegExp('\\b'+edge+'\\b','i').test(request);
  if(rails[0].handle!==a.part+'.'+a.edge||rails[1].handle!==b.part+'.'+b.edge||named(a.edge))return;
  // An overlay seam through the opening would close it. Avoid any target
  // carrying a backing or a compound overlay whose extent is ambiguous.
  const covered=(row:Join)=>t.joins!.some(j=>j.kind==='overlay'&&[row.a,row.b].some(h=>{
    const layer=ref(j.b),r=ref(h);
    return layer.part===r.part&&(layer.edge===r.edge||layer.edge==='all'||layer.edge.includes(':'));
  }));
  const options=rows.filter(({j,x})=>j!==source&&!named(x.edge)&&!covered(j));
  for(const target of options.slice(0,4)){
    const candidate=structuredClone(t);
    const joins=candidate.joins!;
    align(joins,mates);
    delete joins[index].gap;
    joins[target.index].gap=source.gap;
    try{
      // New placements must meet today's full anchor and stack bounds even
      // when an old single-edge declaration qualifies for legacy margins.
      if(!candidate.turning)compile({...candidate,turning:{stackMm:t.fill?4:2,toolDiameterMm:18}});
      const design=compile(candidate);
      if(!coincident(design,a.id,b.id))return;
      const gap=design.joins.find(s=>s.turningGapMm!==undefined);
      if(!gap||gap.turningGapMm!==source.gap||gap.orientation!=='same'||
         gap.a.panel!==a.id||gap.a.copy+1!==a.copy||gap.b.panel!==b.id||gap.b.copy+1!==b.copy||
         gap.a.edge!==target.x.edge||gap.b.edge!==target.y.edge)continue;
      t.joins=joins;
      notes.push('Moved the proposed '+source.gap+' mm turning opening from '+source.a+' / '+source.b+
        ' to '+target.j.a+' / '+target.j.b+' for clear anchors. Matched the starts of the identical outlines.');
      return design;
    }catch{ /* Try a different measured seam, retaining the original diagnostic on failure. */ }
  }
}

// Only initial proposals reach this helper. No authored stop, transition,
// order or location may be displaced. All edits are speculative until the
// whole candidate passes normal compilation with the original materials.
export function repairFaces(t:ProgramTool,e:unknown,compile:Compile,request:string,notes:string[]){
  if(!(e instanceof DraftConstraint)||!t.joins||t.groups?.length||t.methods?.length||t.calls?.length||
     t.states?.length||t.joins.some(j=>j.chain||/\.(?:\*|next)\./.test(j.a+' '+j.b))||
     /\b(?:leav\w*|turn\w*|access|open\w*|stuffing|fill hole|entry|break|port|mouth|passage|split|unjoined|skip|omit|avoid|gap\w*|slits?|stops?|notch\w*|seams?|anchors?|unsewn|unstitched|backstitch\w*|ladder stitch|clos\w*|order|first|last|twist\w*|offset|registr\w*|revers\w*|keep|preserv\w*)\b/i.test(request))return;
  if(e.report.constraint==='turning-gap')return moveAccess(t,e,compile,request,notes);
  if(e.report.constraint==='free-edge'){
    try{return completeCorners(t,e,compile,notes)}catch{ /* The original free-edge error is more useful. */ }
  }
}
