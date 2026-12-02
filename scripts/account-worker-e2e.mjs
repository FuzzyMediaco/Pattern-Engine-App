import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';

const source=await build({entryPoints:['worker/index.ts'],bundle:true,write:false,format:'esm',platform:'browser',
  external:['cloudflare:workers']});
const origin='https://studio.example';
const studioWorker={compatibilityDate:'2026-11-27',modules:true,script:source.outputFiles[0].text,
  durableObjects:{AI_BUDGET:{className:'InferenceBudget',useSQLite:true}}};
const worker=new Miniflare(convertV4MiniflareOptions({workers:[
  {...studioWorker,name:'studio',bindings:{ACCOUNT_REQUIRED:'true',STUDIO_CUSTOM_ORIGIN:origin},
    serviceBindings:{PRIVATE_DESIGN:'private-studio'}},
  {...studioWorker,name:'private-studio',bindings:{ACCOUNT_SECRET:'test-account-hmac-secret-for-real-workerd-001',
    ACCOUNT_OWNER_EMAIL:'reserved-owner@example.invalid',ACCOUNT_OWNER_CLAIM:'local-synthetic-owner-claim-value-002'}},
]}));
const make=(route,input,cookie,requestOrigin=origin)=>worker.dispatchFetch(origin+'/api/account/'+route,{
  method:input===undefined?'GET':'POST',
  headers:{'content-type':'application/json',origin:requestOrigin,...(cookie&&{cookie})},
  ...(input!==undefined&&{body:JSON.stringify(input)}),
});
const cookieOf=response=>response.headers.get('set-cookie').split(';')[0];
const sessionOf=async cookie=>(await make('session',undefined,cookie)).json();
const password='A safe synthetic passphrase.';
const good='reserved-owner@example.invalid';
const memberEmail='member@example.invalid';
const now='local-synthetic-owner-claim-value-002';
try {
  assert.deepEqual(await (await make('session')).json(),{required:true,account:null,checkoutAvailable:false});
  assert.equal((await make('signup',{email:good,password})).status,409);
  const owner=await make('signup',{email:good.toUpperCase(),password,ownerClaim:now});
  assert.equal(owner.status,200);
  const ownerInfo=await owner.json();
  assert.equal(ownerInfo.account.role,'owner');
  assert.equal(ownerInfo.legacyWorkspace,true);
  const ownerCookie=cookieOf(owner);
  assert.match(owner.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/);
  assert.equal((await make('signup',{email:good,password,ownerClaim:now})).status,409);
  const member=await make('signup',{email:memberEmail,password,ownerClaim:now});
  assert.equal(member.status,200);
  assert.equal((await member.json()).account.role,'member');
  const memberCookie=cookieOf(member);
  assert.equal((await make('admin',undefined,memberCookie)).status,403);
  assert.equal((await make('admin/complimentary',{email:memberEmail,enabled:true},memberCookie)).status,403);
  const grant=await make('admin/complimentary',{email:memberEmail,enabled:true},ownerCookie);
  assert.equal(grant.status,200);
  assert.equal((await grant.json()).totalAccounts,2);
  assert.equal((await (await make('session',undefined,memberCookie)).json()).account.complimentary,true);
  assert.equal((await make('checkout',{planId:'claude-maker'},memberCookie)).status,503);
  assert.equal((await make('login',{email:memberEmail,password:'A different password'})).status,401);
  assert.equal((await make('logout',{},memberCookie)).status,200);
  assert.equal((await (await make('session',undefined,memberCookie)).json()).account,null);
  const memberLogin=await make('login',{email:memberEmail,password});
  assert.equal(memberLogin.status,200);
  assert.equal((await make('login',{email:good,password},undefined,'https://other.example')).status,403);
  assert.equal((await worker.dispatchFetch(origin+'/api/billing/webhook',{method:'POST',
    headers:{'content-type':'application/json','stripe-signature':'synthetic'},body:'{}'})).status,404);

  const secondOwner=await make('login',{email:good,password});
  assert.equal(secondOwner.status,200);
  const secondOwnerCookie=cookieOf(secondOwner);
  assert.notEqual(secondOwnerCookie,ownerCookie);
  const updatedPassword='A different safe synthetic passphrase.';
  const change={currentPassword:password,newPassword:updatedPassword};
  assert.equal((await make('password',change)).status,401);
  assert.equal((await make('password',change,ownerCookie,'https://other.example')).status,403);
  assert.equal((await make('password',{...change,email:memberEmail},ownerCookie)).status,400);
  assert.equal((await make('password',{...change,newPassword:'short'},ownerCookie)).status,400);
  assert.equal((await make('password',{...change,newPassword:password},ownerCookie)).status,400);
  const rejected=await make('password',{...change,currentPassword:'Not the current password.'},ownerCookie);
  assert.equal(rejected.status,400);
  assert.equal((await rejected.json()).error,'The current password is incorrect.');
  assert.equal(rejected.headers.get('set-cookie'),null);
  assert.equal((await sessionOf(ownerCookie)).workspaceId,ownerInfo.workspaceId);

  const [changes,racingLogin]=await Promise.all([
    Promise.all([make('password',change,ownerCookie),make('password',change,secondOwnerCookie)]),
    make('login',{email:good,password}),
  ]);
  assert.deepEqual(changes.map(response=>response.status).sort(),[200,401]);
  const changed=changes.find(response=>response.ok);
  assert.deepEqual(await changed.json(),{required:true,account:null,checkoutAvailable:false});
  assert.equal(changed.headers.get('set-cookie'),'__Host-pe_studio=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  assert.equal((await sessionOf(ownerCookie)).account,null);
  assert.equal((await sessionOf(secondOwnerCookie)).account,null);
  assert.ok([200,401].includes(racingLogin.status));
  if(racingLogin.ok) assert.equal((await sessionOf(cookieOf(racingLogin))).account,null);
  assert.equal((await sessionOf(cookieOf(memberLogin))).account.email,memberEmail);
  assert.equal((await make('login',{email:good,password})).status,401);
  const updatedLogin=await make('login',{email:good,password:updatedPassword});
  assert.equal(updatedLogin.status,200);
  const updatedCookie=cookieOf(updatedLogin);
  const updatedInfo=await updatedLogin.json();
  assert.equal(updatedInfo.workspaceId,ownerInfo.workspaceId);
  assert.equal(updatedInfo.account.role,'owner');
  assert.equal(updatedInfo.legacyWorkspace,true);

  let throttled=false;
  for(let attempt=0;attempt<13;attempt++) {
    const response=await make('password',{currentPassword:'Not the current password.',newPassword:password},updatedCookie);
    if(response.status===429) {throttled=true;break;}
    assert.equal(response.status,400);
  }
  assert.equal(throttled,true);
  assert.equal((await make('login',{email:good,password:updatedPassword})).status,429);
  console.log('Actual workerd/SQLite verified owner signup, scoped grants, password changes and session revocation through the public gateway.');
} finally { await worker.dispose(); }
