import { Check, Plus, Trash2 } from 'lucide-react';
import { IconButton } from './StudioControls';
import ComponentWorkbench from './ComponentWorkbench';
import { useId, useState } from 'react';
import type { ConfirmedDraftSpec } from '../types/pattern';
import { getCatalogDesign, catalogMeasurement, type CatalogOption } from '../local/catalogInfo';
import { getRecipeInfo, minimumDimension } from '../local/recipeInfo';
import { panelEdges, panelJoinsAfterRemoval } from '../local/panelJoins';
import { mmPerUnit } from '../local/intakeDimensions';
import { MeasurementIllustration } from './MeasurementIllustration';
import PanelJoins from './PanelJoins';

interface Props {
  spec: ConfirmedDraftSpec;
  onChange: (spec: ConfirmedDraftSpec) => void;
}
type Panel = NonNullable<ConfirmedDraftSpec['customPieces']>[number];
const inputClass =
  'min-h-9 w-full min-w-0 rounded-lg border border-edge bg-paper px-2 py-1.5 text-xs text-ink focus:outline-2 focus:outline-accent';
const labelClass = 'block min-w-0 space-y-1 text-xs font-medium text-ink';
const caption = (s: string) => s[0].toUpperCase() + s.slice(1);
const round = (n: number) => +n.toFixed(4);

