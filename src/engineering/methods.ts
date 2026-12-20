import { reservedName } from './programArithmetic';
import type { Drafting, ExpandedProgram, FeatureTemplate, MethodCall, MethodDefinition, Panel, ProgramTool, Unit } from './programSchema';

type Scalar = number | string;
const list = (n:number) => Array.from({length:n},(_,i)=>i+1);
const distinct = (names:string[],what:string) => {
  if (new Set(names).size !== names.length) throw Error('Choose distinct ' + what + '.');
};
function handle(prefix:string, name:string) {
  const key = prefix + '_' + name;
  if (key.length > 30) throw Error('Shorten the generated handle ' + key + ' to 30 characters.');
  return key;
}

// Expand to the same data as a hand-written project. References are renamed
// at token boundaries. Numeric expressions continue through the bounded
// evaluator, including arguments a particular method does not end up using.
export function expandProgram(source:ProgramTool, log:Drafting) {
  const definitions = new Map<string,MethodDefinition>();
  const estimates = new Map<string,number>();
  const outputs = new Map<string,string[]>();
  const used = new Set<string>();
  const tool:ExpandedProgram = {
    ...source, panels:[...source.panels], lets:{...source.lets},
    joins:[], finishes:[], constraints:[], features:undefined,states:undefined,
  };
  const units = new Map<string,Unit>();
  const bytes = new TextEncoder().encode(JSON.stringify(source)).length;
  if (bytes > 128000) throw Error('Split the program into fewer than 128000 bytes.');
  log.resources.bytes = bytes;

  for (const group of source.groups ?? []) {
    if (!group.panels.length) throw Error('Cut at least one panel in group ' + group.id + '.');
    if (group.panels.reduce((sum,p)=>sum+(p.copies??1),0) > 64)
      throw Error('Group ' + group.id + ' exceeds 64 physical copies.');
    if (group.detachable) {
      if (!tool.panels.length) throw Error('Create the main assembly before a detachable group.');
      log.separate.push(group.panels[0].id);
    }
    log.groups.push({id:group.id,handles:group.panels.map(p=>p.id)});
    tool.panels.push(...group.panels);
    tool.joins!.push(...group.joins ?? []);
    tool.finishes!.push(...group.finishes ?? []);
  }
  distinct(log.groups.map(g=>g.id),'group IDs');
  if (source.panels.reduce((sum,p)=>sum+(p.copies??1),0)>64)
    throw Error('Split the design into batches of at most 64 physical cuts.');

  for (const method of source.methods ?? []) {
    const {id,body,effects,version} = method;
    if (definitions.has(id)) throw Error('Duplicate method ' + id + '.');
    if (body.panels.some(p=>p.label)) throw Error('Use the parameterized panel ID as the method label.');
    const locals = [...Object.keys(method.inputs),...Object.keys(body.lets ?? {}),...body.panels.map(p=>p.id)];
    distinct(locals,'method inputs and local names in ' + id);
    if (locals.some(name=>reservedName(name) || ['i','t'].includes(name)))
      throw Error('Method ' + id + ' shadows a built-in parameter.');
    const writes = new Set<MethodDefinition['effects'][number]>();
    if (body.panels.length) writes.add('cut');
    if (body.panels.some(p=>p.shape)) writes.add('shape');
    if (body.joins?.length) writes.add('join');
    if (body.finishes?.length) writes.add('finish');
    if (body.features?.length) writes.add('feature');
    if (body.states?.length) writes.add('state');
    let work = 1 + body.panels.reduce((s,p)=>s+(p.copies??1),0)
      + (body.joins?.length??0) + (body.finishes?.length??0)
      + (body.states?.length??0) + (body.features?.length??0)
      + method.preconditions.length + method.checks.length;
    const dependencies = new Set<string>();
    const handles = body.panels.map(p=>p.id);
    for (const call of body.calls ?? []) {
      const dependency = definitions.get(call.id);
      if (!dependency) throw Error('No recursion or forward calls. Define ' + call.id + ' before ' + id + '.');
      dependency.effects.forEach(e=>writes.add(e));
      work += estimates.get(call.id)! * (call.repeat??1);
      if (work>512) throw Error('Method '+id+' exceeds the expansion limit.');
      for (const index of list(call.repeat??1)) {
        const as=call.repeat===undefined?call.as:handle(call.as,String(index));
        for (const panel of outputs.get(call.id)!) handles.push(handle(as,panel));
      }
      dependencies.add(call.id);
    }
    if (work > 512) throw Error('Method ' + id + ' exceeds the expansion limit.');
    if (!writes.size) throw Error('Define a concrete effect for ' + id + '.');
    distinct([...Object.keys(method.inputs),...Object.keys(body.lets??{}),...handles],'output handles in '+id);
    outputs.set(id,handles);
    distinct(effects,'effects in ' + id);
    for (const effect of writes) if (!effects.includes(effect))
      throw Error('Undeclared effect ' + effect + ' in method ' + id + '.');
    for (const effect of effects) if (!writes.has(effect)) throw Error('Missing declared effect ' + effect + ' in ' + id + '.');
    log.methods.push({id,version,work,dependencies:[...dependencies]});
    estimates.set(id,work);
    definitions.set(id,method);
  }

  function bind(name:string,value:Scalar,unit?:Unit) {
    if (Object.hasOwn(tool.lets!,name)) throw Error('Duplicate measurement ' + name + '.');
    tool.lets![name]=value;
    if (unit) units.set(name,unit);
  }
  // A planner may repeat the same literal in lets and in the typed
  // parameter list. Canonicalize only an identical source seed, before
  // expanding calls. Aliases, calculated expressions and two declarations
  // of a typed input remain errors, even if they happen to evaluate equally.
  for (const v of source.variables ?? []) {
    const seed=source.lets?.[v.id];
    if (seed===v.value || (typeof seed==='string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(seed.trim()) && Number(seed)===v.value))
      delete tool.lets![v.id];
  }
  const current = new Set(tool.panels.map(p=>p.id));
  const aliases = new Set<string>();
  function apply(call:MethodCall) {
    const method = definitions.get(call.id);
    if (!method) throw Error('Define method ' + call.id + ' before using it.');
    const {body,inputs} = method;
    used.add(method.id);
    const args = [...Object.keys(call.targets), ...Object.keys(call.values)];
    distinct(args,'arguments for ' + method.id);
    if (args.length !== Object.keys(inputs).length || args.some(arg=>!Object.hasOwn(inputs,arg)))
      throw Error('Supply exactly the declared inputs for ' + method.id + '.');
    for (const index of list(call.repeat ?? 1)) {
      if (log.calls.length >= 64) throw Error('Method expansion exceeds 64 calls.');
      const prefix = call.repeat === undefined ? call.as : handle(call.as,String(index));
      if (aliases.has(prefix)) throw Error('Duplicate method alias ' + prefix + '.');
      aliases.add(prefix);
      const handles:string[] = [];
      log.calls.push({id:method.id,as:prefix,handles,targets:call.targets,
        preconditions:method.preconditions.map(c=>handle(prefix,c.id)),checks:method.checks.map(c=>handle(prefix,c.id))});
      const ids = new Map<string,string>(), names = new Map<string,string>();
      for (const [arg,type] of Object.entries(inputs)) {
        if (type === 'panel') {
          const target = call.targets[arg];
          if (!target || !current.has(target)) throw Error('Unknown target ' + target + ' for ' + method.id + '.' + arg + '.');
          ids.set(arg,target);
        } else {
          const value = call.values[arg];
          if (!value || value.unit !== type) throw Error(method.id + '.' + arg + ' requires ' + type + '.');
          const key = handle(prefix,arg);
          bind(key,call.repeat && typeof value.value==='string'?value.value.replace(/(?<![\w.])i(?![\w.])/g,String(index)):value.value,type);
          names.set(arg,key);
        }
      }
      // A containing method may use a nested cut in a formula or a profile.
      // Reserve its handle now, and let the panel dependency graph decide
      // build order or reject an actual cycle before any geometry is cut.
      for (const name of outputs.get(method.id)!) ids.set(name,handle(prefix,name));
      for (const name of Object.keys(body.lets ?? {})) names.set(name,handle(prefix,name));

      function panel(id:string) {
        const key = ids.get(id);
        if (!key) throw Error('Undeclared panel ' + id + ' in method ' + call.id + '.');
        return key;
      }
      function edge(ref:string) {
        const [key,...tail] = ref.split('.');
        return [panel(key),...tail].join('.');
      }
      function expr(s:Scalar):Scalar {
        if (typeof s === 'number'||s==='fit()') return s;
        return s.replace(/[A-Za-z]\w*(?:\.(?:[1-9]\d?\.)?[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?)?/g,token=>{
          if (token.includes('.')) return edge(token);
          if (token==='i') return String(index);
          if (token==='t' || reservedName(token)) return token;
          const name = names.get(token);
          if (!name) throw Error('Undeclared measurement ' + token + ' in ' + call.id + '.');
          return name;
        });
      }
      // Only fields containing scalars or a typed trace reference are rewritten.
      // Use schema-validated data, never substitute through serialized JSON.
      function row<T>(obj:T):T {
        if (Array.isArray(obj)) return obj.map(row) as T;
        if (typeof obj === 'string') return expr(obj) as T;
        if (!obj || typeof obj !== 'object') return obj;
        return Object.fromEntries(Object.entries(obj).map(([k,v])=>[
          k, k==='edge' && typeof v==='string' && v.includes('.') ? edge(v)
            : ['op','id','edge','ids','edges'].includes(k) ? v : row(v),
        ])) as T;
      }
      const maybe = (v?:Scalar) => v === undefined ? undefined : expr(v);
      for (const [name,x] of Object.entries(body.lets ?? {})) bind(names.get(name)!,expr(x));
      for (const p of body.panels) {
        const id = panel(p.id);
        if (current.has(id)) throw Error('Generated panel ' + id + ' already exists.');
        const next:Panel = {
          ...p,id,profile:p.profile && panel(p.profile),
          points:row(p.points),size:row(p.size),start:row(p.start),
          path:row(p.path),shape:row(p.shape),transforms:row(p.transforms),
        };
        tool.panels.push(next);
        handles.push(id);
        current.add(id);
      }
      for (const nested of body.calls ?? []) {
        const start = tool.panels.length;
        const as = handle(prefix,nested.as);
        apply({...nested,as,targets:Object.fromEntries(Object.entries(nested.targets).map(([k,v])=>[k,panel(v)])),
          values:Object.fromEntries(Object.entries(nested.values).map(([k,v])=>[k,{...v,value:expr(v.value)}]))});
        for (const p of tool.panels.slice(start)) {
          handles.push(p.id);
        }
      }
      for (const j of body.joins ?? []) tool.joins!.push({
        ...j,a:edge(j.a),b:edge(j.b),
        ...(j.chain&&j.chain!=='copies'&&j.chain!=='reverse'&&{chain:j.chain.split(',').map(edge).join(',')}),
        ratio:j.ratio==='auto'?'auto':maybe(j.ratio),gap:j.gap==='auto'?'auto':maybe(j.gap),zip:maybe(j.zip),
        opening:maybe(j.opening),at:maybe(j.at),notches:row(j.notches),
      });
      for (const f of body.finishes ?? [])
        tool.finishes!.push({...f,edge:edge(f.edge),allowance:maybe(f.allowance)});
      for (const f of body.features??[]) {
        if (!f.panel) throw Error('Declare a target panel for the '+f.kind+' effect of '+call.id+'.');
        const item=Object.fromEntries(Object.entries(f).map(([k,v])=>
          [k,k==='panel'?panel(f.panel!):k.endsWith('Mm') && typeof v==='string'?expr(v):v]));
        (tool.features??=[]).push(item as FeatureTemplate);
      }
      for (const s of body.states??[])
        (tool.states??=[]).push({...s,id:handle(prefix,s.id),edge:edge(s.edge)});
      for (const c of [...method.preconditions,...method.checks])
        tool.constraints!.push({...c,id:handle(prefix,c.id),actual:expr(c.actual),target:expr(c.target)});
      if (tool.panels.length>64 || tool.joins!.length>180 || tool.finishes!.length>200 ||
        tool.constraints!.length>128 || Object.keys(tool.lets!).length>256 ||
        (tool.states?.length??0)>48 || (tool.features?.length??0)>32)
        throw Error('Reduce the expanded method count or panel work.');
    }
  }
  for (const call of source.calls ?? []) apply(call);
  for (const id of definitions.keys()) if (!used.has(id)) throw Error('Apply or remove unused method ' + id + '.');
  tool.joins!.push(...source.joins ?? []);
  tool.finishes!.push(...source.finishes ?? []);
  tool.constraints!.push(...source.constraints ?? []);
  if (source.features) (tool.features??=[]).push(...source.features);
  if (source.states) (tool.states??=[]).push(...source.states);
  if ((tool.features?.length??0)>32 || (tool.states?.length??0)>48)
    throw Error('Limit the complete assembly to 16 attachments and 48 state changes.');
  if (!tool.panels.length || tool.panels.length>64 || tool.constraints!.length>128 ||
    tool.joins!.length>180 || tool.finishes!.length>200)
    throw Error('Define 1–64 panel types and limit the total seam and constraint work.');
  distinct(tool.constraints!.map(c=>c.id),'constraint IDs');
  for (const v of source.variables ?? []) bind(v.id,v.value,v.unit);
  return {tool,units};
}
