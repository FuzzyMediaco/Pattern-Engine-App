import React, { useState } from 'react';
import type { ConfirmedDraftSpec } from '../types/pattern';
import { joinError, panelEdges } from '../local/panelJoins';

export default function PanelJoins({
  spec,
  onChange,
}: {
  spec: ConfirmedDraftSpec;
  onChange: (spec: ConfirmedDraftSpec) => void;
}) {
  const panels = spec.customPieces || [];
  const joins = spec.panelJoins || [];
  const [left, setLeft] = useState({ panel: 0, edge: 0 });
  const [right, setRight] = useState({ panel: 1, edge: 0 });
  if (panels.length < 2) return null;
  const candidate = { a: left.panel, edgeA: left.edge, b: right.panel, edgeB: right.edge };
  const problem = joinError(panels, joins, candidate);
  const control = 'block w-full min-w-0 rounded-md border border-edge bg-paper p-1.5 text-xs';
  function selector(which: 'First' | 'Second', value: typeof left, change: typeof setLeft) {
    const edgeOptions = panels[value.panel] ? panelEdges(panels[value.panel]) : [];
    return (
      <div className="grid min-w-0 gap-1">
        <label className="text-xs">
          {which} panel
          <select
            className={control}
            value={value.panel}
            onChange={(e) => change({ panel: Number(e.target.value), edge: 0 })}
          >
            {panels.map((p, i) => (
              <option key={i} value={i}>
                {i + 1}. {p.name}
              </option>
            ))}
          </select>
        </label>
        <select
          aria-label={which + ' stitch edge'}
          className={control}
          value={value.edge}
          onChange={(e) => change({ ...value, edge: Number(e.target.value) })}
        >
          {edgeOptions.map((e, i) => (
            <option key={i} value={i}>
              {e.name} · {Math.round(e.mm * 10) / 10} mm
            </option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-line pt-2">
      <legend className="text-xs font-semibold">Panel joins</legend>
      <p className="text-xs text-muted">
        Pick the two stitch edges that meet. Each join adds matching labels to the printout and a
        step to the sewing guide.
      </p>
      {joins.map((j, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="flex-1">
            J{i + 1} · {panels[j.a]?.name} ({panels[j.a] && panelEdges(panels[j.a])[j.edgeA]?.name})
            ↔ {panels[j.b]?.name} ({panels[j.b] && panelEdges(panels[j.b])[j.edgeB]?.name})
          </span>
          <button
            type="button"
            aria-label={'Remove join J' + (i + 1)}
            className="underline"
            onClick={() => onChange({ ...spec, panelJoins: joins.filter((_, k) => k !== i) })}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2">
        {selector('First', left, setLeft)}
        {selector('Second', right, setRight)}
      </div>
      {problem && <p className="text-xs text-muted">{problem}</p>}
      <button
        type="button"
        disabled={!!problem}
        className="rounded-lg border border-edge bg-paper px-3 py-2 text-xs disabled:opacity-45"
        onClick={() => {
          const customPieces = panels.map((panel,index) => {
            if (index !== candidate.a && index !== candidate.b) return panel;
            const edgeTreatments = { ...panel.edgeTreatments };
            delete edgeTreatments[index === candidate.a ? candidate.edgeA : candidate.edgeB];
            return {...panel,edgeTreatments};
          });
          onChange({ ...spec, customPieces, panelJoins: [...joins, candidate] });
        }}
      >
        Add seam join
      </button>
    </fieldset>
  );
}
export { PanelJoins };
