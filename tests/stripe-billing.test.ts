import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {plans} from '../src/ai/plans';
import {configuredStripePrices,ensureBillingCustomer,openBillingPortal,startCheckout,stripeVersion,validateStripeEvent} from '../worker/stripeBilling';

const ids=configuredStripePrices(JSON.stringify(Object.fromEntries(plans.map((p,i)=>[p.id,'price_x'+i]))))!;
const account='a0c2b293-b01a-4ca1-ac78-6ed41fe27bd1',attempt='4072495a-bde2-4e96-bbf6-1910cc0cde14';
const secret='sk_test_private',webhook='whsec_private',origin='https://studio.example',now=1800000000;
const plan=plans[0],sub='sub_a1',cus='cus_a1',period={start:now,end:now+30*86400};
const meta={application:'pattern-engine',accountId:account,planId:plan.id};
const invoice={id:'in_a1',object:'invoice',livemode:false,customer:cus,status:'paid',billing_reason:'subscription_create',collection_method:'charge_automatically',
  currency:'usd',amount_paid:plan.chargeCents,total:plan.chargeCents,amount_remaining:0,
  parent:{type:'subscription_details',subscription_details:{subscription:sub,metadata:meta}},
  lines:{has_more:false,data:[{currency:'usd',amount:plan.chargeCents,quantity:1,period,
    parent:{type:'subscription_item_details',subscription_item_details:{subscription:sub,proration:false}},
    pricing:{type:'price_details',price_details:{price:ids[plan.id]}}}]}};
