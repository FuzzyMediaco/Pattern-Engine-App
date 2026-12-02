// Exercise the deployed Worker module and SQLite Durable Object in workerd.
// Every outgoing request terminates at this in-process fixture.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {Miniflare, convertV4MiniflareOptions} from 'miniflare';

const ownerPass = 'test-only-owner-pass-for-isolated-workerd';
const modelIds = {openai:'gpt-6.2-sol', anthropic:'claude-sonnet-5-5'};
const basePlan = JSON.parse(readFileSync('docs/qa/studio-repair/cloud-photo-plan.json','utf8')).records[0].response;
const photo = {mimeType:'image/jpeg',base64:readFileSync('docs/qa/cloud-design/synthetic-reference.jpg').toString('base64')};
const grounding = {observations:[],uncertainties:[]};
const context = {request:'An eight-armed stuffed octopus, 12 inches tall.',history:[],locks:{height:304.8},units:'in'};
const calls = [];
let wrongHeight = false;

async function fixtureProvider(request) {
  const url = new URL(request.url);
  const provider = url.origin === 'https://api.openai.com' ? 'openai' : 'anthropic';
  assert.equal(url.href,provider === 'openai' ? 'https://api.openai.com/v1/responses' : 'https://api.anthropic.com/v1/messages');
  assert.equal(request.headers.get(provider === 'openai' ? 'Authorization' : 'x-api-key'),
    provider === 'openai' ? 'Bearer adapter-openai-test-only' : 'adapter-anthropic-test-only');
  const body = await request.json();
  assert.equal(body.model,modelIds[provider]);
  const isOpenAI = provider === 'openai';
  const schema = isOpenAI ? body.text.format.schema : body.output_config.format.schema;
  const kind = schema.properties.method ? 'intake' : schema.properties.verdict ? 'review' : 'plan';
  const attachments = isOpenAI ? body.input[0].content : body.messages[0].content;
  const images = attachments.filter(item=>item.type === (isOpenAI ? 'input_image' : 'image'));
  calls.push({provider,kind,imageCount:images.length});
  let result;
  if (kind === 'intake') result = {method:'surface',message:'',choices:[],grounding,
    checks:isOpenAI?{appendageCount:8}:{quantities:[{name:'appendageCount',value:8}],flags:[],choices:[],ranges:[]}};
  else if (kind === 'review') result = {verdict:'uncertain',findings:['The back attachments are obscured.']};
  else {
    result = structuredClone(basePlan);
    if (wrongHeight) result.proposal.dimensions.height = 700;
  }
  const text = JSON.stringify(result);
  const usage = {input_tokens:800,output_tokens:350};
  return Response.json(isOpenAI
    ? {model:body.model,status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text}]}]}
    : {model:body.model,stop_reason:'end_turn',usage,content:[{type:'text',text}]});
}

const bundle = await build({entryPoints:['worker/index.ts'],write:false,bundle:true,format:'esm',
  platform:'browser',external:['cloudflare:workers'],target:'es2022',logLevel:'silent'});
const runtime = new Miniflare(convertV4MiniflareOptions({
  modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-27',outboundService:fixtureProvider,
  bindings:{AI_SPEND_CAP_ENABLED:'false',EXTERNAL_AI_TRIAL_ENABLED:'true',EXTERNAL_AI_TRIAL_TOKEN:ownerPass,
    OPENAI_API_KEY:'adapter-openai-test-only',ANTHROPIC_API_KEY:'adapter-anthropic-test-only'},
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
}));
const endpoint = 'http://localhost/api/design';
const authorized = {Authorization:'Bearer '+ownerPass};
const planBody = provider => ({stage:'plan',provider,context,photos:[photo],photoConsent:true});
async function send(body, status, auth = authorized, url = endpoint) {
  const response = await runtime.dispatchFetch(url,{method:'POST',headers:{origin:new URL(url).origin,'content-type':'application/json',...auth},body:JSON.stringify(body)});
  const result = await response.json();
  assert.equal(response.status,status,JSON.stringify(result));
  return result;
}

try {
  const locked = await (await runtime.dispatchFetch(endpoint+'/status')).json();
  assert.deepEqual(locked.providers,[]);
  assert.equal(locked.trialAvailable,true);
  const unlocked = await (await runtime.dispatchFetch(endpoint+'/status',{headers:authorized})).json();
  assert.deepEqual(unlocked.providers.sort(),['anthropic','openai']);
  assert.equal(JSON.stringify(unlocked).includes('adapter-'),false);
  await send(planBody('openai'),403,{});
  await send({...planBody('anthropic'),photoConsent:false},403);
  await send({...planBody('anthropic'),photos:[{mimeType:'image/jpeg',base64:'AAAAAAAAAAAAAAAAAAAA'}]},400);
  assert.equal(calls.length,0,'Denied requests must never reach a provider.');

  for (const provider of Object.keys(modelIds)) {
    wrongHeight = provider === 'anthropic';
    const plan = await send(planBody(provider),200,{...authorized,'CF-Connecting-IP':'192.0.2.3'});
    assert.equal(plan.model,modelIds[provider]);
    assert.equal(plan.result.proposal.dimensions.height,304.8);
    assert.equal(plan.result.proposal.shape.limbs.length,8);
    const review = {...planBody(provider), stage:'review', proposal:plan.result.proposal,ticket:plan.ticket,renders:[photo]};
    const beforeReview = calls.length;
    await send({...review,provider:provider === 'openai' ? 'anthropic' : 'openai'},409);
    await send({...review,context:{...context,locks:{}}},409);
    await send({...review,proposal:{...review.proposal,color:'#fedcba'}},409);
    await send(review,403,{});
    await send(review,409,authorized,'http://127.0.0.1/api/design');
    assert.equal(calls.length,beforeReview);
    const reviewed = await send(review,200,{...authorized,'CF-Connecting-IP':'203.0.113.7'});
    assert.equal(reviewed.result.verdict,'uncertain');
    await send(review,409);
    const actual = calls.filter(call=>call.provider===provider);
    assert.deepEqual(actual.map(({kind,imageCount})=>[kind,imageCount]),[['intake',1],['plan',1],['review',2]]);
  }

  // Fill the balance after both providers have already incurred $0.0306
  // combined at 800 input and 350 output tokens per call. A reservation for
  // more than that remaining balance fails; filling it exactly succeeds.
  const quota = await runtime.getDurableObjectNamespace('AI_BUDGET');
  const ledger = quota.get(quota.idFromName('pattern-engine-inference'));
  assert.equal(await ledger.reserveExternal(49_969_401),null);
  assert.ok(await ledger.reserveExternal(49_969_400));
  for (const provider of Object.keys(modelIds)) await send(planBody(provider),429);
  assert.equal(calls.length,6,'A depleted trial must block both providers before fetch.');
  console.log('Both providers passed owner, consent, schema, geometry, review, replay and combined budget checks using fixture inference.');
} finally { await runtime.dispose(); }
