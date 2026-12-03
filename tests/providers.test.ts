import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { intakeDecisionSchema, planForMethod } from '../src/ai/protocol';
import { callExternalModel, externalModels } from '../worker/providers';
import { providerSchema } from '../worker/providerSchema';

const shape = z.object({method:z.enum(['question','unsupported']),message:z.string().min(4),width:z.number().min(20).optional()}).strict();
const photo = {mimeType:'image/jpeg' as const,base64:'synthetic'};
const prompt = {system:'Use measurements.',text:'Make it like this.'};
const decision = {method:'question',message:'How wide?'};

for (const provider of ['openai','anthropic'] as const) test(provider+' sends a strict image-and-text contract and accounts for the usage', async () => {
  const order: string[] = [];
  const answer = provider==='openai' ? {...decision,width:null} : decision;
  const block = JSON.stringify(answer);
  const model = externalModels[provider];
  const result = await callExternalModel({provider,key:'fixture-only',anthropicWorkspaceId:'wrkspc_Fixture',reserve:async(id,limit)=>{
    assert.equal(id,model); assert.equal(limit,1900);order.push('reserve');
    return async(input,output)=>{assert.equal(input,101);assert.equal(output,20);order.push('settle');};
  }, observe:(usage,valid)=>{assert.equal(valid,true);assert.equal(usage.model,model);order.push('validate');},
  fetcher:async(url,init)=>{
    order.push('http');
    const body=JSON.parse(String(init?.body));
    const headers=new Headers(init?.headers);
    assert.equal(init?.redirect,'manual');
    assert.equal(body.model,model);
    if (provider==='openai') {
      assert.equal(String(url),'https://api.openai.com/v1/responses');
      assert.equal(headers.get('authorization'),'Bearer fixture-only');
      assert.equal(headers.has('anthropic-workspace-id'),false);
      assert.equal(body.store,false);
      assert.deepEqual(body.prompt_cache_options,{mode:'explicit'});
      assert.ok(body.text.format.strict);
      assert.equal(body.input[0].content[1].image_url,'data:image/jpeg;base64,synthetic');
      assert.deepEqual(body.text.format.schema.required,['method','message','width']);
      assert.equal(body.text.format.schema.properties.width.anyOf[1].type,'null');
      return Response.json({model,status:'completed',usage:{input_tokens:101,output_tokens:20},
        output:[{type:'reasoning'},{type:'message',content:[{type:'output_text',text:block}]}]});
    }
    assert.equal(String(url),'https://api.anthropic.com/v1/messages');
    assert.equal(headers.get('x-api-key'),'fixture-only');
    assert.equal(headers.get('anthropic-version'),'2023-06-01');
    assert.equal(headers.get('anthropic-workspace-id'),'wrkspc_Fixture');
    assert.equal(body.output_config.format.type,'json_schema');
    assert.deepEqual(body.output_config.format.schema.required,['method','message']);
    assert.equal(body.messages[0].content[0].source.data,'synthetic');
    return Response.json({model,stop_reason:'end_turn',usage:{input_tokens:91,cache_read_input_tokens:10,output_tokens:20},
      content:[{type:'thinking'},{type:'text',text:block}]});
  }},shape,prompt,[photo],1900);
  assert.deepEqual(result,decision);
  assert.deepEqual(order,['reserve','http','settle','validate']);
});

test('provider grammar supports coordinates and optional fields but validation retains sewing constraints',()=>{
  const strict = providerSchema(planForMethod('surface'),'openai').wire;
  const stations = strict.properties!.proposal.properties!.shape.properties!.stations;
  assert.deepEqual((stations.items as typeof strict).items,{type:'number'});
  const intake = providerSchema(intakeDecisionSchema,'openai');
  const checks = {eyeCount:null,random:null};
  const response = {method:'surface',choices:[],message:'',grounding:{uncertainties:[],observations:[]},checks};
  assert.deepEqual((intake.decode(response) as typeof response).checks,{random:null});
  assert.equal(intakeDecisionSchema.safeParse(intake.decode(response)).success,false);
});

test('billing or provider refusal cannot become a plan or trigger a second provider',async()=>{
  let calls=0,settled=0;
  const fakeFetch: typeof fetch = async()=>{
    calls++;
    return Response.json({status:'incomplete',model:'gpt-6.2-sol',usage:{input_tokens:9,output_tokens:7},
      output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(decision)}]}]});
  };
  await assert.rejects(callExternalModel({key:'fixture',provider:'openai',fetcher:fakeFetch,
    observe:()=>{},reserve:async()=>{throw Error('budget');}},shape,prompt,[],100),/budget/);
  assert.equal(calls,0);
  await assert.rejects(callExternalModel({key:'fixture',provider:'openai',fetcher:fakeFetch,
    observe:()=>{},reserve:async()=>async()=>{settled++;}},shape,prompt,[],100),/incomplete/);
  assert.equal(calls,1);assert.equal(settled,1);
});

