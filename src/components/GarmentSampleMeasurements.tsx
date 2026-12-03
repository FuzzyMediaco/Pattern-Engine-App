import { useState } from 'react';
import { Check } from 'lucide-react';
import { IconButton } from './StudioControls';
import {blocks,garmentMeasurementsSchema,type GarmentMeasurements} from '../ai/garmentPlan';
import {buildCloudSpec} from '../ai/compile';
import {formatLength,mmPerUnit} from '../local/intakeDimensions';
import type {ConfirmedDraftSpec} from '../types/pattern';

const fields:Record<keyof GarmentMeasurements,string>={
  bust:'Bust / chest circumference',waist:'Waist circumference',hip:'Full hip circumference',
  shoulder:'Shoulder breadth',arm:'Shoulder tip to wrist',wrist:'Wrist circumference',
  upperArm:'Upper arm circumference',handCircumference:'Hand around the knuckles with the thumb tucked',waistToHip:'Waist to hip level',bustToWaist:'Bust level to waist',
  shoulderToWaist:'Shoulder to waist',
  frontBustArc:'Front bust arc, side seam to side seam across the fullest bust',
};

export function GarmentSampleMeasurements({spec,onChange}:{spec:ConfirmedDraftSpec;onChange:(spec:ConfirmedDraftSpec)=>void}){
  const design=spec.cloudDesign!;
  const shape=design.proposal.shape;
  if(shape.kind!=='garment')return null;
  const reference=design.garmentMeasurements??blocks[shape.block];
  return <BodyFields key={JSON.stringify([shape,reference,spec.unitSystem])} spec={spec} reference={reference} onChange={onChange}/>;
}

function BodyFields({spec,reference,onChange}:{spec:ConfirmedDraftSpec;reference:GarmentMeasurements;onChange:(s:ConfirmedDraftSpec)=>void}){
  const design=spec.cloudDesign!,shape=design.proposal.shape;
  const [changes,setChanges]=useState<Partial<Record<keyof GarmentMeasurements,string>>>({});
  const [error,setError]=useState('');
  if(shape.kind!=='garment')return null;
  const factor=mmPerUnit(spec.unitSystem);
  const used: (keyof GarmentMeasurements)[]=shape.style==='bomber'
    ? ['bust','waist','hip','shoulder','arm','upperArm','wrist','handCircumference']
    : ['bust','frontBustArc','waist','hip','waistToHip','bustToWaist','shoulderToWaist'];
  function apply(){
    try{
      const converted=Object.fromEntries(Object.entries(changes).map(([key,display])=>[key,
        display.trim()?Number(display)*factor:(key==='frontBustArc'||key==='handCircumference')?undefined:NaN]));
      const checked=garmentMeasurementsSchema.safeParse({...reference,...converted});
      if(!checked.success){
        const key=checked.error.issues[0].path[0] as keyof GarmentMeasurements;
        throw Error('Check '+fields[key].toLowerCase()+' and the selected units.');
      }
      const measuredFields=Array.from(new Set([...(design.garmentMeasuredFields??[]),...Object.keys(changes) as (keyof GarmentMeasurements)[]]))
        .filter(key=>checked.data[key]!==undefined);
      const next=buildCloudSpec({...design,garmentMeasurements:checked.data,garmentMeasuredFields:measuredFields,review:undefined},spec.unitSystem,spec.sourceType,spec);
      onChange(next);
    }catch(e){setError(e instanceof Error?e.message:'These measurements do not fit this garment block.');}
  }
  return <section aria-label="Garment measurements" className="space-y-3">
    <p className="text-sm font-semibold">{design.garmentMeasurements?'Personal toile measurements':'Fitting sample · block '+shape.block}</p>
    <p className="text-xs text-muted">Measure the body without wearing ease. Adjust the toile before cutting your fashion fabric.</p>
    {used.map(key=><label key={key} className="studio-field-label">{fields[key]} ({spec.unitSystem}) · {design.garmentMeasuredFields?.includes(key)?'entered':reference[key]===undefined?'optional':'block '+shape.block}
      <input className="studio-input" type="number" step="any" value={changes[key]??(reference[key]===undefined?'':Number((reference[key]/factor).toFixed(3)))}
        onChange={e=>setChanges({...changes,[key]:e.currentTarget.value})}/></label>)}
    <p className="text-sm">Garment length {formatLength(shape.lengthMm,spec.unitSystem)} · Hem sweep {formatLength(shape.hemSweepMm,spec.unitSystem)}</p>
    <div className="studio-setting-row"><span>Apply to fitting pattern</span>
      <IconButton label="Apply to fitting pattern" disabled={!Object.keys(changes).length} onClick={apply}><Check aria-hidden /></IconButton>
    </div>
    {error && <p role="alert" className="text-sm text-urgent">{error}</p>}
  </section>;
}
