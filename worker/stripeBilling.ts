import {z} from 'zod';
import {findPlan,plans,type PlanId} from '../src/ai/plans';

export const stripeVersion='2025-12-15.clover';
export const stripeWebhookLimit=512*1024;
const site='pattern-engine';
const uuid=z.string().uuid();
const customer=z.string().regex(/^cus_[A-Za-z0-9]+$/);
const subId=z.string().regex(/^sub_[A-Za-z0-9]+$/);
const priceId=z.string().regex(/^price_[A-Za-z0-9]+$/);
const productId=z.string().regex(/^prod_[A-Za-z0-9]+$/);
const planCode=z.enum(plans.map(p=>p.id) as [PlanId,...PlanId[]]);
const metadata=z.object({application:z.literal(site),accountId:uuid,planId:planCode});
const timestamp=z.number().int().positive().safe();
const signatureWindow=300;
export type StripePriceIds=Record<PlanId,string>;

export function configuredStripePrices(raw:string|undefined):StripePriceIds|undefined {
  if(!raw)return;
  try{
    const ids=z.record(planCode,priceId).parse(JSON.parse(raw));
    if(new Set(Object.values(ids)).size===plans.length)return ids;
  }catch{/* Incomplete/duplicate catalog configuration cannot create charges. */}
}
export class StripeBillingError extends Error {
  constructor(public status:number,message:string){super(message);}
}
const invalid=(message:string)=>new StripeBillingError(400,message);
const setup=()=>new StripeBillingError(503,'Stripe billing needs its merchant configuration.');
function liveKey(secret:string){
  if(!/^(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+$/.test(secret))throw setup();
  return /^(?:sk|rk)_live_/.test(secret);
}
function returnOrigin(origin:string,live:boolean) {
  let u:URL;
  try{u=new URL(origin);}catch{throw setup();}
  if(u.origin!==origin || u.protocol!=='https:' && (live||u.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw setup();
  return u.origin;
}
type Connection={secret:string;fetcher?:typeof fetch};
async function api(connection:Connection,path:string,fields?:Record<string,string>,idempotency?:string) {
  liveKey(connection.secret);
  const headers:Record<string,string>={Authorization:'Bearer '+connection.secret,'Stripe-Version':stripeVersion};
  if(fields)headers['Content-Type']='application/x-www-form-urlencoded';
  if(idempotency)headers['Idempotency-Key']=idempotency;
  let res:Response;
  try{
    res=await (connection.fetcher??fetch)('https://api.stripe.com/v1/'+path,{
      method:fields?'POST':'GET',headers,body:fields?new URLSearchParams(fields):undefined,
      signal:AbortSignal.timeout(15000),redirect:'manual',
    });
  }catch{throw new StripeBillingError(502,'Stripe is temporarily unavailable. Try this billing action again.');}
  if(!res.ok)throw new StripeBillingError(res.status===401||res.status===403?503:502,'Stripe could not complete this billing action.');
  try{return await res.json() as unknown;}catch{throw new StripeBillingError(502,'Stripe returned an unreadable billing response.');}
}
function match<T>(schema:z.ZodType<T>,input:unknown):T{
  const result=schema.safeParse(input);if(!result.success)throw setup();return result.data;
}
function hostedLink(value:string,host:string){
  let u:URL;try{u=new URL(value);}catch{throw setup();}
  if(u.protocol!=='https:'||u.hostname!==host||u.port||u.username||u.password)throw setup();
  return value;
}
export async function ensureBillingCustomer(params:Connection&{accountId:string;email:string}) {
  const accountId=match(uuid,params.accountId),email=match(z.email(),params.email);
  const reply=await api(params,'customers',{email,'metadata[application]':site,'metadata[accountId]':accountId},site+':customer:'+accountId);
  const record=match(z.object({id:customer,livemode:z.boolean(),metadata:z.object({application:z.literal(site),accountId:uuid})}),reply);
  if(record.metadata.accountId!==accountId || record.livemode!==liveKey(params.secret))throw setup();
  return record.id;
}
type Checkout=Connection&{accountId:string;customerId:string;email?:string;planId:PlanId;origin:string;priceIds:StripePriceIds;attemptId:string;expiresAt?:number;automaticTax?:boolean};
export async function startCheckout(input:Checkout) {
  const accountId=match(uuid,input.accountId),customerId=match(customer,input.customerId),attempt=match(uuid,input.attemptId);
  const plan=findPlan(input.planId);if(!plan)throw invalid('Choose one of the listed studio plans.');
  const id=match(priceId,input.priceIds[plan.id]),live=liveKey(input.secret),origin=returnOrigin(input.origin,live);
  const price=match(z.object({id:priceId,active:z.literal(true),livemode:z.boolean(),currency:z.literal('usd'),
    unit_amount:z.number().int(),type:z.literal('recurring'),billing_scheme:z.literal('per_unit'),product:productId,
    recurring:z.object({interval:z.literal('month'),interval_count:z.literal(1),usage_type:z.literal('licensed')})}),await api(input,'prices/'+id));
  if(price.id!==id || price.livemode!==live || price.unit_amount!==plan.chargeCents)throw setup();
  const fixed={application:site,accountId,planId:plan.id};
  const fields:Record<string,string>={mode:'subscription',customer:customerId,client_reference_id:accountId,
    'line_items[0][price]':id,'line_items[0][quantity]':'1',
    'automatic_tax[enabled]':String(input.automaticTax===true),success_url:origin+'/?billing=return',cancel_url:origin+'/?billing=cancelled'};
  if(input.expiresAt!==undefined){
    const now=Math.floor(Date.now()/1000);
    // The database allocates a 31-minute window for first creation. Stripe
    // enforces its 30-minute minimum. On retry, preserve the exact original
    // timestamp so the same Idempotency-Key can return the already-open session.
    if(!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=now||input.expiresAt>now+86400)
      throw invalid('This checkout window has expired. Start another checkout.');
    fields.expires_at=String(input.expiresAt);
  }
  if(input.automaticTax){fields.billing_address_collection='required';fields['customer_update[address]']='auto';}
  for(const [k,v] of Object.entries(fixed)){fields['metadata['+k+']']=v;fields['subscription_data[metadata]['+k+']']=v;}
  const result=match(z.object({id:z.string().regex(/^cs_(test_|live_)?[A-Za-z0-9]+$/),url:z.string(),expires_at:timestamp}),
    await api(input,'checkout/sessions',fields,site+':checkout:'+accountId+':'+plan.id+':'+attempt));
  return {id:result.id,url:hostedLink(result.url,'checkout.stripe.com'),expiresAt:result.expires_at};
}
export async function openBillingPortal(input:Connection&{customerId:string;origin:string;configurationId?:string}) {
  const customerId=match(customer,input.customerId),origin=returnOrigin(input.origin,liveKey(input.secret));
  const configId=z.string().regex(/^bpc_[A-Za-z0-9]+$/);
  const configSchema=z.object({id:configId,active:z.literal(true),livemode:z.boolean(),features:z.object({
    subscription_update:z.object({enabled:z.boolean()}),
  })});
  const configuration=input.configurationId
    ?match(configSchema,await api(input,'billing_portal/configurations/'+match(configId,input.configurationId)))
    :match(z.object({data:z.array(configSchema).length(1)}),await api(input,'billing_portal/configurations?is_default=true&active=true&limit=1')).data[0];
  // Subscription changes need a separate consented checkout and compatible entitlement period.
  if(configuration.livemode!==liveKey(input.secret)||configuration.features.subscription_update.enabled)throw setup();
  const reply=match(z.object({url:z.string()}),await api(input,'billing_portal/sessions',{
    customer:customerId,return_url:origin+'/?billing=return',configuration:configuration.id,
  }));
  return {url:hostedLink(reply.url,'billing.stripe.com')};
}

export type StripeBillingEvent={
  kind:'paid';eventId:string;invoiceId:string;subscriptionId:string;customerId:string;
  accountId:string;planId:PlanId;periodStart:number;periodEnd:number;amountCents:number;taxCents?:number;paidTotalCents?:number;
}|{kind:'ended';eventId:string;subscriptionId:string;customerId:string;accountId:string;planId:PlanId;endedAt:number}
 |{kind:'ignored';eventId:string};

async function signedPayload(request:Request,secret:string,now:number){
  if(!/^whsec_[A-Za-z0-9]+$/.test(secret))throw setup();
  const header=request.headers.get('stripe-signature')??'';
  const parts=header.split(',').map(part=>part.trim());
  const timestampFields=parts.filter(f=>/^t=\d+$/.test(f));
  const signatures=parts.filter(f=>/^v1=[0-9a-f]{64}$/i.test(f));
  if(header.length>4096 || timestampFields.length!==1||!signatures.length||signatures.length>16)throw invalid('Invalid Stripe webhook signature.');
  const time=Number(timestampFields[0].slice(2));if(!Number.isSafeInteger(time)||Math.abs(now-time)>signatureWindow)throw invalid('Expired Stripe webhook signature.');
  if(!request.body||Number(request.headers.get('content-length'))>stripeWebhookLimit)throw invalid('Stripe webhook exceeds the accepted size.');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[],prefix=new TextEncoder().encode(time+'.');
  let n=0;
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    if(n+value.length>stripeWebhookLimit){await reader.cancel();throw invalid('Stripe webhook exceeds the accepted size.');}
    chunks.push(value);n+=value.length;
  }
  const data=new Uint8Array(prefix.length+n);data.set(prefix);
  let at=prefix.length;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const valid=await Promise.all(signatures.map(f=>{
    const digest=Uint8Array.from(f.slice(3).match(/../g)!,h=>parseInt(h,16));
    return crypto.subtle.verify('HMAC',key,digest,data);
  }));
  if(!valid.some(Boolean))throw invalid('Invalid Stripe webhook signature.');
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(data.subarray(prefix.length))) as unknown;}
  catch{throw invalid('Invalid Stripe webhook body.');}
}
const eventHeader=z.object({id:z.string().regex(/^evt_[A-Za-z0-9]+$/),object:z.literal('event'),type:z.string(),created:timestamp,
  livemode:z.boolean(),api_version:z.string().nullable(),account:z.string().nullish(),data:z.object({object:z.unknown()})});
