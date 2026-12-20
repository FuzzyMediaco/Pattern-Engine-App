import {DraftConstraint} from './diagnostic';
import type {ProgramTool} from './programSchema';

type Join=NonNullable<ProgramTool['joins']>[number];
const names=['Before','Span','After'] as const;

// Register a shorter attachment or zip on a longer rail. Keep the original
// handle as an alias over all three spans, so adjoining intervals, overlays
// and formulas can still refer to it. The new stops are in *stitch* mm.
// evaluate() checks actual mating geometry and both zipper rails again.
export function registerSpan(tool:ProgramTool,error:unknown,request:string,notes:string[]){
  if(!(error instanceof DraftConstraint)||!tool.joins||tool.states?.length||
     tool.variables?.some(v=>!v.locked&&v.min<v.max)||
     /\b(?:offset|diagonal|asymmetr\w*|stagger\w*|align\w*|exact placement|full[- ](?:length|width)|separating|edge[- ]to[- ]edge|end[- ]to[- ]end)\b/i.test(request)||
     /\b(?:at|against|near|from|along|to) (?:the )?(?:left|right|top|bottom|one|an?) (?:end|edge|corner|side|stop)\b/i.test(request))return false;
  const {index,constraint,rails}=error.report;
  if(index===undefined||rails.length!==2)return false;
  const row=tool.joins[index];
  if(!row||row.chain||row.notches||row.opening!==undefined||row.gap!==undefined||row.ratio!==undefined||
      /\*|:|\.next\./.test(row.a+row.b))return false;
  const overlay=constraint==='length'&&row.kind==='overlay'&&row.orientation!=='opposite';
  const zip=constraint==='zip-length'&&(!row.kind||row.kind==='match')&&typeof row.zip==='number';
  if(!overlay&&!zip)return false;
  const [a,b]=rails;
  const span=overlay?a.rawMm:row.zip as number;
  if(overlay&&(a.handle.split('.')[0]===b.handle.split('.')[0]||
     tool.joins.some(j=>j!==row&&(
       // Do not sew a tab or reinforcement across an intentional opening.
       (j.kind==='overlay'||[j.opening,j.gap,j.zip].some(x=>x!==undefined))&&[j.a,j.b].some(ref=>{
         const [panel,key,tail]=ref.split('.'),[host,copy,target]=b.handle.split('.');
         const rail=tail??key;
         return panel===host&&(!tail||key===copy||key==='*'||key==='next')&&
           (rail===target||rail==='all'||rail.includes(':'));
       })
     ))))return false;
  if(b.rawMm-span<24||span<10||zip&&(a.rawMm-span<24||Math.abs(a.rawMm-b.rawMm)>.001))return false;
  const length=overlay?'walk('+a.handle+')':String(span);
  // Splitting two copies of the same boundary once already updates both.
  const cuts=new Map<string,string>();
  const split=(ref:string)=>{
    const id=ref.split('.')[0],edge=ref.split('.').at(-1)!;
    const panel=tool.panels.find(p=>p.id===id);
    if(!panel||panel.shape||panel.profile||!['rect','path','tube'].includes(panel.form)||
       tool.panels.some(p=>p.profile===id)||edge==='all'||edge.startsWith('railFit'))return;
    const key=id+'.'+edge;
    let prefix=cuts.get(key);
    if(!prefix){
      const edits=panel.transforms??=[];
      if(edits.length>10||edits.some(e=>e.op!=='split'))return;
      prefix='railFit'+index+'_'+cuts.size;
      const at='(walk('+key+')-'+length+')/2';
      if(at.length>100)return;
      edits.push({op:'split',edge,at,ids:[prefix+'Before',prefix+'Rest']},
        {op:'split',edge:prefix+'Rest',at:length,ids:[prefix+'Span',prefix+'After']});
      // Keep the registration reserve on subsequent edits, even if the
      // resized attachment would still fit mathematically on a shorter rail.
      (tool.constraints??=[]).push({id:prefix+'Room',unit:'mm',relation:'atLeast',
        actual:'walk('+id+'.'+prefix+'Before)',target:12,tolerance:.001});
      cuts.set(key,prefix);
    }
    return names.map(part=>ref.slice(0,ref.lastIndexOf('.')+1)+prefix+part);
  };
  const second=split(row.b);
  if(!second)return false;
  if(overlay){
    row.b=second[1];
    notes.push('Centered the '+span+' mm attachment '+a.handle+' on '+b.handle+' and registered both ends.');
  }else{
    const first=split(row.a);
    if(!first)return false;
    const same=row.orientation?row.orientation==='same':a.handle.endsWith('.far')||b.handle.endsWith('.far')||
      a.handle.split('.')[0]===b.handle.split('.')[0]&&
      a.handle.split('.').at(-1)===b.handle.split('.').at(-1);
    if(!same)second.reverse();
    const joins:Join[]=first.map((handle,i)=>{
      const j:Join={...row,a:handle,b:second[i],orientation:same?'same':'opposite'};
      if(i!==1)delete j.zip;
      return j;
    });
    tool.joins.splice(index,1,...joins);
    notes.push('Centered the '+span+' mm zipper between '+a.handle+' and '+b.handle+
      '. Marked both stops and retained '+Number(((b.rawMm-span)/2).toFixed(3))+' mm of seam at either end.');
  }
  return true;
}
