import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Box,BookOpen,Check,ChevronDown,Download,FolderOpen,History,Layers,Menu,MessageCircle,Palette,PanelLeftClose,PanelLeftOpen,Plus,Redo2,Scissors,Search,Settings2,Shuffle,Undo2,Upload,X} from 'lucide-react';
import {useStudioAccount} from '../components/AccountGate';
import {AccountMenu} from '../components/AccountMenu';
import {Object3DViewer} from '../components/Object3DViewer';
import {IconButton,StudioSheet} from '../components/StudioControls';
import {PatternMark} from '../components/PatternLoading';
import {useDesignService} from '../hooks/useDesignService';
import {libraryWorkspace,listPatterns,savePattern,importPattern} from '../local/library';
import {readProjectFile} from '../local/libraryFormat';
import {runDraftJob} from '../local/draftClient';
import {exportBlockers} from '../utils/exportReadiness';
import {downloadTextFile} from '../utils/patternExporter';
import {renderAssemblyPreview} from '../utils/assemblyPreview';
import type {UniversalPatternBundle as Pattern, UnitSystem} from '../types/pattern';
import {conceptOf} from './construct';
import {Adjust} from './Adjust';
import {Composer,type ComposerEntry} from './Composer';
import {Make,type MakeMode} from './Make';
import {design,draftSummary,type Change,type Order} from './session';
import {localDesign} from './localDesign';
import type {Revision,Provider} from './contract';
import './atelier.css';

const options=[
  {name:'Octopus',text:'An orange octopus plush, 12 inches tall'},
  {name:'Gown',text:'An ivory wedding dress inspired by the Rocky Mountains'},
  {name:'Bomber',text:'A cinnamon brown bomber jacket'},
  {name:'Tote',text:'A lined sage tote bag with a pocket'},
];
const modes=[
  ['3d','Assembly',Box],['pattern','Pattern',Scissors],['materials','Supplies',Layers],
  ['sew','Sew',BookOpen],['print','Print',Download],
] as const;
type View='3d'|MakeMode;
type Panel='projects'|'chat'|'adjust'|'menu'|'compare'|'options'|null;
const titleFor=(p:Provider|null)=>p==='openai'?'OpenAI':p==='anthropic'?'Claude':'On device';
const textEntry=(text:string):ComposerEntry=>({text,photos:[]});

function Stage({item,selected,select}:{item:Pattern;selected:string|null;select:(key:string|null)=>void}){
  const [pose,setPose]=useState<'relaxed'|'construction'>('relaxed');
  return <Object3DViewer atelier pattern={item} selectedPieceKey={selected} onSelectPiece={select} pose={pose} onPoseChange={setPose}/>;
}
function Evidence({item}:{item:Pattern}){
  const m=item.atelier,spec=item.draftSpec;
  return <details className="at-evidence"><summary>Design notes <ChevronDown size={15}/></summary>
    {spec&&<><p>{spec.targetDimensionsSummary}</p><p>{spec.additionalNotes}</p></>}
    {m?.observations.map((t,i)=><p key={i}>{t}</p>)}
    {m?.assumptions.map((t,i)=><p key={i}>{t}</p>)}
    {m?.repairs.map((t,i)=><p key={i}>{t}</p>)}
    {m?.check&&<p>Visual review · {m.check.note}</p>}
    {m?.source&&<p>Created with {m.model??(m.source==='drawing'?'your outline':m.source==='editor'?'manual adjustments':'on-device drafting')}</p>}
    <p>Digital pattern and approximate assembly. Check the scale and make a sample before cutting final fabric.</p>
  </details>;
}
function Review({item}:{item:Pattern}){
  const img=useMemo(()=>renderAssemblyPreview(item),[item]);
  return <figure>{img&&<img alt={'Assembly of '+item.title} src={img}/>}<figcaption>
    <b>{item.title}</b><p>{draftSummary(item)}</p>
    <p>{item.draftSpec?.targetDimensionsSummary}</p>
    <ul>{item.techPack.materials.map(({item,quantity},i)=><li key={i}>{item} · {quantity}</li>)}</ul></figcaption></figure>;
}
function Transcript({turns,item}:{turns:Revision['turns'];item?:Pattern}){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(ref.current)ref.current.scrollTop=ref.current.scrollHeight},[turns]);
  return <div className="at-thread" ref={ref} aria-live="polite">
    {turns.map(({by,text},i)=><p key={i} className={'at-'+by}>{text}</p>)}
    {item&&<Evidence item={item}/>}
  </div>;
}

