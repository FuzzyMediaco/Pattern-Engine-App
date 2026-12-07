import { z } from 'zod';
import { cadId, cadOperations, cadProgramSchema, cadOperationSchema, type CadProgram } from '../src/local/developable/cadProgramSchema';
import { materializeCadCuts } from '../src/local/developable/cadKernel';
import { CadConstraint } from '../src/local/developable/cadState';

const editable = cadProgramSchema.pick({
  parameters: true, materials: true, pieces: true, features: true, joints: true, finishes: true,
  assemblies: true, measures: true, evidence: true,
});
const collections = {
  parameter: 'parameters', material: 'materials', piece: 'pieces', operation: 'features',
  joint: 'joints', finish: 'finishes', assembly: 'assemblies', measure: 'measures', evidence: 'evidence',
} as const;
const inputs = {
  parameter: editable.shape.parameters.element, material: editable.shape.materials.element,
  piece: editable.shape.pieces.element, operation: cadOperationSchema, joint: editable.shape.joints.element,
  finish: editable.shape.finishes.element, assembly: editable.shape.assemblies.element,
  measure: editable.shape.measures.element, evidence: editable.shape.evidence.unwrap().element.extend({
    label:z.string().trim().max(600).optional(),
  }),
};
const collectionName = z.enum(Object.keys(collections) as [keyof typeof collections, ...(keyof typeof collections)[]]);
const operationNames = Object.keys(cadOperations) as (keyof typeof cadOperations)[];
const toolNames = [...collectionName.options, ...operationNames, 'remove', 'inspect'] as const;
const inspectSchema = z.strictObject({
  piece: cadId.optional(), operation: cadId.optional(),
  edges: z.union([cadId.array().max(12),z.literal(true)]).optional(), copy: z.number().int().min(0).max(31).optional(),
});
const removeTables = new Map<string,keyof typeof collections>(collectionName.options.flatMap(table =>
  [[table,table],[collections[table],table]]));
const removeSchema = z.strictObject({ table: z.enum([...removeTables.keys()] as [string,...string[]]), id: cadId });
export const cadToolCallSchema = z.strictObject({
  tool: z.enum(toolNames),
  arguments: z.string().min(2).max(11_000).describe('One serialized JSON object validated by the selected deterministic CAD tool.'),
});
export const cadToolStepSchema = z.strictObject({
  action: z.enum(['draft', 'inspect', 'verify', 'question', 'unsupported']),
  strategy: z.string().trim().min(1).max(100),
  calls: cadToolCallSchema.array().max(40),
  change: z.string().trim().min(1).max(360),
});

export type AuthoringProgram = Omit<CadProgram, 'evidence'> & { evidence: NonNullable<CadProgram['evidence']> };
type Call = z.infer<typeof cadToolCallSchema>;

const limit = new Map<keyof typeof collections, number>([
  ['parameter', 80], ['material', 10], ['piece', 64], ['operation', 96], ['joint', 180],
  ['finish', 200], ['assembly', 32], ['measure', 40], ['evidence', 40],
]);
type ToolSchema = {
  type?: string; const?: unknown; enum?: string[]; prefixItems?: ToolSchema[];
  oneOf?: ToolSchema[]; anyOf?: ToolSchema[]; items?: ToolSchema;
  properties?: Record<string, ToolSchema>; required?: string[];
};
function schemaSignature(node: ToolSchema): string {
  if (node.const !== undefined) return JSON.stringify(node.const);
  if (node.enum) return node.enum.join('|');
  if (node.oneOf || node.anyOf) return '(' + (node.oneOf ?? node.anyOf)!.map(schemaSignature).join(' | ') + ')';
  if (node.prefixItems) return '[' + node.prefixItems.map(schemaSignature).join(', ') + ']';
  if (node.type === 'array') return schemaSignature(node.items ?? {}) + '[]';
  if (!node.properties) return node.type === 'integer' ? 'int' : node.type ?? 'value';
  return '{' + Object.entries(node.properties).map(([name, field]) =>
    name + (node.required?.includes(name) ? '' : '?') + ':' + schemaSignature(field)).join(', ') + '}';
}

