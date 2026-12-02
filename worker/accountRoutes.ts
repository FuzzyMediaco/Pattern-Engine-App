import {z} from 'zod';
import {accountConfigured,type AccountEnv} from './accounts';
import type {InferenceBudget} from './budget';
import {digest} from './reviewTicket';
import {findPlan,type StudioSession} from '../src/ai/plans';
import {configuredStripePrices,ensureBillingCustomer,openBillingPortal,startCheckout,StripeBillingError,validateStripeEvent} from './stripeBilling';
import {isProductionStudio} from './providerGateway';
import {trialOpening} from './trialTransfer';

export interface CommercialEnv extends AccountEnv {
  STUDIO_CUSTOM_ORIGIN?:string;
  STRIPE_SECRET_KEY?:string;
  STRIPE_WEBHOOK_SECRET?:string;
  STRIPE_PRICE_IDS?:string;
  STRIPE_PORTAL_CONFIGURATION?:string;
  STRIPE_AUTOMATIC_TAX?:string;
  STRIPE_CHECKOUT_ENABLED?:string;
  EXTERNAL_AI_TRIAL_CARRYOVER?:string;
}

export const accountCookie='__Host-pe_studio';
const cookieSettings='Path=/; Secure; HttpOnly; SameSite=Lax';
const clearSessionCookie=accountCookie+'=; '+cookieSettings+'; Max-Age=0';
const emailSchema=z.string().trim().toLowerCase().email().max(254);
const passwordSchema=z.string().min(10).max(128);
const signUp=z.object({email:emailSchema,password:passwordSchema,ownerClaim:z.string().optional()}).strict();
const passwordChange=z.object({currentPassword:passwordSchema,newPassword:passwordSchema}).strict();
const grant=z.object({email:emailSchema,enabled:z.boolean()}).strict();
export const accountJson=(value:unknown,status=200,cookie?:string)=>Response.json(value,{status,headers:{
  'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff', ...(cookie && {'Set-Cookie':cookie}),
}});

export async function sessionDigest(request:Request) {
  const value=request.headers.get('cookie')?.split(';').map(entry=>entry.trim())
    .find(entry=>entry.startsWith(accountCookie+'='))?.slice(accountCookie.length+1);
  if(value && /^[a-f0-9]{64}$/.test(value)) return digest(value);
}
export async function smallJson(request:Request):Promise<unknown> {
  const input=request.body?.getReader();
  if(!input || request.headers.get('content-type')?.split(';')[0]!=='application/json')return;
  const decoder=new TextDecoder(); let total=0,body='';
  for (;;) {
    const next=await input.read(); if(next.done)break;
    total+=next.value.length;
    if(total>4096){await input.cancel();return;}
    body+=decoder.decode(next.value,{stream:true});
  }
  try {return JSON.parse(body+decoder.decode());}catch{return;}
}

function stripeConfig(env:CommercialEnv) {
  const priceIds=configuredStripePrices(env.STRIPE_PRICE_IDS), secret=env.STRIPE_SECRET_KEY, webhook=env.STRIPE_WEBHOOK_SECRET;
  if(!priceIds||!secret||!webhook)return;
  return {priceIds,secret,webhook,liveMode:/^(?:sk|rk)_live_/.test(secret)};
}
export async function billingWebhook(request:Request,env:CommercialEnv,budget:DurableObjectStub<InferenceBudget>) {
  const billing=stripeConfig(env);
  if (request.method!=='POST' || !billing) return accountJson({error:'Billing webhook is unavailable.'},404);
  try {
    const event=await validateStripeEvent(request,billing.webhook,billing);
    if(!await budget.reconcileBilling(event)) return accountJson({error:'Subscription account could not be matched.'},409);
    return accountJson({received:true});
  } catch(error) {
    return error instanceof StripeBillingError?accountJson({error:error.message},error.status):accountJson({error:'Billing event could not be recorded.'},503);
  }
}

