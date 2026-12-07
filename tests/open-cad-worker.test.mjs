import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('a CAD plan missing a requested feature is repaired or withheld by the Worker',async()=>{
  const grounding={observations:[],uncertainties:[]};
  const id='fixture-cad-case';
  const shape={version:1,kind:'cad',parts:[{
    id,label:'Rounded envelope',method:'shell',size:[280,173],depth:48,plane:'front',at:[0,0,0],
    path:[[0,0],[.8,0],[1,0,1,.26],[1,1],[0,1]],opening:'zip',openingEdge:1,material:'Main',
  }],onlays:[],seams:[],finishes:[]};
  const pocket={id:'slot',label:'Ticket pocket',method:'sheet',size:[103,51],
    at:[0,0,0],plane:'front',material:'Contrast',path:[[0,0],[1,0],[1,1],[0,1]]};
  const stages=[];
  let canRepair=true;
  let attempt=0;
  const request={stage:'plan',provider:'openai',context:{request:'Draft an envelope case with an open ticket pocket.',
    history:[],locks:{width:280,height:173,depth:48},units:'mm'},photos:[],photoConsent:false};
  const key='isolated-fixture-key';
  const pass='isolated-cad-fixture-owner-pass-unused-elsewhere';
  const js=(await build({entryPoints:['worker/index.ts'],write:false,bundle:true,format:'esm',platform:'browser',
    external:['cloudflare:workers'],target:'es2022',logLevel:'silent'})).outputFiles[0].text;
  const runtime=new Miniflare(convertV4MiniflareOptions({
    modules:true,script:js,compatibilityDate:'2026-11-27',
    bindings:{EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:pass,OPENAI_API_KEY:key},
    durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
    outboundService:async req=>{
      assert.equal(req.url,'https://api.openai.com/v1/responses');
      const payload=await req.json(),fields=payload.text.format.schema.properties;
      let result;
      if(fields.method) {
        stages.push('intake');
        result={method:'cad',choices:[],message:'',grounding,checks:{}};
      }else if(fields.missing){
        stages.push('audit');
        const evidence=JSON.parse(payload.input[0].content[0].text).features;
        assert.ok(evidence.closures.some(closure=>closure.kind==='zipper'));
        result={missing:evidence.pockets?.length?[]:[{feature:'ticket pocket',evidence:'There is no pocket opening or placement seam.'}]};
      }else{
        stages.push('plan');
        const proposal=structuredClone(shape);
        if(attempt++&&canRepair){
          proposal.parts.push(pocket);
          proposal.onlays.push({piece:'slot',host:id+'-face',offset:[34,65],openingEdge:1});
        }
        result={kind:'plan',changes:['Drafted a custom case.'],grounding,proposal:{
          version:1,name:'Ticket case',material:'cotton',color:'#825c77',
          dimensions:{width:280,height:173,depth:48},shape:proposal}};
      }
      return Response.json({model:payload.model,status:'completed',usage:{input_tokens:800,output_tokens:420},
        output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
    },
  }));
  async function draft(){
    const res=await runtime.dispatchFetch('http://localhost/api/design',{method:'POST',
      headers:{origin:'http://localhost','content-type':'application/json',authorization:'Bearer '+pass},body:JSON.stringify(request)});
    const payload=await res.json();
    assert.equal(res.status,200,JSON.stringify(payload));
    return payload;
  }
  try{
    const cured=await draft();
    assert.deepEqual(stages,['intake','plan','audit','plan','audit']);
    assert.equal(cured.result.proposal.shape.onlays[0].openingEdge,1);
    assert.ok(cured.ticket);
    canRepair=false;
    const incomplete=await draft();
    assert.equal(incomplete.result.kind,'unsupported');
    assert.match(incomplete.result.diagnostics[0],/ticket pocket/);
    assert.equal(incomplete.ticket,undefined);
  }finally{await runtime.dispose();}
});
