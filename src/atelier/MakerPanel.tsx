import {useEffect,useState,useMemo} from 'react';
import {Check, BookOpen, Printer, Scissors, Ruler, FileArchive} from 'lucide-react';
import type {PaperFormat,UniversalPatternBundle as Pattern} from '../types/pattern';
import {issueCode} from '../stitch/issue';
import {impact,updatePhysical,stages} from '../stitch/progress';
import {listPatterns,type LibraryWorkspace} from '../local/library';
import {exportReprintPdf,planReprint} from '../utils/patternExporter';
import {printPractice} from '../stitch/practice';
import {purchaseCheck} from '../stitch/shopping';
import {formatLength} from '../local/intakeDimensions';
import './makerPanel.css';

function GrabKit({pattern,format,multiSize,reuseTemplates}:{pattern:Pattern;format:PaperFormat|'svg';multiSize:boolean;reuseTemplates:boolean}){
 const [busy,setBusy]=useState(false);
 const [message,report]=useState('');
 const [error,fail]=useState('');
 const paper=format==='svg'?'letter':format;
 async function save(){
  if(busy)return;
  setBusy(true);fail('');report('Checking this issue…');
  try{
   const {downloadIssueKit}=await import('../stitch/kit');
   await downloadIssueKit(pattern,paper,{multiSize,reuseTemplates},report);
   report('Download started. Unzip the folder and open 00-START-HERE.html.');
  }catch(e){
   report('');fail(e instanceof Error?e.message:'Unable to prepare this kit.');
  }finally{setBusy(false)}
 }
 return <>
  <div className="st-head" style={{justifyContent:'flex-start',gap:10,paddingBlock:'3px 7px'}}>
   <button type="button" className="st-action" disabled={busy||!pattern.validation?.passed} aria-busy={busy} onClick={save}>
    <FileArchive size={15}/>{busy?'Packing…':'Download kit ZIP'}
   </button>
   <span>{paper==='letter'?'Letter':paper.toUpperCase()} PDF · SVG · Guide · Practice</span>
  </div>
  {message&&<p role="status">{message}</p>}
  {error&&<p role="alert">{error}</p>}
 </>;
}

function Replacement({pattern:p,workspace,format,multiSize,reuseTemplates}:{pattern:Pattern;workspace:LibraryWorkspace;format:PaperFormat;multiSize:boolean;reuseTemplates:boolean}){
 const [prior,setPrior]=useState<Pattern>();
 const [check,agree]=useState(false),[status,tell]=useState('');
 const options=useMemo(()=>({showSeamAllowance:true,multiSize,reuseTemplates}),[multiSize,reuseTemplates]);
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
   tell('Preparing…');try{await exportReprintPdf(prior,p,format,options);tell('Check the calibration mark before replacing sheets.')}catch(e){tell((e as Error).message)}
  }}><Printer size={15}/>Replacement sheets</button></>}
  <span role="status">{status}</span>
 </details>
}

function MaterialCheck({pattern:p,workspace}:{pattern:Pattern;workspace:LibraryWorkspace}){
 const key='pe:material:v1:'+JSON.stringify([workspace??'legacy',p.atelier?.project??p.id]);
 const [rolls,change]=useState<Record<string,number>>(()=>{
  if(workspace!==null)try{
   const v:unknown=JSON.parse(localStorage.getItem(key)??'{}');
   if(v&&typeof v==='object'&&Object.values(v).every(n=>typeof n==='number'&&n>=1&&n<6000))return v as Record<string,number>
  }catch{/* browser storage disabled */}
  return {};
 });
 const [shrink,wash]=useState(3);
 const rows=useMemo(()=>purchaseCheck(p,rolls,shrink),[p,rolls,shrink]);
 const factor=p.unitSystem==='in'?25.4:p.unitSystem==='cm'?10:1;
 const blocked=rows.some(x=>!x.ok);
 return <details><summary><Ruler size={16}/>{blocked?'Review fabric widths':'Check my fabric widths'}</summary>
 <p>Use the width between selvages after washing. The estimate keeps the marked grain, unfolds half pieces and allows for length shrinkage. Add practice scraps or print repeats separately.</p>
 <label className="st-roll">Length shrinkage (%)<input type="number" min={0} max={40} value={shrink} onChange={e=>wash(Math.max(0,Math.min(40,Number(e.target.value))))}/></label>
 {rows.map(row=><div key={row.zone} className="st-roll"><label>{row.zone} · {p.unitSystem}
   <input type="number" inputMode="decimal" aria-label={row.zone+' usable width'} step="any" min={1} defaultValue={+(row.width/factor).toFixed(2)} onChange={e=>{
    const width=e.currentTarget.valueAsNumber*factor;
    const next={...rolls,[row.zone]:width};
    change(next);if(workspace!==null&&Number.isFinite(width))try{localStorage.setItem(key,JSON.stringify(next))}catch{/* in memory */}
   }}/></label>
   <span className={row.ok?'':'st-alert'} aria-live="polite">{row.ok?'Allow '+formatLength(row.length,p.unitSystem):row.problem}</span></div>)}
 <p>These figures use your entered widths. The original shopping list and cutting diagrams below use the draft’s standard width.</p>
 </details>
}