export async function accountRoute(request:Request,url:URL,env:CommercialEnv,budget:DurableObjectStub<InferenceBudget>) {
  const required=env.ACCOUNT_REQUIRED==='true';
  const billing=stripeConfig(env);
  const checkoutAvailable=env.STRIPE_CHECKOUT_ENABLED==='true' && !!billing &&
    (env.STRIPE_AUTOMATIC_TAX==='true'||env.STRIPE_AUTOMATIC_TAX==='false');
  const session=(account:StudioSession['account']=null,workspaceId?:string,cookie?:string)=>
    accountJson({required,account,workspaceId,checkoutAvailable, ...(account?.role==='owner'&&{legacyWorkspace:true})},200,cookie);
  const supported=accountConfigured(env);
  const route=url.pathname.slice('/api/account/'.length);
  if(route==='session'&&request.method==='GET') {
    if(!supported)return session();
    const key=await sessionDigest(request);
    const record=key?await budget.member(key):null;
    return session(record?.summary??null,record?.identity.id);
  }
  if(!supported)return accountJson({error:'Account registration is unavailable.'},503);
  const read=request.method==='GET',write=request.method==='POST';
  if(!read && (!write || request.headers.get('origin')!==url.origin))return accountJson({error:'Open the Pattern Engine studio to continue.'},403);
  const key=await sessionDigest(request);
  if(route==='logout'&&write) {
    if(key)await budget.revokeSession(key);
    return session(null,undefined,clearSessionCookie);
  }
  const address=request.headers.get('CF-Connecting-IP')??'unknown';
  const allowAttempt=async (email:string)=>budget.accountAttempt(await digest(address),await digest(email));
  if((route==='login'||route==='signup')&&write) {
    const input=signUp.safeParse(await smallJson(request));
    if(!input.success)return accountJson({error:'Enter an email address and a password of 10 to 128 characters.'},400);
    const {email,password,ownerClaim}=input.data;
    if(!await allowAttempt(email))
      return accountJson({error:'Too many sign-in attempts. Try again in 15 minutes.'},429);
    const result=await budget.signIn(route,email,password,ownerClaim);
    if(!result)return accountJson({error:route==='signup'
      ? 'Could not create the account. Sign in if you already have an account. The owner address requires its setup code.'
      : 'The email or password is incorrect.'},route==='signup'?409:401);
    if(key)await budget.revokeSession(key);
    return session(result.summary,result.workspaceId,accountCookie+'='+result.token+'; '+cookieSettings+'; Max-Age=2592000');
  }
  const member=key?await budget.member(key):null;
  if(!key || !member)return accountJson({error:'Sign in to Pattern Engine first.'},401);
  if(route==='password'&&write) {
    const input=passwordChange.safeParse(await smallJson(request));
    if(!input.success) return accountJson({error:'Enter your current password and a new password of 10 to 128 characters.'},400);
    const {currentPassword,newPassword}=input.data;
    if(currentPassword===newPassword) return accountJson({error:'Choose a new password that differs from your current password.'},400);
    if(!await allowAttempt(member.identity.email))
      return accountJson({error:'Too many password attempts. Try again in 15 minutes.'},429);
    const result=await budget.changePassword(key,currentPassword,newPassword);
    if(result==='incorrect-password') return accountJson({error:'The current password is incorrect.'},400);
    if(result==='signed-out') return accountJson({error:'Sign in to Pattern Engine first.'},401);
    return session(null,undefined,clearSessionCookie);
  }
  if(route==='admin'&&read || route==='admin/complimentary'&&write) {
    if(member.identity.role!=='owner')return accountJson({error:'Owner access is required.'},403);
    if(write) {
      const checked=grant.safeParse(await smallJson(request));
      if(!checked.success) return accountJson({error:'Enter a valid account email.'},400);
      if(!await budget.setComplimentary(checked.data.email,checked.data.enabled))return accountJson({error:'No member has that email yet.'},404);
    }
    const cursor=url.searchParams.get('cursor')?.slice(0,254)??'';
    const email=url.searchParams.get('email')?.trim().toLowerCase().slice(0,254);
    const result=await budget.dashboard(cursor,email);
    const carried=trialOpening(url,env.EXTERNAL_AI_TRIAL_CARRYOVER);
    if(carried){
      result.spending.settledMicroUsd+=carried.billedMicroUsd;
      result.spending.heldMicroUsd+=carried.heldMicroUsd;
    }
    return accountJson(result);
  }
  if((route==='checkout'||route==='portal')&&write) {
    if(!billing || (route==='checkout' && !checkoutAvailable))return accountJson({error:'Subscription checkout is being set up.'},503);
    const forwardedOrigin=request.headers.get('x-pattern-engine-studio-origin')??'';
    const origin=forwardedOrigin && isProductionStudio(new URL(forwardedOrigin,url),env.STUDIO_CUSTOM_ORIGIN)
      ? new URL(forwardedOrigin,url).origin : url.origin;
    let customerId=await budget.customerFor(member.identity.id);
    try {
      if(route==='portal') {
        if(!customerId)return accountJson({error:'There is no subscription to manage yet.'},409);
        return accountJson(await openBillingPortal({customerId,origin,secret:billing.secret,configurationId:env.STRIPE_PORTAL_CONFIGURATION}));
      }
      const selection=z.object({planId:z.string().max(32)}).strict().safeParse(await smallJson(request));
      const plan=selection.success?findPlan(selection.data.planId):undefined;
      if(!plan)return accountJson({error:'Choose an available monthly plan.'},400);
      const attempt=await budget.checkoutFor(member.identity.id,plan.id,plan.provider);
      if(attempt.status!=='ready')return accountJson({error:attempt.status==='subscribed'?'Manage the active subscription for this provider first.':
        'A different checkout for this provider is still open. Finish it or try again when it expires.'},409);
      if(!customerId) {
        customerId=await ensureBillingCustomer({accountId:member.identity.id,email:member.identity.email,secret:billing.secret});
        if(!await budget.saveCustomer(member.identity.id,customerId))return accountJson({error:'The billing account could not be linked.'},409);
      }
      return accountJson(await startCheckout({customerId,accountId:member.identity.id,planId:plan.id,origin,
        priceIds:billing.priceIds,secret:billing.secret,attemptId:attempt.id,
        expiresAt:Math.floor(attempt.expiresAt/1000),automaticTax:env.STRIPE_AUTOMATIC_TAX==='true'}));
    } catch(error) {
      return error instanceof StripeBillingError?accountJson({error:error.message},error.status):accountJson({error:'The billing service could not be reached.'},503);
    }
  }
  return accountJson({error:'Account action is unavailable.'},404);
}
