import {tabKinematics} from '../stitch/tabStudy';
import {leadService} from '../stitch/leadService';
import {lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import {Layers, Minus, Plus, RotateCcw, SlidersHorizontal} from 'lucide-react';
import {IconButton, StudioSheet} from '../components/StudioControls';
import {ink, studies, type Study} from '../stitch/spatial';
import {carryLayout} from '../stitch/carryLayout';
import {waistPlan} from '../stitch/trouserWaist';
import {formatLength} from '../local/intakeDimensions';
import type {ConfirmedDraftSpec, UniversalPatternBundle} from '../types/pattern';
import './Mechanism.css';

const Stage=lazy(()=>import('./MechanismStage').catch(()=>({default:()=><></>})));

function Sketch({spec,study,value,station,selected}:{selected:number;spec:ConfirmedDraftSpec;study:Study;value:number;station:number}){
  const s=spec.stitch!, p=value/study.max;
  if(study.kind==='indexed'&&study.tab){
    const t=study.tab;
    const {x,take}=tabKinematics(t,value);
    return <svg viewBox={[-12,-t.band,t.width+24,2*t.band].join(' ')}>
      <rect x={-10} y={-t.band/2} width={t.width+20-take} height={t.band} fill={ink.flax}/>
      <rect y={-t.height/2} width={t.width} height={t.height} fill={ink.forest}/>
      {t.slots.map(u=><rect key={u} x={u-1} y={-t.diameter/2-1} width={2} height={t.diameter+2} fill={ink.cream}/>)}
      <circle cx={x} r={t.diameter/2} fill={ink.brass}/>
    </svg>;
  }
  if(study.kind==='extension'){
    const {top:a,bottom:b,R,spacing,sleeveRadius:r,sleeveTop,sleeveLength,diameter}=leadService(spec)!;
    const w=Math.max(a.length,b.length)+12,h=spacing/2+Math.max(a.slotH,b.slotH)/2+20;
    return <svg viewBox={[-w,-h,2*w+R,2*h].join(' ')}>
      <path d={'M0 '+(-h)+'V'+(-a.y-a.slotH/2)+' M0 '+(-a.y+a.slotH/2)+'V'+(-b.y-b.slotH/2)+' M0 '+(-b.y+b.slotH/2)+'V'+h} stroke={ink.flax} strokeWidth="4"/>
      {p<.5&&<path d={'M'+(-a.wall)+' '+(-a.y)+' H0 A'+R+' '+R+' 0 0 1 '+R+' '+(-a.y+R)+' V'+(-b.y-R)+' A'+R+' '+R+' 0 0 1 0 '+(-b.y)+' H'+(-b.wall)} fill="none" stroke={ink.brass} strokeWidth={diameter}/>}
      <rect x={R+r} y={-sleeveTop} height={sleeveLength} width={2} fill={ink.forest} opacity={Math.max(.1,1-p*2)}/>
      {[a,b].map((end,i)=>{
        const {y,z,angle}=end.pose(p);
        return <rect key={i} x={-end.length/2} y={-end.height/2} width={end.length} height={end.height} rx="1"
          fill={i?ink.wine:ink.charcoal} transform={'translate('+z+' '+(-y)+') rotate('+angle*180/Math.PI+')'}/>;
      })}
    </svg>;
  }
  if(study.kind==='waist'){
    const w=waistPlan(s.trousers!), tabs=s.trousers!.adjuster==='tabs', h=w.depth;
    const first=tabs?w.anchor+w.button-w.take:w.button, depth=tabs?w.tabWidth:w.elasticWidth;
    const length=tabs?w.tabLength:first+w.travel/2+w.tail;
    const left=first+w.travel/2+8, width=left+length-first+8, slot=tabs?15:10;
    return <svg viewBox={[-left,-h,width,h*2].join(' ')}>
      <rect x={-left} y={-h/2} width={width} height={h} rx="2" fill={ink.flax}/>
      <g transform={'translate('+(-w.pitch*value)+' 0)'}>
        <rect x={-first} y={-depth/2} width={length} height={depth} fill={ink.forest}/>
        {w.settings.map((_,i)=><rect key={i} x={i*w.pitch-1.5} y={-slot/2} width="3" height={slot} rx="1" fill={ink.cream}/>)}
      </g>
      {!tabs&&<rect x={-left} y={-h/2} width={left-w.button} height={h} fill={ink.flax} stroke={ink.charcoal}/>}
      <circle r="6.2" fill={ink.brass} stroke={ink.charcoal}/>
    </svg>;
  }
  if(study.kind==='window'){
    const {zipMm:z,widthMm:w,heightMm:h}=s.window!;
    return <svg viewBox={[-z/2-20,-h-44,z+40,h*2+88].join(' ')}>
      <g transform={'translate(0 '+(-p*26)+')'}>
        <rect x={-w/2-12} y={-h/2-12} width={w+24} height={h+24} fill={ink.forest}/>
        <rect x={-w/2} y={-h/2} width={w} height={h} fill={ink.flax} stroke={ink.cream} strokeDasharray="3 1"/>
      </g>
      <g transform={'translate(0 '+p*24+')'}>
        <path d={'M'+(-z/2)+' 0h'+z} stroke={ink.charcoal} strokeWidth={h*.7}/>
        <path d={'M'+(-z/2)+' 0h'+z} stroke={ink.brass} strokeWidth={h*.45} strokeDasharray="1 .5"/>
      </g>
    </svg>;
  }
  if(study.kind==='bays'){
    const b=carryLayout(spec).bays!, u=s.bays!;
    const frame=spec.componentDesign?.insertFrame??spec.scaleMm;
    const left=(frame.depth??0)/2, span=frame.width;
    const height=Math.max(b.bottle?u.bottleHeightMm+b.foam+b.sleeveH:0,b.wipes?2*b.wipeH+18:0,u.divider?2*b.dividerH+6:0);
    const move=study.lift!(selected).name;
    const y=b.wipeY-frame.height;
    return <svg viewBox={[-10,-height-10,span+20,height+20].join(' ')}>
      <rect x="0" y={-height/2} width={span} height={height/2} fill="#d4c2b0"/>
      {b.bottle&&<g transform={'translate('+(b.centerX-left)+' 0)'}>
        <rect x={-b.outer/2} y={-b.sleeveH} width={b.outer} height={b.sleeveH} fill={ink.brass} stroke={ink.forest} strokeWidth="3"/>
        <rect x={-b.bore/2} y={-b.sleeveH} width={b.bore} height={b.sleeveH-b.foam} fill="#a1c8bf"/>
        <rect x={-u.bottleDiameterMm/2} y={-b.foam-u.bottleHeightMm- (move==='Bottle'?p*b.sleeveH:0)} width={u.bottleDiameterMm} height={u.bottleHeightMm} fill={ink.flax} rx="10"/>
      </g>}
      {u.divider&&<rect x={b.lane+b.wingW*station} y={-b.dividerH-6-(move==='Divider'?p*b.dividerH:0)} width="4" height={b.dividerH} fill={ink.wine}/>}
      {b.wipes&&<g transform={'translate('+(b.wipeX-left)+' '+y+')'}>
        <rect x={(b.wipeW-(b.packW||b.wipeW))/2} y={(b.wipeH-(b.packH||b.wipeH))/2-(move==='Refill'?p*b.wipeH:0)} width={b.packW||b.wipeW} height={b.packH||b.wipeH} rx="3" fill={ink.cream}/>
        <path fill="#a5887d" fillRule="evenodd" d={`M0 0h${b.wipeW}v${b.wipeH}H0Z M${(b.wipeW-b.wipeSlotW)/2} ${(b.wipeH-b.wipeSlotH)/2}h${b.wipeSlotW}v${b.wipeSlotH}h${-b.wipeSlotW}Z`}/>
      </g>}
    </svg>;
  }
  const r=carryLayout(spec).route!;
  const y=r.bankY-r.y;
  return <svg viewBox={[-r.bankW-20,-r.patchH/2-10,2*r.bankW+40,y+r.bankH+r.patchH/2+20].join(' ')}>
    <rect x={-r.patchW/2} y={-r.patchH/2} width={r.patchW} height={r.patchH} fill={ink.forest}/>
    <rect x={-r.slotW/2} y={-r.slotH/2} width={r.slotW} height={r.slotH} fill={ink.flax}/>
    <rect x={-r.bankW/2} y={y} width={r.bankW} height={r.bankH} fill={ink.wine}/>
    <path d={'M0 0V'+y} stroke={ink.brass} strokeWidth="5"/>
    <rect x={-r.channelW/2} y={r.channelTop-r.y} width={r.channelW} height={r.channelH} fill={ink.forest} opacity={1-p*.8}/>
  </svg>;
}

function Inspector({pattern,study}:{pattern:UniversalPatternBundle;study:Study}){
  const [selected,select]=useState(-1),[value,set]=useState(study.initial),[station,move]=useState(0);
  const [ready,show]=useState(false),[lost,fail]=useState(false);
  const [projection,change]=useState<'angle'|'flat'|'back'>('angle');
  const [zoom,scale]=useState(1), [reset,count]=useState(0);
  const onReady=useCallback(()=>show(true),[]);
  const onFailure=useCallback(()=>fail(true),[]);
  const flat=!ready||lost, slider=useId(), spec=pattern.draftSpec!;
  const divider=study.kind==='bays'&&spec.stitch?.bays?.divider?carryLayout(spec).bays:undefined;
  const control=study.lift?.(selected)??study;
  const movement=useRef(0);
  useEffect(()=>()=>cancelAnimationFrame(movement.current),[]);
  const go=(target:number)=>{
    cancelAnimationFrame(movement.current);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || value===target){
      set(target);return;
    }
    const start=performance.now(), duration=study.kind==='waist'?850:570;
    const travel=(time:number)=>{
      const t=Math.max(0,Math.min(1,(time-start)/duration));
      const current=value+(target-value)*t*t*(3-2*t);
      set(study.tab?current:Math.round(current));
      if(t<1)movement.current=requestAnimationFrame(travel);
    };
    movement.current=requestAnimationFrame(travel);
  };
  const adjust=(mode:typeof projection)=>{
    scale(1);change(mode);count(n=>n+1);
  };
  return <>
    <div className="mech-stage">
      {!lost&&<Suspense fallback={null}><Stage {...{fraction:value/study.max,spec,study,selected,station,projection,zoom,reset,onPick:select,onReady,onFailure}}/></Suspense>}
      {flat&&<div className="mech-flat" role="img" aria-label={study.title+' schematic'}><Sketch {...{study,spec,value,station,selected}}/></div>}
      <div className="mech-badge">{flat?'Flat diagram':'3D cutaway'} · {flat?'use the slider':'drag to rotate'}</div>
      {!flat&&<div className="mech-tools">
        <IconButton label="Zoom in" disabled={zoom>=2} onClick={()=>scale(z=>z+.25)}><Plus/></IconButton>
        <IconButton label="Zoom out" disabled={zoom<=.75} onClick={()=>scale(z=>z-.25)}><Minus/></IconButton>
        <IconButton label="Reset view" onClick={()=>adjust('angle')}><RotateCcw/></IconButton>
      </div>}
      {!flat&&<div className="mech-angles">
        {(['angle','flat','back'] as const).map(m=><button key={m} aria-pressed={projection===m} onClick={()=>adjust(m)}>{m==='angle'?'Angle':m==='flat'?study.kind==='bays'?'Top':'Front':'Back'}</button>)}
      </div>}
    </div>
    <div className="mech-options">
      <label htmlFor={slider}><b>{control.slider}</b><output>{control.describe(value)}</output></label>
      <div className="mech-slider">
        <button onClick={()=>go(0)}>{study.start}</button>
        <input type="range" id={slider} min="0" step="1" max={study.max} value={value} onChange={e=>{cancelAnimationFrame(movement.current);set(e.currentTarget.valueAsNumber)}} aria-valuetext={control.describe(value)}/>
        <button onClick={()=>go(study.max)}>{study.end}</button>
      </div>
      {divider&&<div className="mech-rail" role="group" aria-label="Divider station">
        <span>Divider</span>{[0,1,2].map(n=><button key={n} aria-pressed={n===station} onClick={()=>move(n)}>
          {n?'+'+formatLength(n*divider.wingW,pattern.unitSystem):'First rail'}</button>)}
      </div>}
      <div className="mech-parts" role="group" aria-label="Identify a part">
        {study.parts.map(({name,color},i)=><button key={name} aria-pressed={selected===i} onClick={()=>select(selected===i?-1:i)}>
          <i style={{backgroundColor:color}}/>{name}</button>)}
      </div>
      <p aria-live="polite">{selected<0?control.checks[2]:study.parts[selected].note}</p>
      <div className="mech-notes">{control.checks.slice(0,2).join(' · ')}<br/>Teaching view with exaggerated layer spacing. Verify on a sample.</div>
    </div>
  </>;
}

export function Mechanism({pattern}:{pattern:UniversalPatternBundle}){
  const available=useMemo(()=>studies(pattern),[pattern]);
  const [index,open]=useState<number|null>(null);
  if(!available.length)return null;
  const item=index===null?null:available[index];
  const label=available.length>1?'Inspect layers':available[0].title;
  return <>
    <button type="button" className="mech-launch" onClick={()=>open(0)} aria-haspopup="dialog"><SlidersHorizontal size={16}/>{label}</button>
    {item&&<StudioSheet title={item.title} className="at-dialog mech-dialog" onClose={()=>open(null)}>
      {available.length>1&&<div className="mech-rail">{available.map(({kind,title},i)=><button key={kind+i} onClick={()=>open(i)} aria-pressed={index===i}><Layers size={15}/>{title}</button>)}</div>}
      <Inspector key={pattern.id+item.kind+index} pattern={pattern} study={item}/>
    </StudioSheet>}
  </>;
}
