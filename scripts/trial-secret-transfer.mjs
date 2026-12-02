// Bridge only this studio's Worker secrets to Cloudflare. Each emitted cloud
// program runs in the connected Cloudflare tool, which owns the CF credential.
// Its input contains public metadata or ciphertext, never model credentials.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const trialHost='pattern-engine-provider-trial.fuzzymedia.workers.dev';
const targets=[trialHost,'pattern-engine.fuzzymedia.workers.dev'];
const allowedKeys=['OPENAI_API_KEY','ANTHROPIC_API_KEY','ANTHROPIC_WORKSPACE_ID',
  'EXTERNAL_AI_TRIAL_TOKEN','EXTERNAL_AI_TRIAL_CARRYOVER','EXTERNAL_AI_PAUSED_PROVIDER'];

const accountKeys=['ACCOUNT_OWNER_CLAIM','ACCOUNT_OWNER_EMAIL','ACCOUNT_SECRET'];
const billingKeys=['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_PRICE_IDS'];

function namesFor(profile) {
  if (profile==='trial') return allowedKeys;
  if (profile==='accounts') return accountKeys;
  if (profile==='billing') return billingKeys;
  throw Error('Unknown Pattern Engine configuration profile.');
}

async function openSession(api,account,target) {
  const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,
    publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
  const nonce=crypto.randomUUID();
  const title='pattern-engine-trial-wrap-'+nonce;
  const base='/accounts/'+account+'/storage/kv/namespaces';
  const namespace=(await api.request({method:'POST',path:base,body:{title}})).result.id;
  try {
    const expires=Date.now()+300_000;
    const privateJwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
    await api.request({method:'PUT',path:base+'/'+namespace+'/values/transfer',
      query:{expiration_ttl:300},contentType:'application/json',
      body:JSON.stringify({privateJwk,nonce,target,expires})});
    return {namespace,nonce,target,expires,publicJwk:await crypto.subtle.exportKey('jwk',pair.publicKey)};
  } catch {
    await api.request({method:'DELETE',path:base+'/'+namespace});
    throw Error('Could not initialize the temporary transfer namespace.');
  }
}

function validateMeta(meta){
  if (!targets.includes(meta.target)||!/^[0-9a-f]{32}$/.test(meta.namespace)||
      !/^[0-9a-f-]{36}$/.test(meta.nonce)||!Number.isSafeInteger(meta.expires))
    throw Error('Invalid Pattern Engine transfer metadata.');
}
const context = ({namespace,nonce,target,expires})=>JSON.stringify([namespace,nonce,target,expires]);
const base64 = input=>Buffer.from(input).toString('base64');

export async function wrapSecrets(meta,values,profile='trial') {
  validateMeta(meta);
  if (meta.expires<=Date.now()) throw Error('The private transfer has expired.');
  const names=namesFor(profile);
  if (Object.keys(values).some(k=>!names.includes(k)||typeof values[k]!=='string')) throw Error('Unrecognized private setting.');
  if (profile!=='trial' && (meta.target!==trialHost || names.some(k=>!values[k]))) throw Error('Supply the complete private configuration on the existing provider Worker.');
  if (profile==='accounts') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.ACCOUNT_OWNER_EMAIL) ||
        [values.ACCOUNT_OWNER_CLAIM,values.ACCOUNT_SECRET].some(s=>!/^[-_a-zA-Z0-9]{40,256}$/.test(s)) ||
        values.ACCOUNT_OWNER_CLAIM===values.ACCOUNT_SECRET) throw Error('Generate distinct owner claim and private password pepper.');
  } else if (profile==='billing') {
    if (!/^rk_(?:test|live)_/.test(values.STRIPE_SECRET_KEY) || !/^whsec_/.test(values.STRIPE_WEBHOOK_SECRET))
      throw Error('Use a project-restricted Stripe API key and endpoint signing secret.');
    const ids=JSON.parse(values.STRIPE_PRICE_IDS);
    if (!['claude','openai'].every(p=>['maker','studio','pro'].every(t=>/^price_[a-zA-Z0-9]+$/.test(ids[p+'-'+t]??''))) ||
        Object.keys(ids).length!==6 || new Set(Object.values(ids)).size!==6) throw Error('Provide six distinct Stripe plan prices.');
  } else {
    if (Object.keys(values).some(k=>!allowedKeys.includes(k))||
        (!values.ANTHROPIC_API_KEY&&!values.OPENAI_API_KEY)||
        !/^[A-Za-z0-9._~-]{32,512}$/.test(values.EXTERNAL_AI_TRIAL_TOKEN??''))
      throw Error('Provide the selected service credentials and the owner-only trial pass.');
    if (values.EXTERNAL_AI_PAUSED_PROVIDER && !['openai','anthropic'].includes(values.EXTERNAL_AI_PAUSED_PROVIDER))
      throw Error('Unknown paused provider.');
    const carry=JSON.parse(values.EXTERNAL_AI_TRIAL_CARRYOVER);
    if (carry.version!==1||carry.target!==meta.target||carry.disputed!==false||
        !/^[a-f0-9]{64}$/.test(carry.sourceSha256)||
        ![carry.calls,carry.heldMicroUsd,carry.billedMicroUsd].every(n=>Number.isSafeInteger(n)&&n>=0))
      throw Error('This Worker requires its sealed, undisputed budget transfer receipt.');
  }
  const pub=await crypto.subtle.importKey('jwk',meta.publicJwk,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const keyBytes=await crypto.subtle.exportKey('raw',key);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const label=new TextEncoder().encode(context(meta));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:label},key,
    new TextEncoder().encode(JSON.stringify(values)));
  return {iv:base64(iv),ciphertext:base64(ciphertext),
    wrappedKey:base64(await crypto.subtle.encrypt({name:'RSA-OAEP',label},pub,keyBytes))};
}

