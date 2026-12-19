import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {turnSchema,blankTurnSchema,type Concept,type Provider,type Turn} from '../src/atelier/contract';
import {applyProgramPatch,type ModelCall} from '../src/engineering/patches';
import {programTool,type ProgramTool} from '../src/engineering/programSchema';
import {canonicalJson} from '../src/stitch/issue';
import {providerSchema} from '../worker/providerSchema';
import {programInventory} from '../worker/workshop';

type Row=Record<string,unknown>;
const groups=['panels','joins','finishes','features'] as const;
type Group=typeof groups[number];

// Deliberately independent of the decoder. A reference is listed for each
// physical operation, in order, even if two names happen to be the same.
function pack(rows:Row[],keys:string[]) {
  const packed:Row[]=[];
  let previous:string|undefined;
  for(const row of rows){
    const parameterKey=canonicalJson(Object.fromEntries(Object.entries(row).filter(([k])=>!keys.includes(k))));
    if(previous===parameterKey) {
      const last=packed[packed.length-1];
      for(const key of keys)last[key]=String(last[key])+','+row[key];
    }else packed.push({...row});
    previous=parameterKey;
  }
  return packed;
}

function wireRow(provider:Provider,group:Group,item:Row):Row {
  const claude=provider==='anthropic';
  const fields=(parts:Row)=>Object.entries(parts).map(([name,value])=>({name,value}));
  if(group==='panels'){
    const {id,form,copies=1,...rest}=item;
    if(claude)return {id,form,copies,json:JSON.stringify(rest)};
    const {size=null,profile=null,points=null,...extra}=rest;
    return {id,form,copies,size,profile,points,extra:Object.keys(extra).length?JSON.stringify(extra):null};
  }
  if(group==='joins'){
    const {a,b,kind='match',...rest}=item;
    if(claude)return {a,b,kind,json:JSON.stringify(rest)};
    const {notches=[],...params}=rest;
    return {a,b,kind,fields:fields(params),notches:(notches as Row[]).map(n=>({mate:null,...n}))};
  }
  if(group==='finishes'){
    const {edge,how,...rest}=item;
    return claude?{edge,how,json:JSON.stringify(rest)}:{edge,how,allowance:null,...rest};
  }
  const {kind,...rest}=item;
  if(claude)return {kind,json:JSON.stringify(rest)};
  const {panel=null,...params}=rest;
  return {kind,panel,fields:fields(params)};
}

function wire(provider:Provider,tool:ProgramTool,compact=true){
  const {method,panels,joins=[],finishes=[],features=[],...others}=tool;
  const seams=joins.map(r=>wireRow(provider,'joins',r));
  const ends=finishes.map(r=>wireRow(provider,'finishes',r));
  return {method,...(provider==='anthropic'?{encoding:'rows'}:{}),construction:{
    panels:panels.map(r=>wireRow(provider,'panels',r)),
    joins:compact?pack(seams,['a','b']):seams,finishes:compact?pack(ends,['edge']):ends,
    features:features.map(r=>wireRow(provider,'features',r)),
    settings:Object.entries(others).map(([name,value])=>({name,json:JSON.stringify(value)})),
  }};
}

const tool=programTool.parse({
  method:'program',panels:['A','B','C'].map((id,i)=>({id,form:'rect',size:[80+i*10,120],copies:1})),
  joins:[{a:'A.right',b:'B.left',kind:'match'},{a:'B.right',b:'C.left',kind:'match'}],
  finishes:['A.top','B.top','C.top','C.right','C.bottom','B.bottom','A.bottom','A.left'].map(edge=>({edge,how:'bind'})),
});
const concept:Concept={tool,title:'Unit',color:'#123456',material:'cotton',width:270,height:120,depth:25};
const base={action:'create',message:'Unit',observed:[],inferred:[],calls:null,options:null};
const creation=(wireTool:unknown)=>({...base,concept:{...concept,tool:wireTool}});
const edit=(calls:ModelCall[])=>({...base,action:'edit',concept:null,calls});

