import {z} from 'zod';
import type {Concept, Locks} from '../atelier/contract';
import {applyProgramPatch,type ModelCall} from './patches';
import {measureProgram} from './programCompile';
import {boundedJson} from './boundedJson';
import {programTool} from './programSchema';

// Compound operations expand into ordinary authored rows. They never create
// an alternate path to the cutter, or assume how two unspecified edges meet.
const panelID=programTool.shape.panels.element.shape.id;
const mate=z.object({
  from:panelID,material:z.enum(['Main','Contrast','Lining','Interfacing']),
  gap:z.union([z.number().min(1).max(1800),z.literal('auto')]),
  label:z.string().max(56).optional()
}).strict();
const gusset=z.object({
  from:panelID,to:panelID,depth:programTool.shape.panels.element.shape.size.unwrap().element,
  material:z.enum(['Main','Contrast','Lining']),gap:z.union([z.number().min(1).max(1800),z.literal('auto')])
}).strict();
const serialized=(row:unknown)=>JSON.stringify(row);

function derive(c:Concept,call:ModelCall):ModelCall[]{
  if(c.tool.method!=='program'||call.group!=='panels'||!call.value)throw Error('Choose the original and new panel IDs.');
  const tool=c.tool;
  const check=(id:string)=>{
    const p=tool.panels.find(row=>row.id===id);
    if(!p||(p.copies??1)!==1)throw Error('Derive from a single named panel: '+id);
  };
  const out:ModelCall[]=[];
  const add=(group:'panels'|'joins',row:unknown)=>out.push({op:'append',group,id:group==='panels'?call.id:String((tool.joins?.length??0)+out.length-1),value:serialized(row)});
  const value=boundedJson(call.value);
  if(call.op==='pair'){
    const {from,material,gap,label}=mate.parse(value);
    check(from);
    add('panels',{id:call.id,form:'path',profile:from,material,label});
    add('joins',{a:from+'.all',b:call.id+'.all',kind:'match',orientation:'same',gap});
  }else{
    const {from,to,depth,material,gap}=gusset.parse(value);
    check(from);check(to);
    if(from===to)throw Error('Use two separate faces for a closed wall.');
    add('panels',{id:call.id,form:'band',profile:from,size:[depth],material});
    add('joins',{a:call.id+'.seamStart',b:call.id+'.seamEnd'});
    add('joins',{a:from+'.all',b:call.id+'.near'});
    add('joins',{a:to+'.all',b:call.id+'.far',gap});
  }
  return out;
}

// One bounded transaction can draft several connected parts, measure them,
// and return the actual draft for continuation without an issue ticket.
export function runBench(source:Concept,calls:ModelCall[],locks:Locks) {
  if(source.tool.method!=='program')throw Error('Choose a panel program.');
  if(!calls.length||calls.length>16)throw Error('Choose 1–16 operations.');
  let draft=source;
  const reads=calls.filter(c=>c.op==='stage'||c.op==='measure');
  const pending:ModelCall[]=[];
  const flush=()=>{
    if(pending.length)draft=applyProgramPatch({source:draft,calls:pending.splice(0),locks});
  };
  for(const call of calls){
    if(call.op==='stage'||call.op==='measure')continue;
    if(call.op==='pair'||call.op==='bridge'){
      flush();
      draft=applyProgramPatch({source:draft,calls:derive(draft,call),locks});
    }else pending.push(call);
  }
  flush();
  const t=draft.tool;
  if(t.method!=='program'||serialized(t).length>32000)throw Error('Factor repeated cuts into local methods before adding further operations.');
  for(const k of ['width','height','depth'] as const)if(locks[k]!==undefined&&locks[k]!==draft[k])
    throw Error('Keep the confirmed '+k+' of '+locks[k]+' mm.');
  if(!reads.length)return {draft};
  if(reads.some(c=>c.group!=='panels'))throw Error('To measure, select panels by ID.');
  const edges=measureProgram(t,draft,t.allowanceMm??8,draft.material,reads.map(({id,value})=>({id,edge:value})));
  const inspection=serialized({...edges,progress:{panels:t.panels.length,joins:t.joins?.length??0,finishes:t.finishes?.length??0,
    groups:t.groups?.length??0,features:t.features?.length??0},unverified:['connections','finishes','access','assembly']});
  if(inspection.length>3400)throw Error('Request a shorter list of edge IDs.');
  return {draft,inspection};
}
