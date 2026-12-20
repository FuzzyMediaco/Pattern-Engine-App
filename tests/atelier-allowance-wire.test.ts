import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankTurnSchema,turnSchema,type Provider} from '../src/atelier/contract';
import {applyProgramPatch,type ModelCall} from '../src/engineering/patches';
import {runBench} from '../src/engineering/bench';
import {atelierPrompt} from '../worker/atelier';
import {providerSchema} from '../worker/providerSchema';

const setting={name:'allowanceMm',json:'10'};
function rows(provider:Provider,blank:boolean,settings:typeof setting[]){
  const packed=provider==='anthropic';
  const panel={id:'P',form:'rect',copies:1};
  const size=['width-2*sa','height'];
  const origin={edge:'P.top',how:'hem'};
  const hem={allowance:10,folds:2};
  const tool={method:'program',...(packed?{encoding:'rows'}:{}),construction:{
    panels:[packed?{...panel,json:JSON.stringify({size})}:{...panel,size,profile:null,points:null,extra:null}],
    finishes:[packed?{...origin,json:JSON.stringify(hem)}:{...origin,...hem}],
    settings,joins:[],features:[],
  }};
  return {action:'create',message:'Sample',calls:null,options:null,observed:[],inferred:[],
    concept:{title:'Sample',material:'cotton',color:'#937240',width:220,height:180,depth:45,
      ...(blank?{}:{operations:[]}),tool}};
}

for(const provider of ['anthropic','openai'] as const)for(const blank of [true,false]){
  const schema=blank?blankTurnSchema:turnSchema;
  const adapter=providerSchema(schema,provider);
  function read(settings:typeof setting[]){
    const c=schema.parse(adapter.decode(rows(provider,blank,settings))).concept!;
    assert.equal(c.tool.method,'program');
    return c;
  }
  test(provider+(blank?' blank':' normal')+' reads independent seam and rim stock without changing old payloads',()=>{
    const example=read([setting]);
    assert.ok(example.tool.method==='program');
    assert.equal(example.tool.allowanceMm,10);
    assert.deepEqual(example.tool.finishes,[{edge:'P.top',how:'hem',allowance:10,folds:2}]);
    assert.equal(Object.hasOwn(read([]).tool,'allowanceMm'),false);
    const zero=read([{...setting,json:'0'}]).tool;
    assert.ok(zero.method==='program'&&zero.allowanceMm===0);
    const wire=JSON.stringify(adapter.wire);
    assert.match(wire,/"allowanceMm"/);
    const prompt=atelierPrompt({engineering:1,version:1,units:'mm',brief:'test',locks:{},
      observations:[],history:[],blind:blank,bench:{version:2,round:1,stepsLeft:8}},false,0,provider);
    assert.match(prompt.system,/"name":"allowanceMm","json":"10"/);
    assert.match(prompt.system,/folds:2/);
  });
  test(provider+(blank?' blank':' normal')+' rejects invalid, duplicate, unknown and competing allowance fields',()=>{
    const bad=[...[ '-1','36','"10"','null','[]','{}','1e500' ].map(json=>[{...setting,json}]),
      [setting,setting],[{...setting,name:'sideAllowance'}]];
    for(const list of bad)
      assert.equal(schema.safeParse(adapter.decode(rows(provider,blank,list))).success,false);
    const source=rows(provider,blank,[setting]);
    const tool=source.concept.tool;
    assert.equal(schema.safeParse(adapter.decode({...source,concept:{...source.concept,tool:{...tool,allowanceMm:14}}})).success,false);
    const finish=tool.construction.finishes[0];
    for(const values of [{allowance:10,folds:3},{allowance:10,folds:2,unknown:5}]){
      const row=provider==='anthropic'?{...finish,json:JSON.stringify(values)}:{...finish,...values};
      const wrong={...tool,construction:{...tool.construction,finishes:[row]}};
      assert.equal(schema.safeParse(adapter.decode({...source,concept:{...source.concept,tool:wrong}})).success,false);
    }
  });
}

test('changing a global allowance remeasures symbolic edges, retains the turn-up and permits explicit reset',()=>{
  const source=turnSchema.parse(providerSchema(turnSchema,'openai').decode(rows('openai',false,[setting]))).concept!;
  const update:ModelCall={op:'set',group:'setting',id:'allowanceMm',value:'12.5'};
  const stage:ModelCall={op:'stage',group:'panels',id:'P',value:'top'};
  for(const [calls,amount] of [[[update],12.5],[[{...update,value:'0'}],0],
     [[{...update,op:'remove',value:null}],8]] as [ModelCall[],number][]){
    const {draft,inspection}=runBench(source,[...calls,stage],{width:220});
    const report=JSON.parse(inspection!);
    assert.equal(report.allowanceMm,amount);
    assert.equal(report.rails[0].rawMm,220-2*amount);
    assert.ok(draft.tool.method==='program'&&draft.tool.finishes?.[0].folds===2);
  }
  for(const value of ['-0.01','35.001','"10"','null','[12]'])
    assert.throws(()=>applyProgramPatch({source,locks:{},calls:[{...update,value}]}));
  assert.ok(source.tool.method==='program'&&source.tool.allowanceMm===10);
});
