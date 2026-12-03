import {useEffect,useRef,useState,type FormEvent} from 'react';
import { Check, ChevronDown, CreditCard, LogOut, Search, ShieldCheck, UserRound, UserRoundMinus, UserRoundPlus } from 'lucide-react';
import { IconButton, StudioSheet } from './StudioControls';
import {accountRequest,useAccountControls} from './AccountGate';
import {plans,findPlan,type OwnerDashboard,type StudioAccount,type StudioSession} from '../ai/plans';

const dollars=(amount:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(amount);
const providerName=(id:'anthropic'|'openai')=>id==='anthropic'?'Claude':'OpenAI';
const errorText=(err:unknown)=>err instanceof Error?err.message:'The request could not be completed.';

function OwnerPanel(){
  const [dashboard,setDashboard]=useState<OwnerDashboard|null>(null);
  const [filter,setFilter]=useState(''),[query,setQuery]=useState(''),[error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  async function load(search:string,cursor?:string){
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setError('');setBusy(true);
    const params=new URLSearchParams();
    if(search)params.set('email',search);if(cursor)params.set('cursor',cursor);
    try {
      const data=await accountRequest<OwnerDashboard>('admin'+(params.size?'?'+params.toString():''),undefined,controller.signal);
      if(controller.signal.aborted)return;
      setDashboard(previous=>cursor&&previous?{...data,members:[...previous.members,...data.members.filter(m=>!previous.members.some(x=>x.email===m.email))]}:data);
      setQuery(search);
    }catch(e){if(!controller.signal.aborted)setError(errorText(e));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  useEffect(()=>{void load(''); return ()=>{request.current?.abort();};},[]);
  async function setComplimentary(member:StudioAccount){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const data=await accountRequest<OwnerDashboard>('admin/complimentary',{email:member.email,enabled:!member.complimentary});
      window.dispatchEvent(new Event('studio-account-changed'));
      if(query || dashboard?.nextCursor || (dashboard?.members.length??0)>50)await load(query);
      else setDashboard(data);
    }catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  return <section className="account-owner">
    <h3>Owner dashboard</h3>
    {dashboard&&<dl className="account-totals">
      <div><dt>Accounts</dt><dd>{dashboard.totalAccounts.toLocaleString()}</dd></div>
      <div><dt>Revenue received</dt><dd>{dollars(dashboard.revenueCents/100)}</dd></div>
      <div><dt>AI usage settled</dt><dd>{dollars(dashboard.spending.settledMicroUsd/1e6)}</dd></div>
      <div><dt>AI usage on hold</dt><dd>{dollars(dashboard.spending.heldMicroUsd/1e6)}</dd></div>
    </dl>}
    <form className="account-search" onSubmit={(e:FormEvent)=>{e.preventDefault();void load(filter.trim());}}>
      <label>Find a member by email<input type="search" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
      <IconButton type="submit" label="Search" disabled={busy}><Search aria-hidden /></IconButton>
    </form>
    {error&&<p className="account-error" role="alert">{error}</p>}
    {busy&&<p role="status" className="account-muted">Updating members…</p>}
    {dashboard&&<ul className="account-members">{dashboard.members.map(member=><li key={member.email}>
      <div><strong>{member.email}</strong><span>{member.role==='owner'?'Owner':member.complimentary?'Complimentary access':
        member.plans.map(id=>{const p=findPlan(id);return p?providerName(p.provider)+' '+p.name:'';}).filter(Boolean).join(' · ')||'Free account'}</span></div>
      {member.role==='member'&&<IconButton disabled={busy} onClick={()=>void setComplimentary(member)}
        label={(member.complimentary?'Remove':'Grant')+' complimentary access for '+member.email}>
        {member.complimentary ? <UserRoundMinus aria-hidden /> : <UserRoundPlus aria-hidden />}
      </IconButton>}
    </li>)}</ul>}
    {dashboard&&!dashboard.members.length&&!busy&&<p className="account-muted">No members found.</p>}
    {dashboard?.nextCursor && <IconButton label="Load more members" disabled={busy} onClick={()=>void load(query,dashboard.nextCursor)}><ChevronDown aria-hidden /></IconButton>}
  </section>;
}

function PasswordForm(){
  const {apply}=useAccountControls();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const inFlight=useRef(false);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(inFlight.current)return;
    const form=event.currentTarget;
    const data=new FormData(form);
    const currentPassword=String(data.get('currentPassword')??'');
    const newPassword=String(data.get('newPassword')??'');
    if(newPassword!==data.get('confirmPassword')){
      setError('The new passwords do not match.');return;
    }
    inFlight.current=true;setBusy(true);setError('');
    try{
      const updated=await accountRequest<StudioSession>('password',{currentPassword,newPassword});
      if(updated.account)throw Error('Could not confirm the password change. Try signing in again.');
      form.reset();
      apply(updated,'Password updated. Sign in with your new password.');
    }catch(error){setError(errorText(error));}
    finally{inFlight.current=false;setBusy(false);}
  }
  return <details className="account-password">
    <summary>Change password</summary>
    <form className="account-form" onSubmit={submit}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required minLength={10} maxLength={128}/></label>
      <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128}/></label>
      <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128}/></label>
      <p className="account-muted">Use 10 to 128 characters. Changing your password signs you out on all devices.</p>
      {error&&<p role="alert" className="account-error">{error}</p>}
      <IconButton tone="primary" label="Update password" type="submit" disabled={busy} aria-busy={busy}><Check aria-hidden /></IconButton>
    </form>
  </details>;
}

function AccountDialog({close}:{close:()=>void}){
  const {session,apply}=useAccountControls(),account=session.account!;
  const [screen,setScreen]=useState<'plans'|'admin'>('plans');
  const [provider,setProvider]=useState<'anthropic'|'openai'>('anthropic');
  const [error,setError]=useState(''),[busy,setBusy]=useState('');
  async function change(action:'logout'|'checkout'|'portal',id?:string){
    if(busy)return;setBusy(id??action);setError('');
    try{
      if(action==='logout'){const data=await accountRequest<StudioSession>('logout',{});apply(data);close();return;}
      const {url}=await accountRequest<{url:string}>(action,id?{planId:id}:{});
      const dest=new URL(url);
      if(dest.protocol!=='https:' || !['checkout.stripe.com','billing.stripe.com','buy.stripe.com'].includes(dest.hostname))
        throw Error('The billing service returned an invalid destination.');
      location.assign(dest.href);
    }catch(e){setError(errorText(e));}
    finally{setBusy('');}
  }
  const privileged=account.role==='owner'||account.complimentary;
  const subscribed=account.plans.some(id=>findPlan(id)?.provider===provider);
  return <StudioSheet title="Studio account" closeLabel="Close account" onClose={close} className="account-dialog"
    footer={<><span>{busy==='logout'?'Signing out…':'Sign out'}</span><IconButton label="Sign out" disabled={Boolean(busy)}
      onClick={()=>void change('logout')} tip="above"><LogOut aria-hidden /></IconButton></>}>
    <p className="account-address">{account.email}</p>
    {account.role==='owner'&&<nav className="account-tabs" aria-label="Account views">
      <IconButton label="Membership" aria-current={screen==='plans'?'page':undefined} onClick={()=>setScreen('plans')}><UserRound aria-hidden /></IconButton>
      <IconButton label="Owner dashboard" aria-current={screen==='admin'?'page':undefined} onClick={()=>setScreen('admin')}><ShieldCheck aria-hidden /></IconButton>
    </nav>}
    {screen==='admin'?<OwnerPanel/>:<section className="account-plans">
      <h3>Design services</h3>
      <p className="account-muted">{privileged?'Your account has complimentary access to the enabled AI design services.':
        'Drafting, editing and pattern exports are free. A subscription adds a monthly AI allowance for the provider you choose.'}</p>
      {!privileged&&<>
        <label className="studio-setting-row">Plan provider
          <select aria-label="Plan provider" className="studio-input" value={provider}
            onChange={event=>setProvider(event.target.value as 'anthropic'|'openai')}>
            <option value="anthropic">Claude</option><option value="openai">OpenAI</option>
          </select>
        </label>
        <ul className="account-offers">{plans.filter(p=>p.provider===provider).map(p=><li key={p.id}>
          <div><h4>{providerName(provider)} {p.name}</h4><span>{dollars(p.allowanceCents/100)} of AI usage per month</span></div>
          <div className="account-price"><strong>{dollars(p.chargeCents/100)}</strong><span> / month</span></div>
          {account.plans.includes(p.id)?<span className="account-active">Active plan</span>:
            <IconButton disabled={!session.checkoutAvailable||Boolean(busy)||subscribed}
              label={'Choose '+providerName(provider)+' '+p.name} aria-busy={busy===p.id} onClick={()=>void change('checkout',p.id)}>
              <CreditCard aria-hidden />
            </IconButton>}
        </li>)}</ul>
        {!session.checkoutAvailable&&<p className="account-muted">Subscription checkout is currently unavailable.</p>}
      </>}
      {account.plans.length>0&&session.checkoutAvailable&&<div className="studio-setting-row"><span>Manage billing</span><IconButton label="Manage billing" disabled={Boolean(busy)}
        onClick={()=>void change('portal')}><CreditCard aria-hidden /></IconButton></div>}
    </section>}
    {error&&<p role="alert" className="account-error">{error}</p>}
    <PasswordForm/>
  </StudioSheet>;
}

export function AccountMenu(){
  const {session}=useAccountControls();
  const [open,setOpen]=useState(false);
  if(!session.account)return null;
  return <><IconButton label="Studio account" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
    <UserRound aria-hidden /></IconButton>{open&&<AccountDialog close={()=>setOpen(false)}/>}</>;
}
