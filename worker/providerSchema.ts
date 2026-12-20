import {resolveAssemblyRows} from './assemblyRows';
import {blankTurnSchema,turnSchema, conceptSchema,wireTool} from '../src/atelier/contract';
import {programTool} from '../src/engineering/programSchema';
import {modelCall} from '../src/engineering/patches';
import { z } from 'zod';
import {intakeDecisionSchema} from '../src/ai/protocol';
import {packedIntakeSchema,unpackIntake} from './intakeWire';
import {anthropicProgramWire,boundedJson,expandAnthropicRows,expandRows,programWire} from './programWire';

const openaiTool=z.union([...wireTool.options.filter(s=>s.shape.method.value!=='program'),programWire]);
// Keep the catalog variants out of the Anthropic constrained grammar.
// A custom construction always has its own typed object branch.
const anthropicTool=z.union([anthropicProgramWire,z.string().max(6500).describe(
  'Only for a non-program catalog method. One JSON object, including method.')]);

type JsonSchema = {
  type?: string; description?: string; enum?: unknown[]; const?: unknown;
  properties?: Record<string,JsonSchema>; required?: string[]; additionalProperties?: boolean | JsonSchema;
  prefixItems?: JsonSchema[]; items?: JsonSchema | boolean; anyOf?: JsonSchema[]; oneOf?: JsonSchema[];
  minimum?: number; maximum?: number; exclusiveMinimum?: number; exclusiveMaximum?: number; minLength?: number; maxLength?: number;
  minItems?: number; maxItems?: number; pattern?: string;
};

/** Emit the shared subset of JSON Schema for hosted structured decoders.
 * Exact tuple lengths and measurement bounds are enforced again by the original Zod schema. */
