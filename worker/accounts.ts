import {digest} from './reviewTicket';
import {findPlan, type StudioAccount, type OwnerDashboard, type PlanId} from '../src/ai/plans';
import type {StripeBillingEvent} from './stripeBilling';

type SqlStorageValue=ArrayBuffer|string|number|null;
interface SqlStorage {
  exec(query:string,...parameters:SqlStorageValue[]):{
    one():Record<string,SqlStorageValue>;
    toArray():Record<string,SqlStorageValue>[];
  };
}
interface AccountStorage {
  sql:SqlStorage;
  transactionSync<T>(callback:()=>T):T;
}

const iterations=100_000;
const sessionMs=30*24*60*60*1000;
const encode=new TextEncoder();
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const random=(length:number)=>hex(crypto.getRandomValues(new Uint8Array(length)));

export interface AccountRecord {id:string;email:string;role:'member'|'owner';complimentary:boolean}
export interface AccountEnv {ACCOUNT_SECRET?:string;ACCOUNT_OWNER_EMAIL?:string;ACCOUNT_OWNER_CLAIM?:string;ACCOUNT_REQUIRED?:string}
export type AccountUsage = {accountId:string; provider:'openai'|'anthropic'};

export function initializeAccounts(sql:SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS studio_accounts (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('member','owner')), complimentary INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
  )`);
  sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS studio_single_owner ON studio_accounts(role) WHERE role='owner'");
  sql.exec('CREATE TABLE IF NOT EXISTS studio_sessions (token TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires INTEGER NOT NULL)');
  sql.exec('CREATE INDEX IF NOT EXISTS studio_session_expiry ON studio_sessions(expires)');
  sql.exec(`CREATE TABLE IF NOT EXISTS studio_entitlement_periods (
    account_id TEXT NOT NULL, provider TEXT NOT NULL, plan_id TEXT NOT NULL, period_start INTEGER NOT NULL,
    period_end INTEGER NOT NULL, subscription_id TEXT NOT NULL, PRIMARY KEY (account_id,provider,period_start)
  )`);
  // Older account databases stored just one interval per provider. Preserve
  // that interval before switching reads to paid periods. Every statement is
  // safe to retry if initialization was interrupted.
  sql.exec('CREATE TABLE IF NOT EXISTS studio_account_migrations (name TEXT PRIMARY KEY)');
  if (!sql.exec("SELECT 1 FROM studio_account_migrations WHERE name='paid-periods'").toArray().length) {
    const legacy=sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='studio_entitlements'").toArray().length;
    if (legacy) sql.exec(`INSERT OR IGNORE INTO studio_entitlement_periods
      (account_id,provider,plan_id,period_start,period_end,subscription_id)
      SELECT account_id,provider,plan_id,period_start,period_end,subscription_id FROM studio_entitlements`);
    sql.exec("INSERT OR IGNORE INTO studio_account_migrations VALUES ('paid-periods')");
  }
  sql.exec(`CREATE TABLE IF NOT EXISTS studio_payments (
    invoice TEXT PRIMARY KEY, account_id TEXT NOT NULL, cents INTEGER NOT NULL,
    recorded_at INTEGER NOT NULL
  )`);
  sql.exec("CREATE TABLE IF NOT EXISTS studio_billing_customers (account_id TEXT PRIMARY KEY, customer_id TEXT UNIQUE NOT NULL)");
  sql.exec(`CREATE TABLE IF NOT EXISTS studio_checkout_attempts (
    account_id TEXT NOT NULL, provider TEXT NOT NULL, plan_id TEXT NOT NULL, id TEXT NOT NULL,
    expires INTEGER NOT NULL, PRIMARY KEY(account_id,provider)
  )`);
  sql.exec("CREATE TABLE IF NOT EXISTS studio_subscription_ends (subscription_id TEXT PRIMARY KEY, ended INTEGER NOT NULL)");
  sql.exec(`CREATE TABLE IF NOT EXISTS studio_reservations (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider TEXT NOT NULL, opened INTEGER NOT NULL, lane TEXT NOT NULL CHECK(lane IN ('paid','trial'))
  )`);
  if (!sql.exec("PRAGMA table_info(studio_reservations)").toArray().some(row=>row.name==='lane')) {
    // Every reservation predating subscriber accounting used the shared trial.
    sql.exec("ALTER TABLE studio_reservations ADD COLUMN lane TEXT NOT NULL DEFAULT 'trial' CHECK(lane IN ('paid','trial'))");
  }
  sql.exec('CREATE INDEX IF NOT EXISTS studio_reservation_scope ON studio_reservations(account_id,provider,opened)');
}

const account=(row:Record<string,SqlStorageValue>):AccountRecord=>({
  id:String(row.id),email:String(row.email),role:row.role==='owner'?'owner':'member',complimentary:row.complimentary===1,
});
export const reserveOwner = (env:AccountEnv) => env.ACCOUNT_OWNER_EMAIL?.trim().toLowerCase();
export const accountConfigured = (env:AccountEnv) => (env.ACCOUNT_SECRET?.length??0)>=32 && !!reserveOwner(env);
export async function passwordHash(password:string,salt:string,pepper:string) {
  const key=await crypto.subtle.importKey('raw',encode.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const prepared=await crypto.subtle.sign('HMAC',key,encode.encode(password));
  const material=await crypto.subtle.importKey('raw',prepared,'PBKDF2',false,['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({
    name:'PBKDF2',hash:'SHA-256',salt:encode.encode(salt),iterations,
  },material,256)));
}
export function equalsSecret(a:string,b:string) {
  let difference=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++) difference|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return difference===0;
}

function newSession(sql:SqlStorage,id:string,verifiedHash:string,tokenHash:string,now:number) {
  sql.exec('DELETE FROM studio_sessions WHERE expires <= ?',now);
  // Password derivation yields to other requests. Issue a session only if
  // the account still has the password hash that this request verified.
  return sql.exec(`INSERT INTO studio_sessions (token,account_id,expires)
    SELECT ?,id,? FROM studio_accounts WHERE id=? AND password_hash=? RETURNING token`,
    tokenHash,now+sessionMs,id,verifiedHash).toArray().length>0;
}
export async function credentials(sql:SqlStorage,env:AccountEnv,mode:'signup'|'login',email:string,password:string,ownerClaim?:string) {
  if (!accountConfigured(env)) return null;
  const found=sql.exec('SELECT * FROM studio_accounts WHERE email=?',email).toArray()[0];
  const isOwner=email===reserveOwner(env);
  const salt=found?String(found.salt):random(16);
  const hash=await passwordHash(password,salt,env.ACCOUNT_SECRET!);
  const token=random(32), tokenHash=await digest(token), now=Date.now();
  if(mode==='login') {
    if(!found||!equalsSecret(hash,String(found.password_hash))) return null;
    if(!newSession(sql,String(found.id),hash,tokenHash,now)) return null;
    return {identity:account(found),token};
  }
  if(found || (isOwner && (!(env.ACCOUNT_OWNER_CLAIM && env.ACCOUNT_OWNER_CLAIM.length>=32) ||
      !equalsSecret(env.ACCOUNT_OWNER_CLAIM,ownerClaim??'')))) return null;
  const id=crypto.randomUUID(),role=isOwner?'owner':'member';
  const inserted=sql.exec(`INSERT OR IGNORE INTO studio_accounts VALUES(?,?,?,?,?,0,?) RETURNING id`,id,email,salt,hash,role,now).toArray()[0];
  if(!inserted || !newSession(sql,id,hash,tokenHash,now)) return null;
  return {identity:{id,email,role,complimentary:false} as AccountRecord,token};
}

function sessionRow(sql:SqlStorage,hash:string) {
  return sql.exec(`SELECT studio_accounts.* FROM studio_sessions JOIN studio_accounts ON studio_accounts.id=account_id
    WHERE token=? AND expires>?`,hash,Date.now()).toArray()[0];
}
export function sessionAccount(sql:SqlStorage,hash:string) {
  const row=sessionRow(sql,hash);
  return row?account(row):null;
}

export async function changePassword(storage:AccountStorage,env:AccountEnv,
  sessionHash:string,currentPassword:string,newPassword:string) {
  const {sql}=storage;
  if(!accountConfigured(env)) return 'signed-out';
  const row=sessionRow(sql,sessionHash);
  if(!row) return 'signed-out';
  const id=String(row.id);
  const previousHash=String(row.password_hash);
  const confirmedHash=await passwordHash(currentPassword,String(row.salt),env.ACCOUNT_SECRET!);
  if(!equalsSecret(confirmedHash,previousHash)) return 'incorrect-password';
  const salt=random(16);
  const hash=await passwordHash(newPassword,salt,env.ACCOUNT_SECRET!);

  return storage.transactionSync(()=>{
    const updated=sql.exec(`UPDATE studio_accounts SET salt=?,password_hash=? WHERE id=? AND password_hash=?
      AND EXISTS (SELECT 1 FROM studio_sessions WHERE token=? AND account_id=studio_accounts.id AND expires>?)
      RETURNING id`,salt,hash,id,previousHash,sessionHash,Date.now()).toArray();
    if(!updated.length) return 'signed-out';
    sql.exec('DELETE FROM studio_sessions WHERE account_id=?',id);
    return 'changed';
  });
}

export function accountSummary(sql:SqlStorage,who:AccountRecord):StudioAccount {
  const now=Date.now();
  const plans=sql.exec(`SELECT plan_id FROM (
    SELECT plan_id,ROW_NUMBER() OVER (PARTITION BY provider ORDER BY period_start DESC) AS priority
    FROM studio_entitlement_periods WHERE account_id=? AND period_start<=? AND period_end>?
  ) WHERE priority=1`,who.id,now,now)
    .toArray().flatMap(row=>{const plan=findPlan(String(row.plan_id));return plan?[plan.id]:[];});
  return {email:who.email,role:who.role,complimentary:who.complimentary,plans};
}
export function ownerDashboard(sql:SqlStorage,cursor:string,email?:string):OwnerDashboard {
  const accounts=sql.exec(`SELECT id,email,role,complimentary FROM studio_accounts WHERE email>? AND (?='' OR instr(email,?)>0)
    ORDER BY email LIMIT 51`,cursor,email??'',email??'').toArray();
  const members=accounts.slice(0,50).map(row=>accountSummary(sql,account(row)));
  const total=sql.exec('SELECT COUNT(*) AS count FROM studio_accounts').one();
  const costs=sql.exec(`SELECT COALESCE(SUM(billed),0) AS settled,COALESCE(SUM(CASE WHEN billed IS NULL THEN held ELSE 0 END),0) AS held
    FROM external_trial_calls`).one();
  const revenue=sql.exec('SELECT COALESCE(SUM(cents),0) AS cents FROM studio_payments').one();
  return {totalAccounts:Number(total.count),spending:{settledMicroUsd:Number(costs.settled),heldMicroUsd:Number(costs.held)},
    revenueCents:Number(revenue.cents),members,nextCursor:accounts.length>50?members.at(-1)?.email:undefined};
}

export function accountBudgetLane(sql:SqlStorage,usage:AccountUsage,amount:number,now:number) {
  const who=sql.exec('SELECT role,complimentary FROM studio_accounts WHERE id=?',usage.accountId).toArray()[0];
  if(!who) return;
  if(who.role==='owner'||who.complimentary===1) return 'trial' as const;
  const current=sql.exec(`SELECT * FROM studio_entitlement_periods WHERE account_id=? AND provider=? AND period_start<=? AND period_end>? ORDER BY period_start DESC LIMIT 1`,
    usage.accountId,usage.provider,now,now).toArray()[0];
  const plan=current && findPlan(String(current.plan_id));
  if(!plan || !current) return;
  const used=sql.exec(`SELECT COALESCE(SUM(COALESCE(billed,held)),0) AS exposure
    FROM studio_reservations JOIN external_trial_calls USING (id)
    WHERE account_id=? AND provider=? AND lane='paid' AND studio_reservations.opened>=? AND studio_reservations.opened<?`,
    usage.accountId,usage.provider,Number(current.period_start),Number(current.period_end)).one();
  if(Number(used.exposure)+amount<=plan.allowanceCents*10_000)return 'paid' as const;
}

export function billingCustomer(sql:SqlStorage,id:string){
  const row=sql.exec('SELECT customer_id FROM studio_billing_customers WHERE account_id=?',id).toArray()[0];
  return row?String(row.customer_id):undefined;
}
export function saveBillingCustomer(sql:SqlStorage,id:string,customerId:string){
  sql.exec('INSERT OR IGNORE INTO studio_billing_customers VALUES (?,?)',id,customerId);
  return billingCustomer(sql,id)===customerId;
}
export function checkoutAttempt(sql:SqlStorage,id:string,planId:PlanId,provider:'openai'|'anthropic'){
  const now=Date.now();
  if(sql.exec('SELECT 1 FROM studio_entitlement_periods WHERE account_id=? AND provider=? AND period_end>?',id,provider,now).toArray().length)
    return {status:'subscribed' as const};
  const found=sql.exec('SELECT * FROM studio_checkout_attempts WHERE account_id=? AND provider=? AND expires>?',id,provider,now).toArray()[0];
  if(found)return found.plan_id===planId?{status:'ready' as const,id:String(found.id), expiresAt:Number(found.expires)}
    :{status:'pending' as const};
  const attempt=crypto.randomUUID();
  const expiresAt=now+31*60_000;
  sql.exec('INSERT OR REPLACE INTO studio_checkout_attempts VALUES (?,?,?,?,?)',id,provider,planId,attempt,expiresAt);
  return {status:'ready' as const,id:attempt,expiresAt};
}

export function recordBilling(sql:SqlStorage,event:StripeBillingEvent){
  if(event.kind==='ignored')return true;
  const {accountId,customerId,subscriptionId,planId}=event,plan=findPlan(planId);
  if(!plan || billingCustomer(sql,accountId)!==customerId)return false;
  if(event.kind==='ended') {
    sql.exec('INSERT OR IGNORE INTO studio_subscription_ends VALUES (?,?)',subscriptionId,event.endedAt*1000);
    sql.exec('UPDATE studio_entitlement_periods SET period_end=MIN(period_end,?) WHERE account_id=? AND subscription_id=?',event.endedAt*1000,accountId,subscriptionId);
    return true;
  }
  const inserted=sql.exec('INSERT OR IGNORE INTO studio_payments VALUES (?,?,?,?) RETURNING invoice',
    event.invoiceId,accountId,event.amountCents,Date.now()).toArray();
  if(!inserted.length)return true;
  if(sql.exec('SELECT 1 FROM studio_subscription_ends WHERE subscription_id=?',subscriptionId).toArray().length)return true;
  sql.exec(`INSERT INTO studio_entitlement_periods VALUES (?,?,?,?,?,?)
    ON CONFLICT(account_id,provider,period_start) DO UPDATE SET plan_id=excluded.plan_id,
    period_end=excluded.period_end, subscription_id=excluded.subscription_id WHERE excluded.period_end>period_end`,
    accountId,plan.provider,planId,event.periodStart*1000,event.periodEnd*1000,subscriptionId);
  sql.exec('DELETE FROM studio_checkout_attempts WHERE account_id=? AND provider=?',accountId,plan.provider);
  return true;
}
