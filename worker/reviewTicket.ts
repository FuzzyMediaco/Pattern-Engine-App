import type {Proposal,SavedDesign} from '../src/ai/protocol';

export async function digest(value:string) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

/** A response can cross schema parsing and JSON in different processes.
 * Sort object members recursively while preserving ordered curves, components,
 * numeric values and the user's confirmed measurements. */
export function reviewHash(proposal:Proposal,locks:SavedDesign['locks']){
  const canonical=JSON.stringify({proposal,locks},(_key,value:unknown)=>{
    if(!value || typeof value!=='object' || Array.isArray(value))return value;
    return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0));
  });
  return digest(canonical);
}

/** Called after endpoint authentication. The owner's authorized trial pass is
 * stable across carrier/proxy network changes. The public service retains its
 * original anonymous IP pseudonym. Both are confined to one origin/provider. */
export function reviewOwner(origin:string,provider:string,rateKey:string,authorizedPass?:string,accountId?:string) {
  const principal=accountId?['account',accountId]:provider==='cloudflare' ? ['public-ip',rateKey] : ['private-pass',authorizedPass];
  if(provider!=='cloudflare' && !authorizedPass && !accountId)throw Error('The review requires an authenticated account.');
  return digest(JSON.stringify(['pattern-engine-review-v2',origin,provider,...principal]));
}
