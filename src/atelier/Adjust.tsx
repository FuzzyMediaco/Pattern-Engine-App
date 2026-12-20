import {adjustWearable,itemFabrics,shellFabrics,wearableLabel,type ShellOverrides} from './wearables';
import {FitMechanisms} from './FitMechanisms';
import {emptyPlan,stitchSchema} from '../stitch/plan';
import {isActivity} from '../stitch/actions';
import {useState} from 'react';
import {Check} from 'lucide-react';
import {StudioSheet} from '../components/StudioControls';
import {blocks, garmentMeasurementsSchema,type GarmentMeasurements} from '../ai/garmentPlan';
import {conceptOf,construct} from './construct';
import {bandMethods,bomberControls,bomberEdit,type AccessChoice,type BandMethod,type TabFabric} from './bomberEditor';
import type {Change} from './session';
import type {UniversalPatternBundle as Pattern} from '../types/pattern';

const colors=['#B84B40','#D97A43','#E4AD68','#E9D8BC','#8BA781','#316563','#4A6791','#452F50','#C08AA1','#6C423A','#25252B'];
const label=(key:string)=>key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
type Body=keyof GarmentMeasurements;
export function Adjust({pattern,cancel,apply}:{pattern:Pattern;cancel:()=>void;apply:(change:Change)=>void}){
  const prior=pattern.draftSpec!;
  const [current]=useState(()=>pattern.atelier?.current??conceptOf(prior));
  const [program,update]=useState(()=>prior.stitch??emptyPlan());
  const [color,setColor]=useState(pattern.primaryColor);
  const [fabric,setFabric]=useState(current?.material);
  const [shells,setShells]=useState<ShellOverrides>({});
  const [error,setError]=useState('');
  const [units,setUnits]=useState(pattern.unitSystem);
  const factor=units==='in'?25.4:units==='cm'?10:1;
  const [fields,setFields]=useState<Record<string,number>>({});
  const [bomber]=useState(()=>bomberControls(pattern));
  const [access,chooseAccess]=useState<AccessChoice>(bomber?.access??{turningSeam:'sleeve',turningSide:'left',facingInterfacing:'none'});
  const [bandMethod,chooseBand]=useState<BandMethod>(bomber?.method??'auto');
  const [tabFabric,chooseTabFabric]=useState<TabFabric>(bomber?.waistTabFabric??'shell');
  const [shape,setShape]=useState(current?.tool.method==='outline'?current.tool.build:'padded');
  const tool=current?.tool;
  const [contrast,setContrast]=useState(tool?.method==='program'?tool.contrastColor:undefined);
  const [smooth,round]=useState(tool?.method==='outline'&&tool.smooth);
  const skirt=prior.constructionId==='measured-skirt';
  const suit=prior.constructionId==='tailoring';
  const wearable=skirt||suit;
  const garment=prior.options??{};
  const confirmed=new Set(String(garment.confirmedFields??'').split(',').filter(Boolean));
  const tailored=!!program.trousers;
  const block=!tailored&&tool?.method==='block';
  const fitted=tool?.method==='fitted';
  const body=fitted?(prior.cloudDesign?.garmentMeasurements??blocks[tool.block]):undefined;
  const size=Object.entries(block?prior.measurements??{}:body??{}).filter(([key])=>{
    if(!suit)return true;
    if(['seat','band','thigh','inseam','frontRise','backRise'].includes(key))return !!garment.trousers;
    if(['biceps','wrist','hpsToBust','shoulderToElbow','shoulderToWrist','waistToHips'].includes(key))return !!garment.jacket;
    return !!garment.jacket||!!garment.waistcoat;
  });
  const number=(key:string,name:string,value:number,unit=true)=><label key={key+units}>{name}
    {wearable&&key in (prior.measurements??{})&&<small> {confirmed.has(key)||key in fields?'✓':'Sample'}</small>}
    <input aria-label={name} type="number" step="any" required
    defaultValue={Number.isFinite(fields[key]??value)?Number(((fields[key]??value)/(unit?factor:1)).toFixed(units==='in'?3:2)):''}
    onChange={event=>setFields({...fields,[key]:event.currentTarget.valueAsNumber*(unit?factor:1)})}/></label>;
  function save(){
    if(Object.values(fields).some(n=>!Number.isFinite(n)))return setError('Enter each dimension before applying.');
    const checked=stitchSchema.safeParse(program);
    if(!checked.success){
      const issue=checked.error.issues[0];
      return setError(label(issue.path.join(' '))+' • '+issue.message+'. Limits are in mm.');
    }
    const locks={...pattern.atelier?.locks??prior.cloudDesign?.locks};
    if(wearable){
      try{
        const spec=adjustWearable(prior,fields,color,fabric,shells);
        if(skirt&&spec.options?.lengthConfirmed)locks.height=spec.scaleMm.height;
        apply({spec,locks});
      }catch(e){setError((e as Error).message)}
      return;
    }
    const c=structuredClone(current);
    if(!c||block){
      const spec=structuredClone(prior);
      spec.primaryColor=color;
      if(spec.cloudDesign)spec.cloudDesign.proposal.color=color;
      if(spec.measurements)spec.measurements={...spec.measurements,...fields};
      apply({spec,locks});return;
    }
    c.color=color;delete c.operations;
    if(fabric)c.material=fabric;
    for(const key of ['width','height','depth'] as const) if(fields[key]!==undefined) {
      if(fields[key]<20||fields[key]>1800)return setError('Choose dimensions between 20 and 1,800 mm.');
      locks[key]=c[key]=Math.round(fields[key]*1000)/1000;
    }
    const t=c.tool;
    if(t.method==='program'){
      if(contrast)t.contrastColor=contrast;
      if(t.lets)for(const k of Object.keys(t.lets)){
        const value=fields['parameter-'+k];
        if(value!==undefined)t.lets[k]=value;
      }
    }
    if(t.method==='outline'){
      t.smooth=smooth;t.build=shape;
      if(shape!=='gusset')delete locks.depth;
    }
    if(t.method==='volume'){
      for(const [i,g] of t.groups.entries()){
        g.length=fields['limb'+i]??g.length;
        g.bend=fields['bend'+i]??g.bend;
      }
    }
    if(t.method==='carry'&&t.style!=='pouch')t.strapLength=fields.strap??t.strapLength;
    const measures:Partial<GarmentMeasurements>={};
    if(t.method==='fitted'){
      size.forEach(([key])=>{if(key in fields)measures[key as Body]=fields[key]});
      const parsed=garmentMeasurementsSchema.safeParse({...body,...measures});
      if(!parsed.success)return setError('Check '+label(parsed.error.issues[0].path.join(' '))+' and the selected units.');
      t.sweep=fields.sweep??t.sweep;
      t.ease=fields.ease??t.ease;
      if(t.layer){
        if(fields.peaks!==undefined&&(!Number.isInteger(fields.peaks)||fields.peaks<2||fields.peaks>6))
          return setError('Choose two to six peaks.');
        t.layer.peaks=fields.peaks??t.layer.peaks;
        t.layer.ridgeMm=fields.ridge??t.layer.ridgeMm;
        t.layer.dropMm=fields.drop??t.layer.dropMm;
      }
    }
    const change={locks,program:isActivity(program)||prior.stitch?program:undefined,measures:Object.keys(measures).length?measures:undefined};
    const trim=bomber&&bomberEdit(bomber,fields,bandMethod,tabFabric,access);
    if(trim){
      try{
        const {spec}=construct(c,{...change,bomberEdit:trim,prior,request:'Fit and fabric',units:pattern.unitSystem,source:'prompt'});
        apply({spec,locks});
      }catch(e){setError((e as Error).message);}
      return;
    }
    apply({concept:c,...change});
  }
  const controls=(keys:string[])=><div className="at-fields">{keys.map(key=>
    number(key,wearableLabel[key]??label(key),key==='length'?prior.scaleMm.height:key==='seamAllowanceMm'?prior.seamAllowanceMm:
      Number(garment[key]),key!=='buttons'&&!wearableLabel[key]?.includes('%')))}</div>;
  const shell=(item:keyof ShellOverrides)=><label className="at-fabric">{label(item)} fabric
    <select value={shells[item]??String(garment[item+'Fabric']??'')}
      onChange={e=>setShells({...shells,[item]:e.currentTarget.value})}>
      <option value="">Main fabric ({fabric})</option>
      {itemFabrics.map(name=><option key={name} value={name}>{label(name)}</option>)}
    </select>
  </label>;
  return <StudioSheet className="at-dialog" title="Fit & fabric" onClose={cancel} footer={<>
    <span>{units==='in'?'Inches':units==='cm'?'Centimeters':'Millimeters'}</span>
    <button className="at-button" onClick={save}><Check size={16}/> Apply</button>
  </>}>
    {current&&(!block||wearable)&&<label className="at-fabric">Main fabric
      <select value={fabric} onChange={event=>setFabric(event.target.value as typeof fabric)}>
        {[...new Set([current.material,...(wearable?shellFabrics:tailored?['cotton','linen','twill','wool','denim']:fitted?['canvas','satin','linen','cotton','twill','denim','wool','taffeta']:
          tool?.method==='carry'?['canvas','denim','cotton','linen','twill']:['fleece','minky','felt','cotton','canvas','linen','twill'])])]
          .map(name=><option key={name} value={name}>{label(name)}</option>)}
      </select>
    </label>}
    <div className="at-swatches">{colors.map(hex=><button key={hex} title={'Use '+hex} style={{background:hex}}
      aria-label={'Use '+hex} aria-pressed={color===hex} onClick={()=>setColor(hex)}/>)}
      <input type="color" aria-label="Custom color" value={/^#[a-f0-9]{6}$/i.test(color)?color:'#a04161'} onChange={e=>setColor(e.target.value)}/>
    </div>
    <div className="at-units">{(['in','cm','mm'] as const).map(u=><button key={u} aria-pressed={u===units} onClick={()=>setUnits(u)}>{u}</button>)}</div>
    {tool?.method==='outline'&&<>
      <div className="at-units">{(['padded','gusset','flat'] as const).map(s=><button key={s} aria-pressed={s===shape} onClick={()=>setShape(s)}>{s}</button>)}</div>
      <label><input type="checkbox" checked={smooth} onChange={e=>round(e.target.checked)}/> Round the corners</label>
    </>}
    {skirt&&<>
      <h3>Finished skirt</h3>
      <p>Measure from the top of the waistband to the finished hem. Ease adds room around the body. Seam allowance is outside the stitch line.</p>
      {controls(['length','hemSweepMm','bandDepthMm','openingMm','waistEaseMm','hipEaseMm'])}
      <label><input type="checkbox" checked={!!(fields.bandTravelMm??garment.bandTravelMm)}
        onChange={e=>setFields({...fields,bandTravelMm:e.target.checked?Number(garment.bandTravelMm??80):0})}/> Adjustable side tabs</label>
      {!!(fields.bandTravelMm??garment.bandTravelMm)&&<>
        <p>The first buttonholes fit your waist plus ease. Both tabs open by the same number of stops.</p>
        <div className="at-fields">{number('bandTravelMm','Total expansion',Number(garment.bandTravelMm??80))}
          {number('bandPitchMm','Spacing on each tab',Number(garment.bandPitchMm??20))}</div>
      </>}
      <p>{garment.circle?'The full circle sets the sweep from length and waist. Entering a new sweep changes it to a shaped flare.':'Change the hem sweep to adjust the flare below the hip.'}</p>
    </>}
    {suit&&<>
      {!!garment.jacket&&<>
        <h3>Suit jacket</h3>{shell('jacket')}
        <p>Ease is a percentage of each body measurement. Lapel extensions widen each side from its original notch. Left and right refer to the wearer.</p>
        {controls(['chestEase','waistEase','hipsEase','lengthBonus','buttons','leftLapelMm','rightLapelMm'])}
      </>}
      {!!garment.waistcoat&&<><h3>Waistcoat</h3>{shell('waistcoat')}{controls(['vestEaseMm','vestWaistEaseMm'])}</>}
      {!!garment.trousers&&<><h3>Trousers</h3>{shell('trousers')}
        <p>Each step releases both tabs together. Use at least 20 mm between adjacent buttonholes.</p>
        {controls(['trouserEaseMm','trouserHemMm','trouserTravelMm','trouserPitchMm'])}</>}
    </>}
    {wearable&&<><h3>Cutting</h3>{controls(['seamAllowanceMm','fabricWidthMm'])}</>}
    <FitMechanisms unit={units} tool={tool} program={program} set={update}/>
    {current&&!block&&!tailored&&<><h3>{tool?.method==='volume'?'Body, excluding limbs':tool?.method==='outline'?'Stitch outline before filling':'Pattern measurements'}</h3>
      <div className="at-fields">
        {!fitted&&number('width','Width',current.width)}
        {number('height',fitted?'Shoulder to hem':'Height',current.height)}
        {(!fitted&&(tool?.method!=='outline'||shape==='gusset'))&&number('depth','Depth',current.depth)}
        {fitted&&number('ease','Chest ease',tool.ease)}
        {fitted&&number('sweep','Hem sweep',tool.sweep)}
        {fitted&&tool.layer&&number('drop','Overskirt length',tool.layer.dropMm)}
        {fitted&&tool.layer&&number('peaks','Hem peaks',tool.layer.peaks,false)}
        {fitted&&tool.layer&&number('ridge','Ridge depth',tool.layer.ridgeMm)}
        {tool?.method==='carry'&&tool.style!=='pouch'&&number('strap','Strap length',tool.strapLength)}
      </div></>}
    {bomber&&<>
      <h3>Front facings{bomber.turningGapMm!==undefined?' and lining':''}</h3>
      <label className="at-fabric">Facing support
        <select value={access.facingInterfacing} onChange={e=>chooseAccess({...access,facingInterfacing:e.target.value as AccessChoice['facingInterfacing']})}>
          <option value="none">None</option>
          <option value="fusible">Woven fusible</option><option value="sew-in">Woven sew-in</option>
          <option value="nonwoven-fusible">Nonwoven fusible</option><option value="nonwoven-sew-in">Nonwoven sew-in</option>
        </select>
      </label>
      {bomber.turningGapMm!==undefined&&<>
        <label className="at-fabric">Turn through
          <select value={access.turningSeam} onChange={e=>chooseAccess({...access,turningSeam:e.target.value as AccessChoice['turningSeam']})}>
            <option value="sleeve">Sleeve lining</option><option value="side">Lining side seam</option>
          </select>
        </label>
        <label className="at-fabric">Wearer’s side
          <select value={access.turningSide} onChange={e=>chooseAccess({...access,turningSide:e.target.value as AccessChoice['turningSide']})}>
            <option value="left">Left</option><option value="right">Right</option>
          </select>
        </label>
        <div className="at-fields">{number('turningGapMm','Turning opening length',bomber.turningGapMm)}</div>
        <p>Measure along the lining seam. Test a gap in scrap fabric with the folded layers before closing the jacket.</p>
      </>}
      <h3>Sleeves and collar</h3>
      <p>Measure sleeve length to the folded cuff. Walk from the underarm to the pitch mark. Ease only the cap above it.</p>
      <div className="at-fields">
        {number('sleeveLengthMm','Finished sleeve length',bomber.sleeveLengthMm)}
        {number('sleevePitchMm','Underarm to pitch',bomber.sleevePitchMm)}
        {number('frontCapEaseMm','Front cap ease',bomber.frontCapEaseMm)}
        {number('backCapEaseMm','Back cap ease',bomber.backCapEaseMm)}
        {number('collarSetbackMm','Collar setback per end',bomber.collarSetbackMm)}
      </div>
      <h3>Waistband</h3>
      <p>Enter zero for a flush collar or a band without woven tabs. Each tab spans from the zipper to the rib seam.</p>
      <div className="at-fields">
        {number('waistTabWidthMm','Width of each tab',bomber.waistTabWidthMm)}
        {number('ribStretchPercent','Tested rib stretch (%)',bomber.ribStretchPercent,false)}
      </div>
      {(fields.waistTabWidthMm??bomber.waistTabWidthMm)>0&&<label className="at-fabric">Tab fabric
        <select value={tabFabric} onChange={e=>chooseTabFabric(e.target.value as TabFabric)}>
          <option value="shell">Shell</option><option value="canvas">Canvas</option>
        </select>
      </label>}
      <label className="at-fabric">Size rib by
        <select value={bandMethod} onChange={e=>chooseBand(e.target.value as BandMethod)}>
          {Object.entries(bandMethods).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {bandMethod!=='auto'&&<div className="at-fields">
        {number(bandMethod,bandMethod==='bandLengthMm'?'Relaxed rib length':bandMethods[bandMethod]+' (%)',
          bomber[bandMethod],bandMethod==='bandLengthMm')}
      </div>}
      <p>Leave the tabs flat. Reduction is measured against the remaining hem. Working stretch is measured against the relaxed rib.</p>
    </>}
    {tool?.method==='program'&&<>
      {tool.panels.some(p=>p.material==='Contrast')&&<label className="at-swatches">Contrast fabric <input type="color" value={contrast??'#c77c59'} onChange={e=>setContrast(e.target.value)}/></label>}
      {tool.lets&&<div className="at-fields">{Object.entries(tool.lets).map(([key,value])=>typeof value==='number'?number('parameter-'+key,label(key),value,false):null)}</div>}
      <small>Linked panel dimensions and seams recalculate when you apply changes. Named formula inputs keep their original units.</small>
    </>}
    {tool?.method==='volume' && !!tool.groups.length && <>
      <h3>Appendages</h3>{tool.groups.map((g,i)=><div key={i} className="at-fields">
        {number('limb'+i,g.name+' length',g.length)}
        {number('bend'+i,'Bend (°)',g.bend,false)}</div>)}</>}
    {!!size.length&&<><h3>Body measurements</h3>
      <p>{wearable?'Values marked Sample use '+prior.baseSize+'. A check means you supplied the value.':'Unconfirmed values use a sample body.'} Fit a toile before cutting your final fabric.</p>
      {suit&&!!garment.trousers&&<p>Measure around the intended band while seated and standing. On trousers you like, measure both rises along the curve from band top to crotch. Measure inseam from the crossing to the finished hem.</p>}
      <div className="at-fields">{size.map(([key,value])=>number(key,wearable?wearableLabel[key]??label(key):label(key),value,!wearable||key!=='shoulderSlope'))}</div></>}
    {error&&<p role="alert">{error}</p>}
  </StudioSheet>
}