function NumericField({
  label,
  field,
  value,
  min,
  max,
  factor = 1,
  unit,
  help,
  required = false,
  onValue,
}: {
  label: string;
  field?: string;
  value?: number;
  min?: number;
  max?: number;
  factor?: number;
  unit: string;
  help?: string;
  required?: boolean;
  onValue: (v?: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const id = useId();
  const bad =
    value !== undefined &&
    ((min !== undefined && value < min - 0.0001) ||
      (max !== undefined && value > max + 0.0001) ||
      (unit === 'count' && !Number.isInteger(value)));
  const typical:Record<string,[number,number]>={waist:[320,1600],hips:[400,1850],hip:[400,1850],chest:[400,1700],head:[310,750],neck:[160,640],hand:[90,330],wrist:[80,310],biceps:[100,650],knee:[130,700],seat:[400,1850],shoulderToWrist:[200,860],shoulderToShoulder:[220,670]};
  const range=field && typical[field];
  const asCm=value===undefined?0:value/factor*10;
  const maybeCm=unit==='in' && range && value!==undefined && value>range[1] && asCm>=range[0] && asCm<=range[1];
  const details = bad
    ? `Enter ${min !== undefined ? round(min / factor) : 'a value'} to ${max !== undefined ? round(max / factor) : 'the maximum'} ${unit}.`
    : field ? undefined : help;
  return (
    <div className={labelClass}><label className="block space-y-1">
      <span>
        {label}
        {unit === 'count' ? '' : ` (${unit})`}
        {required && ' *'}
      </span>
      <input
        className={inputClass}
        type="number"
        step={unit === 'count' ? 1 : 'any'}
        min={min === undefined ? undefined : round(min / factor)}
        max={max === undefined ? undefined : round(max / factor)}
        required={required}
        aria-invalid={bad}
        aria-describedby={details ? id : undefined}
        value={editing ?? (Number.isFinite(value) ? round(value! / factor) : '')}
        onFocus={(e) => setEditing(e.currentTarget.value)}
        onBlur={() => setEditing(null)}
        onChange={(e) => {
          setEditing(e.target.value);
          onValue(e.target.value === '' ? undefined : round(Number(e.target.value) * factor));
        }}
      />
      </label>
      {details && (
        <span
          id={id}
          className={`block text-xs leading-snug font-normal ${bad ? 'text-urgent' : 'text-muted'}`}
        >
          {details}
        </span>
      )}
      {maybeCm && <div className="measurement-caution" role="status">
        This is a large measurement in inches. Did you measure in centimetres?
        <span>Use {round(asCm/10)} cm</span>
        <IconButton label={`Use ${round(asCm/10)} cm`} onClick={()=>{setEditing(null);onValue(round(asCm));}}><Check aria-hidden /></IconButton>
      </div>}
      {field && <details className="measure-help">
        <summary>How to measure {label.toLowerCase()}</summary>
        <div><MeasurementIllustration field={field} label={label}/><p>{help || 'Measure along the highlighted line with a tape or ruler.'}</p></div>
      </details>}
    </div>
  );
}

function PolygonPoints({
  piece,
  factor,
  unit,
  onValue,
}: {
  piece: Panel;
  factor: number;
  unit: string;
  onValue: (p: [number, number][]) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const value = (piece.points || [])
    .map(([x, y]) => round(x / factor) + ', ' + round(y / factor))
    .join('\n');
  return (
    <label className={labelClass}>
      <span>Corner coordinates ({unit})</span>
      <textarea
        className={inputClass}
        rows={4}
        value={editing ?? value}
        onFocus={() => setEditing(value)}
        onBlur={() => setEditing(null)}
        onChange={(e) => {
          const text = e.target.value;
          setEditing(text);
          const pairs = text
            .trim()
            .split(/\n|;/)
            .map((row) => row.trim().split(/\s*,\s*|\s+/));
          const valid = pairs.every(
            (pair) =>
              pair.length === 2 && pair.every((n) => n !== '' && Number.isFinite(Number(n))),
          );
          onValue(
            valid
              ? pairs.map(([x, y]) => [round(Number(x) * factor), round(Number(y) * factor)])
              : [],
          );
        }}
      />
      <span className="block text-xs font-normal">
        Enter one x, y pair per line in perimeter order. Width and height scale the finished
        outline.
      </span>
    </label>
  );
}

function CustomPanels({ spec, onChange }: Props) {
  const pieces = spec.customPieces || [];
  const factor = mmPerUnit(spec.unitSystem);
  const patch = (index: number, change: Partial<Panel>) => {
    const previous = pieces[index];
    const outlineChanged = change.shape !== undefined && change.shape !== previous.shape
      || change.points !== undefined && change.points.length !== previous.points?.length;
    const edited = { ...previous, ...change };
    const edges = panelEdges(edited);
    const treatments = outlineChanged ? {} : { ...edited.edgeTreatments };
    edges.forEach((edge, edgeIndex) => { if (edge.onFold) delete treatments[edgeIndex]; });
    edited.edgeTreatments = treatments;
    const panelJoins = spec.panelJoins?.filter(join => {
      if (join.a !== index && join.b !== index) return true;
      const edge = edges[join.a === index ? join.edgeA : join.edgeB];
      return !outlineChanged && edge && !edge.onFold;
    });
    onChange({ ...spec, panelJoins, customPieces: pieces.map((piece, i) => i === index ? edited : piece) });
  };
  const remove = (index: number) =>
    onChange({
      ...spec,
      customPieces: pieces.filter((_, i) => i !== index),
      panelJoins: panelJoinsAfterRemoval(spec.panelJoins || [], index),
    });
  return (
    <div className="space-y-3">
      {pieces.map((piece, i) => (
        <fieldset key={i} className="min-w-0 rounded-lg border border-edge p-2 space-y-2">
          <legend className="px-1 text-xs font-semibold">Piece {i + 1}</legend>
          <label className={labelClass}>
            Piece name
            <input
              className={inputClass}
              maxLength={60}
              value={piece.name}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Shape
            <select
              className={inputClass}
              value={piece.shape}
              onChange={(e) => {
                const shape = e.target.value as Panel['shape'];
                patch(i, {
                  shape,
                  fold: shape === 'ellipse' ? false : piece.fold,
                  ...(shape === 'polygon' && !piece.points?.length
                    ? {
                        points: [
                          [0, 0],
                          [200, 0],
                          [150, 300],
                          [0, 300],
                        ],
                      }
                    : {}),
                });
              }}
            >
              <option value="rectangle">Rectangle</option>
              <option value="ellipse">Ellipse</option>
              <option value="polygon">Polygon</option>
            </select>
          </label>
          {piece.shape === 'polygon' && (
            <PolygonPoints
              piece={piece}
              factor={factor}
              unit={spec.unitSystem}
              onValue={(points) => patch(i, { points })}
            />
          )}
          <div className="grid grid-cols-2 gap-2">
            {(['width', 'height'] as const).map((key) => (
              <NumericField
                key={key}
                field={key} help={key==='width' ? 'Measure across the finished piece.' : 'Measure from the top to the bottom of the finished piece.'}
                label={caption(key)}
                unit={spec.unitSystem}
                factor={factor}
                min={10}
                max={10000}
                value={piece[key]}
                required
                onValue={(n) => patch(i, { [key]: n ?? 0 })}
              />
            ))}
          </div>
          <NumericField
            label="Cut quantity"
            unit="count"
            min={1}
            max={50}
            value={piece.count}
            onValue={(n) => patch(i, { count: n ?? 0 })}
          />
          {piece.shape !== 'ellipse' && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={!!piece.fold}
                onChange={(e) => patch(i, { fold: e.target.checked })}
              />
              Place straight left edge on a fold
            </label>
          )}
          <details className="studio-joins">
            <summary>Finish the edges of {piece.name || 'this piece'}</summary>
            <p className="text-xs text-muted">Assign each edge a seam join, a fold, a hem, an opening or a finish before printing.</p>
            {panelEdges(piece).map((edge, index) => {
              const joined = spec.panelJoins?.some(join => (join.a === i && join.edgeA === index) || (join.b === i && join.edgeB === index));
              if (edge.onFold || joined) return <p key={index} className="py-2 text-xs">{edge.name} · {edge.onFold ? 'Cut on fold' : 'Joined seam'}</p>;
              return <label key={index} className={labelClass}>{edge.name}
                <select className={inputClass} value={piece.edgeTreatments?.[index] || ''} onChange={event => {
                  const treatments = { ...piece.edgeTreatments };
                  const choice = event.currentTarget.value;
                  if (choice === 'hem' || choice === 'finish' || choice === 'opening') treatments[index] = choice;
                  else delete treatments[index];
                  patch(i, {edgeTreatments:treatments});
                }}>
                  <option value="">Choose an edge treatment</option>
                  <option value="finish">Finish the raw edge</option>
                  <option value="hem">Fold and stitch a hem</option>
                  <option value="opening">Finish and leave open</option>
                </select>
              </label>;
            })}
          </details>
          <label className={labelClass}>
            Cutting note
            <input
              className={inputClass}
              value={piece.note || ''}
              maxLength={300}
              onChange={(e) => patch(i, { note: e.target.value })}
            />
          </label>
          <IconButton label={`Remove piece ${i + 1}`} onClick={() => remove(i)}><Trash2 aria-hidden /></IconButton>
        </fieldset>
      ))}
      <IconButton
        label="Add piece"
        disabled={pieces.length >= 40}
        onClick={() =>
          onChange({
            ...spec,
            customPieces: [
              ...pieces,
              {
                name: 'Piece ' + (pieces.length + 1),
                shape: 'rectangle',
                width: 200,
                height: 300,
                count: 1,
              },
            ],
          })
        }
      >
        <Plus aria-hidden />
      </IconButton>
      <PanelJoins spec={spec} onChange={onChange} />
    </div>
  );
}

export default function ConstructionMeasurements({ spec, onChange }: Props) {
  const design = getCatalogDesign(spec.constructionId),
    recipe = getRecipeInfo(spec.constructionId);
  const components = spec.constructionId === 'components';
  if (!design && !recipe && !components) return null;
  const factor = mmPerUnit(spec.unitSystem);
  const measurements = design?.measurements || recipe?.measurements || [];
  const options: CatalogOption[] = design?.options || recipe?.options || [];
  const missing = measurements.filter((key) => !Number.isFinite(spec.measurements?.[key]));
  const mapValue = (
    field: 'options' | 'measurements',
    key: string,
    value: string | number | boolean | undefined,
  ) => {
    const values: Record<string, string | number | boolean> = { ...spec[field] };
    if (value === undefined) delete values[key];
    else values[key] = value;
    onChange({ ...spec, [field]: values });
  };
  const features = new Set(spec.features);
  const changeFeature = (key: string, checked: boolean) => {
    const closures = spec.closures.filter(
      (c) =>
        !(
          (key === 'zipper' || key === 'drawstring') &&
          /zip|drawstring|open top|envelope/i.test(c)
        ),
    );
    if (checked) features.add(key);
    else features.delete(key);
    if (key === 'drawstring' || key === 'zipper') {
      if (checked) {
        features.delete(key === 'drawstring' ? 'zipper' : 'drawstring');
        closures.push(key);
      } else if (recipe?.id === 'pouch') closures.push('Zipper');
      else if (recipe?.id === 'backpack') closures.push('Drawstring');
      else if (recipe?.id === 'tote') closures.push('Open top');
    }
    onChange({ ...spec, features: [...features], closures });
  };
  return (
    <div className="studio-measurements space-y-3 rounded-lg border border-line bg-paper/65 p-2.5">
      <p className="text-xs font-semibold text-ink">
        {missing.length
          ? `Enter ${missing.length} body measurement${missing.length === 1 ? '' : 's'}`
          : 'Construction settings'}
      </p>
      {recipe && (
        <div className="grid grid-cols-2 gap-2">
          {recipe.dimensions.map((key) => (
            <NumericField
              key={key}
              field={key}
              help={key==='width'?'Measure across the finished object from side to side.':key==='height'?'Measure from the base to the top of the finished object.':'Measure from the front face to the back of the finished object.'}
              label={
                recipe.id === 'skirt' && key === 'width' ? 'Minimum flat hem width' : caption(key)
              }
              unit={spec.unitSystem}
              factor={factor}
              min={minimumDimension(recipe.id,key)}
              max={
                key === 'depth'
                  ? Math.min(1200, 0.8 * spec.scaleMm.width, 0.8 * spec.scaleMm.height)
                  : 3500
              }
              value={spec.scaleMm[key]}
              onValue={(n) => {
                const scaleMm = { ...spec.scaleMm, [key]: n ?? 0 };
                const targetDimensionsSummary = recipe.dimensions
                  .map((d) => `${round((scaleMm[d] || 0) / factor)} ${spec.unitSystem} ${d}`)
                  .join(' × ');
                onChange({ ...spec, scaleMm, targetDimensionsSummary });
              }}
            />
          ))}
        </div>
      )}
      {measurements.length > 0 && (
        <div className="space-y-2">
          {measurements.map((key) => {
            const field = catalogMeasurement(key);
            return (
              <NumericField
                key={key}
                field={key}
                label={field.label}
                unit={field.unit === 'degrees' ? '°' : spec.unitSystem}
                factor={field.unit === 'degrees' ? 1 : factor}
                help={field.help}
                min={recipe?.id === 'skirt' ? 200 : field.min}
                max={recipe?.id === 'skirt' ? (key === 'waist' ? 2400 : 3000) : field.max}
                value={spec.measurements?.[key]}
                required
                onValue={(n) => mapValue('measurements', key, n)}
              />
            );
          })}
        </div>
      )}
      {spec.constructionId === 'panel' && <CustomPanels spec={spec} onChange={onChange} />}
      {components && <ComponentWorkbench spec={spec} onChange={onChange} />}
      <div className="space-y-2">
        <NumericField
          field="allowance" help="Measure straight across from the seam you sew to the edge you cut."
          label="Seam allowance"
          unit={spec.unitSystem}
          factor={factor}
          min={design ? 3 : 1}
          max={spec.constructionId === 'glove' ? 5 : design ? 30 : 35}
          value={spec.seamAllowanceMm}
          onValue={(n) => onChange({ ...spec, seamAllowanceMm: n ?? 0 })}
        />
        {options.map((option) => {
          const val = spec.options?.[option.key] ?? option.value;
          const label =
            option.key === 'size' && spec.constructionId === 'hi'
              ? 'Scale (100% = 1 m shark)'
              : option.label;
          if (option.unit === 'boolean')
            return (
              <label key={option.key} className="flex min-h-8 items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={val === true}
                  onChange={(e) => mapValue('options', option.key, e.target.checked)}
                />
                {label}
              </label>
            );
          if (option.unit === 'select')
            return (
              <label key={option.key} className={labelClass}>
                {label}
                <select
                  className={inputClass}
                  value={String(val)}
                  onChange={(e) => mapValue('options', option.key, e.target.value)}
                >
                  {option.choices?.map((choice) => (
                    <option key={choice} value={choice}>
                      {choice}
                    </option>
                  ))}
                </select>
              </label>
            );
          return (
            <NumericField
              key={option.key}
              field={option.unit === 'mm' ? option.key : undefined}
              help={option.unit === 'mm' ? 'Use a tape to check the ' + label.toLowerCase() + ' on a similar item.' : undefined}
              label={label}
              unit={option.unit === 'mm' ? spec.unitSystem : option.unit}
              factor={option.unit === 'mm' ? factor : 1}
              min={option.min}
              max={option.max}
              value={Number(val)}
              onValue={(n) => mapValue('options', option.key, n)}
            />
          );
        })}
      </div>
      {!!recipe?.features.length && (
        <fieldset className="grid grid-cols-2 gap-x-2">
          <legend className="mb-1 text-xs font-medium">Construction details</legend>
          {recipe.features.map((key) => (
            <label key={key} className="flex min-h-8 items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={features.has(key) || spec.closures.some((v) => v.toLowerCase() === key)}
                onChange={(e) => changeFeature(key, e.target.checked)}
              />
              {caption(key)}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