export function providerSchema<T>(schema: z.ZodType<T>, provider: 'openai' | 'anthropic') {
  const packed=provider==='anthropic' && schema===(intakeDecisionSchema as z.ZodType);
  // Claude expands each object permutation in a large union. Keep its wire
  // grammar small. The same bounded, typed tool schema still validates the result.
  const blank=schema===(blankTurnSchema as z.ZodType);
  const designer=blank||schema===(turnSchema as z.ZodType);
  const atelier=provider==='anthropic' && designer;
  const compact=designer ? turnSchema.extend({concept:(blank?conceptSchema.omit({operations:true}):conceptSchema).extend({
    tool:atelier ? (blank ? anthropicProgramWire : anthropicTool) : (blank ? programWire : openaiTool)
  }).nullable()}) : schema;
  const source: JsonSchema = z.toJSONSchema(packed?packedIntakeSchema:compact) as JsonSchema;
  function convert(node: JsonSchema): JsonSchema {
    const result: JsonSchema = {};
    const hints = [node.description];
    if (node.type) result.type = node.type;
    if ('const' in node) result.enum = [node.const];
    else if (node.enum) result.enum = node.enum;
    for (const key of ['minimum','maximum','minLength','maxLength','minItems','maxItems','pattern'] as const)
      if (node[key] !== undefined) hints.push(key + ' ' + node[key]);
    const alternatives = node.oneOf ?? node.anyOf;
    if (alternatives) result.anyOf = alternatives.map(convert);
    if (node.properties) {
      const required = new Set(node.required);
      result.properties = Object.fromEntries(Object.entries(node.properties).map(([key,child])=>{
        const item = convert(child);
        if(provider!=='openai'||required.has(key))return [key,item];
        // Avoid duplicating a null branch when the local field is already
        // nullish. Keep scalar unions flat for the strict hosted decoder.
        if(item.anyOf) {
          if(!item.anyOf.some(branch=>branch.type==='null'))item.anyOf.push({type:'null'});
          return [key,item];
        }
        return [key,{anyOf:[item,{type:'null'}]}];
      }));
      // The Anthropic design envelope already has explicit nullable choices
      // for calls and options. Requiring its keys removes optional permutations.
      result.required = provider === 'openai' || atelier ? Object.keys(node.properties) : [...required];
      result.additionalProperties = false;
    }
    if (node.prefixItems) {
      // All current proposal tuples are numeric coordinates. Heterogeneous tuples
      // must get their own wire representation before a new operation can use one.
      if (!node.prefixItems.every(item=>item.type === 'number')) throw Error('Unsupported construction coordinate schema.');
      result.items = {type:'number'};
      hints.push('Coordinate tuple of exactly ' + node.prefixItems.length + ' numbers in the specified order.');
    } else if (typeof node.items === 'object') result.items = convert(node.items);
    const description = hints.filter(Boolean).join('; ');
    if (description) result.description = description;
    return result;
  }
  // Associate safe diagnostics with this decoded response only. A bad row
  // remains invalid, so it goes through the same single metered repair.
  const rowFailures=new WeakMap<object,string[]>();
  return {wire:convert(source),
    locations:(error:z.ZodError, value:unknown)=>{
      const failures=value && typeof value==='object' ? rowFailures.get(value) : undefined;
      const notes=failures ?? repairLocations(source,error,value,designer ? (blank ? programShape() : toolShape()) : undefined);
      // The normal usage event only records valid=false. Record the schema
      // location separately, never a value, record key, issue text or prompt.
      if(designer)console.log(JSON.stringify({event:'atelier-validation',provider,blank,
        stage:failures?'construction':'turn',issues:notes.map(validationTag)}));
      return notes;
    },
    decode:(value:unknown)=>{
      const normalized=decodeResponse(value,source,provider==='anthropic');
      if (atelier) {
        const proposal=(normalized as {concept?:{tool?:unknown}})?.concept;
        if (proposal && typeof proposal.tool==='string' && proposal.tool.length<=6500) proposal.tool=boundedJson(proposal.tool);
      }
      if(designer && normalized && typeof normalized==='object'){
        const turn=normalized as {action?:unknown,concept?:{tool?:Record<string,unknown>},calls?:unknown,options?:unknown};
        const proposal=turn.concept;
        // Empty optional lists encode no alternatives or patches. Never
        // filter entries or turn a malformed list into a successful patch.
        for(const key of ['calls','options'] as const){
          const list=turn[key];
          const patchRequired=key==='calls' && !proposal &&
            (turn.action==='edit' || turn.action==='alternative' || turn.action==='create');
          if(!patchRequired && Array.isArray(list) && !list.length)delete turn[key];
        }
        // A measured stage can add rows to a provisional concept in the
        // same turn. Decode those rows just as on a later standalone edit.
        if((turn.action==='create'||turn.action==='edit'||turn.action==='alternative') &&
            Array.isArray(turn.calls) && turn.calls.length<=16)
          turn.calls=turn.calls.map(call=>decodeTransaction(call,atelier));
        const t=proposal?.tool;
        if(proposal && t?.method==='program' && Object.hasOwn(t,'construction')){
          const expanded=expandConstruction(t,atelier);
          if('notes' in expanded){
            rowFailures.set(normalized,expanded.notes);
            return normalized;
          }
          proposal.tool=expanded.tool;
        }
        // Read previous structured-provider responses as well as the
        // compact row format. Never merge two conflicting representations.
        else if(proposal&&t?.method==='program'&&typeof t.definition==='string'&&t.definition.length<=6400&&Object.keys(t).length===2){
          const definition:unknown=boundedJson(t.definition);
          if(definition && typeof definition==='object' && !Array.isArray(definition) &&
             (!('method' in definition)||definition.method==='program'))proposal.tool={...definition,method:'program'};
        }
        // Normalize optionals in expanded rows and encode-only fields before
        // the original strict local validator runs.
        if(proposal?.tool?.method==='program')
          proposal.tool=decodeResponse(resolveAssemblyRows(proposal.tool),programShape(),atelier,true) as typeof proposal.tool;
      }
      return packed?unpackIntake(normalized):normalized;
    },
  };
}

