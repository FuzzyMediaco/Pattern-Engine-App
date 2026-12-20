import assert from 'node:assert/strict';
import {test} from 'node:test';
import {callExternalModel,ConstructionResponseError,externalModels} from '../worker/providers';
import {providerSchema} from '../worker/providerSchema';
import {programTool} from '../src/engineering/programSchema';
import {blankTurnSchema,turnSchema} from '../src/atelier/contract';

for (const provider of ['openai','anthropic'] as const)for(const [mode,schema] of [['blank',blankTurnSchema],['normal',turnSchema]] as const)
test(provider+' '+mode+': invalid nested geometry is repairable, refusals and incomplete envelopes stay distinct',async()=>{
  let settled=0,observed=0;
  const design='{"id":"avoid_echoing_private_data",]';
  const output={action:'create',concept:{tool:provider==='openai'?{method:'program',definition:design}:design}};
  const run=(text:string,done=true)=>callExternalModel({key:'unit-test',provider,fetcher:async()=>{
    const model=externalModels[provider], usage={input_tokens:50,output_tokens:20};
    return Response.json(provider==='openai'?{model,usage,status:done?'completed':'incomplete',
      output:[{type:'message',content:[{type:'output_text',text}]}]}:
      {model,usage,stop_reason:done?'end_turn':'refusal',content:[{type:'text',text}]});
  },observe:(_,valid)=>{assert.equal(valid,false);observed++},reserve:async()=>async()=>{settled++}},schema,
  {system:'Design a panel.',text:'Private synthetic brief.'},[],3000);
  await assert.rejects(run(JSON.stringify(output)),e=>e instanceof ConstructionResponseError&&
    e.locations[0].includes('concept.tool')&&!e.locations[0].includes('avoid_echoing'));
  await assert.rejects(run(JSON.stringify(output),false),/incomplete/);
  await assert.rejects(run('not a plan'),/incomplete/);
  assert.equal(observed,3);assert.equal(settled,3);
});

type Provider='openai'|'anthropic';
const panel={id:'P',form:'rect',size:[160,110]};
const envelope=(tool:unknown)=>({
  action:'create',message:'Unit',observed:[],inferred:[],
  concept:{title:'Unit',material:'twill',color:'#012345',width:160,height:110,depth:40,tool},
});
function encoded(provider:Provider,definition:object) {
  return envelope(provider==='openai' ? {method:'program',definition:JSON.stringify(definition)}
    : JSON.stringify({method:'program',...definition}));
}
for(const provider of ['openai','anthropic'] as const) for(const schema of [turnSchema,blankTurnSchema]) {
  const mode=schema===turnSchema?'normal':'blank';
  test(provider+' '+mode+': normalize absent optional program operations without weakening local parsing',()=>{
    const adapter=providerSchema(schema,provider);
    const actual={
      panels:[{...panel,profile:null,shape:null,transforms:[],mirror:false,label:null}],
      methods:[],calls:[],groups:[],constraints:[],states:[],variables:[],features:[],
      joins:[{a:'P.top',b:'P.bottom',notches:[],kind:null}],fill:false,pocket:null,
    };
    assert.equal(programTool.safeParse({method:'program',...actual}).success,false);
    const wire=encoded(provider,actual),snapshot=structuredClone(wire);
    const clean={panels:[{...panel,mirror:false}],joins:[{a:'P.top',b:'P.bottom'}],fill:false};
    const out=schema.parse(adapter.decode(wire));
    assert.deepEqual(wire,snapshot);
    assert.deepEqual(out,schema.parse(adapter.decode(encoded(provider,clean))));
    assert.deepEqual(out.concept?.tool,{method:'program',...clean});
    assert.doesNotMatch(JSON.stringify(adapter.wire),/"preconditions"/);
  });

  test(provider+' '+mode+': nested optional nulls retain all feature, path, notch and method operations',()=>{
    const adapter=providerSchema(schema,provider);
    const trace={op:'trace',id:'E',edge:'P.left',reverse:false};
    const feature={kind:'lining',panel:'P',fabric:'cotton'};
    const zip={kind:'zip',lengthMm:'width'};
    const notch={id:'N',at:0};
    const method={op:'define_method',id:'M',version:1,inputs:{},effects:['cut','feature'],
      preconditions:[],checks:[]};
    const steps=[{...trace,from:null,to:null}];
    const proposal={
      panels:[panel,{id:'Q',form:'path',start:[0,0],path:steps}],
      joins:[{a:'P.top',b:'Q.E',notches:[{...notch,mate:null}]}],
      features:[{...feature,thicknessMm:null},{...zip,hingeMm:null,copy:null}],
      methods:[{...method,body:{panels:[panel],states:[],features:[{...feature,thicknessMm:null}]}}],
    };
    const out=schema.parse(adapter.decode(encoded(provider,proposal)));
    assert.deepEqual(out.concept?.tool,{
      method:'program',panels:[panel,{id:'Q',form:'path',start:[0,0],path:[trace]}],
      joins:[{a:'P.top',b:'Q.E',notches:[notch]}],features:[feature,zip],
      methods:[{...method,body:{panels:[panel],features:[feature]}}],
    });
  });

  test(provider+' '+mode+': no guessing methods, functions or required values and no filtering invalid list entries',()=>{
    const adapter=providerSchema(schema,provider);
    for(const invalid of [
      {panels:null},{panels:[]},{groups:[{id:'G',panels:[panel]}]},
      {panels:[{...panel,id:null}]},{panels:[{...panel,size:[]}]},
      {panels:[{...panel,start:[]}]},{panels:[{...panel,transforms:[null]}]},
      {panels:[{...panel,path:[{op:'invent',id:'E'}]}]},
      {panels:[panel],features:[null]},{panels:[panel],features:[{kind:'invent'}]},
      {panels:[panel],joins:[{a:'P.top',b:null}]},{panels:[panel],unknown:null},
      {panels:[panel],unknown:[]},{panels:[panel],lets:{varX:null}},
      {panels:[panel],features:[{kind:'pocket',widthMm:null,heightMm:100}]},
      {panels:[panel],calls:[{op:'apply_method',id:'M',as:'N',targets:{},values:null}]},
      {panels:[panel],method:'other'},
    ]) assert.equal(schema.safeParse(adapter.decode(encoded(provider,invalid))).success,false);
  });

  test(provider+' '+mode+': metered repair describes allowed fields and bounds without rejected content',async()=>{
    let observations=0,settlements=0;
    const invalid={panels:[{...panel,form:'secret_name',copies:1000,path:[{id:'E',op:'secret_op'}]}],
      lets:{secretVariable:{secretValue:'never echo this'}},features:[{kind:'secret_feature'}]};
    const text=JSON.stringify(encoded(provider,invalid));
    const attempt=callExternalModel({provider,key:'unit-only',reserve:async()=>async()=>{settlements++},
      observe:(_,valid)=>{assert.equal(valid,false);observations++},fetcher:async()=>{
        const model=externalModels[provider],usage={input_tokens:1,output_tokens:2};
        return Response.json(provider==='openai'?{model,usage,status:'completed',
          output:[{type:'message',content:[{type:'output_text',text}]}]}:
          {model,usage,stop_reason:'end_turn',content:[{type:'text',text}]});
      }},schema,{system:'Unit',text:'Unit'},[],3000);
    await assert.rejects(attempt,error=>{
      assert.ok(error instanceof ConstructionResponseError);
      const feedback=error.locations.join('\n');
      assert.ok(error.locations.length<=5 && error.locations.every(s=>s.length<=240));
      assert.doesNotMatch(feedback,/secret|never echo|1000/i);
      assert.match(feedback,/panels\.0\.form .*rect.*ellipse/);
      assert.match(feedback,/panels\.0\.copies .*>=1 <=16/);
      assert.match(feedback,/path\.0\.op .*line.*quadratic/);
      assert.match(feedback,/lets\.\*/);
      assert.match(feedback,/features\.0\.kind .*lining.*interfacing/);
      return true;
    });
    assert.equal(observations,1);assert.equal(settlements,1);
  });
}