async function applyOrCleanup(api,account,meta,envelope,names,cleanup,profile) {
  // These checks also guard the delete in the error path. This program never
  // deletes an existing application namespace or lists secrets in its result.
  const prefix='/accounts/'+account+'/storage/kv/namespaces/'+meta.namespace;
  const session=await api.request({method:'GET',path:prefix});
  if (session.result.title!=='pattern-engine-trial-wrap-'+meta.nonce)
    throw Error('The namespace did not match this private transfer.');
  if (cleanup) { await api.request({method:'DELETE',path:prefix}); return {cleaned:true}; }
  const fail=()=>{throw Error('Invalid, expired or mismatched Pattern Engine transfer.');};
  if (meta.expires<=Date.now()) fail();
  const raw=await api.request({method:'GET',path:prefix+'/values/transfer'});
  const stored=raw instanceof Uint8Array?JSON.parse(new TextDecoder().decode(raw)):
    typeof raw==='string'?JSON.parse(raw):raw;
  if (stored.target!==meta.target||stored.nonce!==meta.nonce||stored.expires!==meta.expires) fail();
  const bytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
  const label=new TextEncoder().encode(JSON.stringify([meta.namespace,meta.nonce,meta.target,meta.expires]));
  const privateKey=await crypto.subtle.importKey('jwk',stored.privateJwk,{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);
  const aes=await crypto.subtle.decrypt({name:'RSA-OAEP',label},privateKey,bytes(envelope.wrappedKey));
  const key=await crypto.subtle.importKey('raw',aes,'AES-GCM',false,['decrypt']);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(envelope.iv),additionalData:label},
    key,bytes(envelope.ciphertext));
  const values=JSON.parse(new TextDecoder().decode(clear));
  if (Object.keys(values).some(k=>!names.includes(k)||typeof values[k]!=='string')||
      (profile==='trial' && JSON.parse(values.EXTERNAL_AI_TRIAL_CARRYOVER).target!==meta.target)) fail();
  if(profile!=='trial') {
    if(meta.target!=='pattern-engine-provider-trial.fuzzymedia.workers.dev' || names.some(k=>!values[k]))fail();
    const config=await api.request({method:'GET',path:'/accounts/'+account+'/workers/scripts/pattern-engine-provider-trial/settings'});
    if(config.result.bindings.some(b=>names.includes(b.name)))throw Error('Existing private configuration must be preserved. Use a coordinated credential rotation.');
  }
  const secrets=Object.fromEntries(Object.entries(values).map(([name,text])=>[name,{name,text,type:'secret_text'}]));
  try {
    await api.request({method:'PATCH',path:'/accounts/'+account+'/workers/scripts/'+meta.target.split('.')[0]+'/secrets-bulk',
      body:{secrets}});
  } catch {
    // Providers may include rejected inputs in errors. No private body leaves
    // the remote runtime, even when provisioning fails.
    throw Error('Cloudflare did not confirm the secret update. Check target metadata before any retry.');
  } finally {
    await api.request({method:'DELETE',path:prefix});
  }
  return {target:meta.target,bindings:Object.keys(secrets),cleaned:true};
}

export function openCode(target) {
  if (!targets.includes(target)) throw Error('Unknown studio Worker.');
  return 'async()=>('+openSession.toString()+')(cloudflare,accountId,'+JSON.stringify(target)+')';
}
export function transferCode(meta,envelope,cleanup=false,profile='trial') {
  validateMeta(meta);
  // Exclude the public key as the receiving side already has its private half.
  const parameters={namespace:meta.namespace,nonce:meta.nonce,target:meta.target,expires:meta.expires};
  return 'async()=>('+applyOrCleanup.toString()+')(cloudflare,accountId,'+
    [parameters,envelope,namesFor(profile),cleanup,profile].map(x=>JSON.stringify(x)).join(',')+')';
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [action,arg,receiptFile]=process.argv.slice(2);
  if (action==='open') console.log(openCode(arg));
  else if (action==='accounts'||action==='billing') {
    const meta=JSON.parse(readFileSync(arg,'utf8'));
    const values=Object.fromEntries(namesFor(action).map(k=>[k,process.env[k]]));
    console.log(transferCode(meta,await wrapSecrets(meta,values,action),false,action));
  }
  else if (action==='apply'||action==='cleanup') {
    const meta=JSON.parse(readFileSync(arg,'utf8'));
    if (action==='cleanup') console.log(transferCode(meta,null,true));
    else {
      const values=Object.fromEntries(allowedKeys.filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
      values.EXTERNAL_AI_TRIAL_CARRYOVER=readFileSync(receiptFile,'utf8').trim();
      console.log(transferCode(meta,await wrapSecrets(meta,values)));
    }
  } else throw Error('Usage: open <target-host> | apply <public-session.json> <sealed-receipt.json> | cleanup <public-session.json>');
}
