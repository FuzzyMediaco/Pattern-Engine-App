import {ConstructionHold,retryOrder,recoverFollowup} from '../engineering/recovery';
import {rememberJob,forgetJob,interruptedJob} from '../engineering/checkpoint';
import {issueCode,lessonIssue} from '../stitch/issue';
import {refreshGuide,reissuedGuide} from '../engineering/reissue';
import {projectRecord} from '../engineering/project';
import {EngineeringNotes,MethodLibrary} from '../engineering/MethodLibrary';
import {inventory,mayWriteProject} from '../stitch/assurance';
import {mountedPort,portHelp,carrier} from '../stitch/requirements';
import {Mechanism} from './Mechanism';
import {portableProject,resumeImported,workReview,pocketAdvice,pocketChoices,windowConflict,liningQuestion} from '../stitch/continuity';
import {impact,physicalChanged,reportPocket} from '../stitch/progress';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Play, PencilLine,SquareDashed,Split,ArrowLeft,ArrowRight,Box,BookOpen,Check,ChevronDown,Download,FolderOpen,History,Layers,Menu,MessageCircle,Palette,Maximize2,Minimize2,Plus,Redo2,Scissors,Search,Settings2,Shuffle,Undo2,Upload,X} from 'lucide-react';
import {useStudioAccount} from '../components/AccountGate';
import {AccountMenu} from '../components/AccountMenu';
import {Object3DViewer} from '../components/Object3DViewer';
import {IconButton,StudioSheet} from '../components/StudioControls';
import {PatternMark} from '../components/PatternLoading';
import {useDesignService} from '../hooks/useDesignService';
import {libraryWorkspace,libraryTitle,listPatterns,savePattern,importPattern} from '../local/library';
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

function clearLessonLink(next?:Pattern) {
  const issue=lessonIssue(location.hash);
  if(issue!==undefined&&(!next||issue!==issueCode(next)))
    history.replaceState(history.state,'',location.pathname+location.search);
}

const examples=[
  {name:'Octopus',text:'An orange octopus plush, 12 inches tall'},
  {name:'Gown',text:'An ivory wedding dress inspired by the Rocky Mountains'},
  {name:'Bomber',text:'A cinnamon brown bomber jacket'},
  {name:'Tote',text:'A lined sage tote bag with a pocket'},
  {name:'Trousers',text:'Flowing maternity trousers with an adjustable band for a beginner'},
  {name:'Pocket',text:'A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket'},
  {name:'Daypack',text:'A lined backpack with a USB-C route and removable power bank'},
  {name:'Organizer',text:'A diaper bag with an insulated bottle sleeve and removable divider'},
];
const modes=[
  ['3d','Assembly',Box],['pattern','Pattern',Scissors],['materials','Supplies',Layers],
  ['sew','Sew',BookOpen],['print','Print',Download],
] as const;
type View='3d'|MakeMode;
type Panel='methods'|'projects'|'chat'|'adjust'|'menu'|'compare'|'options'|'work'|'pocket'|'replacement'|null;
const titleFor=(p:Provider|null)=>p==='openai'?'OpenAI':p==='anthropic'?'Claude':'On device';
const textEntry=(text:string):ComposerEntry=>({text,photos:[]});