test('optional outer operation lists retain required nullable dimensions, and blank repairs do not advertise catalog tools',()=>{
  const normal=providerSchema(turnSchema,'openai');
  const base=encoded('openai',{panels:[panel]});
  const operations=[{op:'zip-window',mm:null}];
  const withOperations={...base,concept:{...base.concept,operations}};
  assert.deepEqual(turnSchema.parse(normal.decode(withOperations)).concept?.operations,operations);
  const blank=providerSchema(blankTurnSchema,'openai');
  const bad=envelope({method:'private_method'});
  const result=blankTurnSchema.safeParse(bad);
  assert.equal(result.success,false);
  const hints=blank.locations(result.error!,bad).join();
  assert.match(hints,/concept\.tool\.method .*allowed program/);
  assert.doesNotMatch(hints,/private_method|carry|wrap|outline/);
});

test('overlapping feature variants expose only shared errors and the repair count is capped',()=>{
  const adapter=providerSchema(turnSchema,'openai');
  const bad=adapter.decode(encoded('openai',{panels:[panel],features:[
    {kind:'zip',copy:19,lengthMm:120},
    {kind:'zip',lengthMm:null},
    ...Array.from({length:10},()=>({kind:'zip',lengthMm:{privateField:'privateContent'}})),
  ]}));
  const result=turnSchema.safeParse(bad);
  assert.equal(result.success,false);
  const hints=adapter.locations(result.error!,bad);
  assert.equal(hints.length,5);
  assert.match(hints[0],/features\.0\.copy .*>=1 <=16/);
  assert.match(hints[1],/features\.1\.lengthMm /);
  assert.doesNotMatch(hints.join(),/private/);
});

for(const provider of ['openai','anthropic'] as const)for(const schema of [turnSchema,blankTurnSchema]){
  test(provider+': resolve explicit group membership to unique physical panel rows in declaration order',()=>{
    const adapter=providerSchema(schema,provider);
    const shape={op:'casing',edge:'top',amount:18};
    const q={...panel,id:'Q',shape:[shape]},r={...panel,id:'R'};
    const front={id:'join',panels:['Q']},rear={id:'next',panels:['R'],detachable:true};
    const cut={panels:[panel,q,r],groups:[front,rear]};
    const input=encoded(provider,cut),snapshot=structuredClone(input);
    const tool=schema.parse(adapter.decode(input)).concept?.tool;
    assert.deepEqual(input,snapshot);
    assert.deepEqual(tool,{method:'program',panels:[panel],groups:[
      {...front,panels:[{...q,shape}]},{...rear,panels:[r]}]});
    for(const invalid of [
      {...cut,groups:[front,front]}, {...cut,groups:[rear,front]},
      {...cut,groups:[{id:'unknown',panels:['bogus']}]},
      {...cut,panels:[panel,q,q]}, {...cut,panels:[panel,{...q,shape:[shape,shape]},r]},
      {...cut,panels:[panel,{...q,shape:[{...shape,unknown:'bad'}]},r]},
      {...cut,panels:[panel,{...q,shape:[null]},r]},
    ])assert.equal(schema.safeParse(adapter.decode(encoded(provider,invalid))).success,false);
  });
}
