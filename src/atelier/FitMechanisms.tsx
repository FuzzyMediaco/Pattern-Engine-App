import {positionAt,checkPosition} from '../stitch/changes';
import {useState} from 'react';
import type {Concept} from './contract';
import {hasBottle, hasWipes, toggleInsert, legacyInserts} from "../stitch/carryChoice";
import {routeDefault,windowDefault} from '../stitch/actions';
import {flatRefillLimitMm,type StitchPlan} from '../stitch/plan';
import {formatLength} from '../local/intakeDimensions';
import type {UnitSystem} from '../types/pattern';

type Family='trousers'|'window'|'route'|'bays';
type Props={tool?:Concept['tool'];program:StitchPlan;set:(s:StitchPlan)=>void;unit:UnitSystem};
export function FitMechanisms({tool,program:p,set,unit}:Props){
 const [swatch,show]=useState(false);
 const t=p.trousers;
 const factor=unit==='in'?25.4:unit==='cm'?10:1;
 const mm=(x:number)=>formatLength(x,unit);
 const field=(family:Family,key:string,name:string,pct=false)=>{
   const feature=p[family]!;
   const value=(feature as unknown as Record<string,number>)[key];
   const confirmed=t?.confirmed.includes(key)&&!t.recheck?.includes(key);
   return <label key={key+unit+(t?.position??'')}>{name}{pct?' (%)':''}{confirmed?' ✓':''}
    <input type="number" inputMode="decimal" step="any" placeholder={pct?'Test result':unit} aria-label={name}
     defaultValue={Number.isFinite(value)?Number((value/(pct?1:factor)).toFixed(4)):''}
     onChange={e=>{
      const n=e.currentTarget.valueAsNumber;
      const copy={...feature,[key]:pct&&!Number.isFinite(n)?undefined:Math.round(n*(pct?1:factor)*1000)/1000};
      if('confirmed' in copy&&!pct){if(copy.recheck)copy.recheck=copy.recheck.filter(k=>k!==key);copy.confirmed=[...new Set([...copy.confirmed,key])];}
      set({...p,[family]:copy});
     }}/>
   </label>
 };
 const toggle=(name:string,checked:boolean,action:()=>void)=><label className="st-toggle">
   <input type="checkbox" checked={checked} onChange={action}/>{name}</label>;
 if(t){
  const missing=['seat','band','thigh','inseam','frontRise','backRise'].filter(k=>!t.confirmed.includes(k)||t.recheck?.includes(k));
  return <div className="st-details">
   <h3>Where the band sits</h3>
   <p>Measure around the intended band position. Check standing and sitting. Recheck as your measurements change.</p>
   <div className="at-units">{(['under','over','natural'] as const).map(v=><button type="button" key={v} aria-pressed={v===t.position}
    onClick={()=>{if(v!==t.position)set({...p,trousers:positionAt(t,v)})}}>{v==='under'?'Below bump':v==='over'?'Over bump':'Natural waist'}</button>)}</div>
   {checkPosition(t)&&<p role="status">Your band position changed. I kept the values you entered. Recheck circumference and both rises here before cutting.</p>}
   <h3>Body measurements</h3><p>{missing.length?missing.length+' sample values left. Enter your own sizes before cutting final fabric.':'All six body values entered. Check a practice pair first.'} A check means you supplied the value.</p>
   <div className="at-fields">{field('trousers','band','Band circumference')}{field('trousers','seat','Full seat')}{field('trousers','thigh','Upper thigh')}
    {field('trousers','inseam','Inseam')}{field('trousers','frontRise','Front rise')}{field('trousers','backRise','Back rise')}</div>
   <details><summary>Measure from trousers you like</summary><p>Use the same band position. Measure the front and back rises separately along the curved center seam, from the top of the band to the crotch seam. Measure the inseam to the finished hem. A finished leg opening is twice the flat width. Take the seat and thigh on the body so ease is added only once.</p></details>
   <h3>Adjustment</h3>
   <div className="at-units">{(['buttons','tabs'] as const).map(a=><button key={a} type="button" aria-pressed={t.adjuster===a}
    onClick={()=>set({...p,trousers:{...t,adjuster:a,pitch:!t.confirmed.includes('pitch')&&a==='tabs'?Math.max(20,t.pitch):t.pitch}})}>{a==='buttons'?'Buttonhole elastic':'Woven tabs'}</button>)}</div>
   <p>{t.adjuster==='buttons'?'Twin tapes let the back expand one slot at a time.':'Paired release pleats adjust without elastic.'} Use whole pairs of intervals. The current interval adds {mm(2*t.pitch)} around the band.</p>
   <div className="at-fields">{field('trousers','travel','Total adjustment')}{field('trousers','pitch','Slot spacing')}
    {field('trousers','hem','One leg hem around')}{field('trousers','ease','Seat ease')}</div>
   {t.adjuster==='buttons'&&<details open={swatch} onToggle={e=>show(e.currentTarget.open)}><summary>Check my elastic</summary>
    <p>Test 100 mm of elastic. For example, 145 mm comfortably stretched means 45% stretch. Enter recovery as a percentage of the extension that returns after release.</p>
    <div className="at-fields">{field('trousers','testedStretchPct','Stretch',true)}{field('trousers','recoveryPct','Recovery',true)}</div></details>}
  </div>
 }
 if(tool?.method==='fitted'&&tool.style==='bomber')return <div className="st-details">
  <h3>Collar & lining</h3>
  <div className="at-units">{(['rib','woven','corduroy'] as const).map(v=><button type="button" key={v} aria-pressed={v===(p.collar??'rib')} onClick={()=>set({...p,collar:v})}>{v==='rib'?'Rib knit':v==='woven'?'Woven':'Corduroy'}</button>)}</div>
  <div className="at-units">{(['silk','cotton','synthetic'] as const).map(v=><button type="button" key={v} aria-pressed={v===p.lining} onClick={()=>set({...p,lining:v})}>{v==='silk'?'Silk':v==='cotton'?'Cotton':'Synthetic'}</button>)}</div>
  {toggle('Inside zipper pocket',!!p.window,()=>set({...p,window:p.window?null:windowDefault()}))}
  {p.window&&<><p>Mark the left lining and pocket bag together. Measure the usable zipper between stops. It needs 6–50 mm beyond the window.</p>
   <div className="at-fields">{field('window','widthMm','Window width')}{field('window','heightMm','Window height')}{field('window','zipMm','Zipper length')}</div></>}
 </div>;
 if(tool?.method!=='carry'||tool.style==='pouch')return null;
 return <div className="st-details"><h3>Lining inserts</h3>
  {toggle('Removable cable route',!!p.route,()=>set({...p,route:p.route?null:routeDefault()}))}
  {p.route&&<><p>Measure the largest plug and the power bank. This opening takes a removable lead. Check the cable maker’s bend radius.</p>
   <div className="at-units">{(['left','right'] as const).map(side=><button type="button" key={side} aria-pressed={side===p.route?.side}
    onClick={()=>set({...p,route:{...p.route!,side}})}>{side==='left'?'Exit left':'Exit right'}</button>)}</div>
   <div className="at-fields">{field('route','plugWidthMm','Plug width')}{field('route','plugHeightMm','Plug thickness')}
    {field('route','batteryWidthMm','Battery width')}{field('route','batteryHeightMm','Battery height')}{field('route','batteryDepthMm','Battery depth')}{field('route','bendMm','Bend radius')}</div></>}
  {toggle('Bottle sleeve',hasBottle(p.bays),()=>set({...p,bays:toggleInsert(p.bays,'bottle',!hasBottle(p.bays))}))}
  {hasBottle(p.bays)&&<><p>Include the cap in both measurements. Grip room is extra space on each side.</p>
   <div className="at-fields">{field('bays','bottleDiameterMm','Bottle diameter')}{field('bays','bottleHeightMm','Bottle height')}
    {field('bays','insulationMm','Insulation thickness')}{field('bays','gripMm','Grip room')}</div></>}
  {toggle('Wipe refill pocket',hasWipes(p.bays),()=>set({...p,bays:toggleInsert(p.bays,'wipes',!hasWipes(p.bays))}))}
  {hasWipes(p.bays)&&p.bays&&(legacyInserts(p.bays)?
    <p>Original slim refill. <button type="button" onClick={()=>set({...p,bays:toggleInsert(p.bays,'wipes',true)})}>Size to my pack</button></p>:
    <><p>Measure the sealed pack including its lid. The pull slot is centered.</p>
    {(p.bays.wipeDepthMm??0)>flatRefillLimitMm&&<p>A three-sided gusset adds {mm(p.bays.wipeDepthMm!+8)} of depth, including loading room.</p>}
    <div className="at-fields">{field('bays','wipeWidthMm','Refill width')}{field('bays','wipeHeightMm','Refill height')}
      {field('bays','wipeDepthMm','Refill depth')}</div></>)}
  {toggle('Movable divider',!!p.bays?.divider,()=>set({...p,bays:toggleInsert(p.bays,'divider',!p.bays?.divider)}))}
  {p.bays?.divider&&<div className="at-fields">{field('bays','dividerOffsetMm','Extra bay width')}</div>}
 </div>
}