export function MakerPanel({pattern:p,workspace,format,multiSize=false,reuseTemplates=false}:{pattern:Pattern;workspace?:LibraryWorkspace;format?:PaperFormat|'svg';multiSize?:boolean;reuseTemplates?:boolean}){
 const issue=useMemo(()=>issueCode(p),[p]);
 const practicePaper=format==='a4'||format==='a0'?'a4':'letter';
 const [status,setStatus]=useState(''),[change,refresh]=useState(0);
 const records=useMemo(()=>impact(p,workspace),[change,p,workspace]);
 const all=p.pieces.flatMap(x=>Array.from({length:x.cutQty},(_,copy)=>({x,copy})));
 const [index,select]=useState(Math.max(0,all.findIndex(a=>a.x.pieceKey==='bomber-lining-front')));
 const selected=all[index]??all[0];
 const pocketPanel=selected?.x.pieceKey==='bomber-lining-front'&&selected.copy===0&&!!p.draftSpec?.stitch?.window;
 const state=records.find(r=>r.piece===selected?.x.pieceKey&&r.copy===selected.copy);
 const flagged=records.filter(r=>r.changed);
 const changeState=(stage:typeof stages[number]|'clear')=>{
  if(!selected)return;
  const ok=updatePhysical(p,selected.x.pieceKey,selected.copy,stage,workspace);
  setStatus(ok?'Saved on this device.':'Progress could not be saved in this browser.');
  refresh(x=>x+1);
 };
 return <div className="st-kit">
   <div className="st-head"><span>Issue <b>{issue}</b></span>
    <button type="button" className="st-action" onClick={async()=>{
      setStatus('Preparing practice…');
      try{await printPractice(p,practicePaper);setStatus('Use the printed scale check before cutting practice cloth.')}
      catch(e){setStatus((e as Error).message)}
    }}><BookOpen size={15}/>Practice · {practicePaper==='a4'?'A4':'Letter'}</button></div>
   {format&&<GrabKit key={issue} pattern={p} format={format} multiSize={multiSize} reuseTemplates={reuseTemplates}/>}
   {format&&format!=='svg'&&p.atelier?.parent&&<Replacement key={JSON.stringify([issue,format,multiSize,reuseTemplates])} pattern={p} workspace={workspace} format={format} multiSize={multiSize} reuseTemplates={reuseTemplates}/>}
   {!format&&<MaterialCheck pattern={p} workspace={workspace}/>}
   <details><summary><Scissors size={16}/>{flagged.length?flagged.length+' pieces need a closer look':'Work already done'}{records.length>0&&' · '+records.length+' logged'}</summary>
    <p>Record the actual fabric separately from the lesson. Changing designs keeps this record. Only update it after checking a replacement.</p>
    <select aria-label="Physical piece" value={index} onChange={e=>select(+e.target.value)}>{all.map(({x,copy},i)=>
     <option key={i} value={i}>{x.name}{x.cutQty>1?' · '+(copy+1)+' of '+x.cutQty:''}</option>)}</select>
    <div className="st-group">{stages.map(stage=><button type="button" key={stage} aria-pressed={state?.stage===stage&&!state.changed} onClick={()=>changeState(stage)}>
     {state?.stage===stage&&!state.changed&&<Check size={14}/>}{pocketPanel&&stage==='cut'?'Cut / slit':stage[0].toUpperCase()+stage.slice(1)}</button>)}
    {state&&<button type="button" onClick={()=>changeState('clear')}>Clear entry</button>}</div>
    {pocketPanel&&<p>A cut panel and an opened slit need different checks. Before changing the pocket, tell the designer whether you cut the slit.</p>}
    {records.map(r=><p key={JSON.stringify([r.piece,r.copy])}><b>{r.changed?'Recheck':'Keep'} · {r.name} {r.copy+1} · {r.stage}</b> ({r.issue})<br/>{r.advice}</p>)}
   </details>
   {status&&<p role="status">{status}</p>}
 </div>
}
