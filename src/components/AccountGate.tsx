import {createContext,Fragment,useContext,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {z} from 'zod';
import { Eye, EyeOff, LoaderCircle, LogIn, RotateCcw, UserRoundPlus } from 'lucide-react';
import {plans,type StudioSession} from '../ai/plans';
import sampleAssembly from '../assets/studio-octopus.webp';
import { PatternLoading, PatternMark } from './PatternLoading';
import { IconButton } from './StudioControls';
import './studioAccount.css';

const sessionResponse=z.object({
  required:z.boolean(),checkoutAvailable:z.boolean(),
  account:z.object({
    email:z.email().max(254),role:z.enum(['owner','member']),complimentary:z.boolean(),plans:z.array(z.enum(plans.map(plan=>plan.id))),
  }).nullable(),
  workspaceId:z.uuid().optional(),legacyWorkspace:z.boolean().optional(),
});
const signedOut:StudioSession={required:true,account:null,checkoutAvailable:false};
// Other tabs use this event to recheck the cookie. It contains no account or workspace identity.
const sessionSignal='pattern-engine-session-change';
const retiredWorkspaceKey='pattern-engine-offline-workspace-v1';

function clearRetiredWorkspaceKey(){
  try {localStorage.removeItem(retiredWorkspaceKey);} catch { /* Storage can be disabled. */ }
}
export async function accountRequest<T>(path:string,body?:object,signal?:AbortSignal):Promise<T> {
  const res=await fetch('/api/account/'+path,{
    method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',
    headers:body?{'Content-Type':'application/json','Accept':'application/json'}:{Accept:'application/json'},
    ...(body && {body:JSON.stringify(body)}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),
  });
  const json=res.headers.get('content-type')?.includes('application/json');
  if(!json)throw Error('The account service is unavailable. Please try again.');
  const data=await res.json();
  if(!res.ok)throw Error(typeof data.error==='string'?data.error:'The account request could not be completed.');
  if (['session','login','signup','logout','password'].includes(path)) {
    const parsed=sessionResponse.safeParse(data);
    if(!parsed.success)throw Error('The account service could not confirm your session. Please try again.');
    return parsed.data as T;
  }
  return data as T;
}

type StudioAccountContext={session:StudioSession;apply:(session:StudioSession,notice?:string)=>void};
const AccountContext=createContext<StudioAccountContext>({session:signedOut,apply:()=>{}});
export function useStudioAccount(){return useContext(AccountContext).session;}
export function useAccountControls(){return useContext(AccountContext);}

function Wordmark(){
  return <div className="account-wordmark"><PatternMark intro/>Pattern Engine</div>;
}

function Credentials({apply,notice}:{apply:(session:StudioSession)=>void;notice:string}){
  const [mode,setMode]=useState<'login'|'signup'>('login');
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[claim,setClaim]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [showPassword,setShowPassword]=useState(false);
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
    setMode(signup?'login':'signup');setError('');setPassword('');setClaim('');setShowPassword(false);
  }
  return <main className="account-entry account-credentials"><section className="account-entry-card" aria-labelledby="account-title">
    <Wordmark/>
    <h1 id="account-title">{signup?<>Create your <em>studio</em> account</>:<>Sign in to your <em>studio</em></>}</h1>
    {signup && <p className="account-muted">Draft and export sewing patterns from your account.</p>}
    {notice&&!signup&&<p role="status">{notice}</p>}
    <form className="account-form" onSubmit={submit}>
      <label>Email<input required inputMode="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <div className="account-password-field">
        <label>Password<input required type={showPassword?'text':'password'} minLength={10} maxLength={128}
          autoComplete={signup?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/>
          {signup&&<small className="account-muted">Use 10 to 128 characters.</small>}</label>
        <IconButton label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
          {showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </IconButton>
      </div>
      {signup && <details><summary>Have an owner claim?</summary><label>Owner claim<input type="password" autoComplete="off" value={claim} onChange={e=>setClaim(e.target.value)}/></label></details>}
      {error && <p role="alert" className="account-error">{error}</p>}
      <button className="account-submit" aria-label={signup?'Create account':'Sign in'} type="submit" disabled={busy} aria-busy={busy}>
        <span>{busy?'Checking your account…':signup?'Create account':'Sign in'}</span>
        {busy ? <LoaderCircle className="studio-spinner" aria-hidden /> : signup ? <UserRoundPlus aria-hidden /> : <LogIn aria-hidden />}
      </button>
    </form>
    <button className="account-entry-action account-entry-switch" aria-label={signup?'Already registered? Sign in':'New to Pattern Engine? Create an account'} disabled={busy} onClick={changeMode}>
      <span>{signup?'Already registered? Sign in':'New to Pattern Engine? Create an account'}</span>
      {signup ? <LogIn aria-hidden /> : <UserRoundPlus aria-hidden />}
    </button>
  </section><figure className="account-sample" aria-label="Example from the drafting studio">
    {/* Feather the neutral studio paper on dark backgrounds while preserving
        the warm surface and shadows of this existing sample render. */}
    <svg width="0" height="0" aria-hidden="true" className="account-key">
      <filter id="studio-key" colorInterpolationFilters="sRGB">
        <feColorMatrix in="SourceGraphic" type="matrix" result="paper"
          values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   -1.6 0 -15 13.9 0"/>
        <feColorMatrix in="SourceGraphic" type="matrix" result="warm"
          values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   22 0 -22 -1.35 0"/>
        <feComposite in="paper" in2="warm" operator="in"/>
      </filter>
    </svg>
    <img src={sampleAssembly} alt="Approximate assembly of the octopus plush pattern" width="585" height="400" />
    <figcaption>Octopus plush <span>Approximate assembly</span></figcaption>
  </figure></main>;
}

export function AccountGate({children}:{children:ReactNode}){
  const [session,setSession]=useState<StudioSession|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState(''),[version,setVersion]=useState(0);
  const revision=useRef(0), lastSession=useRef<StudioSession|null>(null);
  const onWebsite=['https:','http:'].includes(location.protocol);

  function apply(next:StudioSession,nextNotice=''){
    revision.current++;
    lastSession.current=next;
    setSession(navigator.onLine?next:null);
    setNotice(nextNotice);
    setError(navigator.onLine?'':'Reconnect to the internet to open your studio.');
    window.dispatchEvent(new Event('studio-account-changed'));
    try {localStorage.setItem(sessionSignal,crypto.randomUUID());} catch { /* Focus and periodic checks also verify the session. */ }
  }

  useEffect(()=>{
    clearRetiredWorkspaceKey();
    if(!onWebsite)return;
    let disposed=false,pending:AbortController|undefined;
    async function refresh(){
      pending?.abort();
      if(!navigator.onLine){
        setSession(null);setError('Reconnect to the internet to open your studio.');
        return;
      }
      const controller=new AbortController();pending=controller;
      const since=revision.current;
      try{
        const next=await accountRequest<StudioSession>('session',undefined,controller.signal);
        if(disposed||controller.signal.aborted||since!==revision.current)return;
        if(lastSession.current && JSON.stringify(lastSession.current)!==JSON.stringify(next)){
          window.dispatchEvent(new Event('studio-account-changed'));
        }
        lastSession.current=next;
        setSession(next);setError('');
      }catch{
        if(disposed||controller.signal.aborted||since!==revision.current)return;
        setSession(null);setError('We could not verify your sign-in. Check your connection and try again.');
      }
    }
    // A session can expire or be revoked while this tab stays open.
    const onVisible=()=>{if(document.visibilityState==='visible')void refresh();};
    const onStorage=(e:StorageEvent)=>{
      if(e.key!==sessionSignal)return;
      setSession(null);
      void refresh();
    };
    const onRestore=(e:PageTransitionEvent)=>{if(e.persisted){setSession(null);void refresh();}};
    void refresh();
    const timer=window.setInterval(()=>{
      if(lastSession.current?.account)onVisible();
    },60000);
    window.addEventListener('focus',refresh);window.addEventListener('online',refresh);
    window.addEventListener('offline',refresh);window.addEventListener('storage',onStorage);
    window.addEventListener('pageshow',onRestore);document.addEventListener('visibilitychange',onVisible);
    return ()=>{
      disposed=true;pending?.abort();window.clearInterval(timer);
      window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);
      window.removeEventListener('offline',refresh);window.removeEventListener('storage',onStorage);
      window.removeEventListener('pageshow',onRestore);document.removeEventListener('visibilitychange',onVisible);
    };
  },[version,onWebsite]);

  if(!onWebsite)return <main className="account-entry"><section className="account-entry-card"><Wordmark/>
    <h1>Open Pattern Engine online</h1><a className="account-link" href="https://patternengine.app/">Go to the studio website</a></section></main>;
  if (!session) return <main className="account-entry">{error ? <section className="account-entry-card"><Wordmark />
    <h1>Studio access is unavailable</h1><p role="alert">{error}</p>
    <IconButton label="Retry" tone="primary" onClick={()=>{setError('');setVersion(v=>v+1);}}><RotateCcw aria-hidden /></IconButton>
  </section> : <PatternLoading title="Opening your studio…" />}</main>;
  return <AccountContext.Provider value={{session,apply}}>{session.account
    ? <Fragment key={session.account.email+'/'+(session.workspaceId??'')}>{children}</Fragment>
    : <Credentials apply={apply} notice={notice}/>}</AccountContext.Provider>;
}
