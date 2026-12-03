import { ArrowUp, Check, DoorOpen, Link2, Plus, Redo2, Scissors, Trash2, Undo2, Unlink2, MoveUp } from 'lucide-react';
import { IconButton } from './StudioControls';
import OutlineSketch from './OutlineSketch';
import { useState } from 'react';
import type { ConfirmedDraftSpec } from '../types/pattern';
import { componentDesignSchema, endpointKey, type ComponentForm, type ComponentPanel, type Design, type Endpoint } from '../local/developable/design';
import { buildForm, formRanges } from '../local/developable/forms';
import { geometryPath, geometrySchema, sampleGeometry } from '../local/developable/geometry';
import { defaultForm, formNames, starterDesign, starterNames, type Starter } from '../local/developable/starters';
import { fittedSkirt } from '../local/developable/fit';
import { exampleLoft, loftCircumferenceLoss, type Loft } from '../local/developable/loft';
import { mmPerUnit, singleLength } from '../local/intakeDimensions';

const field = 'min-h-11 w-full rounded-lg border border-edge bg-paper px-2 text-sm text-ink';
const dimensions: Record<string, string> = {
  width: 'Stitch width', height: 'Stitch height', corner: 'Corner radius', diameter: 'Diameter',
  largeDiameter: 'Large opening diameter', smallDiameter: 'Small opening diameter',
  finishedWaist:'Finished waist of this quarter',finishedHip:'Finished hip of this quarter',hem:'Finished hem of this quarter',
  hipDrop:'Waist to hip',length:'Panel length',dartIntake:'Dart intake',dartDepth:'Dart depth',opening:'Upper centre seam length',
  shoulderMm:'Width beyond the limb root',reach:'Limb centerline length',mouth:'Stitch width at root',tipWidth:'Tip width',curlDegrees:'Curl (degrees)',
  axialLength: 'Finished length along the axis', depth: 'Wall depth', panels: 'Number of gores',
};
const human = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (first) => first.toUpperCase());