// Keep the large local grammar out of provider payloads and generate it at
// most once per worker, only for turns that need it.
let programJson: JsonSchema | undefined, toolJson: JsonSchema | undefined, previousRows:JsonSchema|undefined;
const previousRowShape=()=>previousRows??=z.toJSONSchema(programWire) as JsonSchema;
const programShape=()=>programJson??=z.toJSONSchema(programTool) as JsonSchema;
const toolShape=()=>toolJson??=z.toJSONSchema(conceptSchema.shape.tool) as JsonSchema;

// The provider and the patch compiler use two views of the same row. A
// transaction replaces exactly one complete row. It never merges fields with
// the current design, broadens read access or expands into several writes.
const transactionRows={
  panels:programTool.shape.panels.element,joins:programTool.shape.joins.unwrap().element,
  finishes:programTool.shape.finishes.unwrap().element,features:programTool.shape.features.unwrap().element,
};

function expandConstruction(t:Record<string,unknown>,anthropic:boolean) {
  const packed=anthropic && Object.hasOwn(t,'encoding');
  // A single-row patch is parsed out of an encoded value. Normalise its
  // optional transport fields exactly as for a full construction.
  const checked=packed ? anthropicProgramWire.safeParse(t) :
    programWire.safeParse(decodeResponse(t,previousRowShape(),anthropic));
  if(!checked.success){
    const shape=packed ? z.toJSONSchema(anthropicProgramWire) as JsonSchema : previousRowShape();
    const notes=repairLocations(shape,checked.error,t).map(s=>('concept.tool.'+s).slice(0,240));
    return {notes};
  }
  const expanded='encoding' in checked.data ?
    expandAnthropicRows(checked.data.construction) : expandRows(checked.data.construction);
  return 'location' in expanded ? {notes:[expanded.location]} : expanded;
}

function decodeTransaction(input:unknown,anthropic:boolean):unknown {
  const parsed=modelCall.safeParse(input);
  if(!parsed.success)return input;
  const call=parsed.data;
  if((call.op!=='set' && call.op!=='append') || call.value===null ||
     !Object.hasOwn(transactionRows,call.group))return input;
  const group=call.group as keyof typeof transactionRows;
  let row:unknown;
  try { row=boundedJson(call.value); } catch { return input; }
  if(!row || typeof row!=='object' || Array.isArray(row) || transactionRows[group].safeParse(row).success)
    return input;
  // Reuse the exact same decoder for complete hosted rows. Preserve invalid
  // calls verbatim so applyProgramPatch rejects the entire atomic transaction.
  const packed=anthropic && Object.hasOwn(row,'json');
  if(packed || Object.hasOwn(row,'fields') || Object.hasOwn(row,'extra')){
    const wrapper={method:'program',...(packed?{encoding:'rows'}:{}),construction:{
      panels:[],joins:[],finishes:[],features:[],settings:[],[group]:[row],
    }};
    const expanded=expandConstruction(wrapper,anthropic);
    if('notes' in expanded)return input;
    const list=expanded.tool[group];
    if(!Array.isArray(list)||list.length!==1)return input;
    row=list[0];
  }
  const schema=programShape().properties?.[group]?.items;
  if(!schema || typeof schema!=='object')return input;
  const checked=transactionRows[group].safeParse(decodeResponse(row,schema,anthropic,true));
  if(!checked.success)return input;
  const candidate={...call,value:JSON.stringify(checked.data)};
  return modelCall.safeParse(candidate).success?candidate:input;
}

function validationTag(note:string) {
  const [field,detail='']=note.split(' (',2);
  const code=/^(invalid_type|invalid_value|invalid_union|invalid_format|too_big|too_small|unrecognized_keys|custom)\b/.exec(detail)?.[1]
    ?? (detail.includes('6400')?'size':detail.includes('JSON')?'json':detail.includes('once')?'duplicate':'structure');
  return {field:field.replace(/\.\d+\b/g,'.*').slice(0,120),code};
}

