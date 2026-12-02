import type {TrialTransfer} from './trialTransfer';
import { DurableObject } from 'cloudflare:workers';
import {trialLimitMicroUsd} from './externalTrial';

export const dailyNeurons = 50_000;
// At $0.011 per 1,000 neurons this is at most $19.80 in model
// overage per UTC month even if another application consumes the free grant.
export const monthlyNeurons = 1_800_000;
const hourlyCalls = 24;

export class InferenceBudget extends DurableObject {
  private get sql() { return this.ctx.storage.sql; }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS quotas (id TEXT PRIMARY KEY, used INTEGER NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, owner TEXT NOT NULL, hash TEXT NOT NULL, round INTEGER NOT NULL, expires INTEGER NOT NULL, checks TEXT NOT NULL)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS external_trial_calls (
      id TEXT PRIMARY KEY, opened INTEGER NOT NULL,
      held INTEGER NOT NULL CHECK(held > 0), billed INTEGER CHECK(billed >= 0)
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS external_trial_opening (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), receipt TEXT NOT NULL, exposure INTEGER NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS external_trial_opened ON external_trial_calls(opened)');
  }

  /** One lifetime budget shared by both external providers. All Worker routes
   * must resolve the same Durable Object name, independent of IP or provider. */
  reserveExternal(amountMicroUsd: number, opening: TrialTransfer|null = null): string | null {
    if (!Number.isSafeInteger(amountMicroUsd) || amountMicroUsd <= 0 || amountMicroUsd > trialLimitMicroUsd) return null;
    return this.ctx.storage.transactionSync(() => {
      const now = Date.now();
      const prior=this.sql.exec('SELECT receipt, exposure FROM external_trial_opening WHERE singleton=1').toArray()[0];
      if (prior && prior.receipt!==JSON.stringify(opening)) return null;
      const carried=opening ? opening.heldMicroUsd+opening.billedMicroUsd : 0;
      if (opening && (opening.disputed || !Number.isSafeInteger(carried) || carried<0)) return null;
      if (opening && !prior) {
        this.sql.exec('INSERT INTO external_trial_opening VALUES (1, ?, ?)',JSON.stringify(opening),carried);
      }
      const account = this.sql.exec(`SELECT COALESCE(SUM(COALESCE(billed, held)), 0) AS exposure,
        COALESCE(MAX(billed > held), 0) AS disputed FROM external_trial_calls`).one();
      if (account.disputed || Number(account.exposure) + carried + amountMicroUsd > trialLimitMicroUsd) return null;
      // A dropped connection releases its concurrency slot after five minutes.
      // Its full dollar reservation remains held until an actual usage receipt.
      const traffic = this.sql.exec(`SELECT COUNT(*) AS hourly,
        COUNT(CASE WHEN billed IS NULL AND opened >= ? THEN 1 END) AS active
        FROM external_trial_calls WHERE opened >= ?`, now-300_000, now-3_600_000).one();
      if (Number(traffic.hourly) >= 120 || Number(traffic.active) >= 4) return null;
      const id = crypto.randomUUID();
      this.sql.exec('INSERT INTO external_trial_calls(id, opened, held) VALUES (?, ?, ?)', id, now, amountMicroUsd);
      return id;
    });
  }

  /** Owner-only totals for checking a passive deployment before spending. */
  inspectExternal(opening: TrialTransfer) {
    const prior=this.sql.exec('SELECT receipt FROM external_trial_opening WHERE singleton=1').toArray()[0];
    const row=this.sql.exec(`SELECT COALESCE(SUM(billed),0) AS paid,
      COALESCE(SUM(CASE WHEN billed IS NULL THEN held ELSE 0 END),0) AS held,
      COALESCE(MAX(billed > held),0) AS disputed FROM external_trial_calls`).one();
    const billedMicroUsd=opening.billedMicroUsd+Number(row.paid);
    const heldMicroUsd=opening.heldMicroUsd+Number(row.held);
    const frozen=opening.disputed||Boolean(row.disputed)||Boolean(prior&&prior.receipt!==JSON.stringify(opening));
    return {sourceSha256:opening.sourceSha256,receiptPinned:Boolean(prior),frozen,billedMicroUsd,heldMicroUsd,
      availableMicroUsd:frozen?0:Math.max(0,trialLimitMicroUsd-billedMicroUsd-heldMicroUsd),limitMicroUsd:trialLimitMicroUsd};
  }

  settleExternal(id: string, amountMicroUsd: number): boolean {
    if (!Number.isSafeInteger(amountMicroUsd) || amountMicroUsd < 0) return false;
    return this.ctx.storage.transactionSync(() => {
      const record = this.sql.exec('SELECT billed FROM external_trial_calls WHERE id=?', id).toArray()[0];
      if (!record) return false;
      if (record.billed !== null) return record.billed === amountMicroUsd;
      this.sql.exec('UPDATE external_trial_calls SET billed=? WHERE id=?', amountMicroUsd, id);
      return true;
    });
  }

  reserve(owner: string, neurons: number) {
    const now = Date.now();
    const hour = Math.floor(now/3_600_000), date = Math.floor(now/86_400_000);
    const calendar = new Date(now), month = calendar.getUTCFullYear()*12+calendar.getUTCMonth();
    const nextMonth = Date.UTC(calendar.getUTCFullYear(),calendar.getUTCMonth()+1,1);
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM quotas WHERE expires <= ?', now);
      const bucket = 'day:' + date, monthly = 'month:' + month, rate = 'hour:' + hour + ':' + owner;
      const used = (key: string) => Number(this.sql.exec('SELECT used FROM quotas WHERE id=?',key).toArray()[0]?.used ?? 0);
      if (used(rate) >= hourlyCalls || used(bucket) + neurons > dailyNeurons || used(monthly) + neurons > monthlyNeurons) return false;
      const add = 'INSERT INTO quotas VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET used=used+excluded.used';
      this.sql.exec(add,bucket,neurons,(date+1)*86_400_000);
      this.sql.exec(add,monthly,neurons,nextMonth);
      this.sql.exec(add,rate,1,(hour+1)*3_600_000);
      return true;
    });
  }

  reconcile(date: number, reserved: number, actual: number) {
    const calendar = new Date(date*86_400_000);
    const month = calendar.getUTCFullYear()*12+calendar.getUTCMonth();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('UPDATE quotas SET used=MAX(0,used+?) WHERE id=?',actual-reserved,'day:'+date);
      this.sql.exec('UPDATE quotas SET used=MAX(0,used+?) WHERE id=?',actual-reserved,'month:'+month);
    });
  }

  issue(owner: string, hash: string, round: 0 | 1 = 0, checks = '{}') {
    const now = Date.now(), id = crypto.randomUUID();
    this.sql.exec('DELETE FROM tickets WHERE expires <= ?', now);
    this.sql.exec('INSERT INTO tickets VALUES (?, ?, ?, ?, ?, ?)',id,owner,hash,round,now+20*60_000,checks);
    return id;
  }

  claim(id: string, owner: string, hash: string) {
    const row = this.sql.exec('DELETE FROM tickets WHERE id=? AND owner=? AND hash=? AND expires>? RETURNING round, checks',
      id,owner,hash,Date.now()).toArray()[0];
    if (!row) return null;
    return {round:row.round === 0 ? 0 : 1,checks:String(row.checks)};
  }
}
