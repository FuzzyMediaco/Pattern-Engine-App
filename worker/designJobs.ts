// All access goes through the authenticated budget object. Persist only the
// account-bound digest and expiration. The short reply cache is volatile,
// contains no source images and never crosses an authorization boundary.
const ttl=30*60_000;
export class DesignJobs{
  private readonly replies=new Map<string,{expires:number,value:string}>();
  constructor(private readonly db:SqlStorage) {
    db.exec('CREATE TABLE IF NOT EXISTS design_calls (key TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)');
    db.exec('CREATE INDEX IF NOT EXISTS expires_design_call ON design_calls(expires)');
  }
  private trim(now:number){
    this.db.exec('DELETE FROM design_calls WHERE expires<=?',now);
    for(const [k,r] of this.replies)if(r.expires<=now)this.replies.delete(k);
    while(this.replies.size>64)this.replies.delete(this.replies.keys().next().value!);
  }
  claim(key:string,payload:string){
    const now=Date.now();
    this.trim(now);
    const row=this.db.exec('SELECT payload FROM design_calls WHERE key=?',key).toArray()[0];
    if(row){
      if(row.payload!==payload)return {state:'stale' as const};
      const replay=this.replies.get(key);
      return replay?{state:'replay' as const,value:replay.value}:{state:'pending' as const};
    }
    this.db.exec('INSERT INTO design_calls VALUES(?,?,?)',key,payload,now+ttl);
    return {state:'run' as const};
  }
  settle(key:string,payload:string,value:string){
    if(value.length>64000)return;
    const row=this.db.exec('SELECT expires FROM design_calls WHERE key=? AND payload=?',key,payload).toArray()[0];
    if(row)this.replies.set(key,{expires:Number(row.expires),value});
  }
}
