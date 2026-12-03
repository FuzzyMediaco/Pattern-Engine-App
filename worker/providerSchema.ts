import { z } from 'zod';
import {intakeDecisionSchema,planForMethod} from '../src/ai/protocol';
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
  const packedCad=provider==='anthropic'&&schema===planForMethod('cad');
  const source: JsonSchema = z.toJSONSchema(packed?packedIntakeSchema:schema) as JsonSchema;
  if(packedCad){
    // Claude caps compiled grammar size. Keep the result envelope strict
    // and parse the bounded inner program with the same CAD Zod schema.
    source.properties!.proposal.properties!.shape={
      type:'object',required:['kind','program'],additionalProperties:false,
      properties:{
        kind:{type:'string',const:'cad'},
        program:{type:'string',maxLength:45_000,description:'One serialized JSON object for the version 1 CAD program. Include kind, version, parts, seams, finishes and onlays inside. Use the optional CAD fields only as needed. No Markdown or other text.'},
      },
    };
  }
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
      const fixedProperties=provider==='openai';
      const required = new Set(node.required);
      result.properties = Object.fromEntries(Object.entries(node.properties).map(([key,child])=>{
        const item = convert(child);
        return [key,fixedProperties && !required.has(key) ? {anyOf:[item,{type:'null'}]} : item];
      }));
      result.required = fixedProperties ? Object.keys(node.properties) : [...required];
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
    if(packedCad){
      const envelope=z.object({proposal:z.object({shape:z.object({kind:z.literal('cad'),
        program:z.string().max(45_000)}).strict()}).passthrough()}).passthrough().parse(normalized);
      return {...envelope,proposal:{...envelope.proposal,shape:JSON.parse(envelope.proposal.shape.program)}};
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
