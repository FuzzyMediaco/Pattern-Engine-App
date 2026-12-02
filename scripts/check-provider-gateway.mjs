import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

export async function checkProviderGateway(local,pass) {
  const production='https://pattern-engine.fuzzymedia.workers.dev';
  const trial='https://pattern-engine-provider-trial.fuzzymedia.workers.dev';
  const headers={authorization:'Bearer '+pass,origin:production,'content-type':'application/json'};
  const targets=[];
  const token='a'.repeat(64),session='__Host-pe_studio='+token;
  const eventBytes=new Uint8Array([123,32,34,117,34,58,34,226,152,131,34,125,13,10]);
  let nativeRequests=0;
  const studio=new Miniflare(convertV4MiniflareOptions({...local,
    bindings:{AI_SPEND_CAP_ENABLED:'false',STUDIO_CUSTOM_ORIGIN:'https://sewing.example'},
    serviceBindings:{PRIVATE_DESIGN:async request=>{
      assert.equal(new URL(request.url).origin,trial);
      targets.push(new URL(request.url).pathname);
      const rel=new URL(request.url).pathname;
      if(rel.startsWith('/api/account/') || rel==='/api/billing/webhook'){
        assert.equal(request.headers.get('authorization'),null);
        if(rel==='/api/billing/webhook'){
          assert.equal(request.headers.get('stripe-signature'),'t=100,v1=synthetic-value');
          assert.equal(request.headers.get('cookie'),null);
          assert.equal(request.headers.get('origin'),null);
          assert.deepEqual(new Uint8Array(await request.arrayBuffer()),eventBytes);
          return Response.json({error:'Signed verification belongs to executor.'},{status:400});
        }
        if(rel.endsWith('/admin')) {
          assert.equal(request.headers.get('cookie'),session);
          const u=new URL(request.url);assert.equal(u.searchParams.get('email'),'maker@example.test');assert.equal(u.searchParams.has('next'),false);
          return Response.json({ok:true});
        }
        if(rel.endsWith('/login')) {
          assert.equal(request.headers.get('origin'),trial);
          assert.equal(request.headers.get('x-pattern-engine-studio-origin'),'https://sewing.example');
          assert.equal(request.headers.get('cookie'),null);
          assert.equal((await request.json()).fixture,true);
          return Response.json({ok:true},{headers:{'set-cookie':session+'; Domain=untrusted.invalid; Path=/hostile'}});
        }
      }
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
    const custom='https://sewing.example', account=custom+'/api/account';
    const wrong=await studio.dispatchFetch(account+'/login',{method:'POST',headers:{origin:'https://wrong.example','content-type':'application/json'},body:'{}'});
    assert.equal(wrong.status,403);
    const login=await studio.dispatchFetch(account+'/login',{method:'POST',headers:{origin:custom,'content-type':'application/json',cookie:'other=ignored'},body:'{"fixture":true}'});
    assert.equal(login.status,200);assert.equal(login.headers.get('set-cookie'),session+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000');
    const admin=await studio.dispatchFetch(account+'/admin?email=maker%40example.test&next=https://unsafe.invalid',{headers:{cookie:'other=ignored; '+session}});
    assert.equal(admin.status,200);
    const overlong=await studio.dispatchFetch(account+'/signup',{method:'POST',headers:{origin:custom,'content-type':'application/json'},body:'a'.repeat(4097)});
    assert.equal(overlong.status,413);
    const sig=await studio.dispatchFetch(custom+'/api/billing/webhook',{method:'POST',headers:{'stripe-signature':'t=100,v1=synthetic-value',cookie:session,'content-type':'application/json'},body:eventBytes});
    assert.equal(sig.status,400);
    assert.equal((await sig.json()).error,'Signed verification belongs to executor.');
    assert.equal(targets.at(-1),'/api/billing/webhook');const prior=targets.length;
    const revoked=await studio.dispatchFetch(custom+'/api/billing/webhook',{method:'POST',headers:{'stripe-signature':'valid','content-type':'application/json'},body:new Uint8Array(512*1024+1)});
    assert.equal(revoked.status,413);
    assert.equal((await studio.dispatchFetch(account+'/unsupported',{method:'GET'})).status,404);
    assert.equal(targets.length,prior);assert.equal(nativeRequests,0);
  } finally {await studio.dispose();}
}
