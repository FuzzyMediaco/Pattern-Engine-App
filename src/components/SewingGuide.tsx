import { useEffect, useMemo, useState } from 'react';
import './sewingGuide.css';
import type { DesignConnection } from '../ai/client';
import { copyLabel, guideOperation, loadGuideProgress, type SewingProgress } from '../local/sewingGuide';
import { sanitizeDiagramSvg } from '../local/librarySvg';
import type { UniversalPatternBundle } from '../types/pattern';
import { SeamWalk } from './SeamWalk';
import { StepQuestion } from './StepQuestion';

export type GuideService = { provider: 'openai' | 'anthropic'; connection: DesignConnection };
interface Props {
  pattern: UniversalPatternBundle;
  storageKey: string | null;
  service?: GuideService;
  blocked: boolean;
}

export function SewingGuide({ pattern, storageKey, service, blocked }: Props) {
  const steps = pattern.techPack.assemblySteps;
  const [progress, setProgress] = useState<SewingProgress>(() => {
    try {
      return loadGuideProgress(storageKey === null ? null : localStorage.getItem(storageKey), steps.length);
    } catch {
      return loadGuideProgress(null, steps.length);
    }
  });
  const [storageAvailable, setStorageAvailable] = useState(storageKey !== null);
  const [joinId, setJoinId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const { index, completed, focused } = progress;
  const step = steps[index];
  const operation = useMemo(() => (step ? guideOperation(pattern, step) : undefined), [step, pattern]);
  const diagram = useMemo(() => (step ? sanitizeDiagramSvg(step.diagramSvg) : ''), [step]);
  const join = operation?.joins.find((j) => j.id === joinId) ?? operation?.joins[0];
  useEffect(() => {
    if (storageKey === null) return;
    const receive = (e: StorageEvent) => {
      if (e.key === storageKey) setProgress(loadGuideProgress(e.newValue, steps.length));
    };
    window.addEventListener('storage', receive);
    return () => window.removeEventListener('storage', receive);
  }, [storageKey, steps.length]);
  function update(partial: Partial<SewingProgress>, toggle?: number) {
    let stored = progress;
    try {
      const raw = storageKey === null ? null : localStorage.getItem(storageKey);
      if (raw) stored = loadGuideProgress(raw, steps.length);
    } catch {
      /* Keep operating with session state where storage is unavailable. */
    }
    const next = { ...stored, ...partial };
    if (toggle !== undefined)
      next.completed = stored.completed.includes(toggle)
        ? stored.completed.filter((i) => i !== toggle)
        : [...stored.completed, toggle];
    setProgress(next);
    try {
      if (storageKey !== null) localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setStorageAvailable(false);
    }
  }
  function go(i: number) {
    setJoinId('');
    update({ index: i, focused: true });
  }
  if (!step || !operation) return null;
  return (
    <section className="sewing-guide" aria-label="Illustrated sewing guide">
      <div className="guide-heading">
        <div>
          <h3>Illustrated assembly sequence</h3>
          <p>
            {completed.length} of {steps.length} steps complete
          </p>
        </div>
        <button
          type="button"
          className={focused ? 'guide-link' : 'studio-primary'}
          onClick={() => {
            setShowAll(focused);
            update({ focused: !focused });
          }}
        >
          {focused
            ? 'Show all steps'
            : completed.length
              ? 'Resume sewing guide'
              : 'Follow one step at a time'}
        </button>
      </div>
      {!storageAvailable && (
        <p role="status">
          {storageKey === null
            ? 'Progress is available for this session until this account’s workspace is confirmed.'
            : 'Progress is available for this session. This browser could not save it on this device.'}
        </p>
      )}
      {focused ? (
        <article aria-label="Current sewing step">
          <label className="guide-picker">
            Sewing step
            <select value={index} onChange={(e) => go(+e.target.value)}>
              {steps.map((s, i) => (
                <option key={i} value={i}>
                  {s.stepNumber}. {s.title}
                  {completed.includes(i) ? ' · complete' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="guide-page">
            <div className="guide-operation">
              <p className="guide-kicker">
                Step {step.stepNumber} of {steps.length}
              </p>
              <h4>{step.title}</h4>
              <p className="guide-instruction">{step.instruction}</p>
              <details open={operation.pieces.length <= 4}>
                <summary>Pick up the fabric pieces ({operation.pieces.length})</summary>
                <ul>
                  {operation.pieces.map((item) => (
                    <li key={item.piece.pieceKey}>{copyLabel(item)}</li>
                  ))}
                </ul>
              </details>
            </div>
            <div className="guide-drawing">
              {join ? (
                <>
                  {operation.joins.length > 1 ? (
                    <label className="guide-picker">
                      Seam to inspect
                      <select value={join.id} onChange={(e) => setJoinId(e.target.value)}>
                        {operation.joins.map((j) => (
                          <option key={j.id}>{j.id}</option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p className="guide-kicker">Seam {join.id}</p>
                  )}
                  <SeamWalk key={index + '/' + join.id} pattern={pattern} join={join} />
                </>
              ) : diagram ? (
                <div className="ink-on-paper" dangerouslySetInnerHTML={{ __html: diagram }} />
              ) : null}
            </div>
          </div>
          {service && !blocked && (
            <StepQuestion
              key={[storageKey, index, pattern.proficiencyLevel, service.provider, join?.id].join('/')}
              pattern={pattern}
              index={index}
              seamId={join?.id}
              service={service}
            />
          )}
          <div className="guide-controls">
            <button type="button" disabled={!index} onClick={() => go(index - 1)}>
              Previous step
            </button>
            <button
              type="button"
              aria-pressed={completed.includes(index)}
              className="studio-primary"
              onClick={() => update({}, index)}
            >
              {completed.includes(index) ? 'Mark step incomplete' : 'Mark step complete'}
            </button>
            <button type="button" disabled={index === steps.length - 1} onClick={() => go(index + 1)}>
              Next step
            </button>
          </div>
          <p className="guide-status" role="status">
            {completed.length === steps.length
              ? 'Every assembly step is marked complete.'
              : completed.includes(index)
                ? 'This step is marked complete.'
                : 'Step ' + step.stepNumber + ' of ' + steps.length}
          </p>
        </article>
      ) : (
        <details open={showAll} onToggle={(e) => setShowAll(e.currentTarget.open)}>
          <summary>Browse all {steps.length} steps</summary>
          <ol className="guide-index">
            {steps.map((s, i) => (
              <li key={i}>
                <button type="button" onClick={() => go(i)}>
                  <span>
                    {s.stepNumber}. {s.title}
                  </span>
                  {completed.includes(i) && <span>Complete</span>}
                </button>
                {showAll && <p className="guide-index-instruction">{s.instruction}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
