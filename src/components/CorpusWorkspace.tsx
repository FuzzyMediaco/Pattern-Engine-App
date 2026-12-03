import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Download, LoaderCircle, Search, Sparkles, X } from 'lucide-react';
import type { CorpusAssistance, CorpusDraftResult, CorpusMatch, CorpusProvider, CorpusRequest, CorpusSearchResult } from '../corpus/types';
import { IconButton } from './StudioControls';
import './corpusWorkspace.css';

const providerNames:Record<CorpusProvider,string>={openai:'ChatGPT',anthropic:'Claude'};
const metricNames:Record<string,string>={piece_count:'Template count',piece_names:'Piece names',construction:'Construction features',
  bounding_boxes:'Matched outline sizes',printed_edge_lengths:'Printed contour lengths',tagged_seams:'Named stitch edges'};
const round=(n:number)=>Math.round(n*10)/10;
type Recent={id:string;action:string;detail:string;at:string};

function history(key:string|undefined) {
  if (!key) return [];
  try {
    const rows=JSON.parse(localStorage.getItem(key)??'[]') as Recent[];
    return rows.filter(row=>row && typeof row.id==='string' && typeof row.action==='string' &&
      typeof row.detail==='string' && typeof row.at==='string').slice(0,10);
  } catch { return []; }
}

async function requestCorpus<T>(path:string,data:object,signal:AbortSignal):Promise<T> {
  const response=await fetch('/api/corpus/'+path,{
    method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',
    body:JSON.stringify(data),signal:AbortSignal.any([signal,AbortSignal.timeout(45_000)]),
  });
  const value=await response.json().catch(()=>null);
  if (response.ok && value) return value as T;
  throw new Error(typeof value?.error==='string' ? value.error : 'Corpus search is unavailable. Try again shortly.');
}

function PatternResult({match,onDraft,busy,emphasized}:{
  match:CorpusMatch;onDraft:(id:string,size?:number)=>void;busy:boolean;emphasized:boolean;
}) {
  const [scale,setScale]=useState('100');
  const measure=match.draft?.scale;
  const validScale=!measure || Number(scale)>=measure.min && Number(scale)<=measure.max;
  return <article className="corpus-card">
    <div className="corpus-card-top">
      <div>
        <p className="corpus-caption">{[match.publisher,match.subcategory||match.category,match.id].filter(Boolean).join(' · ')}</p>
        <h3>{match.title}</h3>
      </div>
      <span className="corpus-relevance"><strong>{round(match.relevance)}%</strong><span>Text match</span></span>
    </div>
    <p className="corpus-caption">
      {match.pieceCount ? (match.approximate?'About ':'')+match.pieceCount+' templates' : 'Template count unavailable'}
      {match.sizes.length ? ' · '+match.sizes.join(', ') : ''}
      {emphasized ? ' · AI recommendation' : ''}
    </p>
    {match.pieces.length>0 && <p className="corpus-pieces">{match.pieces.slice(0,6).join(', ')}{match.pieces.length>6?'…':''}</p>}
    {match.sizeConflict && <p className="corpus-note">The listed size appears incompatible with the requested body size.</p>}
    {match.conflicting.length>0 && <p className="corpus-note">Conflicting features · {match.conflicting.join(', ')}</p>}
    {match.unconfirmed.length>0 && <p className="corpus-note">Unconfirmed features · {match.unconfirmed.join(', ')}</p>}
    {!match.sizeConflict && match.relevance<25 && <p className="corpus-note">Weak match. Check the original description and construction.</p>}
    <div className="corpus-actions">
      {match.svg && <a href={'/api/corpus/reference/'+match.id} download className="corpus-action">
        <Download size={16} aria-hidden/> Original SVG
      </a>}
      {match.pdf && <a href={match.pdf} className="corpus-action" target="_blank" rel="noreferrer">
        <ArrowUpRight size={16} aria-hidden/> Publisher PDF
      </a>}
      {match.source && match.source!==match.pdf && <a href={match.source} className="corpus-action" target="_blank" rel="noreferrer">
        <ArrowUpRight size={16} aria-hidden/> Pattern source
      </a>}
    </div>
    <details className="corpus-details">
      <summary>Piece and measurement details</summary>
      <div className="corpus-facts">
        {match.description && <p>{match.description}</p>}
        {match.designer && <p>Design by {match.designer}</p>}
        {match.pieces.length>0 && <p>Named pieces · {match.pieces.join(', ')}</p>}
        {match.observed.length>0 && <p>Construction evidence · {match.observed.join(', ')}</p>}
        {match.fabrics.length>0 && <p>Fabrics · {match.fabrics.join(', ')}</p>}
        {match.notions.length>0 && <p>Notions · {match.notions.join(', ')}</p>}
        {match.profile && <p>Drafting profile · {match.profile.label}
          {match.profile.values.map(v=>' · '+v.field+' '+v.reference+' mm (requested '+round(v.requested)+' mm)').join('')}</p>}
        {match.outlines.length>0 ? <ul>{match.outlines.slice(0,12).map(o=><li key={o.name}>
          {o.name} ({o.role}) · {round(o.width)} × {round(o.height)} mm · {round(o.perimeter)} mm perimeter
        </li>)}</ul> : <p>Comparable outline measurements are unavailable.</p>}
        <p>Printed perimeters describe the outline. Verified stitch-edge lengths are unavailable.</p>
      </div>
    </details>
    {match.draft && <div className="corpus-draft-controls">
      {measure && <label>Author scale (%)<input type="number" value={scale} min={measure.min} max={measure.max} step="0.1"
        onChange={event=>setScale(event.target.value)}/></label>}
      {match.draft.profile && <p className="corpus-caption">
        Use {match.draft.profile}{Object.keys(match.draft.overrides??{}).length
          ? ' with your measured '+Object.keys(match.draft.overrides??{}).join(', ') : ' as the drafting baseline'}.
      </p>}
      <button type="button" className="corpus-action corpus-primary" disabled={busy || !validScale}
        onClick={()=>onDraft(match.id,measure?Number(scale):undefined)}><Download size={16} aria-hidden/> Draft a new SVG</button>
    </div>}
  </article>;
}

