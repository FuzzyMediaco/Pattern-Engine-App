import {blankTurnSchema,turnSchema, conceptSchema,wireTool} from '../src/atelier/contract';
import { z } from 'zod';
import {intakeDecisionSchema} from '../src/ai/protocol';
import {packedIntakeSchema,unpackIntake} from './intakeWire';

type JsonSchema = {
  type?: string; description?: string; enum?: unknown[]; const?: unknown;
  properties?: Record<string,JsonSchema>; required?: string[]; additionalProperties?: boolean;
  prefixItems?: JsonSchema[]; items?: JsonSchema | boolean; anyOf?: JsonSchema[]; oneOf?: JsonSchema[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number;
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
    tool:atelier?z.string().max(6500).describe('One compact JSON-encoded object, including the method field, as specified in the tool guide.'):blank?z.object({method:z.literal('program'),definition:z.string().max(6400)}).strict():wireTool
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
        return [key,provider === 'openai' && !required.has(key) ? {anyOf:[item,{type:'null'}]} : item];
      }));
      result.required = provider === 'openai' ? Object.keys(node.properties) : [...required];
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
  return {wire:convert(source), decode:(value:unknown)=>{
    const normalized=decodeResponse(value,source,provider==='anthropic');
    if (atelier) {
      const proposal=(normalized as {concept?:{tool?:unknown}})?.concept;
      if (proposal && typeof proposal.tool==='string' && proposal.tool.length<=6500) proposal.tool=JSON.parse(proposal.tool);
    }
    if(designer){
      const proposal=(normalized as {concept?:{tool?:{method?:unknown,definition?:unknown}}})?.concept;
      const t=proposal?.tool;
      if(proposal&&t?.method==='program'&&typeof t.definition==='string'&&t.definition.length<=6400&&Object.keys(t).length===2){
        const definition:unknown=JSON.parse(t.definition);
        if(definition && typeof definition==='object' && !Array.isArray(definition) &&
           (!('method' in definition)||definition.method==='program'))proposal.tool={...definition,method:'program'};
      }
    }
    return packed?unpackIntake(normalized):normalized;
  }};
}

function decodeResponse(value: unknown, schema: JsonSchema, anthropic: boolean): unknown {
  // Claude's documented structured-output exception permits case changes in a
  // string enum. Recover only an unambiguous declared member, never open text.
  if (anthropic && typeof value==='string') {
    const members = schema.enum ?? ('const' in schema ? [schema.const] : []);
    const matches = members.filter(item=>typeof item==='string' && item.toLowerCase()===value.toLowerCase());
    if (matches.length===1) return matches[0];
  }
  if (schema.oneOf && value && typeof value === 'object') {
    // A discriminated Zod union can use a single literal or a group of enum
    // values per branch. Only a field with disjoint choices selects a branch.
    const fields = value as Record<string,unknown>;
    const members = (property?:JsonSchema) => property && ('const' in property ? [property.const] : property.enum);
    const tag=Object.keys(schema.oneOf[0]?.properties??{}).find(key=>{
      const groups=schema.oneOf!.map(choice=>members(choice.properties?.[key]));
      if (groups.some(group=>!group?.length)) return false;
      const all=groups.flat();
      return new Set(all).size===all.length;
    });
    if (tag){
      const matches=schema.oneOf.filter(choice=>{
        const property=choice.properties![tag];
        return members(property)!.includes(decodeResponse(fields[tag],property,anthropic));
      });
      if (matches.length===1) return decodeResponse(value,matches[0],anthropic);
    }
  }
  if (Array.isArray(value)) {
    return value.map((item,i)=>decodeResponse(item,schema.prefixItems?.[i] ??
      (typeof schema.items === 'object' ? schema.items : {}),anthropic));
  }
  if (value && typeof value === 'object' && schema.properties) {
    const required = new Set(schema.required);
    return Object.fromEntries(Object.entries(value).flatMap(([key,item])=>{
      const child = Object.hasOwn(schema.properties!,key) ? schema.properties![key] : undefined;
      if (child && item === null && !required.has(key)) return [];
      return [[key,child ? decodeResponse(item,child,anthropic) : item]];
    }));
  }
  return value;
}
