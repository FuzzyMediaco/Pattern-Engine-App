import {boundedJson} from '../src/engineering/boundedJson';
export {boundedJson} from '../src/engineering/boundedJson';
import {z} from 'zod';
import {programFeaturesSchema} from '../src/engineering/featureSchema';
import {programTool} from '../src/engineering/programSchema';

// Keep the common CAD rows structural without putting the entire recursive
// expression and method language into either provider's constrained grammar.
const panel=programTool.shape.panels.element;
const seam=programTool.shape.joins.unwrap().element;
// A comma is outside the canonical edge vocabulary. It is an explicit
// separator only on the hosted wire. No adjacency or matching is inferred.
const edgeList=z.string().min(3).max(6400).refine(text=>{
  const refs=text.split(',');
  return refs.length<=72 && refs.every(ref=>seam.shape.a.safeParse(ref).success);
}).describe('One panel.edge reference or an ordered list of full references separated by commas without spaces. Join lists must have equal lengths.');
const finish=programTool.shape.finishes.unwrap().element.extend({edge:edgeList});
const kinds=programFeaturesSchema.element.options;
const parameters=new Map<string,string[]>();
for(const {shape} of kinds) {
  const names=Object.keys(shape).filter(key=>key!=='kind' && key!=='panel');
  const tags=shape.kind instanceof z.ZodLiteral ? shape.kind.values : shape.kind.options;
  for(const key of tags)parameters.set(key,names);
}
const featureKinds=[...parameters.keys()];
const featureFields=[...new Set([...parameters.values()].flat())];
const settings=Object.keys(programTool.shape)
  .filter(key=>!['method','panels','joins','finishes','features'].includes(key));

const compactPanel=panel.pick({
  id:true,form:true,size:true,profile:true,points:true,copies:true,
}).required({copies:true}).extend({extra:z.string().max(6400).optional().describe(
  'Only if needed, one JSON object for mirror, material, label, start, path, transforms or shape.')}).strict();
// A sparse list avoids enumerating every permutation of opening, ratio,
// orientation and tolerance options in the constrained decoder.
const seamFields=Object.keys(seam.shape).filter(key=>!['a','b','kind','notches'].includes(key));
const compactSeam=seam.pick({a:true,b:true,kind:true}).required({kind:true}).extend({
  a:edgeList,b:edgeList,
  fields:z.array(z.object({name:z.enum(seamFields),value:z.union([z.string(),z.number()])}).strict())
    .max(seamFields.length).describe('One named value per join option. Use [] if none.'),
  notches:z.array(seam.shape.notches.unwrap().element).max(20),
}).strict();
const feature=z.object({
  kind:z.enum(featureKinds),
  panel:z.string().max(48).optional(),
  fields:z.array(z.object({
    name:z.enum(featureFields),value:z.union([z.number(),z.string(),z.boolean()]),
  }).strict()).max(featureFields.length).describe('One named value per feature parameter. Use [] if none.'),
}).strict();
const setting=z.object({
  name:z.enum(settings),
  json:z.string().min(1).max(6400).describe('One JSON value for this program field only. For allowanceMm encode a number in mm from 0 to 35.'),
}).strict();

export const programWire=z.object({
  method:z.literal('program'),
  construction:z.object({
    panels:z.array(compactPanel).max(24),
    joins:z.array(compactSeam).max(72),
    finishes:z.array(finish).max(72),
    features:z.array(feature).max(16),
    settings:z.array(setting).max(settings.length),
  }).strict().describe('Use empty lists for unused collections. At most 6400 characters after expansion.'),
}).strict();

// Anthropic compiles alternatives inside each nested row combinatorially.
// Keep all origins and references typed. One bounded, separately parsed
// extension carries the non-uniform parameters of each row. None of the
// construction fields is optional or union-typed in this provider grammar.
const extension=z.string().min(2).max(6400).describe('One JSON object of remaining fields, {} if none.');
export const anthropicProgramWire=z.object({
  method:z.literal('program'),
  encoding:z.literal('rows'),
  construction:z.object({
    panels:z.array(compactPanel.pick({id:true,form:true,copies:true}).extend({json:extension})).max(24),
    joins:z.array(compactSeam.pick({a:true,b:true,kind:true}).extend({json:extension})).max(72),
    finishes:z.array(finish.pick({edge:true,how:true}).extend({json:extension})).max(72),
    features:z.array(feature.pick({kind:true}).extend({json:extension})).max(16),
    settings:z.array(setting).max(settings.length),
  }).strict().describe('Use [] for unused lists. Maximum 6400 expanded characters.'),
}).strict();

type Rows=z.infer<typeof programWire>['construction'];
type RecordData=Record<string,unknown>;
type Expanded={tool:RecordData}|{location:string};

