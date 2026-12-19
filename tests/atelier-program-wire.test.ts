import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blankTurnSchema,turnSchema,type DesignState} from '../src/atelier/contract';
import {programTool} from '../src/engineering/programSchema';
import {atelierPrompt} from '../worker/atelier';
import {boundedJson} from '../worker/programWire';
import {programInventory} from '../worker/workshop';
import {providerSchema} from '../worker/providerSchema';
import {callExternalModel,ConstructionResponseError,externalModels} from '../worker/providers';

const panel={id:'P',form:'rect',size:['width','height'],copies:2,profile:null,points:null,
  extra:JSON.stringify({mirror:true,transforms:[]})};
const seam={a:'P.1.all',b:'P.2.all',kind:'match',fields:[{name:'gap',value:90}],notches:[]};
const rows={panels:[panel],joins:[seam],finishes:[],features:[],settings:[]};
const info={title:'Unit',width:160,height:110,depth:40,color:'#123456',material:'canvas'};
const base={action:'create',message:'Unit',observed:[],inferred:[],calls:null,options:null};
const turn=(construction:unknown,blank=false)=>({...base,concept:{...info,...(blank?{}:{operations:null}),
  tool:{method:'program',construction}}});
const state:DesignState={version:1,engineering:1,brief:'Unit',locks:{},observations:[],history:[],units:'mm',intent:'new'};