test('malformed or refused Anthropic output keeps unconfirmed cost reserved',async()=>{
  let settled=false;
  await assert.rejects(callExternalModel({key:'fixture',provider:'anthropic',reserve:async()=>async()=>{settled=true;},
    observe:()=>{},fetcher:async()=>Response.json({model:'claude-sonnet-5-5',stop_reason:'refusal',content:[]})},shape,prompt,[],100),/incomplete/);
  assert.equal(settled,false);
});

test('tagged component selections retain both strict construction alternatives',()=>{
  const proposal = z.object({choice:z.discriminatedUnion('part',[
    z.object({part:z.literal('strap'),length:z.number()}),
    z.object({part:z.literal('hood'),ease:z.number().optional()}),
  ])});
  const prepared = providerSchema(proposal,'openai');
  const alternatives = prepared.wire.properties!.choice.anyOf!;
  assert.equal(alternatives.length,2);
  assert.deepEqual(alternatives.map(choice=>choice.properties!.part.enum),[['strap'],['hood']]);
  assert.deepEqual(prepared.decode({choice:{part:'hood',ease:null}}),{choice:{part:'hood'}});
});

test('an enum-tagged CAD foundation removes optional nulls while preserving the selected draft',async()=>{
  const {catalogPlanSchema}=await import('../src/ai/catalogPlan');
  const selection={kind:'catalog',selection:{foundation:'hugo',referenceBlock:'A',easePercent:12,
    lengthBonusPercent:null,pocket:null}};
  const prepared=providerSchema(catalogPlanSchema,'openai');
  assert.deepEqual(catalogPlanSchema.parse(prepared.decode(selection)),{
    kind:'catalog',selection:{foundation:'hugo',referenceBlock:'A',easePercent:12},
  });
  assert.equal(catalogPlanSchema.safeParse(prepared.decode({...selection,selection:{...selection.selection,foundation:'unknown'}})).success,false);
});

test('a fitting choice is sent with the original sewing brief',async()=>{
  const {intakePrompt,planPrompt}=await import('../worker/models');
  const brief={request:'Use sample block A.',units:'mm' as const,locks:{},history:[
    {role:'user' as const,text:'A brown bomber jacket.'},
    {role:'assistant' as const,text:'Use sample block A or B?'},
  ]};
  for (const p of [intakePrompt(brief),planPrompt(brief,undefined,'garment')]){
    assert.equal(JSON.parse(p.text).request,'A brown bomber jacket.\nUse fitting sample block A.');
  }
});

test('a garment plan cannot present a model-selected fit block as the wearer’s measurements',async()=>{
  const {sampleFitQuestion}=await import('../worker/models');
  const plan = {version:1,name:'Sample slip',color:'#ffffff',material:'cotton',
    dimensions:{height:1390,width:460,depth:290},shape:{kind:'garment',style:'bridal-slip',block:'A',
    lengthMm:1390,bustEaseMm:50,waistEaseMm:30,hipEaseMm:55,hemSweepMm:1850}} as const;
  const context = {request:'A fitted wedding dress.',history:[],locks:{},units:'mm'} as const;
  const ask=(request:string)=>sampleFitQuestion(plan,{...context,history:[],request});
  assert.match(ask(context.request)!,/Who are you sewing for/);
  assert.match(ask('Use sample block B')!,/Who are you sewing for/);
  assert.match(ask('Do not use a sample body')!,/Who are you sewing for/);
  assert.equal(ask('Use reference body A'),undefined);
  assert.equal(ask('Make a bridal toile'),undefined);
});

test('provider billing failures report the upstream limit without forwarding private API errors',async()=>{
  const invoke = callExternalModel({key:'fixture',provider:'anthropic',
    reserve:async()=>async()=>{throw Error('an error response has no usage receipt');},observe:()=>{},
    fetcher:async()=>new Response('private provider error payload',{status:429}),
  },shape,prompt,[],1900);
  await assert.rejects(invoke,error=>error instanceof Error && error.message.includes('billing limit') && !error.message.includes('private'));
});

test('Claude enum capitalization repairs preserve free text and never select an ambiguous construction',()=>{
  const schema=z.object({group:z.discriminatedUnion('kind',[
    z.object({kind:z.literal('bridal-slip'),fabric:z.enum(['satin','cotton']),name:z.string()}),
    z.object({kind:z.literal('bomber'),fabric:z.enum(['twill','cotton']),name:z.string()}),
  ])});
  const reply={group:{kind:'Bridal-Slip',fabric:'Satin',name:'LEAVE My Label Alone'}};
  const claude=providerSchema(schema,'anthropic');
  assert.deepEqual(schema.parse(claude.decode(reply)),{group:{kind:'bridal-slip',fabric:'satin',name:'LEAVE My Label Alone'}});
  assert.equal(schema.safeParse(providerSchema(schema,'openai').decode(reply)).success,false);
  assert.equal(schema.safeParse(claude.decode({group:{...reply.group,fabric:'unknown'}})).success,false);
  const ambiguous=z.object({style:z.enum(['Twill','twill'])});
  assert.equal(ambiguous.safeParse(providerSchema(ambiguous,'anthropic').decode({style:'TWILL'})).success,false);
});

