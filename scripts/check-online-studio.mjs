import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';

const source=await build({entryPoints:['worker/index.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers']});
const host='https://patternengine.app';
const old='https://pattern-engine.fuzzymedia.workers.dev';
const preview='https://unapproved.example';
const token='__Host-pe_studio='+'9'.repeat(64);
const files={ '/':'Pattern Engine sign-in', '/sw.js':'self.registration.unregister()',
  '/studio-assets/App-123.js':'export default "studio";', '/assets/index-321.js':'export default "sign in";' };
const worker=new Miniflare(convertV4MiniflareOptions({
  compatibilityDate:'2026-11-27',modules:true,script:source.outputFiles[0].text,
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}},
  bindings:{ACCOUNT_REQUIRED:'true',STUDIO_CUSTOM_ORIGIN:host,STUDIO_REDIRECT_LEGACY:'true'},
  serviceBindings:{
    ASSETS:request=>new Response(files[new URL(request.url).pathname]??'Missing', {status:new URL(request.url).pathname in files?200:404}),
    PRIVATE_DESIGN:request=>{
      assert.equal(new URL(request.url).pathname,'/api/account/session');
      const signed=request.headers.get('cookie')===token;
      return Response.json({required:false,checkoutAvailable:false,account:signed?{email:'member@example.invalid'}:null});
    },
  },
}));
try {
  assert.equal((await worker.dispatchFetch(host+'/')).status,200);
  for(const origin of [old,host,preview]) {
    const retire=await worker.dispatchFetch(origin+'/Pattern-Engine.html',{redirect:'manual'});
    assert.equal(retire.status,410);
    assert.equal(retire.headers.get('cache-control'),'no-store');
  }
  const redirect=await worker.dispatchFetch(old+'/projects?start=home',{redirect:'manual'});
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('location'),host+'/projects?start=home');
  const request=await worker.dispatchFetch(old+'/api/account/login',{method:'POST',redirect:'manual'});
  assert.equal(request.status,421);
  assert.equal((await worker.dispatchFetch(preview+'/')).status,404);
  const retire=await worker.dispatchFetch(old+'/sw.js');
  assert.equal(retire.status,200);
  assert.equal(retire.headers.get('cache-control'),'no-store');
  assert.equal(await retire.text(),files['/sw.js']);
  assert.equal((await worker.dispatchFetch(host+'/assets/index-321.js')).status,200);
  assert.equal((await worker.dispatchFetch(host+'/studio-assets/App-123.js')).status,401);
  const account=await worker.dispatchFetch(host+'/api/account/session',{headers:{cookie:token}});
  assert.equal((await account.json()).required,true);
  const allowed=await worker.dispatchFetch(host+'/studio-assets/App-123.js',{headers:{cookie:token}});
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get('cache-control'),'private, no-store');
  assert.equal(await allowed.text(),files['/studio-assets/App-123.js']);
  console.log('HTTPS studio session, private script, retiring download and old hostname guards verified in workerd.');
} finally {await worker.dispose();}
