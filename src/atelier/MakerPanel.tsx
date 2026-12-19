import {useEffect,useState,useMemo,useRef} from 'react';
import {Check, BookOpen, Printer, Scissors, Ruler, FileArchive} from 'lucide-react';
import type {PaperFormat,UniversalPatternBundle as Pattern} from '../types/pattern';
import {issueCode} from '../stitch/issue';
import {impact,updatePhysical,stages,reportPocket} from '../stitch/progress';
import {listPatterns,type LibraryWorkspace} from '../local/library';
import {exportReprintPdf,planReprint} from '../utils/patternExporter';
import {printPractice} from '../stitch/practice';
import {stockRows, type KitSettings, type KitStock} from '../stitch/shopping';
import {formatLength} from '../local/intakeDimensions';
import './makerPanel.css';

type PanelProps={
 pattern:Pattern;
 workspace?:LibraryWorkspace;
 format?:PaperFormat|'svg';
 settings:KitSettings;
 update:(changes:Partial<KitSettings>)=>void;
 blocked:boolean;
};
// A completed render of a detached panel must never start a download.
export function usePrintScope(pattern:Pattern,settings:KitSettings) {
 const current=useRef<AbortController|null>(null);
 useEffect(()=>()=>current.current?.abort(),[pattern,settings]);
 return ()=>{
   current.current?.abort();
   current.current=new AbortController();
   return current.current.signal;
 };
}
function GrabKit({pattern,settings,blocked}:Pick<PanelProps,'pattern'|'settings'|'blocked'>){
 const [busy,setBusy]=useState(false);
 const [message,report]=useState('');
 const [error,fail]=useState('');
 const {paper}=settings;
 const begin=usePrintScope(pattern,settings);
 async function check(file:File){
  if(busy||blocked)return;
  setBusy(true);fail('');report('Checking file contents and measurements…');
  try{
   if(file.size>96*1024*1024)throw Error('The archive is too large to check in this browser.');
   const {verifyIssueKit}=await import('../stitch/kit');
   const verified=await verifyIssueKit(pattern,new Uint8Array(await file.arrayBuffer()),settings);
   report('Checked issue '+verified.issue+' · '+verified.paper.toUpperCase()+'. The files match this project and layout.');
  }catch{
   report('');fail('This ZIP could not be matched. Check the issue, skill level, fabric and paper settings, or download a fresh kit.');
  }finally{setBusy(false)}
 }
 async function save(){
  if(busy||blocked)return;
  const signal=begin();
  setBusy(true);fail('');report('Checking this issue…');
  try{
   const {downloadIssueKit}=await import('../stitch/kit');
   await downloadIssueKit(pattern,paper,settings,report,signal);
   report('Download started. Unzip the folder and open 00-START-HERE.html.');
  }catch(e){
   report('');fail(e instanceof Error?e.message:'Unable to prepare this kit.');
  }finally{setBusy(false)}
 }
 return <>
  <div className="st-head" style={{justifyContent:'flex-start',gap:10,paddingBlock:'3px 7px'}}>
   <button type="button" className="st-action" disabled={busy||blocked} aria-busy={busy} onClick={save}>
    <FileArchive size={15}/>{busy?'Packing…':'Download kit ZIP'}
   </button>
   <span>{paper==='letter'?'Letter':paper.toUpperCase()} PDF · SVG · Guide · Practice</span>
  </div>
  <details>
   <summary>Share or check a kit</summary>
   <p>The ZIP includes pattern dimensions and instructions. Review the labels before sharing. Keep your private project JSON separate. Download it from My projects to save measurements, conversation and progress.</p>
   <label>Check an earlier kit on this device
    <input type="file" style={{display:'block',maxWidth:'100%'}} accept=".zip,application/zip" disabled={busy||blocked}
     onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void check(file)}}/>
   </label>
  </details>
  {message&&<p role="status">{message}</p>}
  {error&&<p role="alert">{error}</p>}
 </>;
}