const scalar = '(number | {ref:string, scale?:number, offset?:number})';
const point = '{x:' + scalar + ', y:' + scalar + '}';
const edge = '{piece:string, copy:int, edge:string}';
const interval = '{id:string, first:string, last?:string, from?:number, to?:number}';
const cut = '{id:string, label:string, material:string, quantity:int, mirror?:boolean, foldEdge?:string, grain?:[' + point + ', ' + point + '], allowances?:{edge:string, mm:' + scalar + '}[]}';
const signature = (schema: z.ZodType) => schemaSignature(z.toJSONSchema(schema) as ToolSchema)
  .replaceAll(cut, 'Cut').replaceAll(point, 'Point').replaceAll(scalar, 'Mm').replaceAll(edge, 'Edge')
  .replaceAll(interval, 'Interval').replaceAll(', after?:string[]', '');
const schemaDocs = {
  plan: Object.fromEntries(['parameter', 'material', 'assembly', 'evidence'].map(name => [name, signature(inputs[name as keyof typeof inputs])])),
  draft: Object.fromEntries(['piece', 'joint', 'finish', 'measure'].map(name => [name, signature(inputs[name as keyof typeof inputs])])),
  features: Object.fromEntries(operationNames.map(name => [name, signature(cadOperations[name])])),
};

export function cadToolInstructions(relevant: string[] = []) {
  return {
    editing: 'Pass tool name and a JSON-string arguments object. Type signatures show optional fields with ?. All IDs begin with a letter and contain only letters, digits, underscores or hyphens. Write to replace a row by ID. Remove {table,id} deletes an unlocked row. Inspect {piece,copy,edges} walks edges: use an array of edge IDs or true for all. Inspect {operation} shows results or an operation signature. Use after:[IDs] on operations and joints to specify dependency order.',
    types: {
      Mm: 'number or {ref:<parameter id>, scale?:number, offset?:number}',
      Point: '{x:Mm, y:Mm}',
      Edge: '{piece:<cut id>, copy:<zero-based physical index>, edge:<segment, interval or mark id>}',
      Interval: '{id,first:<segment id>,last?:<segment id>,from?:<arc-length fraction>,to?:<arc-length fraction>}',
      Cut: '{id,label,material:<material id>,quantity:int,mirror?:boolean,foldEdge?:string,grain?:[Point,Point],allowances?:[{edge,mm:Mm}]}',
    },
    planning: schemaDocs.plan,
    drafting: schemaDocs.draft,
    operations: Object.fromEntries(Object.entries(schemaDocs.features).filter(([name]) => relevant.includes(name) ||
      ['profile','layer','span','perimeter-band','sew-rims','join-edges','finish-edges','apply-layer','place-layers'].includes(name))),
    availableOperationTools: operationNames,
  };
}

function commandInput(call: Call): unknown {
  try { return JSON.parse(call.arguments); }
  catch { throw new CadConstraint('tool-json', call.tool + ' arguments must be a single valid JSON object.'); }
}

