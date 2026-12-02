import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {accountBudgetLane,initializeAccounts,recordBilling,saveBillingCustomer} from '../worker/accounts.ts';

const canReserveAccount=(sql,usage,amount,now)=>accountBudgetLane(sql,usage,amount,now)==='paid';

function accountDatabase(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const sql={exec(query,...bindings){
    const result=db.prepare(query).all(...bindings);
    return {one(){assert.equal(result.length,1);return result[0];},toArray(){return result;}};
  }};
  initializeAccounts(sql);
  sql.exec('CREATE TABLE external_trial_calls (id TEXT PRIMARY KEY, held INTEGER, billed INTEGER)');
  for (const id of ['buyer','neighbor']) sql.exec('INSERT INTO studio_accounts (id,email,salt,password_hash,role,created) VALUES (?,?,?,?,?,?)',id,id+'@example.test','s','h','member',1);
  return sql;
}

test('a member can spend only the purchased provider balance in the paid period, including pending calls',t=>{
  const sql=accountDatabase(t);
  const buyer={accountId:'buyer',provider:'openai'};
  const from=1_800_000_000_000, until=from+30*86400_000;
  const limit=4_990_000;
  assert.equal(canReserveAccount(sql,buyer,1,from),false);
  sql.exec('INSERT INTO studio_entitlement_periods (account_id,provider,plan_id,period_start,period_end,subscription_id) VALUES (?,?,?,?,?,?)',
    buyer.accountId,buyer.provider,'openai-maker',from,until,'sub_paid');
  assert.equal(canReserveAccount(sql,buyer,1,from-1),false);
  assert.equal(canReserveAccount(sql,buyer,limit,from),true);
  assert.equal(canReserveAccount(sql,buyer,limit+1,from),false);
  assert.equal(canReserveAccount(sql,buyer,1,until),false);
  assert.equal(canReserveAccount(sql,{...buyer,provider:'anthropic'},1,from+1),false);
  assert.equal(canReserveAccount(sql,{...buyer,accountId:'neighbor'},1,from+1),false);
  for(const [id,member,provider,date,held,billed] of [
    ['held','buyer','openai',from+1,1_500_000,null],
    ['settled','buyer','openai',from+2,2_000_000,250_000],
    ['last-month','buyer','openai',from-1,limit,null],
    ['other-provider','buyer','anthropic',from+3,limit,null],
    ['other-buyer','neighbor','openai',from+3,limit,null],
  ]){
    sql.exec('INSERT INTO external_trial_calls VALUES (?,?,?)',id,held,billed);
    sql.exec('INSERT INTO studio_reservations VALUES (?,?,?,?,?)',id,member,provider,date,'paid');
  }
  assert.equal(canReserveAccount(sql,buyer,3_240_000,from+5),true);
  assert.equal(canReserveAccount(sql,buyer,3_240_001,from+5),false);
  sql.exec('UPDATE external_trial_calls SET billed=? WHERE id=?',500000,'held');
  assert.equal(canReserveAccount(sql,buyer,4_240_000,from+5),true);
  assert.equal(canReserveAccount(sql,buyer,4_240_001,from+5),false);
});

const month=30*86400;
const day=86400;
const paying={accountId:'buyer',provider:'openai'};
function invoice(id,from,eventId='evt_'+id) {
  return {kind:'paid',eventId,invoiceId:id,subscriptionId:'sub_1',customerId:'cus_1',accountId:'buyer',
    planId:'openai-maker',amountCents:999,periodStart:from,periodEnd:from+month};
}

