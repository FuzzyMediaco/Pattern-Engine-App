import {useEffect, useRef, useState} from 'react';
import {ArrowRight, Layers, Search} from 'lucide-react';
import {z} from 'zod';
import {StudioSheet} from '../components/StudioControls';
import {contextSchema, type Concept, type Revision} from '../atelier/contract';
import {programTool,type ProgramTool} from './programSchema';

const cards=z.array(contextSchema.shape.methods.element.extend({tool:programTool.optional()})).max(3);
type Cards=z.infer<typeof cards>;
const names: Record<string,string>={block:'Measured clothing',carry:'Bag construction',program:'Custom panels',fitted:'Tailored garment',volume:'Shaped volume',outline:'Outline',wrap:'Fitted cover'};
const principles:Record<string,string>={
  zipper:'zip opening', sleeve:'insulated sleeve',dispenser:'dispensing pocket',routing:'cable routing',
  adjustment:'adjustable fit',limbs:'jointed shapes',circular:'rounded panels',padded:'padding'
};
const labels=(tags:string[])=>tags.map(t=>principles[t]??t).join(' · ');
const selected=(m:Cards[number])=>names[m.method]??'Construction';
export function EngineeringNotes({record}:{record:Revision}){
  const data=record.engineering, t=record.current?.tool;
  return <div className="at-methods">
    {t?.method==='program'&&<p><b>Calculated panels</b><br/>{t.panels.map(p=>(p.label||p.form)+' × '+(p.copies??1)).join(' · ')}</p>}
    {data&&<>
      <p><b>Construction checks</b><br/>{data.attempts} design {data.attempts===1?'pass':'passes'} · {data.reviews} image {data.reviews===1?'review':'reviews'}{data.reviewer?' · '+data.reviewer:''}</p>
      <ul>{data.checks.map((text,i)=><li key={i}>{text}</li>)}</ul>
      {data.methods.length>0&&<><b>Methods consulted</b>{data.methods.map((m,i)=><p key={i}>{selected(m)} · {labels(m.tags)} ({m.successes} positive {m.successes===1?'review':'reviews'})</p>)}</>}
      {data.learned&&<p>A de-identified construction method was recorded for future designs. Fit still needs a physical test.</p>}
      {data.sources.length>0&&<><b>Reference notes</b>{data.sources.map(s=><p key={s.url}><a target="_blank" rel="noopener noreferrer" href={s.url}>{s.title}</a><br/>{s.note}</p>)}</>}
    </>}
  </div>;
}

// Dimensional control stays on this device. A library tool has no source
// measurements. All formulas, physical joins and allowances are checked anew.
export function MethodLibrary({close,start,design}:{close:()=>void;start:(value:Concept)=>void;design:(text:string)=>void}){
  const [query,edit]=useState(''),[searched,setSearch]=useState(''),[list,set]=useState<Cards>();
  const [pending,busy]=useState(false), [error,warn]=useState(''), [dims,size]=useState([420,280,80]);
  const [choice,choose]=useState<ProgramTool>(), [form,change]=useState<'ellipse'|'rect'>('ellipse');
  const search=useRef<AbortController|null>(null);
  useEffect(()=>()=>search.current?.abort(),[]);
  async function lookup(){
    if(!query.trim()||pending)return;
    const ctrl=new AbortController();search.current=ctrl;
    set(undefined);choose(undefined);setSearch(query.trim());busy(true);warn('');
    try{
      const response=await fetch('/api/design',{method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
        headers:{'content-type':'application/json'},signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(7000)]),
        body:JSON.stringify({stage:'methods',brief:query.trim(),photoConsent:false,photos:[]})});
      if(!response.ok)throw Error();
      const result=cards.parse((await response.json()).methods);
      if(!ctrl.signal.aborted)set(result);
    }catch{if(!ctrl.signal.aborted)warn('The shared library is unavailable. You can still calculate a panel below.')}
    finally{busy(false)}
  }
  function calculate(){
    if(dims.some(n=>!Number.isFinite(n)||n<20||n>1800))return warn('Use 20 to 1,800 mm per dimension.');
    const [width,height,depth]=dims;
    const tool:ProgramTool=choice??{
      method:'program',contrastColor:'#c77c59',fill:true,
      panels:[{id:'face',label:'Face',form,size:form==='ellipse'?['width','height']:['width','height','min(width,height)/6'],copies:2,mirror:true},
        {id:'side',label:'Side band',form:'band',profile:'face',size:['depth'],material:'Contrast'}],
      joins:[{a:'side.seamStart',b:'side.seamEnd'},{a:'face.1.all',b:'side.near'},
        {a:'face.2.all',b:'side.far',gap:'max(60,min(width,height)/3)'}]
    };
    start({title:choice?'Recalculated panels':form==='ellipse'?'Oval with contrast sidewall':'Rounded box with contrast sidewall',
      width,height,depth,color:'#2f6c62',material:'cotton',tool});
  }
  return <StudioSheet className="at-dialog" title="Construction library" onClose={close} footer={<>
    <small>Local calculation · mm</small><button className="at-button" onClick={calculate}><Layers size={16}/> Draft panels</button></>}>
    <p>Find construction methods from previous digital reviews. Searches and resizing use no AI credits.</p>
    <form className="at-fields at-method-search" onSubmit={e=>{e.preventDefault();void lookup()}}>
      <input aria-label="Construction to find" value={query} onChange={e=>edit(e.target.value)} minLength={2} maxLength={320} placeholder="Try a gusset or adjustable waist" required/>
      <button className="at-button" aria-label="Search methods" disabled={pending}><Search size={18}/></button>
    </form>
    <div aria-live="polite">
      {pending&&<small>Searching…</small>}
      {list?.length===0&&<small>No reviewed method matched. Your designer can still work from the brief.</small>}
      {list?.map((m,i)=><section className="at-method" key={i}><strong>{selected(m)}</strong><small>{labels(m.tags)} · {m.successes} positive {m.successes===1?'review':'reviews'}</small>
        {m.tool?<button className="at-textlink" onClick={()=>choose(m.tool)}>Load these panels <ArrowRight size={16}/></button>:<small>Design guidance · requires fresh drafting.</small>}</section>)}
      {list&&<button className="at-textlink" onClick={()=>design(searched)}>Use this brief in a new project <ArrowRight size={16}/></button>}
    </div>
    <h3>{choice?'Resize this method':'Build with a sidewall'}</h3>
    {choice?<><p>{choice.panels.map(p=>p.form+' × '+(p.copies??1)).join(' · ')}</p>
      <button className="at-textlink" onClick={()=>choose(undefined)}>Return to sidewall</button></>:<>
      <div className="at-units"><button aria-pressed={form==='ellipse'} onClick={()=>change('ellipse')}>Oval</button>
        <button aria-pressed={form==='rect'} onClick={()=>change('rect')}>Rounded box</button></div>
      <p>Two matching faces, a side band measured around the stitch line and a gap for turning and filling. Adjust the sizes below.</p></>}
    <div className="at-fields">{['Width','Height','Depth'].map((axis,i)=><label key={axis}>{axis} (mm)
      <input type="number" min="20" max="1800" step="any" defaultValue={dims[i]} onChange={e=>{size(dims.map((d,j)=>j===i?e.target.valueAsNumber:d));warn('')}}/></label>)}</div>
    {error&&<p role="alert">{error}</p>}
  </StudioSheet>;
}