export function applyCadTools(program: AuthoringProgram, calls: Call[], requirementLabels: ReadonlyMap<string, string> = new Map()) {
  const next = structuredClone(program);
  const inspections: z.infer<typeof inspectSchema>[] = [];
  const changed: string[] = [];
  const rejected: CadConstraint[] = [];
  const locked = new Set(program.parameters.filter(parameter => parameter.locked).map(parameter => parameter.id));
  const touched = new Set<string>();
  function row(table: keyof typeof collections, id: string) {
    const collection = next[collections[table]] as { id: string }[];
    const index = collection.findIndex(value => value.id === id);
    const handle = table + '/' + id;
    if (table === 'parameter' && locked.has(id))
      throw new CadConstraint('locked-parameter', 'Keep the confirmed parameter ' + id + ' intact.');
    if (touched.has(handle)) throw new CadConstraint('duplicate-tool-write', 'Edit ' + handle + ' only once per tool batch.');
    touched.add(handle);
    return { collection, index, handle };
  }
  for (const call of calls) {
    try {
      const value = commandInput(call);
      if (call.tool === 'inspect') {
        inspections.push(inspectSchema.parse(value));
        continue;
      }
      if (call.tool === 'remove') {
        const { table, id } = removeSchema.parse(value);
        const { collection, index, handle } = row(removeTables.get(table)!, id);
        if (index < 0) throw new CadConstraint('tool-missing-row', 'No entry ' + handle + ' to remove.');
        collection.splice(index, 1);
        changed.push(handle);
        continue;
      }
      const table = Object.hasOwn(inputs, call.tool) ? call.tool as keyof typeof inputs : 'operation';
      const schema = table === call.tool ? inputs[table] : cadOperations[call.tool as keyof typeof cadOperations];
      const checked = schema.parse(value);
      const record = table === 'evidence' && 'handles' in checked
        ? { ...checked, label: requirementLabels.get(checked.id) ?? checked.label?.slice(0,160) ?? checked.id }
        : checked;
      if (table === 'parameter' && 'locked' in record && record.locked)
        throw new CadConstraint('locked-parameter', 'Only confirmed values supplied by the studio may be locked.');
      const { collection, index, handle } = row(table, record.id);
      if (index >= 0 && JSON.stringify(collection[index]) === JSON.stringify(record)) continue;
      if (index < 0 && collection.length >= limit.get(table)!)
        throw new CadConstraint('tool-row-limit', 'The ' + table + ' table has reached its drafting limit.');
      if (index < 0) collection.push(record);
      else collection[index] = record;
      changed.push(handle);
    } catch (error) {
      if (error instanceof z.ZodError) {
        const first = error.issues[0];
        rejected.push(new CadConstraint('tool-schema', call.tool + ' ' + first.path.join('.') + ': ' + first.message, {
          operation: call.tool, repair: ['inspect the named tool arguments and submit a valid update'],
        }));
      } else if (error instanceof CadConstraint) {
        rejected.push(error);
      } else {
        throw error;
      }
    }
  }
  if (JSON.stringify(next).length > 105_000) throw new CadConstraint('program-size', 'The CAD checkpoint exceeds the draft size limit.');
  return { program: next, inspections, changed, rejected };
}

export function inspectToolBatch(program: AuthoringProgram, requests: z.infer<typeof inspectSchema>[]) {
  const state = materializeCadCuts(program);
  if (!requests.length) return {
    pieces: [...state.pieces].map(([id,piece])=>({id,cuts:piece.definition.quantity,stock:piece.definition.material,
      widthMm:Math.max(...piece.points.map(point=>point.x))-piece.origin.x,
      heightMm:Math.max(...piece.points.map(point=>point.y))-piece.origin.y})),
    operations: [...state.reports].map(([id,report])=>({id,pieces:report.pieces,
      joints:report.automaticJoints?.length,finishes:report.automaticFinishes?.length})),
  };
  return requests.slice(0, 12).map(request => {
    if (request.operation) return state.reports.get(request.operation) ?? {
      availableOperations: [...state.reports.keys()], tools: schemaDocs.features[request.operation],
    };
    if (!request.piece) return { pieces: [...state.pieces.keys()] };
    const cut = state.piece(request.piece, request.copy ?? 0);
    const handles = [...cut.ranges.keys(), ...cut.intervals.keys(), ...cut.marks.keys()];
    const selected=Array.isArray(request.edges)&&request.edges.length?request.edges:handles.slice(0,24);
    return { piece: request.piece, originMm:cut.origin, handles:selected,
      lengthsMm:selected.map(edge => ({
        edge, length: state.edge({ piece: request.piece!, copy: request.copy ?? 0, edge }).length,
      })) };
  });
}
