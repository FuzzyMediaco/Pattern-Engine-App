import assert from 'node:assert/strict';
import {test} from 'node:test';
import {callExternalModel,ConstructionResponseError,externalModels} from '../worker/providers';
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
