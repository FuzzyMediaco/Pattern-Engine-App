import { useState } from 'react';
import type { ConfirmedDraftSpec } from '../types/pattern';
import type { DesignIntent, PlushIntent } from '../local/developable/compose';
import { specWithIntent } from '../local/generativeIntake';
import { mmPerUnit } from '../local/intakeDimensions';

export function DesignParameters({spec,onChange}:{spec:ConfirmedDraftSpec;onChange:(spec:ConfirmedDraftSpec)=>void}) {
  const [error,setError]=useState('');
  const design=spec.intent;
  if(!design)return null;
  const unit=mmPerUnit(spec.unitSystem);
  function update(intent:DesignIntent) {
    try {
      onChange(specWithIntent(spec,intent));
      setError('');
    } catch(e) {
      setError(e instanceof Error?e.message:'Check the design measurements.');
    }
  }
  function field(label:string,value:number,apply:(value:number)=>void,asDegrees=false) {
    const scale=asDegrees?1:unit;
    return <label className="studio-field-label" key={label}>{label} ({asDegrees?'°':spec.unitSystem})
      <input key={value} className="studio-input" inputMode="decimal" defaultValue={+(value/scale).toFixed(3)}
        onBlur={event=>{
          const n=Number(event.currentTarget.value);
          if(event.currentTarget.value.trim()&&Number.isFinite(n))apply(n*scale);
          else setError('Enter a numeric value for '+label.toLowerCase()+'.');
        }} />
    </label>;
  }
  return <div className="design-fields">
    {design.kind==='plush-shell' ? <>
      {field('Finished height',design.height,height=>update({...design,height,heightConfirmed:true}))}
      {!design.heightConfirmed && <button type="button" className="studio-quiet" onClick={()=>update({...design,heightConfirmed:true})}>Use this height</button>}
      {field('Body width',design.bodyWidth,bodyWidth=>update({...design,bodyWidth}))}
      {field('Body depth',design.bodyDepth,bodyDepth=>update({...design,bodyDepth}))}
      {field('Limb length',design.armReach,armReach=>update({...design,armReach}))}
      {field('Curl',design.curl,curl=>update({...design,curl}),true)}
      <label className="studio-field-label">Head shape
        <select className="studio-input" value={design.head}
          onChange={e=>update({...design,head:e.target.value as PlushIntent['head']})}>
          <option value="rounded">Rounded</option><option value="oval">Oval</option><option value="elongated">Elongated</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={design.contrast} onChange={e=>update({...design,contrast:e.target.checked})} />
        Contrast underside
      </label>
    </> : <>
      {field('Cover width',design.width,width=>update({...design,width}))}
      {field('Cover length',design.length,length=>update({...design,length}))}
      {field('Sidewall drop',design.depth,depth=>update({...design,depth}))}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={design.padded} onChange={e=>update({...design,padded:e.target.checked})} /> Padded top
      </label>
    </>}
    {error && <p className="col-span-full text-sm text-urgent" role="alert">{error}</p>}
  </div>;
}