const invoice=z.object({object:z.literal('invoice'),id:z.string().regex(/^in_[A-Za-z0-9]+$/),customer,livemode:z.boolean(),status:z.literal('paid'),
  paid_out_of_band:z.literal(false).optional(),billing_reason:z.enum(['subscription_create','subscription_cycle']),collection_method:z.literal('charge_automatically'),currency:z.literal('usd'),
  amount_paid:z.number().int().positive(),total:z.number().int().positive(),amount_remaining:z.literal(0),
  subtotal:z.number().int().optional(),total_excluding_tax:z.number().int().nullable().optional(),
  total_taxes:z.array(z.object({amount:z.number().int().nonnegative(),tax_behavior:z.enum(['exclusive','inclusive'])})).optional(),
  total_discount_amounts:z.array(z.object({amount:z.number().int().nonnegative()})).optional(),
  parent:z.object({type:z.literal('subscription_details'),subscription_details:z.object({subscription:subId,metadata})}),
  lines:z.object({has_more:z.literal(false),data:z.array(z.object({
    currency:z.literal('usd'),amount:z.number().int().positive(),quantity:z.literal(1),period:z.object({start:timestamp,end:timestamp}),
    parent:z.object({type:z.literal('subscription_item_details'),subscription_item_details:z.object({proration:z.literal(false),subscription:subId})}),
    pricing:z.object({type:z.literal('price_details'),price_details:z.object({price:priceId})}),
  })).length(1)})});
