import type {DraftConstraint} from './diagnostic';
import type {ProgramTool} from './programSchema';

// A user requesting two independent finished articles can supply one shared
// cutting master with evenly duplicated seam and finish maps. The on-paper
// copy index has to be local to each assembly for import and cloth placement.
// Never infer a separate item from an unconnected edge or a title.
export function separateRepeats(t:ProgramTool,error:DraftConstraint,request:string,notes:string[]){
  const {constraint,actual,expected}=error.report;
  if(constraint!=='detached'||actual!==2||expected!==1||t.groups||t.states||
     t.pocket||t.features||t.variables||t.constraints||t.calls||t.methods||!t.joins?.length||
     !/\b(?:(?:two|2) (?:separate|independent|stand[- ]?alone|individual) (?:matching |identical )|(?:matching |identical )pair of (?:independent|separate) )/i.test(request)||
     /\b(?:no|not|never|don't|avoid|parts?|panels?|pieces?|layers?|join\w*|attach\w*|connect\w*|shar\w*|fixed|one piece|inseparable|together|linked?|single|paired edges?)\b/i.test(request))return false;
  const halves=new Map<string,number>();
  for(const p of t.panels){
    if(!p.copies||p.copies%2||p.mirror&&p.copies%4||p.id.length>25||p.profile||
       /[a-z]\w*\./i.test(JSON.stringify([p.size,p.start,p.path,p.points,p.transforms,p.shape])))return false;
    halves.set(p.id,p.copies/2);
  }
  if(/[a-z]\w*\./i.test(JSON.stringify(t.lets??{})))return false;
  // Use only explicit physical references. The whole seam map of each
  // instance has to be isomorphic including order, access and orientation.
  function resolve(handle:string){
    const [id,copy,name]=handle.split('.'),n=halves.get(id),i=Number(copy);
    if(!n||!name||!Number.isInteger(i)||i<1||i>2*n)return;
    const part=i>n?1:0;
    return {part,name:id+'.'+(i-part*n)+'.'+name};
  }
  const joins:[typeof t.joins,typeof t.joins]=[[],[]];
  const finishes:[NonNullable<ProgramTool['finishes']>,NonNullable<ProgramTool['finishes']>]=[[],[]];
  for(const j of t.joins){
    const a=resolve(j.a),b=resolve(j.b);
    if(!a||!b||a.part!==b.part||j.chain||j.notches||j.kind==='overlay'||
       [j.gap,j.opening,j.at,j.zip,j.ratio].some(v=>typeof v==='string'&&v!=='auto'))return false;
    joins[a.part].push({...j,a:a.name,b:b.name});
  }
  for(const f of t.finishes??[]){
    const edge=resolve(f.edge);
    if(!edge||typeof f.allowance==='string')return false;
    finishes[edge.part].push({...f,edge:edge.name});
  }
  if(!joins[0].length||JSON.stringify(joins[0])!==JSON.stringify(joins[1])||
     JSON.stringify(finishes[0])!==JSON.stringify(finishes[1]))return false;
  const twin=(id:string)=>id+'_twin';
  const rename=(edge:string)=>edge.replace(/^[^.]+/,twin);
  if(t.panels.some(p=>halves.has(twin(p.id))))return false;
  for(const p of t.panels)p.copies=halves.get(p.id)!;
  t.joins=joins[0];
  if(t.finishes)t.finishes=finishes[0];
  t.groups=[{id:'secondItem',detachable:true,
    panels:t.panels.map(p=>({...p,id:twin(p.id),label:(p.label??p.id).slice(0,45)+' · second'})),
    joins:joins[1].map(j=>({...j,a:rename(j.a),b:rename(j.b)})),
    finishes:finishes[1].map(f=>({...f,edge:rename(f.edge)}))}];
  notes.push('Separated the two requested articles. Both retain the same cut quantities, sewing order and matching edges.');
  return true;
}
