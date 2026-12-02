import { useState } from 'react';
import { buildCloudSpec } from '../ai/compile';
import { mmPerUnit } from '../local/intakeDimensions';
import type { ConfirmedDraftSpec } from '../types/pattern';

export function CloudDesignParameters({spec,onChange}: {
  spec:ConfirmedDraftSpec; onChange:(spec:ConfirmedDraftSpec)=>void;
}) {
  const [editing,setEditing] = useState<{axis:'height'|'width'|'depth';value:string} | null>(null);
  const [error,setError] = useState('');
  const design = spec.cloudDesign!;
  const factor = mmPerUnit(spec.unitSystem);
  const shape = design.proposal.shape.kind === 'surface' ? 'Body ' : '';
  const fields = ['height','width','depth'] as const;
  function commit(axis: typeof fields[number], raw: string) {
    const value = Number(raw)*factor;
    if (!raw.trim() || !Number.isFinite(value) || value < 20 || value > 1800) {
      setError('Enter a measurement between '+(20/factor).toFixed(2)+' and '+(1800/factor).toFixed(2)+' '+spec.unitSystem+'.');
      return;
    }
    if (Math.abs(value-design.proposal.dimensions[axis])<0.001) {
      setError('');
      return;
    }
    try {
      const proposal = structuredClone(design.proposal);
      proposal.dimensions[axis] = Math.round(value*1000)/1000;
      const updated = buildCloudSpec({...design,proposal,locks:{...design.locks,[axis]:proposal.dimensions[axis]},
        review:undefined},spec.unitSystem,spec.sourceType,spec);
      setError('');
      onChange(updated);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'This measurement needs a different construction.');
    }
  }
  return <div className="space-y-3">
    {fields.map(axis=><label className="studio-field-label" key={axis}>
      {shape+axis} ({spec.unitSystem})
      <input className="studio-input" type="number" min={20/factor} max={1800/factor} step="any"
        value={editing?.axis===axis ? editing.value : Number((design.proposal.dimensions[axis]/factor).toFixed(3))}
        onFocus={event=>setEditing({axis,value:event.currentTarget.value})}
        onChange={event=>setEditing({axis,value:event.currentTarget.value})}
        onBlur={event=>{commit(axis,event.currentTarget.value);setEditing(null);}} />
    </label>)}
    {error && <p role="alert" className="text-sm text-urgent">{error}</p>}
  </div>;
}