const event=(object:unknown=invoice,type='invoice.payment_succeeded')=>({id:'evt_a1',object:'event',livemode:false,api_version:stripeVersion,created:now,type,data:{object}});
function signed(payload:unknown,t=now,secret=webhook,customBody?:string) {
  const body=JSON.stringify(payload),mac=createHmac('sha256',secret).update(t+'.'+body).digest('hex');
  return new Request(origin+'/api/billing/webhook',{method:'POST',body:customBody??body,headers:{'Stripe-Signature':'t='+t+',v1='+mac}});
}
const parse=(r:Request,live=false)=>validateStripeEvent(r,webhook,{priceIds:ids,liveMode:live,nowSeconds:now});
test('signed Stripe payment grants the selected monthly plan once by invoice ID, never solely from Checkout',async()=>{
  const expected={kind:'paid',eventId:'evt_a1',invoiceId:'in_a1',subscriptionId:sub,customerId:cus,accountId:account,
    planId:plan.id,periodStart:period.start,periodEnd:period.end,amountCents:plan.chargeCents};
  assert.deepEqual(await parse(signed(event())),expected);
  assert.deepEqual(await parse(signed({...event(),id:'evt_a2'})),{...expected,eventId:'evt_a2'});
  for(const type of ['checkout.session.completed','invoice.paid','invoice.payment_failed','invoice.finalized'])
    assert.equal((await parse(signed(event(invoice,type)))).kind,'ignored');
  assert.equal((await parse(signed(event()),true)).kind,'ignored');
  assert.equal((await parse(signed({...event(),account:'acct_connect'}))).kind,'ignored');
});
test('amount, merchant product, currency, physical subscription, period and account metadata must agree',async()=>{
  for(const override of [{currency:'eur'},{amount_paid:plan.chargeCents-1},{total:1},{status:'open'},{paid_out_of_band:true},
    {billing_reason:'subscription_update'},{lines:{...invoice.lines,has_more:true}},
    {parent:{type:'subscription_details',subscription_details:{subscription:sub,metadata:{...meta,application:'elsewhere'}}}},
    {parent:{type:'subscription_details',subscription_details:{subscription:'sub_other',metadata:meta}}},
    {parent:{type:'subscription_details',subscription_details:{subscription:sub,metadata:{...meta,accountId:'hello@example.com'}}}},
    {lines:{has_more:false,data:[{...invoice.lines.data[0],pricing:{type:'price_details',price_details:{price:'price_unknown'}}}]}},
    {lines:{has_more:false,data:[{...invoice.lines.data[0],period:{start:now,end:now+3600}}]}}])
    assert.equal((await parse(signed(event({...invoice,...override})))).kind,'ignored');
  const cancel={object:'subscription',id:sub,customer:cus,livemode:false,status:'canceled',ended_at:now,metadata:meta};
  assert.deepEqual(await parse(signed(event(cancel,'customer.subscription.deleted'))),{kind:'ended',eventId:'evt_a1',
    subscriptionId:sub,customerId:cus,accountId:account,planId:plan.id,endedAt:now});
});
test('webhook authentication uses original bytes with rotation support and bounded timestamp skew',async()=>{
  await assert.rejects(()=>parse(signed(event(),now-301)),/Expired/);
  await assert.rejects(()=>parse(signed(event(),now,'whsec_other')),/signature/);
  await assert.rejects(()=>parse(signed(event(),now,webhook,JSON.stringify(event(),null,2))),/signature/);
  const staleVersion={...event(),api_version:'2024-06-20'};
  await assert.rejects(()=>parse(signed(staleVersion)),/API version/);
  const rotated=signed(event());rotated.headers.set('Stripe-Signature','v1='+'0'.repeat(64)+', '+rotated.headers.get('Stripe-Signature'));
  assert.equal((await parse(rotated)).kind,'paid');
});
test('a server-priced Checkout validates the Stripe price and attaches immutable account references and idempotency keys',async()=>{
  const expiresAt=Math.floor(Date.now()/1000)+1860;
  let writes=0,price=plan.chargeCents as number;
  const fetcher:typeof fetch=async(url,init)=>{
    const h=new Headers(init?.headers),path=String(url);
    assert.equal(h.get('Stripe-Version'),stripeVersion);assert.equal(h.get('Authorization'),'Bearer '+secret);assert.equal(init?.redirect,'manual');
    const form=new URLSearchParams(String(init?.body??''));
    if(path.endsWith('/customers')){
      assert.equal(form.get('metadata[accountId]'),account);assert.ok(h.get('Idempotency-Key')?.includes(account));
      return Response.json({id:cus,livemode:false,metadata:{application:'pattern-engine',accountId:account}});
    }
    if(path.endsWith('/prices/'+ids[plan.id]))return Response.json({id:ids[plan.id],product:'prod_demo',active:true,livemode:false,
      currency:'usd',type:'recurring',billing_scheme:'per_unit',unit_amount:price,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}});
    assert.ok(path.endsWith('/checkout/sessions'));writes++;
    assert.equal(form.get('expires_at'),String(expiresAt));assert.equal(form.get('automatic_tax[enabled]'),'true');assert.equal(form.get('customer_update[address]'),'auto');
    assert.equal(form.get('customer'),cus);assert.equal(form.get('subscription_data[metadata][planId]'),plan.id);
    assert.equal(form.get('subscription_data[metadata][accountId]'),account);assert.equal(form.get('line_items[0][price]'),ids[plan.id]);
    assert.equal(form.has('line_items[0][price_data]'),false);assert.ok(h.get('Idempotency-Key')?.includes(attempt));
    return Response.json({id:'cs_test_session1',url:'https://checkout.stripe.com/c/pay/session1',expires_at:now+1800});
  };
  assert.equal(await ensureBillingCustomer({accountId:account,email:'test@example.com',secret,fetcher}),cus);
  const input={accountId:account,customerId:cus,planId:plan.id,attemptId:attempt,expiresAt,automaticTax:true,priceIds:ids,origin,secret,fetcher};
  assert.equal((await startCheckout(input)).id,'cs_test_session1');
  price=1;await assert.rejects(()=>startCheckout(input),/merchant configuration/);assert.equal(writes,1);
});
test('billing portal is scoped to the stored customer and rejects unsolicited subscription changes',async()=>{
  let changes=false,posts=0;
  const fetcher:typeof fetch=async(url,init)=>{
    if(String(url).includes('configurations'))return Response.json({data:[{id:'bpc_a1',livemode:false,active:true,features:{subscription_update:{enabled:changes}}}]});
    posts++;const f=new URLSearchParams(String(init?.body));assert.equal(f.get('customer'),cus);assert.equal(f.get('configuration'),'bpc_a1');
    return Response.json({url:'https://billing.stripe.com/p/session/example'});
  };
  assert.equal((await openBillingPortal({customerId:cus,origin,secret,fetcher})).url,'https://billing.stripe.com/p/session/example');
  changes=true;await assert.rejects(()=>openBillingPortal({customerId:cus,origin,secret,fetcher}),/merchant configuration/);assert.equal(posts,1);
  assert.equal(configuredStripePrices('{}'),undefined);
});

test('tax collected on top of a precise monthly price is separated from net plan revenue and allowance',async()=>{
  const extra=91,taxed={...invoice,subtotal:plan.chargeCents,total_excluding_tax:plan.chargeCents,
    total:plan.chargeCents+extra,amount_paid:plan.chargeCents+extra,total_taxes:[{amount:extra,tax_behavior:'exclusive'}]};
  const paid=await parse(signed(event(taxed)));
  assert.ok(paid.kind==='paid');assert.equal(paid.amountCents,plan.chargeCents);assert.equal(paid.taxCents,extra);assert.equal(paid.paidTotalCents,taxed.total);
  for(const change of [{total_taxes:[]},{total_taxes:[{amount:extra,tax_behavior:'inclusive'}]},{subtotal:plan.chargeCents-1},
    {total_excluding_tax:plan.chargeCents+1},{amount_paid:plan.chargeCents},{total_discount_amounts:[{amount:5}]}])
    assert.equal((await parse(signed(event({...taxed,...change})))).kind,'ignored');
});
