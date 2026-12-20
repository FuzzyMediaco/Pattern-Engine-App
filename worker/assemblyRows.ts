
type Row=Record<string,unknown>;
const isRow=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
// The models can build subassemblies by referencing already declared
// panels. Turn those references into owned definitions once, before the
// normal full program validator and compiler. Never resolve an ID from a
// different revision, infer a missing cut or copy a panel into two groups.
export function resolveAssemblyRows(raw:unknown):unknown{
  if(!isRow(raw)||raw.method!=='program'||!Array.isArray(raw.panels)||raw.panels.length>64)return raw;
  const singleShape=(p:unknown)=>{
    if(!isRow(p)||!Array.isArray(p.shape)||p.shape.length!==1||!isRow(p.shape[0]))return p;
    return {...p,shape:p.shape[0]};
  };
  const panels=raw.panels.map(singleShape);
  if(raw.groups===undefined)return {...raw,panels};
  if(!Array.isArray(raw.groups)||raw.groups.length>8)return raw;
  const byId=new Map<string,Row>(),consumed=new Set<string>();
  for(const p of panels){
    if(!isRow(p)||typeof p.id!=='string'||byId.has(p.id))return raw;
    byId.set(p.id,p);
  }
  const groups=[];
  for(const group of raw.groups){
    if(!isRow(group)||!Array.isArray(group.panels)||group.panels.length>24)return raw;
    const entries=[];
    for(const r of group.panels){
      if(typeof r!=='string'){
        entries.push(singleShape(r));
        continue;
      }
      if(!byId.has(r)||consumed.has(r))return raw;
      consumed.add(r);
      entries.push(byId.get(r));
    }
    groups.push({...group,panels:entries});
  }
  const main=panels.filter(p=>!isRow(p)||!consumed.has(String(p.id)));
  // Ambiguous ordering can change formula dependencies or the primary
  // item. Only resolve references if the same flattened cut order survives.
  if(consumed.size){
    const expected=Array.from(byId.keys());
    const actual=[...main,...groups.flatMap(g=>g.panels)].filter(isRow)
      .map(p=>String(p.id)).filter(id=>byId.has(id));
    if(expected.length!==actual.length||expected.some((id,i)=>id!==actual[i]))return raw;
  }
  return {...raw,panels:main,groups};
}