export default function Atelier(){
  const account=useStudioAccount(), workspace=libraryWorkspace(account);
  const service=useDesignService();
  const providers=service.providers.filter((p):p is Provider=>p!=='cloudflare');
  const [choice,choose]=useState<Provider|'device'|undefined>();
  const provider=choice==='device'?null:providers.find(p=>p===choice)??providers[0]??null;
  const [units,unit]=useState<UnitSystem>('in');
  const [panel,open]=useState<Panel>(null);
  const [library,files]=useState<Pattern[]>([]);
  const [item,show]=useState<Pattern>();
  const [selected,select]=useState<string|null>(null);
  const [mode,setMode]=useState<View>('3d');
  const [turns,talk]=useState<Revision['turns']>([]);
  const [error,warn]=useState(''), [status,progress]=useState('');
  const [retry,setRetry]=useState<Order>();
  const [resume,restore]=useState<ComposerEntry>();
  const currentOrder=useRef<Order|undefined>(undefined);
  const [expanded,expand]=useState(true);
  const [sample,cycle]=useState(0);
  const [demo,setDemo]=useState<Pattern>();
  const [redo,setRedo]=useState<Pattern[]>([]);
  const [viewport,resize]=useState(()=>window.visualViewport?.height??window.innerHeight);
  const running=useRef<AbortController|null>(null);
  const file=useRef<HTMLInputElement>(null);
  const previous=library.find(p=>p.id===item?.atelier?.parent);
  const busy=!!status;
  const close=()=>open(null);
  const load=useCallback((p:Pattern|undefined)=>{
    running.current?.abort();running.current=null;
    talk(p?.atelier?.turns??[]);show(p);if(p)unit(p.unitSystem);
    select(null);progress('');warn('');setMode('3d');open(null);setRetry(undefined);restore(undefined);currentOrder.current=undefined;
  },[]);
  const pick=(p?:Pattern)=>{load(p);setRedo([]);expand(true)};
  useEffect(()=>{
    let disposed=false;
    void listPatterns(workspace).then(v=>{if(!disposed)files(v)}).catch(()=>{if(!disposed)warn('The device library is unavailable. Download a project file to keep a copy.')});
    const sync=()=>resize(window.visualViewport?.height??window.innerHeight);
    window.visualViewport?.addEventListener('resize',sync);
    window.addEventListener('resize',sync);
    return ()=>{disposed=true;running.current?.abort();running.current=null;window.visualViewport?.removeEventListener('resize',sync);window.removeEventListener('resize',sync)};
  },[workspace]);
  useEffect(()=>{
    if(item)return;
    const controller=new AbortController();
    setDemo(undefined);
    void (async()=>{
      const spec=localDesign(options[sample].text,undefined,units);
      const p=await runDraftJob({type:'draft',spec},controller.signal);
      if(!controller.signal.aborted&&!exportBlockers(p).length)setDemo(p);
    })().catch(()=>{if(!controller.signal.aborted)setDemo(undefined)});
    return ()=>controller.abort();
  },[sample,!!item,units]);
  function keep(p:Pattern){
    files(l=>[p,...l.filter(t=>t.id!==p.id)]);
    void savePattern(p,workspace).catch(()=>warn('Keep this revision by downloading the project. Device storage is unavailable.'));
  }
  async function run(order:Order){
    if(running.current)return;
    close();warn('');setRetry(undefined);currentOrder.current=order;restore(undefined);progress('Preparing your project…');
    const job=new AbortController();
    running.current=job;
    try{
      const result=await design(order,job.signal,value=>{if(running.current===job)progress(value)});
      job.signal.throwIfAborted();
      if(result.pattern){
        show(result.pattern);keep(result.pattern);select(null);setMode('3d');setRedo([]);
      }else if(item&&window.innerWidth<800)open('chat');
      talk(result.turns);expand(true);
    }catch(err){
      if(!job.signal.aborted){
        const message=err instanceof Error ? err.message:'Could not complete this draft.';
        warn(message.length>350?'Check the size and proportions. This combination could not be sewn as drawn.':message);
        setRetry(order);if(!order.edit)restore(order.entry);
      }
    }finally{if(running.current===job){running.current=null;currentOrder.current=undefined;progress('')}}
  }
  const submit=(entry:ComposerEntry,edit?:Change)=>void run({entry,prior:item,turns,provider,edit,units});
  function cancel(){
    const job=currentOrder.current;
    running.current?.abort();running.current=null;currentOrder.current=undefined;
    if(job&&!job.edit)restore(job.entry);
    progress('');warn('');
  }
  const composer=(compact:boolean)=><Composer key={item?.id??'home'} resume={resume} compact={compact} busy={busy} onCancel={cancel} onSubmit={submit}
    provider={provider} voice={!!service.status.transcriptionAvailable} placeholder={item?'Describe a change or ask about this design…':'Describe your idea or add a reference…'}/>;
  const providerSwitch=<button className="at-textlink" type="button" onClick={()=>open('options')} title="Designer and units">
    {titleFor(provider)} · {units}<ChevronDown size={13}/></button>;
  const errorPanel=error&&<div className="at-error" role="alert"><p>{error}</p><div>
    {retry&&!retry.entry.photos.length&&<button onClick={()=>void run(retry)}>Retry</button>}
    {retry?.provider&&!retry.entry.photos.length&&!retry.edit&&<button onClick={()=>void run({...retry,provider:null})}>Try on device</button>}
    <button onClick={()=>{warn('');setRetry(undefined)}}>Dismiss</button></div></div>;
  const pending=busy&&<div className="at-pending" role="status"><PatternMark animated/><span>{status}</span><IconButton label="Cancel design" onClick={cancel}><X/></IconButton></div>;
  const newDesign=()=>pick(undefined);
  const home=!item;
  const revise=()=>submit(textEntry('Make a different one. Keep my confirmed measurements and change the silhouette and construction.'));
  const revisionTools=<div className="at-tools">
    <IconButton label="Undo revision" disabled={!previous||busy} onClick={()=>{if(previous&&item){setRedo(a=>[item,...a]);load(previous)}}}><Undo2/></IconButton>
    <IconButton label="Redo revision" disabled={!redo.length||busy} onClick={()=>{load(redo[0]);setRedo(redo.slice(1))}}><Redo2/></IconButton>
    <IconButton label="Compare revisions" disabled={!previous||busy} onClick={()=>open('compare')}><History/></IconButton>
    <IconButton label="Fit & fabric" disabled={!item?.draftSpec||busy} onClick={()=>open('adjust')}><Settings2/></IconButton>
    <IconButton label="Make a different one" disabled={busy} onClick={revise}><Shuffle/></IconButton>
  </div>;
  return <div className="atelier" style={{height:viewport}} data-home={home} data-chat={expanded}>
    <header className="at-mast">
      <div><IconButton label="Studio menu" onClick={()=>open('menu')}><Menu/></IconButton>
        <button type="button" className="at-brand" onClick={newDesign} aria-label="Pattern Engine home"><PatternMark/> <b>Pattern Engine</b></button></div>
      {item&&<div className="at-heading"><strong>{item.title}</strong></div>}
      <div className="at-end">
        {item&&<IconButton label="New project" onClick={newDesign}><Plus/></IconButton>}
        <IconButton label="My projects" onClick={()=>open('projects')}><FolderOpen/></IconButton>
        <AccountMenu/>
      </div>
    </header>
    {home?<main className="at-start">
      <div className="at-start-left">
        <h1>What would you <br/>like to <em>sew?</em></h1>
        {!!turns.length&&<Transcript turns={turns}/>}
        {pending}{errorPanel}{composer(false)}
        <div className="at-foot">{providerSwitch}<button className="at-textlink" onClick={()=>open('projects')}><FolderOpen size={15}/> My projects</button></div>
      </div>
      <section aria-label="Explore a sample pattern" className="at-example">
        <div className="at-example-view">
          {demo?<Stage item={demo} selected={null} select={()=>{}}/>:<div className="at-wait"><PatternMark animated/></div>}
        </div>
        <footer><IconButton label="Previous example" tip="above" onClick={()=>cycle((sample+options.length-1)%options.length)}><ArrowLeft/></IconButton>
          <button className="at-open" disabled={busy||!demo} onClick={()=>{
            if(!demo)return;
            const p={...demo,id:crypto.randomUUID()};
            p.atelier={version:1,project:crypto.randomUUID(),source:'device',turns:[{by:'maker',text:options[sample].text},
              {by:'studio',text:'Here’s a sample to work from. Adjust the measurements or tell me what you’d like to change.'}],
              current:conceptOf(p.draftSpec),locks:p.draftSpec?.cloudDesign?.locks??{},observations:[],repairs:[],assumptions:[]};
            keep(p);pick(p);
          }}>Open {options[sample].name.toLowerCase()} sample <ArrowRight size={15}/></button>
          <IconButton label="Next example" tip="above" onClick={()=>cycle((sample+1)%options.length)}><ArrowRight/></IconButton></footer>
      </section>
    </main>:<main className="at-project">
      <div className="at-row"><div className="at-desk">
        <IconButton label={expanded?'Hide conversation':'Show conversation'} onClick={()=>expand(!expanded)}>{expanded?<PanelLeftClose/>:<PanelLeftOpen/>}</IconButton>
        <span>{draftSummary(item)}</span></div>
        <nav aria-label="Workspace">{modes.map(([id,label,Icon])=><button key={id} type="button" aria-label={label} title={label} aria-current={id===mode?'page':undefined} onClick={()=>setMode(id)}>
          <Icon size={17}/><span>{label}</span></button>)}</nav>
        {revisionTools}
      </div>
      <div className="at-work">
        <section className="at-surface" aria-label={item.title}>
          {mode==='3d'?<Stage item={item} selected={selected} select={select}/>:<Make pattern={item} selected={selected} onSelect={select} provider={provider} mode={mode} onView3D={()=>setMode('3d')}/>}
          {pending}
        </section>
        {errorPanel}
        <aside className="at-collab">
          <div className="at-desktop-chat"><Transcript turns={turns} item={item}/></div>
          <div className="at-mobile-chat"><button onClick={()=>open('chat')}><MessageCircle size={17}/><span>{turns.at(-1)?.text||'Project notes'}</span><ChevronDown size={14}/></button>
            <IconButton label="Mobile fit & fabric" tip="above" onClick={()=>open('adjust')} disabled={busy||!item.draftSpec}><Palette/></IconButton>
          </div>
          {composer(true)}
          <div className="at-foot">{providerSwitch}<small><Check size={14}/> Saved locally</small></div>
        </aside>
      </div>
    </main>}
    {panel==='chat'&&<StudioSheet className="at-dialog" title="Conversation" onClose={close}
      footer={<>{revisionTools}{providerSwitch}</>}><Transcript item={item} turns={turns}/></StudioSheet>}
    {panel==='adjust'&&item&&<Adjust pattern={item} cancel={close} apply={value=>submit(textEntry('Update my fit and fabric'),value)}/>}
    {panel==='compare'&&item&&previous&&<StudioSheet className="at-dialog at-compare" title="Compare revisions" onClose={close}>
      <div><Review item={previous}/><Review item={item}/></div><Evidence item={item}/>
    </StudioSheet>}
    {panel==='projects'&&<StudioSheet className="at-dialog" title="My projects" onClose={close} footer={<>
      <small>Saved in this browser</small><button className="at-button" onClick={()=>file.current?.click()}><Upload size={15}/> Import JSON</button></>}>
      {!library.length&&<p>Your designs and revisions will appear here.</p>}
      {library.map(p=><div className="at-file" key={p.id}>
        <button type="button" onClick={()=>pick(p)}><i style={{backgroundColor:p.primaryColor}}/><span><b>{p.title}</b>
        <small>{new Date(p.createdAt).toLocaleString()} · {p.pieces.length} templates</small></span></button>
        <IconButton label={'Download project '+p.title} onClick={()=>downloadTextFile(p.title.replace(/[^a-z0-9_-]/gi,'-')+'.json',JSON.stringify(p),'application/json')}><Download/></IconButton>
      </div>)}
    </StudioSheet>}
    {panel==='menu'&&<StudioSheet title="Studio menu" onClose={close} className="at-dialog">
      <div className="at-links">
        <button onClick={newDesign}><Plus/> New project</button>
        <button onClick={()=>open('projects')}><FolderOpen/> My projects</button>
        <button onClick={()=>open('options')}><Settings2/> Designer and units</button>
        <a href="/?workspace=references"><Search/> Browse reference patterns</a>
        <a href="/?workspace=draft"><Scissors/> Advanced drafting studio</a>
      </div>
    </StudioSheet>}
    {panel==='options'&&<StudioSheet title="Designer and units" className="at-dialog" onClose={close}>
      <h3>Designer</h3>
      <div className="at-units">
        {providers.map(p=><button key={p} aria-pressed={provider===p} onClick={()=>choose(p)}>{titleFor(p)}</button>)}
        <button aria-pressed={!provider} onClick={()=>choose('device')}>On device</button>
      </div>
      <p>{provider?'The designer receives your messages, project measurements and assembled views. Photos require your permission.':
        'On-device drafting includes drawn shapes and supported constructions. Photo interpretation and open-ended AI design require an account with provider access.'}</p>
      {service.status.pausedProviders.length>0&&<p>Paused for billing · {service.status.pausedProviders.map(titleFor).join(', ')}</p>}
      <h3>Measurements</h3><div className="at-units">{(['in','cm','mm'] as const).map(u=><button key={u} aria-pressed={u===units} onClick={()=>unit(u)}>{u}</button>)}</div>
    </StudioSheet>}
    <input hidden type="file" ref={file} accept="application/json,.json" onChange={e=>{
      const f=e.target.files?.[0];e.target.value='';if(!f)return;close();
      void readProjectFile(f).then(async p=>{
        const blockers=exportBlockers(p);if(blockers.length)throw Error('This project needs further editing. Open it in the advanced drafting studio.');
        const saved=await importPattern(p,workspace);files(l=>[saved,...l]);pick(saved);
      }).catch(e=>warn((e as Error).message));
    }}/>
  </div>;
}
