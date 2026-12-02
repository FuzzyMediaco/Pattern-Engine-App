import {createContext,Fragment,useContext,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import wordmark from '../../brand/pattern-engine/wordmark-horizontal.svg?inline';
import reversedWordmark from '../../brand/pattern-engine/wordmark-horizontal-reversed.svg?inline';
import type {StudioSession} from '../ai/plans';
import './studioAccount.css';

const offline:StudioSession={required:false,account:null,checkoutAvailable:false};
const onlineWorkspace=()=>!import.meta.env.VITE_PORTABLE && ['https:','http:'].includes(window.location.protocol);
const offlineHref='./Pattern-Engine.html';
const workspaceKey='pattern-engine-offline-workspace-v1';
const validWorkspace=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
function offlineWorkspace():StudioSession|null {
  if(navigator.onLine)return null;
  try{
    const marker=localStorage.getItem(workspaceKey)??'';
    const legacyWorkspace=marker.startsWith('legacy:');
    const workspaceId=legacyWorkspace?marker.slice(7):marker;
    return validWorkspace(workspaceId)?{...offline,workspaceId,...(legacyWorkspace&&{legacyWorkspace:true})}:null;
  }
  catch{return null;}
}
function remember(next:StudioSession){
  try{
    if(next.account && validWorkspace(next.workspaceId))localStorage.setItem(workspaceKey,
      (next.account.role==='owner'&&next.legacyWorkspace?'legacy:':'')+next.workspaceId);
    else localStorage.removeItem(workspaceKey);
  }catch{/* Private browsing may disable local storage. */}
}

export async function accountRequest<T>(path:string,body?:object,signal?:AbortSignal):Promise<T> {
  const res=await fetch('/api/account/'+path,{
    method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',
    headers:body?{'Content-Type':'application/json','Accept':'application/json'}:{Accept:'application/json'},
    ...(body && {body:JSON.stringify(body)}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),
  });
  const json=res.headers.get('content-type')?.includes('application/json');
  // Vite can serve the HTML shell for an unmatched API during local UI work.
  if(path==='session' && !json && ['localhost','127.0.0.1','[::1]'].includes(location.hostname))return offline as T;
  if(!json)throw Error('The account service is unavailable. Please try again.');
  const data=await res.json();
  if(!res.ok)throw Error(typeof data.error==='string'?data.error:'The account request could not be completed.');
  return data as T;
}

type StudioAccountContext={session:StudioSession;apply:(session:StudioSession)=>void};
const AccountContext=createContext<StudioAccountContext>({session:offline,apply:()=>{}});
export function useStudioAccount(){return useContext(AccountContext).session;}
export function useAccountControls(){return useContext(AccountContext);}

function Wordmark(){
  return <picture><source media="(prefers-color-scheme: dark)" srcSet={reversedWordmark}/>
    <img className="account-wordmark" src={wordmark} alt="Pattern Engine" width="195" height="42"/></picture>;
}

function Credentials({apply}:{apply:(session:StudioSession)=>void}){
  const [mode,setMode]=useState<'login'|'signup'>('login');
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[claim,setClaim]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const inFlight=useRef(false);
  const signup=mode==='signup';
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
    try {
      const session=await accountRequest<StudioSession>(mode,{email:email.trim(),password,...(signup&&claim.trim()?{ownerClaim:claim.trim()}:{})});
      if(!session.account)throw Error('Sign-in could not be confirmed. Try again.');
      setPassword('');setClaim('');apply(session);
    }catch(e){setError(e instanceof Error?e.message:'Could not reach the account service.');}
    finally{inFlight.current=false;setBusy(false);}
  }
  function changeMode(){
    setMode(signup?'login':'signup');setError('');setPassword('');setClaim('');
  }
  return <main className="account-entry"><section className="account-entry-card" aria-labelledby="account-title">
    <Wordmark/>
    <h1 id="account-title">{signup?'Create your studio account':'Sign in to your studio'}</h1>
    <p className="account-muted">{signup?'Draft patterns for free. Add a provider plan when you want online design help.':'Open your workspace to draft, revise and print a sewing pattern.'}</p>
    <form className="account-form" onSubmit={submit}>
      <label>Email<input required inputMode="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label>Password<input required type="password" minLength={10} maxLength={128} autoComplete={signup?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/>
        {signup&&<small className="account-muted">Use 10 to 128 characters.</small>}</label>
      {signup && <details><summary>Have an owner claim?</summary><label>Owner claim<input type="password" autoComplete="off" value={claim} onChange={e=>setClaim(e.target.value)}/></label></details>}
      {error && <p role="alert" className="account-error">{error}</p>}
      <button disabled={busy} className="account-primary" type="submit">{busy?'Working…':signup?'Create account':'Sign in'}</button>
    </form>
    <button type="button" disabled={busy} className="account-link" onClick={changeMode}>{signup?'Already registered? Sign in':'New to Pattern Engine? Create an account'}</button>
    <a className="account-offline" href={offlineHref} download="Pattern-Engine.html">Download the offline studio</a>
  </section></main>;
}

