import { useId, useState } from 'react';
import type { ConfirmedDraftSpec } from '../types/pattern';
import { getCatalogDesign, catalogMeasurement, type CatalogOption } from '../local/catalogInfo';
import { getRecipeInfo } from '../local/recipeInfo';
import { panelJoinsAfterRemoval } from '../local/panelJoins';
import PanelJoins from './PanelJoins';

interface Props {
  spec: ConfirmedDraftSpec;
  onChange: (spec: ConfirmedDraftSpec) => void;
}
type Panel = NonNullable<ConfirmedDraftSpec['customPieces']>[number];
const inputClass =
  'min-h-9 w-full min-w-0 rounded-lg border border-[#DFC6D3] bg-white px-2 py-1.5 text-xs text-[#271C24] focus:outline-2 focus:outline-[#9D5C7A]';
const labelClass = 'block min-w-0 space-y-1 text-xs font-medium text-[#49333E]';
const caption = (s: string) => s[0].toUpperCase() + s.slice(1);
const round = (n: number) => +n.toFixed(4);

function NumericField({
  label,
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
  const details = bad
    ? `Enter ${min !== undefined ? round(min / factor) : 'a value'} to ${max !== undefined ? round(max / factor) : 'the maximum'} ${unit}.`
    : help;
  return (
    <label className={labelClass}>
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
      {details && (
        <span
          id={id}
          className={`block text-[11px] leading-snug font-normal ${bad ? 'text-red-700' : 'text-[#6E5A67]'}`}
        >
          {details}
        </span>
      )}
    </label>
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
      <span className="block text-[11px] font-normal">
        Enter one x, y pair per line in perimeter order. Width and height scale the finished
        outline.
      </span>
    </label>
  );
}

function CustomPanels({ spec, onChange }: Props) {
  const pieces = spec.customPieces || [];
  const factor = spec.unitSystem === 'in' ? 25.4 : 1;
  const patch = (index: number, change: Partial<Panel>) => {
    const resetJoins = change.shape !== undefined && change.shape !== pieces[index].shape;
    const panelJoins = resetJoins
      ? spec.panelJoins?.filter((j) => j.a !== index && j.b !== index)
      : spec.panelJoins;
    onChange({
      ...spec,
      panelJoins,
      customPieces: pieces.map((p, i) => (i === index ? { ...p, ...change } : p)),
    });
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
        <fieldset key={i} className="min-w-0 rounded-lg border border-[#DFC6D3] p-2 space-y-2">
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
          <label className={labelClass}>
            Cutting note
            <input
              className={inputClass}
              value={piece.note || ''}
              maxLength={300}
              onChange={(e) => patch(i, { note: e.target.value })}
            />
          </label>
          <button type="button" className="min-h-8 text-xs underline" onClick={() => remove(i)}>
            Remove piece {i + 1}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={pieces.length >= 40}
        className="rounded-lg border border-[#BC99AB] px-3 py-2 text-xs font-medium"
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
        Add piece
      </button>
      <PanelJoins spec={spec} onChange={onChange} />
    </div>
  );
}

export default function ConstructionMeasurements({ spec, onChange }: Props) {
  const design = getCatalogDesign(spec.constructionId),
    recipe = getRecipeInfo(spec.constructionId);
  if (!design && !recipe) return null;
  const factor = spec.unitSystem === 'in' ? 25.4 : 1;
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
    <div className="space-y-3 rounded-lg border border-[#E4D5DC] bg-white/65 p-2.5">
      <p className="text-xs font-semibold text-[#49333E]">
        {missing.length
          ? `Enter ${missing.length} body measurement${missing.length === 1 ? '' : 's'}`
          : 'Construction settings'}
      </p>
      {recipe && (
        <div className="grid grid-cols-2 gap-2">
          {recipe.dimensions.map((key) => (
            <NumericField
              key={key}
              label={
                recipe.id === 'skirt' && key === 'width' ? 'Minimum flat hem width' : caption(key)
              }
              unit={spec.unitSystem}
              factor={factor}
              min={key === 'depth' ? 0 : 25}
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
      <div className="space-y-2">
        <NumericField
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
