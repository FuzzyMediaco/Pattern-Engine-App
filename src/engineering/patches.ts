import {boundedJson} from './boundedJson';
import {z} from 'zod';
import type {Concept} from '../atelier/contract';
import {programTool} from './programSchema';

const handle=z.string().regex(/^(?:[A-Za-z][A-Za-z0-9_]{0,29}|[0-9]{1,3})$/)
  .refine(k=>k!=='prototype'&&!Object.hasOwn(Object.prototype,k));
export const modelCall=z.object({
  op:z.enum(['set','append','remove','inspect','measure','define','constrain','stage','pair','bridge','submit']),
  group:z.enum(['dimension','lets','panels','joins','finishes','features','methods','calls','variables','constraints','groups','states','setting']),
  id:handle,
  value:z.string().max(3200).nullable()
}).strict();
export type ModelCall=z.infer<typeof modelCall>;
export type PatchInput={source:Concept,locks:Partial<Record<'width'|'height'|'depth',number>>,calls:ModelCall[]};

// Only direct typed slots exist. There is no generic property path traversal.
// Validate the whole result after the atomic transaction, including references
// that may be moved together. Physical dependencies are resolved at compile time.
export function applyProgramPatch({source,locks,calls}:PatchInput):Concept{
  if(source.tool.method!=='program')throw Error('Choose an existing panel program before patching.');
  const out=structuredClone(source);
  const tool=out.tool as unknown as Record<string,unknown>;
  for(const call of z.array(modelCall).min(1).max(16).parse(calls)){
    const {op,group,id}=call;
    if(['inspect','measure','stage','pair','bridge','submit'].includes(op))throw Error('Read the program separately before changing it.');
    if((op==='remove')!==(call.value===null))throw Error('Provide a JSON value for each update and null for removal.');
    const value:unknown=call.value===null?null:boundedJson(call.value);
    if(op==='define'||op==='constrain'){
      const expected=op==='define'?'methods':'constraints';
      if(group!==expected||typeof value!=='object'||!value||!('id' in value)||value.id!==id)
        throw Error('Name one '+expected+' row with the same stable ID as the tool call.');
      const list=tool[group]??[];
      if(!Array.isArray(list))throw Error('Choose a supported list of operations.');
      const existing=list.findIndex(row=>row.id===id);
      if(existing<0)list.push(value);
      else list[existing]=value;
      tool[group]=list;
    } else if(group==='setting'){
      if(!['allowanceMm','fill','contrastColor','turning','pocket'].includes(id)||!['set','remove'].includes(op))
        throw Error('Set allowanceMm (0–35 mm), fill, contrastColor, turning or pocket.');
      if(op==='remove')delete tool[id];else tool[id]=value;
    } else if(group==='dimension'){
      if(op!=='set'||(id!=='width'&&id!=='height'&&id!=='depth'))throw Error('Set an existing design dimension.');
      if(locks[id]!=null&&locks[id]!==value)throw Error('Preserve the confirmed '+id+'.');
      out[id]=z.number().min(20).max(1800).parse(value);
    } else if(group==='lets'){
      const scoped=(tool.lets??={}) as Record<string,unknown>;
      if(op==='remove')delete scoped[id];else scoped[id]=value;
    } else {
      const list=tool[group]??[];
      if(!Array.isArray(list))throw Error('Use a supported collection of operations.');
      const ix=/^\d+$/.test(id)?Number(id):list.findIndex(v=>v?.id===id);
      if(op==='append'){
        if(ix!==list.length&&ix!==-1)throw Error('Append at the end or supply a unique ID.');
        list.push(value);
      } else {
        if(ix<0||ix>=list.length)throw Error('Unknown '+group+' reference '+id+'. Inspect its current handles.');
        if(op==='remove')list.splice(ix,1);
        else list[ix]=value;
      }
      if(!list.length&&group!=='panels')delete tool[group];
      else tool[group]=list;
    }
  }
  out.tool=programTool.parse(tool);
  return out;
}

export function patchInstructions(active:boolean,blank=false,bench=false){
  return active?`
An inspection with candidate rejected gives the failed operation, zero-based index where known, measured handles and repair choices. Read its actual and expected values in the declared unit. For the existing program, prefer small transactions to redrawing. To patch, use action edit or alternative, concept null and calls:[{op,group,id,value}]. Apply these in order, at most 16. op set replaces one entry, append adds, remove deletes. define creates or replaces a reusable method by its ID in group methods. constrain creates or replaces a measured rule by ID in constraints. The value must include the same id. group dimension selects width/height/depth, lets selects a variable, panels selects a panel ID. For joins, finishes, features, constraints, methods, calls, groups, variables use zero-based array index as string. Encode the replacement row as a compact JSON string in value. Use null for remove. To edit joining stock use op set, group setting, id allowanceMm, value a JSON-encoded number in mm. Preserve separate hem allowances. ${blank?'':`For example to change only a side strip: {"op":"set","group":"panels","id":"wall","value":"{\\"id\\":\\"wall\\",\\"form\\":\\"band\\",\\"profile\\":\\"face\\",\\"size\\":[\\"depth\\"]}"}.`}
To examine current dimensions, openings and seam partners first, send one inspect call with group panels, id "0", value null and concept null. When inspection is already present use it. A successful patch is compiled and checked before it can replace the current revision. ${bench?'Use calls null for a completed construction requiring no edits or derivations.':'Only measurement probes can accompany a provisional concept. Use calls null for a complete design or chat reply.'} Never change a confirmed dimension.`:bench?'Use calls null for a complete program with no derivations.':'Use calls null when there is no current program, except for a provisional measurement probe.';
}
