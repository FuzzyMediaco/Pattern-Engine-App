import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';

const source=await build({entryPoints:['worker/index.ts'],bundle:true,write:false,format:'esm',platform:'browser',
  external:['cloudflare:workers']});
const origin='http://localhost';
const worker=new Miniflare(convertV4MiniflareOptions({compatibilityDate:'2026-11-27',modules:true,script:source.outputFiles[0].text,
  bindings:{ACCOUNT_REQUIRED:'true',ACCOUNT_SECRET:'test-account-hmac-secret-for-real-workerd-001',
    ACCOUNT_OWNER_EMAIL:'reserved-owner@example.invalid',ACCOUNT_OWNER_CLAIM:'local-synthetic-owner-claim-value-002'},
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}}}));
const make=(route,input,cookie)=>worker.dispatchFetch(origin+'/api/account/'+route,{
  method:input===undefined?'GET':'POST',
  headers:{'content-type':'application/json',origin,...(cookie&&{cookie})},
  ...(input!==undefined&&{body:JSON.stringify(input)}),
});
const password='A safe synthetic passphrase.';
const good='reserved-owner@example.invalid';
const now='local-synthetic-owner-claim-value-002';
try {
  assert.deepEqual(await (await make('session')).json(),{required:true,account:null,checkoutAvailable:false});
  assert.equal((await make('signup',{email:good,password})).status,409);
  const owner=await make('signup',{email:good.toUpperCase(),password,ownerClaim:now});
  assert.equal(owner.status,200);
  const ownerInfo=await owner.json();
  assert.equal(ownerInfo.account.role,'owner');
  assert.equal(ownerInfo.legacyWorkspace,true);
  const ownerCookie=owner.headers.get('set-cookie').split(';')[0];
  assert.match(owner.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/);
  assert.equal((await make('signup',{email:good,password,ownerClaim:now})).status,409);
  const member=await make('signup',{email:'member@example.invalid',password,ownerClaim:now});
  assert.equal(member.status,200);
  assert.equal((await member.json()).account.role,'member');
  const memberCookie=member.headers.get('set-cookie').split(';')[0];
  assert.equal((await make('admin',undefined,memberCookie)).status,403);
  assert.equal((await make('admin/complimentary',{email:'member@example.invalid',enabled:true},memberCookie)).status,403);
  const grant=await make('admin/complimentary',{email:'member@example.invalid',enabled:true},ownerCookie);
  assert.equal(grant.status,200);
  assert.equal((await grant.json()).totalAccounts,2);
  assert.equal((await (await make('session',undefined,memberCookie)).json()).account.complimentary,true);
  assert.equal((await make('checkout',{planId:'claude-maker'},memberCookie)).status,503);
  assert.equal((await make('login',{email:'member@example.invalid',password:'A different password'})).status,401);
  assert.equal((await make('logout',{},memberCookie)).status,200);
  assert.equal((await (await make('session',undefined,memberCookie)).json()).account,null);
  assert.equal((await make('login',{email:'member@example.invalid',password})).status,200);
  assert.equal((await worker.dispatchFetch(origin+'/api/account/login',{method:'POST',
    headers:{origin:'https://other.example','content-type':'application/json'},body:JSON.stringify({email:good,password})})).status,403);
  assert.equal((await worker.dispatchFetch(origin+'/api/billing/webhook',{method:'POST'})).status,404);
  console.log('Actual workerd/SQLite verified reserved-owner signup, member login, scoped admin grants, logout and fail-closed billing.');
} finally { await worker.dispose(); }