test('recorded invoice is customer bound and retrying it cannot mint revenue or an additional balance',t=>{
  const db=accountDatabase(t),start=1_800_000_000;
  assert.ok(saveBillingCustomer(db,'buyer','cus_1'));
  assert.equal(recordBilling(db,{...invoice('in_initial',start),customerId:'cus_wrong'}),false);
  assert.equal(canReserveAccount(db,paying,1,start*1000),false);
  assert.ok(recordBilling(db,invoice('in_initial',start)));
  assert.ok(recordBilling(db,invoice('in_initial',start,'evt_second_delivery')));
  assert.equal(db.exec('SELECT SUM(cents) AS total FROM studio_payments').one().total,999);
  assert.equal(canReserveAccount(db,paying,4_990_000,(start+100)*1000),true);
  assert.equal(canReserveAccount(db,paying,4_990_001,(start+100)*1000),false);
  assert.ok(recordBilling(db,{kind:'ended',eventId:'e_end',customerId:'cus_1',subscriptionId:'sub_1',
    accountId:'buyer',planId:'openai-maker',endedAt:start+day}));
  assert.equal(canReserveAccount(db,paying,1,(start+day)*1000),false);
  assert.ok(recordBilling(db,invoice('in_initial',start,'evt_late_duplicate')));
  assert.equal(canReserveAccount(db,paying,1,(start+day)*1000),false);
});

test('a late receipt for a prior month cannot overwrite the following paid term, and early paid renewal preserves current access',t=>{
  const db=accountDatabase(t),from=1_800_000_000;
  saveBillingCustomer(db,'buyer','cus_1');
  assert.ok(recordBilling(db,invoice('in_first',from)));
  assert.ok(recordBilling(db,invoice('in_next',from+month)));
  assert.equal(canReserveAccount(db,paying,1,(from+month-1)*1000),true);
  assert.equal(canReserveAccount(db,paying,1,(from+month)*1000),true);
  assert.ok(recordBilling(db,invoice('in_first',from,'evt_late_again')));
  assert.equal(canReserveAccount(db,paying,1,(from+month+day)*1000),true);
  assert.equal(canReserveAccount(db,paying,1,(from+2*month)*1000),false);
});

test('complimentary work stays in the owner trial budget when the member later uses a paid entitlement',t=>{
  const db=accountDatabase(t),from=1_800_000_000, now=(from+100)*1000;
  saveBillingCustomer(db,'buyer','cus_1');
  recordBilling(db,invoice('in_active',from));
  db.exec('INSERT INTO external_trial_calls VALUES (?,?,?)','trial-before-purchase',4900000,2500000);
  db.exec('INSERT INTO studio_reservations VALUES (?,?,?,?,?)','trial-before-purchase','buyer','openai',now,'trial');
  assert.equal(canReserveAccount(db,paying,4_990_000,now+5),true);
});

test('migration retains a prior paid term and reinitialization cannot reset a canceled term',t=>{
  const db=accountDatabase(t);
  db.exec("DELETE FROM studio_account_migrations WHERE name='paid-periods'");
  db.exec('CREATE TABLE studio_entitlements (account_id TEXT,provider TEXT,plan_id TEXT,period_start INTEGER,period_end INTEGER,subscription_id TEXT,PRIMARY KEY(account_id,provider))');
  db.exec("INSERT INTO studio_entitlements VALUES ('buyer','openai','openai-maker',1000,5000,'sub_old')");
  initializeAccounts(db);
  assert.equal(canReserveAccount(db,paying,1,4000),true);
  db.exec("UPDATE studio_entitlement_periods SET period_end=2000 WHERE subscription_id='sub_old'");
  initializeAccounts(db);
  assert.equal(canReserveAccount(db,paying,1,4000),false);
});

test('older four-column reservations remain attributed to the shared trial',t=>{
  const db=accountDatabase(t);
  db.exec('DROP TABLE studio_reservations');
  db.exec('CREATE TABLE studio_reservations (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider TEXT NOT NULL, opened INTEGER NOT NULL)');
  db.exec("INSERT INTO studio_reservations VALUES ('unsettled','buyer','openai',100)");
  initializeAccounts(db);
  assert.equal(db.exec("SELECT lane FROM studio_reservations WHERE id='unsettled'").one().lane,'trial');
  assert.equal(db.exec('SELECT COUNT(*) AS n FROM studio_reservations').one().n,1);
});