function Replacement({pattern:p,workspace,settings}:Pick<PanelProps,'pattern'|'workspace'|'settings'>){
 const {paper:format,multiSize,reuseTemplates,stock}=settings;
 const begin=usePrintScope(p,settings);
 const [prior,setPrior]=useState<Pattern>();
 const [check,agree]=useState(false),[status,tell]=useState('');
 const options=useMemo(()=>({showSeamAllowance:true,multiSize,reuseTemplates,stock}),[multiSize,reuseTemplates,stock]);
 useEffect(()=>{
  let current=true;
  void listPatterns(workspace).then(list=>{
    if(current)setPrior(list.find(x=>x.id===p.atelier?.parent&&x.atelier?.project===p.atelier?.project));
  }).catch(()=>{if(current)tell('The previous issue is unavailable in this browser.')});
  return ()=>{current=false}
 },[workspace,p]);
 const plan=useMemo(()=>{
  if(prior)try{return planReprint(prior,p,format,options)}catch{return undefined}
 },[p,prior,format,options]);
 if(!plan||!prior)return status?<p>{status}</p>:null;
 return <details><summary><Printer size={16}/>{plan.mode==='some'?'Replace '+plan.codes.length+' of '+plan.total+' tiles':'Compare printed sheets'}</summary>
  <p>Previous issue {plan.previousIssue} · {plan.layout}</p>
  <p>{plan.reason}</p>
  {plan.mode==='some'&&<><p>{plan.codes.join(' · ')}</p>
  <label className="st-toggle"><input type="checkbox" checked={check} onChange={e=>agree(e.target.checked)}/>My previous sheets match this issue and layout.</label>
  <button className="st-action" type="button" disabled={!check||status==='Preparing…'} onClick={async()=>{
   tell('Preparing…');try{await exportReprintPdf(prior,p,format,options,begin());tell('Check the calibration mark before replacing sheets.')}catch(e){tell((e as Error).message)}
  }}><Printer size={15}/>Replacement sheets</button></>}
  <span role="status">{status}</span>
 </details>
}

function MaterialCheck({pattern:p,settings,update}:Pick<PanelProps,'pattern'|'settings'|'update'>){
 const {stock}=settings;
 const {widths,shrink,repeat}=stock;
 const rows=useMemo(()=>stockRows(p,stock),[p,stock]);
 const factor=p.unitSystem==='in'?25.4:p.unitSystem==='cm'?10:1;
 const blocked=rows.some(x=>!x.ok);
 const set=(changes:Partial<KitStock>)=>update({stock:{...stock,...changes}});
 const readNumber=(field:HTMLInputElement)=>Number.isFinite(field.valueAsNumber)?field.valueAsNumber:-1;
 const display=(mm:number)=>mm<0?'':+(mm/factor).toFixed(4);
 return <details><summary><Ruler size={16}/>{blocked?'Review fabric widths':'Check my fabric widths'}</summary>
 {p.draftSpec?.options?.fabricWidthBasis==='estimate'&&<p>Starting widths are shopping estimates. Check that each fabric is sold wide enough, then enter your measured widths.</p>}
 <p>Measure between the selvages after washing. The layouts preserve the grain and pile direction, reserve both halves of folds and include practice cloth.</p>
 <label className="st-roll">Length shrinkage (%)<input type="number" min={0} max={40} step="any" defaultValue={shrink<0?'':shrink}
   onChange={e=>set({shrink:readNumber(e.currentTarget)})}/></label>
 <p>For a repeating print, measure from one motif to the next. Use zero for plain fabric. Check the motif at curved seams by hand.</p>
 {(['across','along'] as const).map(axis=><label className="st-roll" key={axis}>Repeat {axis} · {p.unitSystem}
   <input type="number" inputMode="decimal" step="any" min={0} defaultValue={display(repeat?.[axis]??0)}
     onChange={e=>set({repeat:{across:0,along:0,...repeat,[axis]:readNumber(e.currentTarget)*factor}})}/>
 </label>)}
 {rows.map(row=><div key={row.zone} className="st-roll"><label>{row.zone} · {p.unitSystem}
   <input type="number" inputMode="decimal" aria-label={row.zone+' usable width'} step="any" min={0} defaultValue={display(row.width)}
    onChange={e=>set({widths:{...widths,[row.zone]:readNumber(e.currentTarget)*factor}})}/></label>
   <span className={row.ok?'':'st-alert'} aria-live="polite">{row.ok?'Allow '+formatLength(row.length,p.unitSystem):row.problem}</span></div>)}
 <p>These settings apply to the shopping list, cutting diagrams, lesson and downloads. Purchase lengths round up to the next 5 cm.</p>
 </details>
}