export async function validateStripeEvent(request:Request,secret:string,config:{liveMode:boolean;priceIds:StripePriceIds;nowSeconds?:number}):Promise<StripeBillingEvent>{
  const envelope=eventHeader.safeParse(await signedPayload(request,secret,config.nowSeconds??Math.floor(Date.now()/1000)));
  if(!envelope.success)throw invalid('Invalid Stripe event envelope.');
  const e=envelope.data,ignored={kind:'ignored' as const,eventId:e.id};
  if(e.account||e.livemode!==config.liveMode || !['invoice.payment_succeeded','customer.subscription.deleted'].includes(e.type))return ignored;
  if(e.api_version!==stripeVersion)throw invalid('The billing webhook needs the configured Stripe API version.');
  if(e.type==='customer.subscription.deleted'){
    const sub=z.object({object:z.literal('subscription'),id:subId,customer,livemode:z.boolean(),status:z.literal('canceled'),
      ended_at:timestamp,metadata}).safeParse(e.data.object);
    if(!sub.success||sub.data.livemode!==config.liveMode)return ignored;
    return {kind:'ended',eventId:e.id,subscriptionId:sub.data.id,customerId:sub.data.customer,
      accountId:sub.data.metadata.accountId,planId:sub.data.metadata.planId,endedAt:sub.data.ended_at};
  }
  const parsed=invoice.safeParse(e.data.object);if(!parsed.success)return ignored;
  const bill=parsed.data,sub=bill.parent.subscription_details,line=bill.lines.data[0],plan=findPlan(sub.metadata.planId)!;
  const days=(line.period.end-line.period.start)/86400;
  const taxes=bill.total_taxes??[],taxCents=taxes.reduce((sum,t)=>sum+t.amount,0);
  if(bill.livemode!==config.liveMode || sub.subscription!==line.parent.subscription_item_details.subscription ||
    config.priceIds[plan.id]!==line.pricing.price_details.price || bill.amount_paid!==bill.total ||
    line.amount!==plan.chargeCents || bill.total!==plan.chargeCents+taxCents || days<27 || days>32 ||
    bill.total_discount_amounts?.some(d=>d.amount!==0) || taxes.some(t=>t.amount>0&&t.tax_behavior!=='exclusive') ||
    bill.subtotal!==undefined && bill.subtotal!==plan.chargeCents ||
    bill.total_excluding_tax!=null && bill.total_excluding_tax!==plan.chargeCents ||
    taxCents>0 && bill.subtotal!==plan.chargeCents)return ignored;
  return {kind:'paid',eventId:e.id,invoiceId:bill.id,subscriptionId:sub.subscription,customerId:bill.customer,
    accountId:sub.metadata.accountId,planId:plan.id,periodStart:line.period.start,periodEnd:line.period.end,amountCents:plan.chargeCents,...(taxCents?{taxCents,paidTotalCents:bill.amount_paid}:{})};
}