for(const provider of ['anthropic','openai'] as const) for(const blank of [true,false]) {
  const schema=blank ? blankTurnSchema : turnSchema;
  const mode=provider+(blank?' blank':' normal');
  test(mode+' emits a finite typed construction branch with bounded grammar complexity',()=>{
    const {wire}=providerSchema(schema,provider);
    let optionals=0,unions=0,constructions=0;
    function check(node:typeof wire) {
      if(node.properties){
        const keys=Object.keys(node.properties);
        assert.equal(node.additionalProperties,false);
        if(provider==='openai')assert.deepEqual(node.required,keys);
        optionals+=keys.length-(node.required?.length??0);
        if(node.properties.construction){
          constructions++;
          assert.deepEqual(node.properties.method.enum,['program']);
          assert.deepEqual(node.properties.construction.required,['panels','joins','finishes','features','settings']);
        }
        for(const child of Object.values(node.properties))check(child);
      }
      if(node.items && typeof node.items==='object')check(node.items);
      if(node.anyOf){unions++;for(const branch of node.anyOf)check(branch);}
    }
    check(wire);
    assert.equal(constructions,1);
    assert.doesNotMatch(JSON.stringify(wire),/"definition"|"preconditions"/);
    if(provider==='anthropic'){
      assert.ok(optionals<=12);
      assert.ok(unions<=14);
    }
    if(blank)assert.doesNotMatch(JSON.stringify(wire),/outline|carry|teagan|tote|measured-skirt/);
  });

  test(mode+' compact rows pass strict local validation and actual drafting without mutating the input',()=>{
    const {decode}=providerSchema(schema,provider);
    const input=turn(rows,blank),snapshot=structuredClone(input);
    const {concept}=schema.parse(decode(input));
    assert.deepEqual(input,snapshot);
    assert.ok(concept);
    assert.deepEqual(concept.tool,{method:'program',panels:[
      {id:'P',form:'rect',size:['width','height'],copies:2,mirror:true}],
      joins:[{a:'P.1.all',b:'P.2.all',kind:'match',gap:90}],finishes:[]});
    const inventory=programInventory(concept,'mm');
    assert.deepEqual(inventory.inventory,[['P',2]]);
    assert.ok(inventory.joins>0);
  });

  test(mode+' preserves structured paths, false, zero, formulas, feature parameters and measured notches',()=>{
    const {decode}=providerSchema(schema,provider);
    const points=[[0,0],['width',0],[80,100],[0,100]];
    const tool=schema.parse(decode({...turn({...rows,
      panels:[{...panel,form:'path',points,size:null,extra:JSON.stringify({mirror:false})}],
      joins:[{...seam,fields:[{name:'orientation',value:'opposite'}],notches:[{id:'N',at:0,mate:null}]}],
      features:[{kind:'lining',panel:'P',fields:[{name:'fabric',value:'cotton'}]},
        {kind:'zip',panel:'P',fields:[{name:'lengthMm',value:'width'},{name:'copy',value:2}]}],
      settings:[{name:'lets',json:'{"dx":0}'},{name:'fill',json:'false'}],
    },blank),options:[],calls:[]})).concept?.tool;
    assert.deepEqual(tool,{method:'program',panels:[{id:'P',form:'path',points,copies:2,mirror:false}],
      joins:[{a:seam.a,b:seam.b,kind:'match',orientation:'opposite',notches:[{id:'N',at:0}]}],
      finishes:[],features:[{kind:'lining',panel:'P',fabric:'cotton'},
        {kind:'zip',panel:'P',lengthMm:'width',copy:2}],lets:{dx:0},fill:false});
  });

  test(mode+' rejects competing definitions, duplicate parameters, missing required fields and unknown operations',()=>{
    const {decode,locations}=providerSchema(schema,provider);
    const invalid:[unknown,RegExp][]=[
      [{...rows,panels:[{...panel,extra:'{"id":"privateOverride"}'}]},/panels\.0\.extra/],
      [{...rows,panels:[{...panel,extra:'{"label":"privateOverride",]'}]},/panels\.0\.extra/],
      [{...rows,panels:[{...panel,form:'privateAlien'}]},/panels\.0\.form .*rect/],
      [{...rows,panels:[{...panel,copies:0}]},/panels\.0\.copies .*>=1 <=16/],
      [{...rows,panels:[{...panel,extra:'{"transforms":[{"op":"privateAlien"}]}'}]},/transforms\.0\.op/],
      [{...rows,joins:[{...seam,fields:[...seam.fields,...seam.fields]}]},/joins\.0\.fields\.1\.name/],
      [{...rows,features:[{kind:'lining',fields:[{name:'fabric',value:'silk'},{name:'fabric',value:'cotton'}]}]},/features\.0\.fields\.1\.name/],
      [{...rows,features:[{kind:'privateAlien',fields:[]}]},/features\.0\.kind/],
      [{...rows,features:[{kind:'lining',fields:[{name:'widthMm',value:80}]}]},/fields\.0\.name .*allowed fabric\|thicknessMm/],
      [{...rows,features:[{kind:'lining',fields:[{name:'__proto__',value:'privateValue'}]}]},/fields\.0\.name/],
      [{...rows,settings:[{name:'panels',json:'[]'}]},/settings\.0\.name/],
      [{...rows,settings:[{name:'fill',json:'true'},{name:'fill',json:'false'}]},/settings\.1\.name/],
      [{...rows,settings:[{name:'lets',json:'{"x":0,"x":1}'}]},/settings\.0\.json/],
      [{...rows,settings:[{name:'lets',json:'{"privateKey":{} }'}]},/lets\.\*/],
      [{...rows,joins:[null]},/joins\.0/],
      [{...rows,panels:undefined},/panels/],
      [{...rows,panels:[{...panel,size:[]}]},/panels\.0\.size/],
      [{...rows,panels:[{...panel,extra:'{"label":"'+('x'.repeat(6350))+'"}'}]},/6400/],
    ];
    for(const [construction,expected] of invalid) {
      const candidate=decode(turn(construction,blank));
      const checked=schema.safeParse(candidate);
      assert.equal(checked.success,false);
      const notes=locations(checked.error!,candidate).join();
      assert.match(notes,expected);
      assert.doesNotMatch(notes,/private|__proto__|x{10}/);
    }
    const duplicate=turn(rows,blank);
    Object.assign(duplicate.concept.tool,{definition:'{"panels":[]}'});
    assert.equal(schema.safeParse(decode(duplicate)).success,false);
    assert.equal(({} as Record<string,unknown>).privateValue,undefined);
  });

  test(mode+' bad compact row is observed and metered exactly once per invocation',async()=>{
    const invalid=turn({...rows,panels:[{...panel,extra:'{"privateKey":"unknown",]'}]},blank);
    const text=JSON.stringify(invalid);
    let reserved=0,settled=0,observed=0,fetched=0;
    const invoke=callExternalModel({provider,key:'unit-only',reserve:async(_,max)=>{
      assert.equal(max,3000);reserved++;
      return async(i,o)=>{assert.equal(i,50);assert.equal(o,12);settled++};
    },observe:(_,valid)=>{assert.equal(valid,false);observed++},fetcher:async()=>{
      fetched++;
      const model=externalModels[provider],usage={input_tokens:50,output_tokens:12};
      return Response.json(provider==='openai'?{model,usage,status:'completed',
        output:[{type:'message',content:[{type:'output_text',text}]}]}:
        {model,usage,stop_reason:'end_turn',content:[{type:'text',text}]});
    }},schema,{system:'Unit',text:'Unit'},[],3000);
    await assert.rejects(invoke,error=>error instanceof ConstructionResponseError &&
      error.locations.length===1 && /panels\.0\.extra/.test(error.locations[0]) && !/private/.test(error.locations[0]));
    assert.deepEqual([reserved,fetched,observed,settled],[1,1,1,1]);
  });
}