function alternatives(schema: JsonSchema): JsonSchema[] {
  const branches=schema.oneOf??schema.anyOf;
  return branches ? branches.flatMap(alternatives) : [schema];
}
function members(node?:JsonSchema) {
  return node && ('const' in node ? [node.const] : node.enum);
}
function canonical(value:unknown,node:JsonSchema,anthropic:boolean) {
  // Claude permits case changes in string enums. Never rewrite open text.
  if (anthropic && typeof value==='string') {
    const matches=members(node)?.filter(x=>typeof x==='string' && x.toLowerCase()===value.toLowerCase());
    if (matches?.length===1) return matches[0];
  }
  return value;
}

// A nullable object may enclose a discriminated union, including another
// union of concrete and expression-valued features with the same kind.
function choices(node:JsonSchema,value:unknown,anthropic=false):JsonSchema[] {
  const variants=alternatives(node).filter(x=>x.type!=='null');
  if (variants.length<2 || !value || typeof value!=='object' || Array.isArray(value)) return variants;
  const objects=variants.filter(branch=>branch.type==='object');
  const all=objects.length ? objects : variants;
  if(all.length===1)return all;
  const fields=value as Record<string,unknown>;
  const tag=Object.keys(all[0].properties??{}).find(key=>
    all.every(branch=>members(branch.properties?.[key])?.length));
  if (!tag || !Object.hasOwn(fields,tag)) return all;
  const matches=all.filter(branch=>{
    const prop=branch.properties![tag];
    return members(prop)!.includes(canonical(fields[tag],prop,anthropic));
  });
  return matches.length ? matches : all;
}

// Empty lists of optional operations express no work. Never drop a tuple,
// required collection, malformed entry, geometry input or unknown key.
const optionalLists=new Set(['methods','calls','groups','variables','constraints','states','features','transforms','notches']);
function decodeResponse(value: unknown, schema: JsonSchema, anthropic: boolean, program=false): unknown {
  if (schema.anyOf || schema.oneOf) {
    const branches=choices(schema,value,anthropic);
    if (branches.length===1) return decodeResponse(value,branches[0],anthropic,program);
    // Only normalize nulls common to all ambiguous variants. In particular
    // do not choose between scalar and numeric forms of a zip feature.
    if (program && branches.length && value && typeof value==='object' && !Array.isArray(value))
      return Object.fromEntries(Object.entries(value).filter(([key,item])=>item!==null ||
        !branches.every(b=>b.properties && Object.hasOwn(b.properties,key) && !b.required?.includes(key))));
    return value;
  }
  if (Array.isArray(value) && schema.type==='array') {
    return value.map((item,i)=>decodeResponse(item,schema.prefixItems?.[i] ??
      (typeof schema.items === 'object' ? schema.items : {}),anthropic,program));
  }
  if (value && typeof value === 'object' && schema.properties) {
    const required = new Set(schema.required);
    return Object.fromEntries(Object.entries(value).flatMap(([key,item])=>{
      const child = Object.hasOwn(schema.properties!,key) ? schema.properties![key] : undefined;
      // This field is only carried in a user-authored program or encoded
      // setting. Strict wire decoders do not require it as a null placeholder.
      if (program && key==='allowanceMm' && item===null) return [[key,item]];
      if (child && !required.has(key) && (item===null ||
          (program && optionalLists.has(key) && child.type==='array' && child.minItems===1 &&
           Array.isArray(item) && item.length===0))) return [];
      return [[key,child ? decodeResponse(item,child,anthropic,program) : item]];
    }));
  }
  return canonical(value,schema,anthropic);
}

