import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const built = await build({entryPoints:['worker/test-fixtures/cloud-worker-fixture.ts'],write:false,bundle:true,format:'esm',
  platform:'browser',external:['cloudflare:workers'],target:'es2022',logLevel:'silent'});
const runtime = new Miniflare(convertV4MiniflareOptions({modules:true,script:built.outputFiles[0].text,
  compatibilityDate:'2026-11-27',bindings:{AI_SPEND_CAP_ENABLED:'true'},
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}}}));
try {
  const url='http://localhost/api/design';
  const context={request:'Create a creature 12 inches tall',history:[],locks:{height:304.8},units:'in'};
  const image={mimeType:'image/jpeg',base64:readFileSync('docs/qa/cloud-design/synthetic-reference.jpg').toString('base64')};
  const send=async data=>{
    const response=await runtime.dispatchFetch(url,{method:'POST',headers:{origin:'http://localhost',
      'content-type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    return result;
  };
  const first=await send({stage:'plan',context,photoConsent:true,photos:[image]});
  assert.equal(first.result.proposal.shape.limbs.length,8);
  assert.equal(first.result.proposal.shape.embroidery.length,2);
  const review=await send({stage:'review',context,proposal:first.result.proposal,ticket:first.ticket,
    renders:[image],photoConsent:true,photos:[image]});
  assert.equal(review.result.verdict,'revise');
  assert.equal(review.closerThanInitial,undefined);
  assert.equal(review.replacement.shape.limbs[0].reach,232);
  const second=await send({stage:'review',context,proposal:review.replacement,ticket:review.ticket,
    renders:[image],baselineRender:image,photoConsent:true,photos:[image]});
  assert.equal(second.result.verdict,'revise');
  assert.equal(second.closerThanInitial,true);
  assert.equal(second.replacement,undefined);
  console.log('Worker planning, sewing constraints, photo consent and bounded correction passed with fixture inference.');
} finally { await runtime.dispose(); }
