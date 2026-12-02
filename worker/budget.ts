import { DurableObject } from 'cloudflare:workers';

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