test('bounded extension parser handles escaped quotes and disallows ambiguous and deep payloads',()=>{
  const sample={a:'value with ":{}[]',b:{a:22},c:[{a:1},{a:2}]};
  assert.deepEqual(boundedJson(JSON.stringify(sample)),sample);
  assert.throws(()=>boundedJson('{"privateValue":]'),e=>e instanceof SyntaxError&&!e.message.includes('privateValue'));
  for(const bad of ['{"x":1,"\\u0078":2}','{"x":{"y":1,"y":2}}','['.repeat(25)+']'.repeat(25),
    ' '.repeat(6501)+'1','{"constructor":1,}','{"x":1} {"y":2}'])
    assert.throws(()=>boundedJson(bad),SyntaxError);
});

test('plain responses, old encoded programs and transaction rows remain supported without inventing a design',()=>{
  const program={method:'program',panels:[{id:'P',form:'rect',size:[160,110]}]};
  const carry={method:'carry',style:'tote',closure:'open',lining:false,pocket:false,strapLength:400,strapWidth:30};
  for(const provider of ['anthropic','openai'] as const){
    const adapter=providerSchema(turnSchema,provider);
    for(const tool of [program,carry]){
      const body=provider==='anthropic'?JSON.stringify(tool):tool===program?{method:'program',definition:JSON.stringify(tool)}:tool;
      assert.deepEqual(turnSchema.parse(adapter.decode({...base,concept:{...info,tool:body}})).concept?.tool,tool);
    }
    const question={...base,action:'question',concept:null};
    const call={op:'set',id:'width',group:'dimension',value:'130'};
    const action=turnSchema.parse(adapter.decode({...question,action:'edit',calls:[call]}));
    assert.deepEqual(action.calls,[call]);assert.equal(action.concept,null);
    assert.equal(turnSchema.parse(adapter.decode(question)).action,'question');
    assert.equal(programTool.safeParse({method:'program',construction:rows}).success,false);
  }
});

test('hosted prompts distinguish direct authoring from genuine blockers, information requests and repairs',()=>{
  for(const provider of ['openai','anthropic']){
    const create=atelierPrompt({...state,blind:true},false,0,provider).system;
    assert.match(create,/five lists in construction/);
    assert.match(create,/one workable draft/);
    assert.match(create,/consequential ambiguity/);
    assert.match(create,/No safety-critical use/);
    assert.match(create,/within 3000 tokens/);
    assert.doesNotMatch(create,/teagan|tote|Example for curved faces|side strip:|definition":/);
    const question=atelierPrompt({...state,intent:'question'},false,0,provider);
    assert.match(question.system,/Answer the project question without changing/);
    const failed=atelierPrompt({...state,feedback:'privateFailure'},false,0,provider);
    assert.match(failed.system,/reported failed check/);
    assert.doesNotMatch(failed.system,/privateFailure/);
    assert.match(failed.text,/privateFailure/);
    assert.doesNotMatch(atelierPrompt(state,true,1,provider).system,/five lists in construction/);
  }
  assert.doesNotMatch(atelierPrompt(state,false,0,'cloudflare').system,/five lists in construction/);
});

test('an edit with no concept and an empty patch or malformed patch still fails local validation',()=>{
  for(const provider of ['anthropic','openai'] as const){
    const adapter=providerSchema(turnSchema,provider);
    for(const calls of [[],[null],[{op:'inspect',group:'unknown',id:'0',value:null}]]) {
      const bad=adapter.decode({...base,action:'edit',concept:null,calls});
      assert.equal(turnSchema.safeParse(bad).success,false);
    }
  }
});
