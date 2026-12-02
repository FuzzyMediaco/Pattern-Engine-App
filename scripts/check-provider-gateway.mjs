import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

export async function checkProviderGateway(local,pass) {
  const production='https://pattern-engine.fuzzymedia.workers.dev';
  const trial='https://pattern-engine-provider-trial.fuzzymedia.workers.dev';
  const headers={authorization:'Bearer '+pass,origin:production,'content-type':'application/json'};
  const targets=[];
  let nativeRequests=0;
  const studio=new Miniflare(convertV4MiniflareOptions({...local,
    bindings:{AI_SPEND_CAP_ENABLED:'false',STUDIO_CUSTOM_ORIGIN:'https://sewing.example'},
    serviceBindings:{PRIVATE_DESIGN:async request=>{
      assert.equal(new URL(request.url).origin,trial);
      targets.push(new URL(request.url).pathname);
      const authenticated=request.headers.get('authorization')==='Bearer '+pass;
      assert.equal(request.headers.get('cookie'),null);
      assert.equal(request.headers.get('x-review-test'),null);
      if(request.url.endsWith('/status'))return Response.json({providers:authenticated?['openai','anthropic']:[],
        trialAvailable:true,transcriptionAvailable:authenticated});
      if(request.url.endsWith('/trial-budget'))return Response.json(authenticated?{sourceSha256:'one-seed',availableMicroUsd:42504914}:{error:'Unavailable.'},{status:authenticated?200:404});
      assert.equal(request.headers.get('origin'),trial);
      if(request.url.endsWith('/transcribe')){
        assert.equal(request.headers.get('x-pattern-engine-audio-consent'),'openai');
        assert.equal(await request.text(),'fixture audio');
        return Response.json({transcript:'fixture brief'});
      }
      const data=await request.json();
      assert.equal(data.provider,'openai');
      return Response.json({stage:data.stage,error:'fixture diagnostic'},{status:422,headers:{'set-cookie':'internal-test','cache-control':'public'}});
    }},
    outboundService:()=>{nativeRequests++;return new Response('Unexpected public-network request',{status:500});},
  }));
  try {
    const path=production+'/api/design';
    const post={method:'POST',headers:{...headers,cookie:'unrelated=redacted','x-review-test':'untrusted'},
      body:JSON.stringify({stage:'plan',provider:'openai',context:{request:'Draft a cover',history:[],locks:{},units:'mm'},photos:[],photoConsent:false})};
    const anonymous=await (await studio.dispatchFetch(path+'/status')).json();
    assert.deepEqual(anonymous.providers,[]);assert.equal(anonymous.transcriptionAvailable,undefined);
    const authorized=await (await studio.dispatchFetch(path+'/status',{headers})).json();
    assert.deepEqual(authorized.providers,['openai','anthropic']);assert.equal(authorized.transcriptionAvailable,true);
    assert.equal((await studio.dispatchFetch(path+'/trial-budget')).status,404);
    assert.equal((await (await studio.dispatchFetch(path+'/trial-budget',{headers})).json()).availableMicroUsd,42504914);
    const customStatus=await (await studio.dispatchFetch('https://sewing.example/api/design/status',{headers})).json();
    assert.deepEqual(customStatus.providers,['openai','anthropic']);
    const unbound=await (await studio.dispatchFetch('https://unbound.example/api/design/status',{headers})).json();
    assert.equal(unbound.enabled,false);
    const at=targets.length;
    assert.equal((await studio.dispatchFetch(path,{...post,headers:{...headers,origin:'https://outside.invalid'}})).status,403);
    assert.equal((await studio.dispatchFetch(path,{...post,headers:{origin:production,'content-type':'application/json'}})).status,403);
    assert.equal((await studio.dispatchFetch(path,{...post,body:post.body.replace('"openai"','"cloudflare"')})).status,503);
    assert.equal((await studio.dispatchFetch(trial+'/api/design',{...post,headers:{...headers,origin:trial}})).status,503);
    assert.equal((await studio.dispatchFetch(path+'/transcribe',{method:'POST',headers:{...headers,'content-type':'audio/wav'},body:'unconsented'})).status,400);
    assert.equal(targets.length,at);
    const result=await studio.dispatchFetch(path,post);
    assert.equal(result.status,422);assert.equal(result.headers.get('set-cookie'),null);
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.equal((await result.json()).error,'fixture diagnostic');
    const audio=await studio.dispatchFetch(path+'/transcribe',{method:'POST',headers:{...headers,'content-type':'audio/wav','x-pattern-engine-audio-consent':'openai'},body:'fixture audio'});
    assert.equal(audio.status,200);assert.deepEqual(targets.slice(at),['/api/design','/api/design/transcribe']);
    assert.equal(nativeRequests,0);
  } finally {await studio.dispose();}
}