for(const provider of ['openai','anthropic'] as const) {
  const adapter=providerSchema(blankTurnSchema,provider);
  const parse=(value:unknown)=>blankTurnSchema.parse(adapter.decode(value));
  test(provider+' explicitly paired references produce unchanged topology and physical inventory',()=>{
    const compact=wire(provider,tool),full=wire(provider,tool,false);
    assert.equal(compact.construction.joins.length,1);
    assert.equal(compact.construction.finishes.length,1);
    assert(JSON.stringify(compact).length<JSON.stringify(full).length);
    assert.equal(programTool.safeParse({...tool,joins:[{a:'A.right,B.right',b:'B.left,C.left'}]}).success,false);
    const before=parse(creation(full)),after=parse(creation(compact));
    assert.deepEqual(after,before);
    assert.deepEqual(after.concept,concept);
    assert.deepEqual(programInventory(after.concept!,'mm'),{inventory:[['A',1],['B',1],['C',1]],joins:2});
  });

  test(provider+' maintains different finish allowances, copy indices, notch metadata and order',()=>{
    const variant=programTool.parse({...tool,joins:[
      {a:'A.1.right',b:'B.1.left',kind:'match',notches:[{id:'n',at:45,mate:45}]},
      {a:'B.1.right',b:'C.1.left',kind:'match',notches:[{id:'n',at:45,mate:45}]},
    ],finishes:tool.finishes!.map((f,i)=>({...f,allowance:i===4?21:12}))});
    const grouped=wire(provider,variant);
    assert.equal(grouped.construction.finishes.length,3);
    assert.deepEqual(parse(creation(grouped)).concept?.tool,variant);
  });

  test(provider+' distinguishes a many-to-one chain from a list of independent seams',()=>{
    const chain=programTool.parse({...tool,joins:[{
      a:'A.top',b:'C.top',kind:'match',chain:'A.right,B.top',
    }]});
    assert.deepEqual(parse(creation(wire(provider,chain))).concept?.tool,chain);
    const broken=wire(provider,tool);
    broken.construction.joins[0].a='A.right,privateReference';
    const value=adapter.decode(creation(broken));
    const result=blankTurnSchema.safeParse(value);
    assert.equal(result.success,false);
    const notes=adapter.locations(result.error,value).join(' ');
    assert.match(notes,/construction\.joins\.0\.a .*panel\.edge/);
    assert.doesNotMatch(notes,/privateReference/);
  });

  test(provider+' rejects unpaired, malformed, excessive and oversized expanded rows',()=>{
    const reject=(change:(parts:ReturnType<typeof wire>['construction'])=>void)=>{
      const body=wire(provider,tool);
      change(body.construction);
      assert.equal(blankTurnSchema.safeParse(adapter.decode(creation(body))).success,false);
    };
    for(const value of ['A.right','A.right,,C.right','A.right,invalid',',A.right','A.right, B.right'])
      reject(c=>{c.joins[0].a=value;});
    reject(c=>{c.joins=Array(37).fill(c.joins[0]);});
    reject(c=>{c.finishes=Array(10).fill(c.finishes[0]);});
    reject(c=>{c.finishes[0].edge=Array(73).fill('A.top').join(',');});
    reject(c=>{c.finishes[0].edge=Array(72).fill('a'.repeat(29)+'.'+'b'.repeat(45)).join(',');});
    reject(c=>{c.finishes[0].edge='A.top,constructor';});
  });

  test(provider+' both full and typed single-row transactions commit the same replacement and append',()=>{
    const change=(data:Row)=>JSON.stringify(data);
    const operations:[ModelCall['op'],Group,string,Row][]=[
      ['set','panels','B',{id:'B',form:'rect',copies:1,size:[100,120],mirror:false}],
      ['set','joins','1',{a:'B.right',b:'C.left',kind:'match',orientation:'opposite'}],
      ['set','finishes','0',{edge:'A.top',how:'bind',allowance:9}],
      ['append','features','0',{kind:'lining',panel:'B',fabric:'cotton'}],
    ];
    const calls=(typed:boolean)=>operations.map(([op,group,id,row])=>({
      op,group,id,value:change(typed?wireRow(provider,group,row):row),
    }));
    const source=structuredClone(concept),input=edit(calls(true)),original=structuredClone(input);
    const actual=applyProgramPatch({source,locks:{},calls:parse(input).calls!});
    assert.deepEqual(actual,applyProgramPatch({source,locks:{},calls:calls(false)}));
    assert.deepEqual(input,original);assert.deepEqual(source,concept);
    assert.equal(actual.tool.method,'program');
    assert.equal(actual.tool.panels[1].mirror,false);
  });

  test(provider+' one edit cannot fan out, override a lock, hide an invalid operation or introduce unsafe fields',()=>{
    const source=structuredClone(concept);
    const valid:ModelCall={op:'set',group:'dimension',id:'width',value:'288'};
    const replacement:ModelCall={op:'set',group:'joins',id:'0',value:JSON.stringify(wire(provider,tool).construction.joins[0])};
    for(const value of [replacement.value,'{"a":"A.right","b":"B.left","unknown":null}',
      '{"a":"A.right","a":"A.right","b":"B.left"}','{"a":"A.right","b":"B.left","kind":"other"}']){
      const input=edit([valid,{...replacement,value}]);
      assert.throws(()=>applyProgramPatch({source,locks:{},calls:parse(input).calls!}));
      assert.deepEqual(source,concept);
    }
    assert.throws(()=>applyProgramPatch({source,locks:{width:270},calls:parse(edit([valid])).calls!}),/confirmed/);
    const measure:ModelCall={op:'measure',group:'panels',id:'A',value:'right'};
    assert.deepEqual(parse(edit([measure])).calls,[measure]);
    assert.deepEqual(parse(edit([{...measure,op:'inspect',value:null}])).calls,[{...measure,op:'inspect',value:null}]);
  });
}