export function AccountGate({children}:{children:ReactNode}){
  const [session,setSession]=useState<StudioSession|null>(()=>onlineWorkspace()?offlineWorkspace():offline);
  const [error,setError]=useState(''),[version,setVersion]=useState(0);
  const revision=useRef(0),prior=useRef<StudioSession|null>(session);
  function apply(next:StudioSession){
    revision.current++;
    remember(next);prior.current=next;setSession(next);setError('');
    window.dispatchEvent(new Event('studio-account-changed'));
  }
  useEffect(()=>{
    if(!onlineWorkspace())return;
    let active=true,pending:AbortController|undefined;
    async function refresh(){
      pending?.abort();const controller=new AbortController();pending=controller;const since=revision.current;
      if(!navigator.onLine){
        const local=offlineWorkspace();prior.current=local;setSession(local);setError(local?'':'Reconnect to sign in, or open your downloaded offline studio.');
        return;
      }
      if(prior.current?.workspaceId && !prior.current.account){prior.current=null;setSession(null);}
      try{
        const next=await accountRequest<StudioSession>('session',undefined,controller.signal);
        if(!active||controller.signal.aborted||since!==revision.current)return;
        const changed=prior.current && JSON.stringify(prior.current)!==JSON.stringify(next);
        remember(next);prior.current=next;setSession(next);setError('');
        if(changed)window.dispatchEvent(new Event('studio-account-changed'));
      }catch(e){if(active&&!controller.signal.aborted&&since===revision.current)setError(e instanceof Error?e.message:'Could not check studio access.');}
    }
    const otherTab=(e:StorageEvent)=>{if(e.key===workspaceKey)void refresh();};
    void refresh();window.addEventListener('focus',refresh);window.addEventListener('online',refresh);
    window.addEventListener('offline',refresh);window.addEventListener('storage',otherTab);
    return ()=>{active=false;pending?.abort();window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);
      window.removeEventListener('offline',refresh);window.removeEventListener('storage',otherTab);};
  },[version]);
  if(!session)return <main className="account-entry"><section className="account-entry-card"><Wordmark/>
    <h1>{error?'Studio access is unavailable':'Opening your studio…'}</h1>
    {error&&<><p role="alert">{error}</p><button className="account-primary" onClick={()=>{setError('');setVersion(v=>v+1);}}>Retry</button>
      <a className="account-offline" href={offlineHref} download="Pattern-Engine.html">Download the offline studio</a></>}</section></main>;
  return <AccountContext.Provider value={{session,apply}}>{session.required&&!session.account
    ? <Credentials apply={apply}/> : <Fragment key={session.workspaceId??(session.account?'authenticated':'local')}>{children}</Fragment>}</AccountContext.Provider>;
}