function constraints(nodes:JsonSchema[]) {
  const options=[...new Set(nodes.flatMap(n=>members(n)??[]))];
  if (options.length && options.every(x=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,40}$/.test(x))) {
    const list=options.join('|');
    if(list.length<=140) return 'allowed '+list;
  }
  const ranges=nodes.map(n=>{
    const low=n.minimum??n.minItems??n.minLength;
    const high=n.maximum??n.maxItems??n.maxLength;
    const lo=low!==undefined?'>='+low:n.exclusiveMinimum!==undefined?'>'+n.exclusiveMinimum:'';
    const hi=high!==undefined?'<='+high:n.exclusiveMaximum!==undefined?'<'+n.exclusiveMaximum:'';
    const unit=n.type==='string'?'characters':n.type==='array'?'items':n.type;
    return [unit,lo,hi].filter(Boolean).join(' ');
  });
  const summary=[...new Set(ranges)].join(' or ');
  return summary.length<=140 ? summary : '';
}

// Never copy issue.message, issue.keys or record keys from rejected content.
// Only a declared field or an actual array index can enter a retry prompt.
function repairLocations(source:JsonSchema,error:z.ZodError,value:unknown,tool?:JsonSchema) {
  return error.issues.slice(0,5).map(issue=>{
    let current=value;
    let nodes=[source];
    const path:string[]=[];
    // An overlapping union can attach the error to the whole object.
    // Extend only to a child explicitly rejected by every variant and
    // subject it to the same schema allowlist as the parent path.
    const field=issue.code==='invalid_union' ? issue.errors[0]?.slice(0,8).find(child=>
      child.path.length===1 && issue.errors.every(list=>list.slice(0,8).some(other=>
        other.path.length===1 && other.path[0]===child.path[0])))?.path[0] : undefined;
    const reported=field===undefined ? issue.path : [...issue.path,field];
    for(const key of reported.slice(0,12)) {
      const branches=nodes.flatMap(n=>choices(n,current));
      if(typeof key==='number' && Array.isArray(current) && Number.isSafeInteger(key) && key>=0) {
        nodes=branches.flatMap(n=>n.prefixItems?.[key]??(typeof n.items==='object'?n.items:[]));
        if(!nodes.length) break;
        path.push(key<=999 ? String(key) : '*');
        current=current[key];
      } else if(typeof key==='string') {
        nodes=branches.flatMap(n=>n.properties && Object.hasOwn(n.properties,key)?[n.properties[key]]:[]);
        if(nodes.length && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key)) path.push(key);
        else {
          nodes=branches.flatMap(n=>typeof n.additionalProperties==='object'?[n.additionalProperties]:[]);
          if(!nodes.length) break;
          path.push('*');
        }
        current=current && typeof current==='object' && Object.hasOwn(current,key)
          ? (current as Record<string,unknown>)[key] : undefined;
        if(tool && path.join('.')==='concept.tool') nodes=[tool];
      } else break;
    }
    let leaves=nodes.flatMap(n=>choices(n,current));
    // Zod can report a nested feature union at the object itself. If its
    // discriminator is missing or unknown, explain the supported vocabulary.
    if (issue.code==='invalid_union' && leaves.length>1 && current && typeof current==='object') {
      const object=current as Record<string,unknown>;
      const tag=['kind','op','method'].find(k=>leaves.every(n=>{
        const values=members(n.properties?.[k]);
        return values?.length && !values.includes(object[k]);
      }));
      if (tag) {
        path.push(tag);
        leaves=leaves.map(n=>n.properties![tag]);
      }
    }
    const location=path.join('.')||'response';
    const edgeList=/^construction\.(?:joins\.\d+\.[ab]|finishes\.\d+\.edge)$/.test(location);
    const hint=issue.code==='unrecognized_keys'?'use only declared fields':edgeList ?
      'use full panel.edge or panel.copy.edge references, commas without spaces, one reference per operation' :
      constraints(leaves);
    return (location+' ('+issue.code+(hint?', '+hint:'')+')').slice(0,240);
  });
}