test('schema telemetry is limited to declared paths and short, fixed rejection classes',t=>{
  const output:string[]=[];
  t.mock.method(console,'log',(text:string)=>output.push(text));
  const adapter=providerSchema(turnSchema,'anthropic');
  const body=wire('anthropic',tool);
  body.construction.settings.push({name:'lets',json:'{"privateVariable":{"privateText":true}}'});
  const value=adapter.decode(creation(body));
  const parsed=turnSchema.safeParse(value);
  assert.equal(parsed.success,false);
  adapter.locations(parsed.error!,value);
  assert.equal(output.length,1);
  assert.doesNotMatch(output[0],/privateVariable|privateText|Unit/);
  assert.deepEqual(JSON.parse(output[0]).issues,[{field:'concept.tool.lets.*',code:'invalid_union'}]);
});

// Optional offline replay. Only accepted programs and their operations are
// available in the event stream. Never save or print their content. Compare
// both encodings of the same input, independently of the original verdict.
const replayRoot=process.env.ATELIER_TRANSACTION_REPLAY;
if(replayRoot)test('offline replay preserves retained programs and repairs across equivalent encodings',t=>{
  const count={programs:0,smaller:0,originalBytes:0,compactBytes:0,transactions:0,affected:0,
    typedRows:0,appliedWithoutDecoder:0,equivalentTransactions:0};
  const defaults=(program:ProgramTool)=>({...program,
    panels:program.panels.map(p=>({copies:1,...p})),joins:(program.joins??[]).map(j=>({kind:'match',...j})),
    finishes:program.finishes??[],features:program.features??[]});
  const adapters=new Map<string,ReturnType<typeof providerSchema>>();
  for(const dir of readdirSync(replayRoot,{withFileTypes:true})){
    if(!dir.isDirectory())continue;
    const path=join(replayRoot,dir.name,'events.jsonl');
    const lines=readFileSync(path,'utf8').trim().split('\n');
    const setup=JSON.parse(lines[0]) as {provider:Provider;blank:boolean};
    const {provider,blank}=setup,schema=blank?blankTurnSchema:turnSchema;
    const key=provider+String(blank);
    if(!adapters.has(key))adapters.set(key,providerSchema(schema,provider));
    const adapter=adapters.get(key)!;
    let previous:Concept|undefined;
    for(const line of lines) {
      const {turn}=JSON.parse(line) as {turn?:Turn};
      if(turn?.concept?.tool.method!=='program')continue;
      const current=turn.concept,program=turn.concept.tool;
      const encode=(compact:boolean)=>({...turn,calls:null,options:null,
        concept:{...current,tool:wire(provider,program,compact)}});
      const full=encode(false),packed=encode(true);
      const before=schema.safeParse(adapter.decode(full)),after=schema.safeParse(adapter.decode(packed));
      assert.ok(before.success && after.success && isDeepStrictEqual(before.data,after.data),
        'Compact row encoding changed a decoded design.');
      assert.ok(after.data.concept?.tool.method==='program' &&
        isDeepStrictEqual(defaults(after.data.concept.tool),defaults(program)),
        'The round trip changed a retained design.');
      const oldBytes=Buffer.byteLength(JSON.stringify(full)),newBytes=Buffer.byteLength(JSON.stringify(packed));
      count.programs++;count.originalBytes+=oldBytes;count.compactBytes+=newBytes;
      if(newBytes<oldBytes)count.smaller++;
      if(previous && turn.calls?.length){
        count.transactions++;
        const canonical=schema.safeParse(adapter.decode(edit(turn.calls)));
        assert.ok(canonical.success && isDeepStrictEqual(canonical.data.calls,turn.calls),
          'An already canonical transaction changed.');
        const start=count.typedRows;
        const calls=turn.calls.map(call=>{
          if(!groups.some(group=>group===call.group)||!['append','set'].includes(call.op)||call.value===null)return call;
          count.typedRows++;
          const row=wireRow(provider,call.group as Group,JSON.parse(call.value));
          return {...call,value:JSON.stringify(row)};
        });
        if(start!==count.typedRows)count.affected++;
        try{
          applyProgramPatch({source:previous,locks:{},calls});
          count.appliedWithoutDecoder++;
        }catch{/* A wire-format row is not ordinarily a canonical patch. */}
        const next=schema.safeParse(adapter.decode(edit(calls)));
        assert.ok(next.success && next.data.calls?.length===calls.length,'A transaction lost an operation.');
        const applied=applyProgramPatch({source:previous,locks:{},calls:next.data.calls});
        assert.ok(applied.tool.method==='program'&&isDeepStrictEqual(defaults(applied.tool),defaults(program)),
          'An expanded transaction changed the recorded program.');
        count.equivalentTransactions++;
      }
      previous=current;
    }
  }
  assert.ok(count.programs>0 && count.transactions>0 && count.affected>0);
  assert.ok(count.compactBytes<=count.originalBytes);
  t.diagnostic(JSON.stringify(count));
});