function LengthField({ value, units, label, update, count }: {
  value: number;
  units: ConfirmedDraftSpec['unitSystem'];
  label: string;
  update: (value: number) => void;
  count?: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const factor = count ? 1 : mmPerUnit(units);
  return <label className="block space-y-1 text-sm">{label}{!count && ' (' + units + ')'}
    <input className={field} inputMode={count ? 'numeric' : 'decimal'} value={editing ?? Number((value / factor).toFixed(4))}
      onChange={event => {
        const input = event.currentTarget.value;
        setEditing(input);
        const signed = input.trim().startsWith('-');
        const length = input.trim() === '0' ? 0 : count ? Number(input) :
          (signed ? -1 : 1) * (singleLength(signed ? input.trim().slice(1) : input, units) ?? NaN);
        if (input.trim() && length !== undefined && Number.isFinite(length)) update(length);
      }}
      onBlur={() => setEditing(null)} />
  </label>;
}

function OutlineEditor({ form, update }: { form: Extract<ComponentForm, { kind: 'outline' }>; update: (form: ComponentForm) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  return <div className="space-y-2">
    <label className="block space-y-1 text-sm">Outline curve data (millimetres)
      <textarea className={field + ' h-36 py-2 font-mono'} spellCheck={false}
        value={text ?? JSON.stringify(form.geometry, null, 2)} onChange={e => setText(e.currentTarget.value)} />
    </label>
    <IconButton label="Apply outline" onClick={() => {
      try {
        const geometry = geometrySchema.parse(text === null ? form.geometry : JSON.parse(text));
        sampleGeometry(geometry);
        update({ kind: 'outline', geometry });
        setText(null);
        setError('');
      } catch (problem) { setError(problem instanceof Error ? problem.message : 'The outline could not be read.'); }
    }}><Check aria-hidden /></IconButton>
    {error && <p role="alert" className="break-words text-sm">{error}</p>}
  </div>;
}

function outlinePreview(panel: ComponentPanel, panels: ComponentPanel[], lofts?: Loft[]) {
  try {
    const { geometry } = buildForm(panel.form, panels, lofts);
    const { points } = sampleGeometry(geometry);
    const left = Math.min(...points.map(p => p.x)), right = Math.max(...points.map(p => p.x));
    const top = Math.min(...points.map(p => p.y)), bottom = Math.max(...points.map(p => p.y));
    return <svg role="img" aria-label={panel.label + ' stitch outline'} viewBox={`${left - 12} ${top - 12} ${right-left+24} ${bottom-top+24}`} className="mx-auto h-28 w-full bg-tinted">
      <path d={geometryPath(geometry)} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" strokeWidth={1.8} />
    </svg>;
  } catch (error) {
    return <p className="text-sm" role="status">{error instanceof Error ? error.message : 'Check this component’s measurements.'}</p>;
  }
}

export default function ComponentWorkbench({ spec, onChange }: {
  spec: ConfirmedDraftSpec;
  onChange: (spec: ConfirmedDraftSpec) => void;
}) {
  const [size, setSize] = useState('');
  const [sizeName, setSizeName] = useState('');
  const alternates = spec.componentSizes ?? [];
  const alternate = alternates.find(item => item.label === size);
  const design = alternate?.design ?? spec.componentDesign ?? starterDesign('cover');
  const write = (next: Design) => onChange(alternate
    ? { ...spec, componentSizes: alternates.map(item => item.label === size ? { ...item, design: next } : item) }
    : { ...spec, componentDesign: next });
  const [back, setBack] = useState<Design[]>([]);
  const [ahead, setAhead] = useState<Design[]>([]);
  const [fitError,setFitError]=useState('');
  const [importError, setImportError] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  function set(next: Design) {
    if (JSON.stringify(next) === JSON.stringify(design)) return;
    setBack([...back.slice(-39), design]);
    setAhead([]);
    write(next);
  }
  function changePanel(panel: ComponentPanel) {
    set({ ...design, panels: design.panels.map(p => p.id === panel.id ? panel : p) });
  }
  const occupied = new Set([...design.joins.flatMap(j => j.overlay ? [endpointKey(j.a)] : [endpointKey(j.a), endpointKey(j.b)]),
    ...design.finishes.map(f => endpointKey(f.edge))]);
  const available = new Map<string, { label: string; endpoint: Endpoint }>();
  const allEdges = new Map<string, { label: string; endpoint: Endpoint }>();
  const [joiningLayer, setJoiningLayer] = useState(false);
  for (const panel of design.panels) {
    try {
      const edges = [...formRanges(panel.form, design.panels, design.lofts).keys()];
      for (let copy = 0; copy < Math.min(16, panel.quantity); copy++)
        for (const edge of edges.filter(name=>panel.form.kind!=='fitted-panel'||name!=='dartIntake')) {
          const endpoint = { panel: panel.id, copy, edge };
          const key = endpointKey(endpoint);
          const item = { endpoint, label: `${panel.label} · ${panel.quantity === 1 ? '' : 'copy ' + (copy+1) + ' · '}${human(edge)}` };
          allEdges.set(key, item);
          if (!occupied.has(key) && ![...occupied].some(id=>id.startsWith(key+':'))) available.set(key, item);
        }
    } catch { /* Invalid dimensions are shown beside the panel. */ }
  }
  const edgeLabel = (e: Endpoint) => `${design.panels.find(p => p.id === e.panel)?.label ?? e.panel}, copy ${e.copy+1} · ${human(e.edge)}${e.window?' · '+e.window.part+' branch opening':''}`;
  function chooseEdge(value: string, change: (value: string) => void, caption: string, pool = available) {
    return <label className="block text-sm">{caption}
      <select className={field} value={value} onChange={event => change(event.currentTarget.value)}>
        <option value="">Select an unassigned edge</option>
        {[...pool].map(([id, entry]) => <option key={id} value={id}>{entry.label}</option>)}
      </select>
    </label>;
  }
  return <section className="space-y-3" aria-label="Component design">
    <label className="block text-sm">Project name<input className={field} maxLength={120} value={spec.objectName} onChange={e =>
      onChange({ ...spec, objectName: e.currentTarget.value })} /></label>
    <p className="text-sm text-muted">The starter dimensions are examples. Measure your object, then set the components and assign every edge a seam or finish.</p>
    <details className="space-y-2 rounded-lg border border-edge p-3">
      <summary className="min-h-11 cursor-pointer py-3 text-sm">Independent sizes</summary>
      <label className="block text-sm">Set to edit<select className={field} value={alternate?.label ?? ''} onChange={e => {
        setSize(e.currentTarget.value); setBack([]); setAhead([]); setFirst(''); setSecond('');
      }}>
        <option value="">{spec.baseSize} (base)</option>
        {alternates.map(item => <option key={item.label}>{item.label}</option>)}
      </select></label>
      <p className="text-sm text-muted">An alternate size keeps the same assembly. Enter its own measurements before drafting a nested sheet.</p>
      <label className="block text-sm">New size name<input className={field} value={sizeName} maxLength={24} onChange={e => setSizeName(e.currentTarget.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <IconButton label="Add measured size" disabled={!sizeName.trim() || alternates.length >= 5 ||
          [spec.baseSize, ...alternates.map(item => item.label)].some(name => name.toLowerCase() === sizeName.trim().toLowerCase())} onClick={() => {
          const label = sizeName.trim();
          onChange({ ...spec, gradingStyle: 'multi-size', componentSizes: [...alternates, { label, design: structuredClone(design) }] });
          setSize(label); setSizeName(''); setBack([]); setAhead([]);
        }}><Plus aria-hidden /></IconButton>
        {alternate && <IconButton label={'Use ' + alternate.label + ' as base'} onClick={() => {
          onChange({ ...spec, baseSize: alternate.label, componentDesign: alternate.design,
            componentSizes: alternates.map(item => item.label === alternate.label
              ? { label: spec.baseSize, design: spec.componentDesign ?? starterDesign('cover') } : item) });
          setSize(''); setBack([]); setAhead([]);
        }}><ArrowUp aria-hidden /></IconButton>}
        {alternate && <IconButton label={'Remove ' + alternate.label} onClick={() => {
          const remaining = alternates.filter(item => item.label !== alternate.label);
          onChange({ ...spec, componentSizes: remaining, gradingStyle: remaining.length ? 'multi-size' : 'single-size' });
          setSize(''); setBack([]); setAhead([]);
        }}><Trash2 aria-hidden /></IconButton>}
      </div>
    </details>
    <div className="flex flex-wrap gap-2">
      <IconButton label="Undo design edit" disabled={!back.length} onClick={() => {
        setAhead([design, ...ahead]); setBack(back.slice(0, -1));
        write(back.at(-1)!);
      }}><Undo2 aria-hidden /></IconButton>
      <IconButton label="Redo design edit" disabled={!ahead.length} onClick={() => {
        setBack([...back, design]); setAhead(ahead.slice(1));
        write(ahead[0]);
      }}><Redo2 aria-hidden /></IconButton>
      <label className="block text-sm">Load a starter
        <select className={field} value="" onChange={e => {
          const choice = e.currentTarget.value as Starter;
          if (choice) { set(starterDesign(choice)); setFirst(''); setSecond(''); }
        }}>
          <option value="">Choose a starter</option>
          {Object.entries(starterNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </label>
    </div>
    <label className="block text-sm">Import component design JSON
      <input className={field + ' py-2'} type="file" accept=".json,application/json" onChange={async event => {
        const file = event.currentTarget.files?.[0];
        if (!file) return;
        try {
          if (file.size > 1024 * 1024) throw new Error('Choose a component design JSON smaller than 1 MB.');
          const json = JSON.parse(await file.text());
          set(componentDesignSchema.parse(json.componentDesign ?? json.draftSpec?.componentDesign ?? json));
          setImportError('');
        } catch {
          setImportError('The design file could not be read. Use a component design or Pattern Engine project JSON.');
        }
      }} />
    </label>
    {importError && <p role="alert">{importError}</p>}
    {design.fit && <fieldset className="space-y-3 rounded-lg border border-edge p-3">
      <legend className="text-sm font-semibold">Fitted skirt measurements</legend>
      <p className="text-sm text-muted">Measure the waist at the wearing position and the hips at their fullest point. Ease adds room to those body measurements. Measure the teeth on the actual zipper.</p>
      <div className="grid grid-cols-2 gap-2">
        {([
          ['bodyWaist','Body waist'],['bodyHip','Body hip'],['waistEase','Waist ease'],['hipEase','Hip ease'],
          ['length','Finished skirt length'],['hipDrop','Waist to fullest hip'],['zipper','Usable zipper teeth'],
        ] as const).map(([key,label])=><LengthField key={key} units={spec.unitSystem} label={label}
          value={design.fit![key]} update={value=>set({...design,fit:{...design.fit!,[key]:value,confirmed:false}})} />)}
      </div>
      <IconButton label={design.fit.confirmed ? 'Rebuild from these measurements' : 'Use these measured dimensions'} onClick={()=>{
        try {
          const next=fittedSkirt({...design.fit!,confirmed:true});
          set(componentDesignSchema.parse(next));
          setFitError('');
        } catch (error){setFitError(error instanceof Error?error.message:'Check the fit measurements.');}
      }}><Check aria-hidden /></IconButton>
      {fitError&&<p role="alert" className="break-words text-sm">{fitError}</p>}
    </fieldset>}
    <details className="space-y-2 rounded-lg border border-edge p-3">
      <summary className="min-h-11 cursor-pointer py-3 text-sm">Measured cross-sections</summary>
      <p className="text-sm text-muted">Enter finished cross-sections in height order. Side panels develop from triangles between these sections. Sector numbers advance around the object.</p>
      {(design.lofts ?? []).map(loft => <fieldset key={loft.id} className="space-y-2 rounded-lg border border-edge p-2">
        <legend className="text-sm">{loft.id}</legend>
        {(() => {
          const writeLoft = (next: Loft) => set({ ...design, lofts: design.lofts!.map(item => item.id === next.id ? next : item) });
          const used = design.panels.some(p => 'target' in p.form && p.form.target === loft.id);
          return <>
            {used ? <p className="text-sm">{loft.sides} sectors in use</p> : <LengthField label="Number of sectors" units={spec.unitSystem} count
              value={loft.sides} update={sides => writeLoft({ ...loft, sides })} />}
            {loft.stations.map((station, i) => <fieldset className="grid grid-cols-2 gap-2" key={i}>
              <legend className="text-sm">Section {i+1}</legend>
              {(['height','width','depth','across','forward'] as const).map(key => <LengthField key={key}
                label={key==='across' ? 'Side offset' : key==='forward' ? 'Forward offset' : human(key)}
                units={spec.unitSystem} value={station[key]} update={value => writeLoft({
                  ...loft, stations: loft.stations.map((s,j) => j===i ? { ...s, [key]: value } : s),
                })} />)}
              <IconButton label="Remove section" disabled={loft.stations.length <= 2}
                onClick={() => writeLoft({ ...loft, stations: loft.stations.filter((_,j)=>j!==i) })}><Trash2 aria-hidden /></IconButton>
            </fieldset>)}
            <IconButton label="Add section" disabled={loft.stations.length >= 9} onClick={() => {
              const last=loft.stations.at(-1)!;
              writeLoft({ ...loft, stations: [...loft.stations, { ...last, height:last.height+100 }] });
            }}><Plus aria-hidden /></IconButton>
            {loft.sides >= 6 && loft.sides <= 12 && Number.isInteger(loft.sides) &&
              <p className="text-sm text-muted">Largest perimeter difference from a smooth section: {Math.max(...loftCircumferenceLoss(loft).map(s=>s.differencePercent)).toFixed(1)}%.</p>}
          </>;
        })()}
      </fieldset>)}
      <IconButton label="Add surface target" disabled={(design.lofts?.length ?? 0)>=4} onClick={()=>{
        let n=(design.lofts?.length ?? 0)+1;
        while (design.lofts?.some(loft=>loft.id==='surface-'+n)) n++;
        set({ ...design, lofts: [...(design.lofts ?? []), exampleLoft('surface-'+n)] });
      }}><Plus aria-hidden /></IconButton>
    </details>
    {design.panels.map(panel => <fieldset className="space-y-2 rounded-lg border border-edge p-3" key={panel.id}>
      <legend className="px-1 text-sm font-semibold">{panel.label}</legend>
      {outlinePreview(panel, design.panels, design.lofts)}
      <label className="block text-sm">Name<input className={field} maxLength={68} value={panel.label}
        onChange={e => changePanel({ ...panel, label: e.currentTarget.value })} /></label>
      <label className="block text-sm">Form<select className={field} value={panel.form.kind}
        onChange={e => {
          const form = defaultForm(e.currentTarget.value as ComponentForm['kind']);
          const next = { ...panel, form, quantity: form.kind === 'gore' ? form.panels : panel.quantity };
          set({ ...design, panels: design.panels.map(p => p.id === panel.id ? next : p),
            joins: design.joins.filter(j => j.a.panel !== panel.id && j.b.panel !== panel.id),
            finishes: design.finishes.filter(f => f.edge.panel !== panel.id) });
        }}>
        {Object.entries(formNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(panel.form).filter(([key]) => key in dimensions).map(([key, number]) =>
          <LengthField key={key} value={Number(number)} units={spec.unitSystem} label={panel.form.kind === 'gore' && key === 'height' ? 'Target stuffed height' : panel.form.kind === 'gore' && key === 'diameter' ? 'Target stuffed diameter' : dimensions[key]} count={key === 'panels' || key === 'curlDegrees'}
            update={value => changePanel({ ...panel, form: { ...panel.form, [key]: value },
              ...(key === 'panels' && { quantity: value }), dimensionSource: 'supplied' })} />)}
      </div>
      {(panel.form.kind === 'loft-sheet' || panel.form.kind === 'loft-cap') && (() => {
        const form = panel.form;
        return <div className="space-y-2">
          <label className="block text-sm">Surface target<select className={field} value={form.target}
            onChange={e => changePanel({ ...panel, form: { ...form, target: e.currentTarget.value } })}>
            <option value="">Choose a target</option>
            {design.lofts?.map(loft=><option key={loft.id}>{loft.id}</option>)}
          </select></label>
          {form.kind==='loft-sheet' ? <LengthField label="Sector number" units={spec.unitSystem} count value={form.sector+1}
            update={value=>changePanel({ ...panel, form: { ...form, sector:value-1 } })} />
          : <label className="block text-sm">Cap position<select className={field} value={form.end}
            onChange={e=>changePanel({ ...panel, form: { ...form, end:e.currentTarget.value as 'top'|'bottom' } })}>
            <option value="top">Top</option><option value="bottom">Bottom</option>
          </select></label>}
        </div>;
      })()}
      {panel.form.kind === 'band' && <label className="block text-sm">Match this panel perimeter
        <select className={field} value={panel.form.profile} onChange={e => changePanel({
          ...panel, form: { kind: 'band', profile: e.currentTarget.value, depth: panel.form.kind === 'band' ? panel.form.depth : 70 },
        })}><option value="">Choose a flat panel</option>
          {design.panels.filter(p => ['panel', 'circle', 'ellipse', 'outline'].includes(p.form.kind))
            .map(p => <option value={p.id} key={p.id}>{p.label}</option>)}
        </select></label>}
      {panel.form.kind === 'outline' && <>
        <OutlineSketch units={spec.unitSystem} onApply={geometry => changePanel({ ...panel, form: { kind: 'outline', geometry }, dimensionSource: 'calibrated-trace' })} />
        <OutlineEditor form={panel.form} update={form => changePanel({ ...panel, form, dimensionSource: 'supplied' })} />
      </>}
      {panel.form.kind !== 'gore' && <LengthField label="Cut quantity" value={panel.quantity} units={spec.unitSystem} count
        update={quantity => changePanel({ ...panel, quantity })} />}
      <label className="block text-sm">Fabric layer<select className={field} value={panel.material}
        onChange={e => changePanel({ ...panel, material: e.currentTarget.value as ComponentPanel['material'] })}>
        {['Main','Contrast','Lining','Interfacing'].map(material => <option key={material}>{material}</option>)}
      </select></label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={!!panel.mirror} onChange={e => changePanel({ ...panel, mirror: e.currentTarget.checked })} />
        Cut mirrored pairs
      </label>
      <IconButton label={'Remove ' + panel.label} disabled={design.panels.length === 1} onClick={() => set({
        ...design, panels: design.panels.filter(p => p.id !== panel.id),
        joins: design.joins.filter(j => j.a.panel !== panel.id && j.b.panel !== panel.id),
        finishes: design.finishes.filter(f => f.edge.panel !== panel.id),
      })}><Trash2 aria-hidden /></IconButton>
    </fieldset>)}
    <IconButton label="Add component" disabled={design.panels.length >= 40} onClick={() => {
      let n = design.panels.length + 1;
      while (design.panels.some(p => p.id === 'panel' + n)) n++;
      set({ ...design, panels: [...design.panels, { id: 'panel' + n, label: 'Panel ' + n, form: defaultForm('panel'), quantity: 1, material: 'Main' }] });
    }}><Plus aria-hidden /></IconButton>
    <fieldset className="space-y-2 rounded-lg border border-edge p-3">
      <legend className="px-1 text-sm font-semibold">Seams and edge finishes</legend>
      <p className="text-sm text-muted">{available.size} unassigned edges. Seams sew in list order.</p>
      {design.joins.some(j => j.mode === 'stretch') && <LengthField label="Measured fabric stretch (%)" count
        value={design.measuredStretchPercent ?? 0} units={spec.unitSystem}
        update={measuredStretchPercent => set({ ...design, measuredStretchPercent })} />}
      {design.joins.map((join, i) => {
        const update = (edited: typeof join) => set({ ...design, joins: design.joins.map((item, n) => n === i ? edited : item) });
        return <div className="space-y-2 rounded-lg border border-edge p-2" key={endpointKey(join.a)}>
          <p className="text-sm">S{i+1}. {edgeLabel(join.a)} to {edgeLabel(join.b)}</p>
          {([['a','First'],['b','Second']] as const).map(([key,label])=>join[key].window && <details key={key} className="rounded border border-edge p-2">
            <summary className="min-h-11 cursor-pointer py-3 text-sm">{label} edge branch interval</summary>
            <LengthField label="Seam window span" value={join[key].window.spanMm} units={spec.unitSystem}
              update={spanMm=>update({...join,[key]:{...join[key],window:{...join[key].window!,spanMm}}})} />
            <LengthField label="Position along seam (%)" value={join[key].window.center*100} units={spec.unitSystem} count
              update={value=>update({...join,[key]:{...join[key],window:{...join[key].window!,center:value/100}}})} />
          </details>)}
          {join.overlay ? <p className="text-sm text-muted">Backing layer. Baste before assembling the host panel.</p> : <>
          <label className="block text-sm">Alignment
            <select className={field} value={join.orientation} onChange={e => update({ ...join, orientation: e.currentTarget.value as typeof join.orientation })}>
              <option value="opposite">Start to end</option><option value="same">Start to start</option>
            </select>
          </label>
          <label className="block text-sm">Seam relationship
            <select className={field} value={join.mode} onChange={e => {
              const mode = e.currentTarget.value as typeof join.mode;
              update({ ...join, mode, ratio: mode === 'match' ? undefined : join.ratio, turningGapMm: mode === 'match' ? join.turningGapMm : undefined });
            }}>
              <option value="match">Equal lengths</option><option value="gather">Gather</option>
              <option value="ease">Ease</option><option value="stretch">Stretch</option>
            </select>
          </label>
          {join.mode==='match' && !join.turningGapMm && <LengthField label="Usable invisible zipper (zero for none)"
            value={join.zipperMm ?? 0} units={spec.unitSystem} update={value=>update({...join,zipperMm:value || undefined})} />}
          {join.mode === 'match' && !join.zipperMm
            ? <LengthField label="Turning gap (zero for none)" value={join.turningGapMm || 0} units={spec.unitSystem}
                update={value => update({ ...join, turningGapMm: value || undefined })} />
            : join.mode!=='match' && <LengthField label="First edge length divided by second" value={join.ratio ?? 1} units={spec.unitSystem} count
                update={ratio => update({ ...join, ratio })} />}
          </>}
          <div className="flex flex-wrap gap-2">
            <IconButton label="Sew earlier" disabled={!i} onClick={() => {
              const joins = [...design.joins];
              [joins[i-1], joins[i]] = [joins[i], joins[i-1]];
              set({ ...design, joins });
            }}><MoveUp aria-hidden /></IconButton>
            <IconButton label="Remove seam" onClick={() => set({ ...design, joins: design.joins.filter((_, n) => n !== i) })}><Unlink2 aria-hidden /></IconButton>
          </div>
        </div>;
      })}
      {design.finishes.map((finish, i) => <div className="flex flex-wrap items-center gap-2 text-sm" key={endpointKey(finish.edge)}>
        {edgeLabel(finish.edge)} · {human(finish.treatment)}
        <IconButton label="Remove finish" onClick={() => set({ ...design, finishes: design.finishes.filter((_, n) => n !== i) })}><Trash2 aria-hidden /></IconButton>
      </div>)}
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={joiningLayer}
        onChange={event => { setJoiningLayer(event.currentTarget.checked); setSecond(''); }} />Attach backing layer</label>
      {chooseEdge(first, setFirst, joiningLayer ? 'Backing edge' : 'First edge')}
      {chooseEdge(second, setSecond, joiningLayer ? 'Host edge' : 'Second edge', joiningLayer ? allEdges : available)}
      <div className="flex flex-wrap gap-2">
        <IconButton label={joiningLayer ? 'Attach the backing edge' : 'Join edges'} disabled={first === second || !available.has(first) || !(joiningLayer ? allEdges : available).has(second)}
          onClick={() => {
            const j: Design['joins'][number] = {
              a: available.get(first)!.endpoint, b: (joiningLayer ? allEdges : available).get(second)!.endpoint,
              orientation: joiningLayer ? 'same' : 'opposite', mode: 'match', ...(joiningLayer && { overlay: true }),
            };
            set({ ...design, joins: joiningLayer ? [j, ...design.joins] : [...design.joins, j] });
            setFirst(''); setSecond('');
          }}><Link2 aria-hidden /></IconButton>
        {(['finish', 'hem', 'open'] as const).map(treatment => <IconButton key={treatment} label={treatment === 'open' ? 'Leave opening' : human(treatment) + ' first edge'}
          disabled={!available.has(first)} onClick={() => {
            set({ ...design, finishes: [...design.finishes, { edge: available.get(first)!.endpoint, treatment }] });
            setFirst('');
          }}>{treatment === 'open' ? <DoorOpen aria-hidden /> : treatment === 'hem' ? <Scissors aria-hidden /> : <Check aria-hidden />}</IconButton>)}
      </div>
    </fieldset>
  </section>;
}