const panelExtras=new Set(['material','mirror','label','start','path','transforms','shape']);
export function expandRows(rows:Rows):Expanded {
  const panels:RecordData[]=[],joins:RecordData[]=[],features:RecordData[]=[];
  let path='concept.tool.construction';
  const problem=(detail:string)=>({location:path+' ('+detail+')'});
  try{
    for(const [index,{extra,...panel}] of rows.panels.entries()) {
      if(extra===undefined){panels.push(panel);continue;}
      path='concept.tool.construction.panels.'+index+'.extra';
      const fields=boundedJson(extra);
      if(!fields || typeof fields!=='object'||Array.isArray(fields)||
         Object.keys(fields).some(key=>!panelExtras.has(key)))
        return problem('only mirror, material, label, start, path, transforms or shape belong here');
      panels.push({...panel,...fields});
    }
    for(const [group,entries,target] of [
      ['joins',rows.joins,joins],['features',rows.features,features],
    ] as const){
      for(const [index,{fields,...base}] of entries.entries()) {
        const row:RecordData={...base};
        const allowed=group==='features'?parameters.get(base.kind):seamFields;
        if(group==='joins' && Array.isArray(row.notches) && !row.notches.length)delete row.notches;
        for(const [i,{name,value}] of fields.entries()) {
          path='concept.tool.construction.'+group+'.'+index+'.fields.'+i+'.name';
          if(Object.hasOwn(row,name))return problem('supply this parameter once');
          if(!allowed?.includes(name)){
            const list=allowed?.join('|');
            return problem(list && list.length<=140?'allowed '+list:'choose a parameter for this kind');
          }
          row[name]=value;
        }
        target.push(row);
      }
    }
  }catch(error){
    if(error instanceof SyntaxError)return problem('one complete JSON value with unique keys and balanced brackets');
    throw error;
  }
  return finishProgram(panels,joins,rows.finishes,features,rows.settings);
}

const extensionKeys={
  panels:new Set(Object.keys(panel.shape).filter(key=>!['id','form','copies'].includes(key))),
  joins:new Set([...seamFields,'notches']),
  finishes:new Set(['allowance','folds']),
};
// The expanded fields go through programTool after this conversion. A
// provider extension cannot overwrite a typed origin or inject a new action.
export function expandAnthropicRows(rows:z.infer<typeof anthropicProgramWire>['construction']):Expanded {
  const expanded:Record<'panels'|'joins'|'finishes'|'features',RecordData[]>={
    panels:[],joins:[],finishes:[],features:[],
  };
  for(const group of ['panels','joins','finishes','features'] as const) {
    for(const [index,{json,...base}] of rows[group].entries()) {
      const path='concept.tool.construction.'+group+'.'+index+'.json';
      let fields:unknown;
      try{fields=boundedJson(json);}catch(error){
        if(error instanceof SyntaxError)return {location:path+' (one complete JSON object with unique keys)'};
        throw error;
      }
      const allowed=group==='features' ?
        new Set(['panel',...(parameters.get('kind' in base ? base.kind : '')??[])]) : extensionKeys[group];
      if(!fields || typeof fields!=='object' || Array.isArray(fields) ||
          Object.keys(fields).some(key=>!allowed.has(key))){
        const list=[...allowed].join('|');
        return {location:path+' ('+(list.length<=140?'allowed '+list:'only the remaining fields for this kind')+')'};
      }
      expanded[group].push({...base,...fields});
    }
  }
  return finishProgram(expanded.panels,expanded.joins,expanded.finishes,expanded.features,rows.settings);
}

function finishProgram(panels:RecordData[],joinRows:RecordData[],finishRows:RecordData[],features:RecordData[],
  settings:Rows['settings']):Expanded {
  // Preserve sequence, copy references, notch order and all seam parameters.
  // Both the row count and character budget apply AFTER expansion.
  const joins:RecordData[]=[],finishes:RecordData[]=[];
  for(const [index,row] of joinRows.entries()){
    if(typeof row.a!=='string'||typeof row.b!=='string')
      return {location:'concept.tool.construction.joins.'+index+' (supply both edge references)'};
    const a=row.a.split(','), b=row.b.split(',');
    if(a.length!==b.length)return {location:'concept.tool.construction.joins.'+index+
      ' (pair a and b in order, with one full edge reference on each side of every pair)'};
    if(joins.length+a.length>72)return {location:'concept.tool.construction.joins (at most 72 expanded joins)'};
    for(const [i,edge] of a.entries())joins.push({...row,a:edge,b:b[i]});
  }
  for(const row of finishRows){
    if(typeof row.edge!=='string')return {location:'concept.tool.construction.finishes (supply an edge reference)'};
    const edges=row.edge.split(',');
    if(finishes.length+edges.length>72)return {location:'concept.tool.construction.finishes (at most 72 expanded finishes)'};
    for(const edge of edges)finishes.push({...row,edge});
  }
  const extra:RecordData={};
  let path='concept.tool.construction.settings';
  const problem=(detail:string)=>({location:path+' ('+detail+')'});
  try{
    for(const [index,{name,json}] of settings.entries()) {
      path='concept.tool.construction.settings.'+index+'.name';
      if(Object.hasOwn(extra,name))return problem('supply this program field once');
      path='concept.tool.construction.settings.'+index+'.json';
      extra[name]=boundedJson(json);
      // A stated allowance is never a nullable placeholder. Invalid or
      // out-of-range values must not silently become the default cut.
      if(name==='allowanceMm'&&!programTool.shape.allowanceMm.unwrap().safeParse(extra[name]).success)
        return problem('allowanceMm must be one numeric value in mm from 0 to 35');
    }
  }catch(error){
    if(error instanceof SyntaxError)return problem('one complete JSON value with unique keys and balanced brackets');
    throw error;
  }
  // Enforce the old definition limit on the canonical, unescaped program.
  // No casts to a ProgramTool here. The strict local schema and compiler still
  // check every dimension, operation, reference and feature-specific field.
  const body={panels,joins,finishes,...(features.length ? {features} : {}),...extra};
  if(JSON.stringify(body).length>6400)
    return {location:'concept.tool.construction (expanded program exceeds 6400 characters, simplify repeated geometry)'};
  return {tool:{method:'program',...body}};
}