test('a plush can carry unrelated placeholders while its own constraints and unknown keys stay strict',async()=>{
  const {validateModelOutput}=await import('../worker/models');
  const decision={method:'surface',choices:[],message:'',grounding:{uncertainties:[],observations:[]},
    checks:{appendageCount:8,eyeCount:2,corners:0,reinforce:false}};
  const result=validateModelOutput(intakeDecisionSchema,decision);
  assert.ok(result.success);
  assert.deepEqual(result.data.checks,{appendageCount:8,eyeCount:2});
  assert.equal(validateModelOutput(intakeDecisionSchema,{...decision,method:'enclosure'}).success,false);
  assert.equal(validateModelOutput(intakeDecisionSchema,{...decision,checks:{...decision.checks,eyeCount:-1}}).success,false);
  assert.equal(validateModelOutput(intakeDecisionSchema,{...decision,checks:{...decision.checks,unknown:0}}).success,false);
});

test('upstream credit exhaustion and missing workspace return actionable diagnostics without private text',async()=>{
  for(const [provider,status,error,expectedStatus,expectedMessage] of [
    ['openai',429,{code:'credit_balance_exhausted',message:'Private billing text'},402,'no available credit'],
    ['anthropic',400,{type:'invalid_request_error',message:'Your credit balance is too low to access the Anthropic API. Private billing text'},402,'no available credit'],
    ['anthropic',400,{type:'invalid_request_error',message:'This API key is not scoped to a workspace. Add anthropic-workspace-id. Private billing text'},503,'ANTHROPIC_WORKSPACE_ID'],
    ['anthropic',400,{type:'invalid_request_error',message:'Schema is too complex. Private details.'},503,'structured response format'],
  ] as const){
    const invoke=callExternalModel({provider,key:'test',reserve:async()=>async()=>{throw Error('unreported usage');},observe:()=>{},
      fetcher:async()=>Response.json({error},{status})},shape,prompt,[],100);
    await assert.rejects(invoke,issue=>issue instanceof Error && 'status' in issue && issue.status===expectedStatus &&
      issue.message.includes(expectedMessage) && !issue.message.includes('Private'));
  }
});

test('Claude intake keeps every sewing check with zero optional object properties or union branches upstream',()=>{
  const from=providerSchema(intakeDecisionSchema,'anthropic'),wire=from.wire;
  function requiredOnly(node:typeof wire){
    assert.equal(node.anyOf,undefined);
    assert.equal(node.oneOf,undefined);
    if(node.properties){
      assert.deepEqual([...(node.required??[])].sort(),Object.keys(node.properties).sort());
      for(const child of Object.values(node.properties))requiredOnly(child);
    }
    if(node.items&&typeof node.items==='object')requiredOnly(node.items);
  }
  requiredOnly(wire);
  const canonical=Object.keys(intakeDecisionSchema.shape.checks.shape).sort();
  const allReturnedNames=Object.values(wire.properties!.checks.properties!)
    .flatMap(list=>typeof list.items==='object'?list.items.properties!.name.enum??[]:[]).sort();
  assert.deepEqual(allReturnedNames,canonical);
  const head={method:'surface',message:'',choices:[],grounding:{observations:[],uncertainties:[]}};
  const checks={quantities:[{name:'appendageCount',value:8}],flags:[{name:'broadRoundBody',value:true},
    {name:'thickLimbs',value:true},{name:'inwardLimbTips',value:true},{name:'hasSmile',value:false}],
    choices:[],ranges:[{name:'widestSection',min:.2,max:.8}]};
  const parsed=intakeDecisionSchema.parse(from.decode({...head,checks}));
  assert.deepEqual(parsed.checks,{appendageCount:8,broadRoundBody:true,thickLimbs:true,inwardLimbTips:true,hasSmile:false,widestSection:{min:.2,max:.8}});
  const other:unknown[]=[{...checks,flags:[...checks.flags,...checks.flags]},
    {...checks,flags:[{name:'inventedCapability',value:true}]},{...checks,quantities:[{name:'eyeCount',value:-7}]},
    {...checks,choices:[{name:'enclosureBase',value:'invented'}]},{broadRoundBody:true}];
  for(const bad of other)assert.equal(intakeDecisionSchema.safeParse(from.decode({...head,checks:bad})).success,false);
  const cover=intakeDecisionSchema.parse(from.decode({...head,method:'enclosure',checks:{...checks,choices:[{name:'enclosureBase',value:'open'}]}}));
  assert.equal(cover.checks.enclosureBase,'open');
});