export function CorpusWorkspace({workspace,providers,onOpenStudio}:{
  workspace:string|undefined|null;providers:CorpusProvider[];onOpenStudio:()=>void;
}) {
  const storage=workspace===null ? undefined : 'pattern-engine-corpus-recent:'+ (workspace??'owner');
  const [recent,setRecent]=useState(()=>history(storage));
  const [description,setDescription]=useState('');
  const [measurements,setMeasurements]=useState('');
  const [submitted,setSubmitted]=useState<CorpusRequest>();
  const [results,setResults]=useState<CorpusSearchResult>();
  const [draft,setDraft]=useState<CorpusDraftResult>();
  const [downloadUrl,setDownloadUrl]=useState('');
  const [assistance,setAssistance]=useState<CorpusAssistance>();
  const [assistProvider,setAssistProvider]=useState<CorpusProvider>();
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const active=useRef<AbortController|undefined>(undefined);
  const draftCard=useRef<HTMLElement>(null);

  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{
    if (!draft) {setDownloadUrl('');return;}
    const url=URL.createObjectURL(new Blob([draft.svg],{type:'image/svg+xml'}));
    setDownloadUrl(url);
    draftCard.current?.scrollIntoView({block:'nearest'});
    return ()=>URL.revokeObjectURL(url);
  },[draft]);

  function record(row:Omit<Recent,'at'>) {
    const next=[{...row,at:new Date().toISOString()},...recent].slice(0,10);
    setRecent(next);
    try { if (storage) localStorage.setItem(storage,JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }

  async function perform(label:string,run:(signal:AbortSignal)=>Promise<void>) {
    if (active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(label);
    setError('');
    try {await run(controller.signal);}
    catch(error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error && error.name!=='TimeoutError' ? error.message : 'That request timed out. Try again.');
        record({id:crypto.randomUUID(),action:label,detail:'Request failed'});
      }
    } finally {
      if (active.current===controller) {
        active.current=undefined;
        setBusy('');
      }
    }
  }

  function search(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query={description:description.trim(),measurements:measurements.trim()};
    void perform('Searching patterns',async signal=>{
      const result=await requestCorpus<CorpusSearchResult>('search',query,signal);
      setSubmitted(query);setResults(result);setDraft(undefined);setAssistance(undefined);
      record({id:result.runId,action:'Search',detail:result.matches.length
        ? result.matches.slice(0,3).map(m=>m.id+' '+round(m.relevance)+'%').join(', ') : 'No close matches'});
    });
  }

  function build(referenceId:string,sizePercent?:number) {
    if (!submitted) return;
    void perform('Drafting a new SVG',async signal=>{
      const next=await requestCorpus<CorpusDraftResult>('draft',{...submitted,referenceId,sizePercent},signal);
      setDraft(next);
      record({id:next.runId,action:'Draft',detail:next.referenceId+' · '+round(next.comparison.similarity??0)+'% similarity'});
    });
  }

  function explain(provider:CorpusProvider) {
    if (!submitted) return;
    void perform('Checking evidence with '+providerNames[provider],async signal=>{
      const answer=await requestCorpus<CorpusAssistance>('assist',{...submitted,provider},signal);
      setAssistProvider(provider);
      setAssistance(answer);
      record({id:crypto.randomUUID(),action:providerNames[provider],detail:answer.referenceId??'Low confidence'});
    });
  }

  return <section className="corpus-workspace" aria-labelledby="corpus-heading">
    <header className="corpus-heading">
      <div><h2 id="corpus-heading">Find a sewing pattern</h2><p className="studio-subtle">
        Describe what you want to sew. Browse matching public patterns or draft a supported size variant.
      </p></div>
      <button type="button" className="corpus-action" onClick={onOpenStudio}>Open drafting studio <ArrowUpRight size={16} aria-hidden/></button>
    </header>
    <form className="corpus-query" onSubmit={search}>
      <label htmlFor="corpus-brief">What would you like to sew?</label>
      <textarea id="corpus-brief" placeholder="A lined handbag with a zipper" rows={2} maxLength={1200}
        minLength={2} required value={description} onChange={e=>setDescription(e.target.value)}/>
      <details className="corpus-details">
        <summary>Optional body measurements</summary>
        <label htmlFor="corpus-measurements">Body measurements with units</label>
        <textarea id="corpus-measurements" rows={2} maxLength={480} placeholder="chest=96 cm, waist=30 in"
          value={measurements} onChange={e=>setMeasurements(e.target.value)}/>
      </details>
      <div className="corpus-actions">
        <button type="submit" className="corpus-action corpus-primary" disabled={Boolean(busy)||description.trim().length<2}>
          <Search size={17} aria-hidden/> Find patterns
        </button>
        {busy && <><span role="status" className="corpus-working"><LoaderCircle size={17} aria-hidden className="studio-spinner"/>{busy}…</span>
          <IconButton label="Cancel corpus request" onClick={()=>active.current?.abort()}><X aria-hidden/></IconButton></>}
      </div>
    </form>
    {error && <p className="corpus-note" role="alert">{error}</p>}

    {draft && <section ref={draftCard} className="corpus-card corpus-draft" aria-label="Generated draft">
      <div className="corpus-card-top"><div><p className="corpus-caption">FreeSewing draft · {draft.referenceId}</p>
        <h3>{draft.title}</h3></div>
        {downloadUrl && <a href={downloadUrl} className="corpus-action corpus-primary" download={'draft-'+draft.referenceId+'.svg'}>
          <Download size={16} aria-hidden/> Download drafted SVG</a>}
      </div>
      <p><strong>{draft.comparison.similarity===null?'Unavailable':round(draft.comparison.similarity)+'%'}</strong> pattern similarity · {
        round(draft.comparison.coverage*100)}% evidence coverage · {draft.pieceCount} templates</p>
      <p className="corpus-caption">{draft.pieces.join(', ')}{draft.parameters.sizePercent!==undefined ?
        ' · '+draft.parameters.sizePercent+'% author scale' : draft.parameters.profile ? ' · '+draft.parameters.profile : ''}</p>
      {draft.adjustments.map(note=><p className="corpus-note" key={note}>{note}</p>)}
      {downloadUrl && <details className="corpus-details">
        <summary>Preview the print sheet</summary>
        <img className="corpus-print-preview" src={downloadUrl} alt={'Printed cutting pieces for '+draft.title}/>
      </details>}
      <details className="corpus-details">
        <summary>Similarity breakdown</summary>
        <ul className="corpus-facts">{Object.entries(draft.comparison.scores).map(([key,value])=>
          <li key={key}>{metricNames[key]} · {value===null?'Unavailable':round(value)+'%'}</li>)}</ul>
      </details>
      <p className="studio-subtle">Print the metric SVG at actual size. Check the author’s construction guide and make a test sample for fit.</p>
    </section>}

    {results && <section className="corpus-results" aria-label="Corpus matches">
      <div className="corpus-heading">
        <div><h3>{results.matches.length ? 'Closest patterns' : 'No close patterns found'}</h3>
          <p className="studio-subtle">{results.matches.length
            ? 'Text match measures relevance to your description. Draft comparisons use available geometry and construction evidence.'
            : 'Try the object’s common name and its most important feature.'}</p></div>
      </div>
      {results.matches.length>0 && <div className="corpus-ai">
        <div className="corpus-actions">
          {providers.map(provider=><button type="button" className="corpus-action" key={provider} disabled={Boolean(busy)}
            onClick={()=>explain(provider)}><Sparkles size={16} aria-hidden/> Ask {providerNames[provider]}</button>)}
        </div>
        {providers.length===0 && <p className="corpus-caption">AI explanations are available with existing provider access.</p>}
        {providers.length>0 && <p className="corpus-caption">Asking AI sends your description and a small set of pattern facts to the selected provider.</p>}
        {assistance && assistProvider && <div className="corpus-facts" aria-label={providerNames[assistProvider]+' explanation'}>
          <strong>{providerNames[assistProvider]} · {assistance.status==='low_confidence'?'Low confidence':
            assistance.status==='adaptation'?'Supported adaptation':'Evidence for '+assistance.referenceId}</strong>
          <ul>{assistance.statements.map(statement=><li key={statement}>{statement}</li>)}</ul>
        </div>}
      </div>}
      <div className="corpus-list">{results.matches.map(match=><PatternResult key={results.runId+match.id} match={match}
        busy={Boolean(busy)} emphasized={assistance?.referenceId===match.id} onDraft={build}/>)}</div>
    </section>}
    {recent.length>0 && <details className="corpus-details corpus-recent">
      <summary>Recent activity</summary>
      <ul className="corpus-facts">{recent.map(row=><li key={row.id}>
        {row.action} · {row.detail} <small title={row.id}>{new Date(row.at).toLocaleString()}</small>
      </li>)}</ul>
    </details>}
  </section>;
}