function Stage({item,selected,select,onShowPattern}:{onShowPattern?:()=>void;item:Pattern;selected:string|null;select:(key:string|null)=>void}){
  const [pose,setPose]=useState<'relaxed'|'construction'>('relaxed');
  return <Object3DViewer atelier onShowPattern={onShowPattern} pattern={item} selectedPieceKey={selected} onSelectPiece={select} pose={pose} onPoseChange={setPose}/>;
}
function Evidence({item}:{item:Pattern}){
  const m=item.atelier,spec=item.draftSpec;
  const record=useMemo(()=>projectRecord(item),[item]);
  return <details className="at-evidence"><summary>Design notes <ChevronDown size={15}/></summary>
    {spec&&<><p>{spec.targetDimensionsSummary}</p><p>{spec.additionalNotes}</p></>}
    {m?.observations.map((t,i)=><p key={i}>{t}</p>)}
    {m?.assumptions.map((t,i)=><p key={i}>{t}</p>)}
    {m?.repairs.map((t,i)=><p key={i}>{t}</p>)}
    {m?.check&&<p>Visual review · {m.check.note}</p>}
    {m&&<EngineeringNotes record={m}/>}
    {record&&<details className="at-trace"><summary>Construction record · {record.issue}</summary>
      <p>{record.parts.reduce((n,c)=>n+c.quantity,0)} physical cuts · {record.state==='working'?'Working draft':'Digital draft'}</p>
      {record.items&&record.items.length>1&&record.items.map((i,n)=><div key={i.anchor}>Item {n+1} · {i.copies.length} cuts · {item.pieces.find(p=>p.pieceKey===i.anchor.split('#')[0])?.name}</div>)}
      {record.checks?.map((c,n)=><div key={n}>{c.part} · {c.kind} · {c.fromMm}–{c.toMm} mm · {c.clearanceMm} mm clearance</div>)}
      {record.measurements.filter(d=>d.locked).map(d=><div key={d.id}>{d.id.replace('body/','')} · {d.target} mm · confirmed</div>)}
      {record.parts.map(q=>{
        const ref=record.evidence.find(e=>e.requirement==='cut/'+q.id);
        return <p key={q.id}><b>{item.pieces.find(piece=>piece.pieceKey===q.id)?.name}</b> · {q.quantity} × {q.material}
          {ref&&<><br/>{ref.joins.length} joins {ref.actions.length?' · Steps '+ref.actions.join(', '):''}</>}</p>
      })}
      {record.history.map(({phase,result},i)=><div key={i}>{phase} · {result}</div>)}
    </details>}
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
  const writeV2=mayWriteProject(import.meta.env.VITE_STITCH_WRITES,account.account?.role);
  const options=writeV2?examples:examples.slice(0,4);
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
  const [autoPlay,play]=useState(false);
  const [working,setWorking]=useState<Pattern>();
  const [composerEpoch,bumpComposer]=useState(0);
  const [interrupted,resumeLater]=useState<Order>();
  const blocked=useMemo(()=>item?exportBlockers(item):[],[item]);
  const navigate=(value:View)=>{play(false);setMode(value)};
  const [turns,talk]=useState<Revision['turns']>([]);
  const [error,warn]=useState(''), [status,progress]=useState('');
  const carry=useRef<{provider:Order['provider'];parent?:string;data:NonNullable<Order['carry']>}|undefined>(undefined);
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
  const previous=library.find(p=>p.id===item?.atelier?.parent && (!p.atelier || p.atelier.project===item?.atelier?.project));
  const [candidate,propose]=useState<{pattern:Pattern;warning:string}>();
  const [progressVersion,updateProgress]=useState(0);
  const [unsaved,markUnsaved]=useState(new Set<string>());
  const currentImport=useRef(0);
  const busy=!!status;
  const review=useMemo(()=>item?workReview(item,workspace):'',[item,workspace,progressVersion]);
  const pendingPocket=turns.at(-1)?.by==='studio' && turns.at(-1)?.text===liningQuestion;
  const workRows=panel==='work'&&item?impact(item,workspace):[];
  useEffect(()=>{
    const update=()=>updateProgress(n=>n+1);
    window.addEventListener(physicalChanged,update);
    window.addEventListener('storage',update);
    return ()=>{window.removeEventListener(physicalChanged,update);window.removeEventListener('storage',update)};
  },[]);
  const close=()=>open(null);
  const load=useCallback((p:Pattern|undefined)=>{
    if(p)clearLessonLink(p);
    running.current?.abort();running.current=null;currentImport.current++;propose(undefined);
    bumpComposer(n=>n+1);carry.current=undefined;play(false);setWorking(undefined);resumeLater(undefined);talk(p?.atelier?.turns??[]);show(p);if(p)unit(p.unitSystem);
    select(null);progress('');warn('');setMode('3d');open(null);setRetry(undefined);restore(undefined);currentOrder.current=undefined;
  },[]);
  const pick=(p?:Pattern)=>{forgetJob(workspace);load(p);setRedo([]);expand(true)};
  useEffect(()=>{
    let disposed=false;
    function readLibrary(){
      const code=lessonIssue(location.hash);
      const token=currentImport.current;
      void listPatterns(workspace).then(v=>{
        if(disposed)return;
        files(current=>[...current,...v.filter(p=>!current.some(c=>c.id===p.id))]);
        if(running.current||token!==currentImport.current||code!==lessonIssue(location.hash))return;
        if(code===null)warn('This sewing guide link is incomplete or invalid. Open the link in the matching PDF again.');
        else if(code){
          const found=v.find(p=>issueCode(p)===code&&!exportBlockers(p).length);
          if(found){load(found);setMode('sew')}
          else warn('Open this project on the device where it was saved, or import its matching project file first.');
        }else resumeLater(interruptedJob(workspace,v));
      }).catch(()=>{if(!disposed&&token===currentImport.current)warn('The device library is unavailable. Download a project file to keep a copy.')});
    }
    function followGuide(){
      if(lessonIssue(location.hash)===undefined)return;
      if(running.current){
        clearLessonLink();warn('Finish this draft, then open the sewing guide link again.');return;
      }
      // A fragment change can stay in this tab. Drop the previous lesson
      // immediately, even if the requested issue is missing or inaccessible.
      load(undefined);setRedo([]);expand(true);readLibrary();
    }
    readLibrary();
    window.addEventListener('hashchange',followGuide);
    const sync=()=>resize(window.visualViewport?.height??window.innerHeight);
    window.visualViewport?.addEventListener('resize',sync);
    window.addEventListener('resize',sync);
    return ()=>{disposed=true;currentImport.current++;running.current?.abort();running.current=null;window.removeEventListener('hashchange',followGuide);window.visualViewport?.removeEventListener('resize',sync);window.removeEventListener('resize',sync)};
  },[workspace,load]);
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
    markUnsaved(ids=>new Set(ids).add(p.id));
    void savePattern(p,workspace).then(()=>markUnsaved(ids=>{const next=new Set(ids);next.delete(p.id);return next})).catch(()=>warn('Keep this revision by downloading the project. Device storage is unavailable.'));
  }
  function response(text:string,reply:string){
    const next=[...turns,{by:'maker' as const,text:text.slice(0,1500)},{by:'studio' as const,text:reply}].slice(-30);
    talk(next);expand(true);
    if(item?.atelier){
      const updated={...item,atelier:{...item.atelier,turns:next}};
      show(updated);keep(updated);
    }
  }
  function applyRevision(next:Pattern){
    clearLessonLink(next);
    play(false);setWorking(undefined);show(next);keep(next);select(null);setMode('3d');setRedo([]);propose(undefined);
  }
  function downloadProject(p:Pattern){
    try{downloadTextFile(p.title.replace(/[^a-z0-9_-]/gi,'-')+'.json',JSON.stringify(portableProject(p,workspace)),'application/json')}
    catch{
      const {work:_,...pattern}=p;
      downloadTextFile(p.title.replace(/[^a-z0-9_-]/gi,'-')+'-design-only.json',JSON.stringify(pattern),'application/json');
      close();warn('Progress could not be read. The downloaded project contains the design only.');
    }
  }
  async function run(order:Order){
    if(running.current)return;
    if(!writeV2&&order.prior?.atelier?.version===2){
      warn('This project is open for reading. You can review the saved issue and download it. New revisions are paused.');return;
    }
    order={...order,id:order.id??crypto.randomUUID(),workspace};
    resumeLater(undefined);rememberJob(order);
    currentImport.current++;propose(undefined);close();warn('');setRetry(undefined);currentOrder.current=order;restore(undefined);progress('Preparing your project…');
    const job=new AbortController();
    running.current=job;
    try{
      const result=await design({...order,workspace},job.signal,value=>{if(running.current===job)progress(value)});
      job.signal.throwIfAborted();
      forgetJob(workspace,order.id);
      carry.current=result.carry&&(result.carry.observations.length||Object.keys(result.carry.locks).length)
        ?{provider:order.provider,parent:result.fresh?undefined:item?.id,data:result.carry}:undefined;
      if(result.working){
        const w=result.working;
        keep(w);
        if(!item){clearLessonLink();show(w);select(null);setMode('3d')}
        else setWorking(w);
      }else if(result.pattern){
        if(!writeV2&&result.pattern.atelier?.version===2){
          warn('This design uses a construction in private testing. Your previous project is unchanged.');return;
        }
        const warning=order.prior&&windowConflict(order.prior,result.pattern,workspace,order.entry.text);
        if(warning){
          propose({pattern:result.pattern,warning});open('replacement');return;
        }
        applyRevision(result.pattern);
      }else {
        if(result.fresh){
          clearLessonLink();
          show(undefined);setWorking(undefined);select(null);play(false);setMode('3d');setRedo([]);
        }else if(item?.atelier){
          const active={...item,atelier:{...item.atelier,turns:result.turns}};
          show(active);keep(active);
        }
        if(!result.fresh&&item&&window.innerWidth<800)open('chat');
      }
      talk(result.turns);expand(true);
    }catch(err){
      if(!job.signal.aborted){
        const message=err instanceof Error ? err.message:'Could not complete this draft.';
        warn(message.length>350?'Check the size and proportions. This combination could not be sewn as drawn.':message);
        if(err instanceof ConstructionHold)forgetJob(workspace,order.id);
        setRetry(retryOrder(order,err,library));if(!order.edit)restore(order.entry);
      }
    }finally{if(running.current===job){running.current=null;currentOrder.current=undefined;progress('')}}
  }
  // Never replace a maker's archived issue. A repaired guide gets a new
  // project entry only after the current compiler, cuts and assembly agree.
  async function reopen(p:Pattern,token:number,importing:boolean){
    if(currentImport.current!==token||running.current)return;
    const oldProblems=exportBlockers(p);
    const job=new AbortController();
    running.current=job;
    try{
      let updated:Pattern|undefined;
      if(oldProblems.length&&p.atelier?.record?.state!=='working'){
        if(p.draftSpec?.componentDesign?.drafting){
          progress('Rechecking the saved pieces and seams…');
          updated=await refreshGuide(p,spec=>runDraftJob({type:'draft',spec},job.signal));
          if(currentImport.current!==token||job.signal.aborted)return;
        }
        if(!updated&&importing)throw Error('I could not verify the saved cuts against the drafting instructions. Your original file is unchanged.');
      }
      if(!importing&&!updated){pick(p);return}
      const saved=await importPattern(updated??p,workspace);
      if(currentImport.current!==token||job.signal.aborted)return;
      const restored=resumeImported(saved,workspace);
      const requested=lessonIssue(location.hash);
      files(l=>[saved,...l]);pick(saved);
      const notices:string[]=updated?[reissuedGuide]:[];
      if(requested){
        if(!exportBlockers(saved).length&&requested===issueCode(saved))setMode('sew');
        else notices.push('This file does not match the guide for issue '+requested+'. I opened the imported design separately.');
      }
      if(saved.work&&!restored)notices.push('Existing progress was kept, or browser storage could not restore the included work.');
      if(notices.length)warn(notices.join(' '));
    }catch(e){
      if(currentImport.current===token&&!job.signal.aborted)warn((e as Error).message);
    }finally{
      if(running.current===job){running.current=null;progress('')}
    }
  }
  const submit=(entry:ComposerEntry,edit?:Change)=>{
    if(running.current)return;
    if(!edit&&!entry.sketch&&!entry.photos.length&&mountedPort(entry.text)){
      warn(portHelp);setRetry({entry,prior:item,turns,provider,units});restore(entry);return;
    }
    const advice=!edit&&!entry.sketch&&!entry.photos.length&&item?pocketAdvice(item,workspace,entry.text,!!pendingPocket):undefined;
    if(advice&&item){
      const saved=!advice.report || reportPocket(item,workspace,advice.report);
      const detail=saved?'':' I could not update the physical record. Check the current copy under Supplies.';
      warn('');setRetry(undefined);restore(undefined);propose(undefined);
      response(entry.text,advice.reply+detail);
      open(advice.ask?'pocket':window.innerWidth<=800?'chat':null);
      return;
    }
    const pending=carry.current;
    const context=pending&&pending.provider===provider&&pending.parent===item?.id&&!edit?pending.data:undefined;
    void run(recoverFollowup({entry,prior:item,selected:selected??undefined,turns,provider,edit,units,carry:context},retry));
  };
  function cancel(){
    const job=currentOrder.current;
    running.current?.abort();running.current=null;currentOrder.current=undefined;
    if(job)forgetJob(workspace,job.id);
    if(job&&!job.edit)restore(job.entry);
    progress('');warn('');
  }
  const composer=(compact:boolean)=><Composer privateContour={item?.atelier?.privateContour??(item?.atelier?.source==='drawing')} key={composerEpoch+"-"+(item?.id??'home')} resume={resume} compact={compact} busy={busy} onCancel={cancel} onSubmit={submit}
    provider={provider} voice={!!service.status.transcriptionAvailable} placeholder={item?'Describe a change or ask about this design…':'Describe your idea or add a reference…'}/>;
  const providerSwitch=<button className="at-textlink" type="button" onClick={()=>open('options')} title="Designer and units">
    {titleFor(provider)} · {units}<ChevronDown size={13}/></button>;
  const errorPanel=error&&<div className="at-error" role={error.startsWith(reissuedGuide)?'status':'alert'}><p>{error}</p><div>
    {retry&&error===portHelp&&(carrier(retry.entry.text)||retry.prior?.draftSpec?.cloudDesign?.proposal.shape.kind==='bag')&&
      <button onClick={()=>void run({...retry,entry:{...retry.entry,text:retry.entry.text+' Use a removable USB-C cable pass-through instead.'}})}>Use a removable cable</button>}
    {retry&&error!==portHelp&&!retry.entry.photos.length&&!retry.entry.shareTrace&&!retry.entry.sharePriorWith&&!retry.prior?.atelier?.privateContour&&retry.prior?.atelier?.source!=='drawing'&&<button onClick={()=>void run(retry)}>{retry.replan&&!retry.id?'Try another construction':'Retry'}</button>}
    {retry?.provider&&error!==portHelp&&!retry.entry.photos.length&&!retry.entry.shareTrace&&!retry.edit&&<button onClick={()=>void run({...retry,provider:null})}>Try on device</button>}
    <button onClick={()=>{warn('');setRetry(undefined)}}>Dismiss</button></div></div>;
  const pending=busy&&<div className="at-pending" role="status"><PatternMark animated/><span>{status}</span><IconButton label="Cancel design" onClick={cancel}><X/></IconButton></div>;
  const newDesign=()=>{clearLessonLink();pick(undefined)};
  const continueDesign=()=>{
    if(!interrupted)return;
    load(interrupted.prior);talk(interrupted.turns);unit(interrupted.units);choose(interrupted.provider??'device');void run(interrupted);
  };
  const home=!item;
  const revise=()=>submit(textEntry('Make a different one. Keep my confirmed measurements and change the silhouette and construction.'));
  const conversationToggle=<IconButton label={expanded?'Hide conversation':'Show conversation'}
    aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?<Maximize2/>:<Minimize2/>}</IconButton>;
  const revisionTools=<div className="at-tools">
    <IconButton label="Undo revision" disabled={!previous||busy} onClick={()=>{if(previous&&item){setRedo(a=>[item,...a]);load(previous)}}}><Undo2/></IconButton>
    <IconButton label="Redo revision" disabled={!redo.length||busy} onClick={()=>{load(redo[0]);setRedo(redo.slice(1))}}><Redo2/></IconButton>
    <IconButton label="Compare revisions" disabled={!previous||busy} onClick={()=>open('compare')}><History/></IconButton>
    <IconButton label="Fit & fabric" disabled={!item?.draftSpec||busy} onClick={()=>open('adjust')}><Settings2/></IconButton>
    <IconButton label="Make a different one" disabled={busy} onClick={revise}><Shuffle/></IconButton>
  </div>;
  return <div className="atelier" style={{height:viewport}} data-home={home} data-chat={expanded}>
    <header className="at-mast">
      <div className="at-identity">
        <IconButton label="Studio menu" onClick={()=>open('menu')}><Menu/></IconButton>
        <button type="button" className="at-brand" onClick={newDesign} aria-label="Pattern Engine home"><PatternMark intro/>{home&&<b>Pattern Engine</b>}</button>
        {item&&<div className="at-heading">
          <strong title={item.title}>{item.title}</strong>
          <small>{draftSummary(item)}</small>
        </div>}
      </div>
      {item&&<div className="at-row">
        <nav aria-label="Workspace">{modes.map(([id,label,Icon])=><button key={id} type="button" aria-label={label} title={label} aria-current={id===mode?'page':undefined} disabled={!!blocked.length&&(id==='print'||id==='sew')} onClick={()=>navigate(id)}>
          <Icon size={17}/><span>{label}</span></button>)}</nav>
        {revisionTools}
      </div>}
      <div className="at-end">
        {item&&<>{conversationToggle}<IconButton label="New project" onClick={newDesign}><Plus/></IconButton></>}
        <IconButton label="My projects" onClick={()=>open('projects')}><FolderOpen/></IconButton>
        <AccountMenu/>
      </div>
    </header>
    {home?<main className="at-start">
      <div className="at-start-left">
        <h1>What would you <br/>like to <em>sew?</em></h1>
        {!!turns.length&&<Transcript turns={turns}/>}
        {interrupted&&!busy&&<div className="at-error"><p>Continue your last draft?</p><div>
          <button onClick={continueDesign}>Resume with {titleFor(interrupted.provider)}</button>
          <button onClick={()=>{forgetJob(workspace);resumeLater(undefined)}}>Dismiss</button>
        </div></div>}
        {pending}{errorPanel}{composer(false)}
        <div className="at-foot">{providerSwitch}
          {library.length>0&&<button className="at-textlink at-resume" disabled={busy} onClick={()=>void reopen(library[0],++currentImport.current,false)}>
            <History size={15}/> <span>Resume {library[0].title}</span></button>}
        </div>
      </div>
      <section aria-label="Explore a sample pattern" className="at-example">
        <div className="at-example-view">
          {demo?<Stage item={demo} selected={null} select={()=>{}}/>:<div className="at-wait"><PatternMark animated/></div>}
        </div>
        <footer><IconButton label="Previous example" tip="above" onClick={()=>cycle((sample+options.length-1)%options.length)}><ArrowLeft/></IconButton>
          <button className="at-open" disabled={busy||!demo} onClick={()=>{
            if(!demo)return;
            const p={...demo,id:crypto.randomUUID()};
            p.atelier={...(p.draftSpec?.stitch?{version:2 as const,features:inventory(p.draftSpec.stitch)}:{version:1 as const}),project:crypto.randomUUID(),source:'device',turns:[{by:'maker',text:options[sample].text},
              {by:'studio',text:'Here’s a sample to work from. Adjust the measurements or tell me what you’d like to change.'}],
              current:conceptOf(p.draftSpec),locks:p.draftSpec?.cloudDesign?.locks??{},observations:[],repairs:[],assumptions:[]};
            keep(p);pick(p);
          }}>Open {options[sample].name.toLowerCase()} sample <ArrowRight size={15}/></button>
          <IconButton label="Next example" tip="above" onClick={()=>cycle((sample+1)%options.length)}><ArrowRight/></IconButton></footer>
      </section>
    </main>:<main className="at-project">
      <div className="at-work">
        <section className="at-surface" aria-label={item.title}>
          {mode==='3d'?<><Stage item={item} selected={selected} select={select} onShowPattern={()=>navigate('pattern')}/><div className="st-interact"><Mechanism pattern={item}/></div></>:<Make autoPlay={autoPlay} onNavigate={navigate} pattern={item} selected={selected} onSelect={select} provider={provider} mode={mode} onView3D={()=>setMode('3d')}/>}
          {pending}
        </section>
        {errorPanel}
        <aside className="at-collab">
          <div className="at-desktop-chat"><Transcript turns={turns} item={item}/></div>
          <div className="at-mobile-chat"><button onClick={()=>open('chat')}><MessageCircle size={17}/><span>{turns.at(-1)?.text||'Project notes'}</span><ChevronDown size={14}/></button>
            <IconButton label="Mobile fit & fabric" tip="above" onClick={()=>open('adjust')} disabled={busy||!item.draftSpec}><Palette/></IconButton>
          </div>
          {pendingPocket&&<button className="st-worknote" style={{display:"flex",alignItems:"center",gap:6,minHeight:36}} onClick={()=>open('pocket')}>Check the left lining <ArrowRight size={15}/></button>}
          {review&&<button className="st-worknote" style={{display:"flex",alignItems:"center",gap:6,minHeight:36}} title={review} onClick={()=>open('work')}>{review.split('. ')[0]} <ArrowRight size={15}/></button>}
          {working&&<button className="at-rejected" onClick={()=>pick(working)}>Inspect the working draft <ArrowRight size={16}/></button>}
          {!!blocked.length&&<div role="status" className="at-hold">{blocked[0]}</div>}
          {mode==='3d'&&!busy&&!blocked.length&&<button className="at-course" type="button" onClick={()=>{
            select(null);play(true);setMode('sew');
          }}><Play size={15} fill="currentColor" aria-hidden/>Play construction
            <span aria-hidden>{item.techPack.assemblySteps.length} steps</span></button>}
          {composer(true)}
          <div className="at-foot">{providerSwitch}<small>{unsaved.has(item.id)?'In this session':<><Check size={14}/> Saved locally</>}</small></div>
        </aside>
      </div>
    </main>}
    {panel==='pocket'&&item&&<StudioSheet className="at-dialog" title="Check the left lining" onClose={close}>
      <p>What have you done so far? This records the fabric in front of you and keeps the pattern unchanged.</p>
      <div className="at-links">{Object.values(pocketChoices).map((text,i)=>{
        const Icon=[Scissors,PencilLine,SquareDashed,Split][i];
        return <button key={text} onClick={()=>submit(textEntry(text))}><Icon size={16}/>{text}</button>
      })}</div>
    </StudioSheet>}
    {panel==='replacement'&&candidate&&<StudioSheet className="at-dialog" title="Protect your lining" onClose={close}
      footer={<><button className="at-textlink" onClick={close}>Keep current</button><button className="at-button" onClick={()=>{
        applyRevision(candidate.pattern);talk(candidate.pattern.atelier?.turns??[]);expand(true);close();
      }}>Use fresh lining</button></>}>
      <p>{candidate.warning}</p>
      <p>The new design changes the pocket opening. Use it only with a new lining. The existing work stays recorded.</p>
    </StudioSheet>}
    {panel==='work'&&item&&<StudioSheet className="at-dialog" title="Before you cut" onClose={close}
      footer={<button className="at-button" onClick={()=>{close();setMode('materials')}}>Review physical copies</button>}>
      {workRows.length===0&&<p>{review||'No physical work recorded yet.'}</p>}
      {[true,false].map(changed=>{
        const rows=workRows.filter(r=>r.changed===changed);
        return rows.length>0&&<section key={String(changed)}>
          <h3>{changed?'Recheck before reuse':'Matching cuts'} · {rows.length}</h3>
          {rows.map(row=><p key={row.piece+':'+row.copy}><strong>{row.name} · copy {row.copy+1} · {row.opening??row.stage}</strong><br/>{row.advice}</p>)}
        </section>
      })}
    </StudioSheet>}
    {panel==='chat'&&<StudioSheet className="at-dialog" title="Conversation" onClose={close}
      footer={<>{revisionTools}{providerSwitch}</>}><Transcript item={item} turns={turns}/></StudioSheet>}
    {panel==='adjust'&&item&&<Adjust pattern={item} cancel={close} apply={value=>submit(textEntry('Update my fit and fabric'),value)}/>}
    {panel==='compare'&&item&&previous&&<StudioSheet className="at-dialog at-compare" title="Compare revisions" onClose={close}>
      <div><Review item={previous}/><Review item={item}/></div><Evidence item={item}/>
    </StudioSheet>}
    {panel==='methods'&&<MethodLibrary close={close} design={text=>{newDesign();restore(textEntry(text))}}
      start={concept=>void run({entry:textEntry('Calculate '+concept.title.toLowerCase()),provider:null,units,turns:[],
        edit:{concept,locks:{width:concept.width,height:concept.height,depth:concept.depth}}})}/>}
    {panel==='projects'&&<StudioSheet className="at-dialog" title="My projects" onClose={close} footer={<>
      <small>Saved in this browser. Project JSON includes private measurements, conversation and sewing progress.</small><button className="at-button" onClick={()=>file.current?.click()}><Upload size={15}/> Import JSON</button></>}>
      {!library.length&&<p>Your designs and revisions will appear here.</p>}
      {library.map(p=><div className="at-file" key={p.id}>
        <button type="button" onClick={()=>{close();void reopen(p,++currentImport.current,false)}}><i style={{backgroundColor:p.primaryColor}}/><span><b>{libraryTitle(p)}</b>
        <small>{p.atelier?.record?.state==='working'?'Working draft · ':''}{new Date(p.createdAt).toLocaleString()} · {p.pieces.length} templates</small></span></button>
        <IconButton label={'Download project '+libraryTitle(p)} onClick={()=>downloadProject(p)}><Download/></IconButton>
      </div>)}
    </StudioSheet>}
    {panel==='menu'&&<StudioSheet title="Studio menu" onClose={close} className="at-dialog">
      <div className="at-links">
        <button onClick={newDesign}><Plus/> New project</button>
        <button onClick={()=>open('projects')}><FolderOpen/> My projects</button>
        <button onClick={()=>open('options')}><Settings2/> Designer and units</button>
        <button onClick={()=>open('methods')}><Layers/> Construction library</button>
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
      <button className="at-textlink" onClick={()=>open('methods')}><Layers size={16}/> Construction library</button>
      <p>AI design can use anonymous methods from earlier digital reviews. The shared library excludes conversations, measurements and photos.</p>
      <h3>Measurements</h3><div className="at-units">{(['in','cm','mm'] as const).map(u=><button key={u} aria-pressed={u===units} onClick={()=>unit(u)}>{u}</button>)}</div>
    </StudioSheet>}
    <input hidden type="file" ref={file} accept="application/json,.json" onChange={e=>{
      const f=e.target.files?.[0];e.target.value='';if(!f)return;close();
      const token=++currentImport.current;
      void readProjectFile(f).then(p=>reopen(p,token,true))
        .catch(e=>{if(currentImport.current===token)warn((e as Error).message)});
    }}/>
  </div>;
}
