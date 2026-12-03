import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const notes = { observations: [], uncertainties: [] };
const modelBrief = {
  intent: 'new', message: 'I’ll draft the sample to the measured width.', name: 'Sample panel',
  strategy: 'continuous shaped sheet', material: 'cotton', color: '#663756',
  dimensions: { width: 120, height: 80, depth: 20 }, tools: [],
  requirements: [{ id: 'requestWidth', description: 'Confirmed 120 mm width' }], ...notes,
};
const edge = id => ({ piece: 'panel', copy: 0, edge: id });
const panel = width => ({ id: 'panel', label: 'Main panel', material: 'woven', quantity: 1,
  outline: { start: { x: 0, y: 0 }, edges: ['top', 'right', 'bottom', 'left'].map((id, i) => ({
    id, kind: 'line', to: { x: i < 2 ? width : 0, y: i % 3 ? 80 : 0 },
  })) },
});
const invoke = (tool, value) => ({ tool, arguments: JSON.stringify(value) });
const id = crypto.randomUUID(), key = 'isolated-fixture-key', pass = 'isolated-cad-kernel-fake-fixture-token';
const request = { stage: 'plan', provider:'openai', context: {
  request:'Make a single lightweight fabric panel exactly 120 mm wide, with finished edges.',
  locks: { width: 120 }, units: 'mm', history: [],
}, photos: [], photoConsent: false, kernel:{ id, action:'run' } };
const js = (await build({ entryPoints:['worker/index.ts'], write:false, bundle:true, format:'esm', platform:'browser',
  external:['cloudflare:workers'], target:'es2022', logLevel:'silent' })).outputFiles[0].text;

test('the gated Worker repairs one failed part, verifies evidence, and returns the same completed job without another charge', async () => {
  const calls = [];
  let transientFailure = false;
  let askFitQuestion = false;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: js, compatibilityDate:'2026-11-27',
    bindings: { CAD_KERNEL_TRIAL_ENABLED:'true', EXTERNAL_AI_TRIAL_ENABLED:'true', EXTERNAL_AI_TRIAL_TOKEN:pass, OPENAI_API_KEY:key },
    durableObjects:{ AI_BUDGET:{ className:'InferenceBudget', useSQLite:true } },
    outboundService: async req => {
      assert.equal(req.url, 'https://api.openai.com/v1/responses');
      const payload = await req.json();
      if (transientFailure) return Response.json({error:{code:'fixture-retry'}},{status:429});
      const fields = payload.text.format.schema.properties;
      let result;
      if (fields.intent) {
        calls.push('brief');
        result = modelBrief;
      } else if (fields.missing) {
        calls.push('physical review');
        const review = JSON.parse(payload.input[0].content[0].text);
        assert.equal(review.compiled.features.registered.measurements[0].actual, 120);
        assert.equal(review.compiled.features.assembly.status,'seam-constrained');
        result = { missing: [], backing:[{id:'requestWidth',handles:['viewWidth']}] };
      } else if (askFitQuestion) {
        result={action:'question',strategy:'Check intended fit',calls:[],change:'Should the finished piece fit snugly or have room to slip on?'};
      } else {
        const before = JSON.parse(payload.input[0].content[0].text);
        if (before.diagnostic) {
          calls.push('repair');
          assert.equal(before.diagnostic.constraint, 'construction-check');
          assert.match(before.diagnostic.message,/width/i);
          result = { action: 'verify', strategy: 'continuous shaped sheet', change: 'Adjusted the top rail to 120 mm.',
            calls: [invoke('piece', panel({ref:'confirmed-width'}))] };
        } else {
          calls.push('draft');
          result = {
            action:'verify', strategy:'continuous shaped sheet', change:'Drafted the outline and the finished edges.',
            calls: [
              invoke('material', { id:'woven', label:'Main', group:'Main' }),
              invoke('piece', panel(110)),
              invoke('assembly', { id:'item', label:'Panel', purpose:'finished', members:[{kind:'piece',piece:'panel',copy:0}] }),
              ...['top','right','bottom','left'].map(name => invoke('finish', {id:'finish-'+name, edge:edge(name), kind:'finish'})),
              invoke('measure', { id:'viewWidth', label:'Finished width', axis:'width', scope:'finished', provenance:'supplied',
                targetMm:{ref:'confirmed-width'}, toleranceMm:.2, terms:[{edge:edge('top')}] }),
              invoke('evidence', { id:'requestWidth', label:'Width', handles:['viewWidth'] }),
            ],
          };
        }
      }
      return Response.json({ model:payload.model, status:'completed', usage:{input_tokens:550,output_tokens:250},
        output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}] });
    },
  }));
  const send = (data, secret = pass) => runtime.dispatchFetch('http://localhost/api/design',{ method:'POST',
    headers:{origin:'http://localhost','content-type':'application/json',authorization:'Bearer '+secret}, body: JSON.stringify(data) });
  try {
    const forbidden = await send(request, 'wrong');
    assert.equal(forbidden.status, 403);
    const response = await send(request);
    const draft = await response.json();
    assert.equal(response.status, 200, JSON.stringify(draft));
    assert.equal(draft.result.kind,'plan',JSON.stringify(draft.result));
    assert.equal(draft.result.proposal.shape.version,2);
    assert.deepEqual(calls,['brief','draft','repair','physical review']);
    const replay = await (await send(request)).json();
    assert.deepEqual(replay,draft);
    assert.equal(calls.length,4);
    assert.equal((await send({...request,context:{...request.context,request:'Different brief.'}})).status,404);
    const interrupted = {id:crypto.randomUUID(),action:'cancel'};
    assert.equal((await send({...request,kernel:interrupted})).status,408);
    assert.equal((await send({...request,kernel:{...interrupted,action:'run'}})).status,408);
    assert.equal(calls.length,4);
    askFitQuestion = true;
    const question=await send({...request,kernel:{id:crypto.randomUUID(),action:'run'}});
    assert.equal(question.status,200);
    assert.equal((await question.json()).result.kind,'question');
    transientFailure = true;
    for (let i=0;i<4;i++) {
      const fresh = {...request,kernel:{id:crypto.randomUUID(),action:'run'}};
      // The paid reservation remains held after a provider rate failure, but
      // the CAD checkpoint must release its separate concurrency lease.
      const failed = await send(fresh);
      assert.equal(failed.status,429);
      assert.doesNotMatch((await failed.json()).error,/construction trial is busy/i);
    }
    const extra = await send({...request,kernel:{id:crypto.randomUUID(),action:'cancel'}});
    assert.equal(extra.status,408);
  } finally { await runtime.dispose(); }
});
