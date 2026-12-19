import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measureProgram,compileProgram} from '../src/engineering/programCompile';
import {applyProgramPatch,type ModelCall} from '../src/engineering/patches';
import {unnamedStudy,referenceSpan} from './fixtures/unnamedStudy';
import {design} from '../src/atelier/session';

function study(){
  const {tool,...body}=unnamedStudy();
  if(tool.method!=='program')throw Error();
  return {...body,operations:undefined,tool};
}

test('a partial design can report a non-linear seam without becoming printable',()=>{
  const c=study();
  delete c.tool.joins;
  const q=[{id:'face',edge:'dip'},{id:'face',edge:'lead:trail'}];
  const data=measureProgram(c.tool,c,8,c.material,q);
  assert.equal(data.candidate,'measure-only');
  assert.ok(Math.abs(data.rails[0].rawMm-referenceSpan(32))<.001);
  assert.ok(Math.abs(data.rails[1].rawMm-referenceSpan(32)-70)<.001);
  assert.throws(()=>compileProgram(c.tool,c,8,c.material));
  assert.throws(()=>measureProgram(c.tool,c,8,c.material,[{id:'face',edge:'notAnEdge'}]));
  assert.throws(()=>measureProgram(c.tool,c,8,c.material,[{id:'face',edge:'other.dip'}]));
  assert.throws(()=>measureProgram(c.tool,c,8,c.material,Array(13).fill(q[0])));
});

test('method and constraint calls update stable IDs atomically and reject hidden or mismatched updates',()=>{
  const c=study(),before=structuredClone(c);
  const define:ModelCall={group:'methods',op:'define',id:'test',value:JSON.stringify({
    op:'define_method',id:'test',inputs:{},effects:['cut'],version:1,preconditions:[],checks:[],
    body:{panels:[{id:'x',form:'rect',size:[91,38]}]}
  })};
  const constrain:ModelCall={group:'constraints',op:'constrain',id:'limit',value:JSON.stringify({
    id:'limit',actual:'walk(face.dip)',target:184.008,unit:'mm',tolerance:.01
  })};
  const patch=(...calls:ModelCall[])=>applyProgramPatch({source:c,locks:{},calls});
  const next=patch(define,constrain,constrain);
  assert.ok(next.tool.method==='program');
  assert.equal(next.tool.constraints!.filter(x=>x.id==='limit').length,1);
  assert.equal(next.tool.methods![0].id,'test');
  assert.throws(()=>patch(define,{...constrain,id:'fake'}));
  assert.throws(()=>patch({...define,group:'panels'}));
  assert.throws(()=>patch({...define,op:'measure'}));
  assert.throws(()=>patch({...constrain,value:'{"id":"other","id":"limit"}'}),SyntaxError);
  assert.deepEqual(c,before);
});

test('the next planning turn sees walked, unissued geometry and cannot obtain an issue from a probe',async()=>{
  const c=study();
  delete c.tool.joins;
  const inspection=JSON.stringify(measureProgram(c.tool,c,8,c.material,[{id:'face',edge:'dip'}]));
  const original=globalThis.fetch;
  const seen:{current?:unknown;inspection:string}[]=[];
  try{
    globalThis.fetch=async (_,o)=>{
      seen.push(JSON.parse(String(o!.body)).state);
      if(seen.length===1)return Response.json({probe:c,inspection});
      return Response.json({model:'fixture',turn:{action:'question',message:'How much usable travel do you need?',observed:[],inferred:[],concept:null}});
    };
    const result=await design({units:'mm',turns:[],entry:{text:'Sew my two surfaces together.',photos:[]},
      provider:'openai',blind:true},new AbortController().signal,()=>{});
    assert.equal(seen.length,2);
    assert.deepEqual(seen[1].current,JSON.parse(JSON.stringify(c)));
    assert.equal(seen[1].inspection,inspection);
    assert.equal(result.pattern,undefined);
    assert.equal(result.working,undefined);
  }finally{globalThis.fetch=original;}
});