export function MakerPanel({pattern:p,workspace,format,settings,update,blocked}:PanelProps){
 const {paper,stock}=settings;
 const unavailable=blocked||stockRows(p,stock).some(row=>!row.ok);
 const issue=useMemo(()=>issueCode(p),[p]);
 const practicePaper=paper==='a0'?'a4':paper;
 const [status,setStatus]=useState(''),[change,refresh]=useState(0);
 const records=useMemo(()=>impact(p,workspace),[change,p,workspace]);
 const all=p.pieces.flatMap(x=>Array.from({length:x.cutQty},(_,copy)=>({x,copy})));
 const [index,select]=useState(Math.max(0,all.findIndex(a=>a.x.pieceKey==='bomber-lining-front')));
 const selected=all[index]??all[0];
 const pocketPanel=selected?.x.pieceKey==='bomber-lining-front'&&selected.copy===0&&!!p.draftSpec?.stitch?.window;
 const state=records.find(r=>r.piece===selected?.x.pieceKey&&r.copy===selected.copy);
 const flagged=records.filter(r=>r.changed);
 const changeState=(stage:typeof stages[number]|'clear'|'panel'|'slit')=>{
  if(!selected)return;
  const ok=stage==='panel'||stage==='slit'?reportPocket(p,workspace,stage):
    updatePhysical(p,selected.x.pieceKey,selected.copy,stage,workspace);
  setStatus(ok?'Saved on this device.':state?.opening==='slit'||state?.changed
    ?'The earlier cut is protected. Check the advice below. Clear this entry only when replacing the piece.'
    :'Progress could not be saved in this browser.');
  refresh(x=>x+1);
 };
 return <div className="st-kit">
   <div className="st-head"><span>Issue <b>{issue}</b></span>
    <button type="button" disabled={unavailable} className="st-action" onClick={async()=>{
      setStatus('Preparing practice…');
      try{await printPractice(p,practicePaper,stock);setStatus('Use the printed scale check before cutting practice cloth.')}
      catch(e){setStatus((e as Error).message)}
    }}><BookOpen size={15}/>Practice · {practicePaper==='a4'?'A4':'Letter'}</button></div>
   {format&&<GrabKit key={JSON.stringify([issue,settings])} pattern={p} settings={settings} blocked={unavailable}/>}
   {!unavailable&&format&&format!=='svg'&&p.atelier?.parent&&<Replacement key={JSON.stringify([issue,settings])} pattern={p} workspace={workspace} settings={settings}/>}
   {!format&&<MaterialCheck pattern={p} settings={settings} update={update}/>}
   <details><summary><Scissors size={16}/>{flagged.length?flagged.length+' pieces need a closer look':'Work already done'}{records.length>0&&' · '+records.length+' logged'}</summary>
    <p>Record the actual fabric separately from the lesson. Changing designs keeps this record. Only update it after checking a replacement.</p>
    <select aria-label="Physical piece" value={index} onChange={e=>select(+e.target.value)}>{all.map(({x,copy},i)=>
     <option key={i} value={i}>{x.name}{x.cutQty>1?' · '+(copy+1)+' of '+x.cutQty:''}</option>)}</select>
    <div className="st-group">{stages.filter(s=>s!=='cut'||!pocketPanel).map(stage=><button type="button" key={stage} aria-pressed={state?.stage===stage&&!state.changed} onClick={()=>changeState(stage)}>
     {state?.stage===stage&&!state.changed&&<Check size={14}/>}{stage[0].toUpperCase()+stage.slice(1)}</button>)}
    {pocketPanel&&(['panel','slit'] as const).map(opening=><button type="button" key={opening}
     aria-pressed={state?.opening===opening&&!state.changed} onClick={()=>changeState(opening)}>{opening==='panel'?'Cut panel':'Opened slit'}</button>)}
    {state&&<button type="button" onClick={()=>changeState('clear')}>Clear entry</button>}</div>
    {pocketPanel&&<p>A cut panel and an opened slit need different checks. Before changing the pocket, tell the designer whether you cut the slit.</p>}
    {records.map(r=><p key={JSON.stringify([r.piece,r.copy])}><b>{r.disposition[0].toUpperCase()+r.disposition.slice(1)} · {r.name} {r.copy+1} · {r.opening??r.stage}</b> ({r.issue})<br/>{r.advice}</p>)}
   </details>
   {status&&<p role="status">{status}</p>}
 </div>
}
