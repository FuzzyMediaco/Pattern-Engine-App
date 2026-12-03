import { useEffect, useMemo, useRef, useState } from 'react';
import './sewingGuide.css';
import { ArrowLeft, ArrowRight, Check, List, Undo2 } from 'lucide-react';
import { IconButton, StudioSheet } from './StudioControls';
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
    let state = loadGuideProgress(null, steps.length);
    try {
      state = loadGuideProgress(storageKey === null ? null : localStorage.getItem(storageKey), steps.length);
    } catch { /* Resume at the first step when storage is unavailable. */ }
    const next = steps.findIndex((_, index) => !state.completed.includes(index));
    return { ...state, index: next === -1 ? state.index : next, focused: true };
  });
  const [storageAvailable, setStorageAvailable] = useState(storageKey !== null);
  const [joinId, setJoinId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const stepTop = useRef<HTMLElement>(null);
  const { index, completed } = progress;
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
    setShowAll(false);
    update({ index: i, focused: true });
    requestAnimationFrame(() => {
      if ((stepTop.current?.getBoundingClientRect().top ?? 0) < 68)
        stepTop.current?.scrollIntoView({ block: 'start' });
    });
  }

  if (!step || !operation) return null;
  const done = completed.includes(index);
  return (
    <section className="sewing-guide" aria-label="Illustrated sewing guide">
      <div className="guide-heading">
        <div className="guide-progress">
          <p role="status">Step {step.stepNumber} of {steps.length}<span> · {completed.length} complete</span></p>
          <progress value={completed.length} max={steps.length} aria-label="Sewing progress" />
        </div>
        <IconButton label="Show all steps" aria-haspopup="dialog" onClick={() => setShowAll(true)}><List aria-hidden /></IconButton>
      </div>
      {!storageAvailable && <p className="studio-subtle" role="status">This session’s progress is available until you close the studio.</p>}
      <article ref={stepTop} aria-label="Current sewing step">
        <h3 className="guide-step-title">{step.title}</h3>
        <div className="guide-page">
          <div className="guide-drawing">
            {join ? <>
              {operation.joins.length > 1 ? <label className="guide-picker">Seam to inspect
                <select value={join.id} onChange={event => setJoinId(event.target.value)}>
                  {operation.joins.map(item => <option key={item.id}>{item.id}</option>)}
                </select>
              </label> : <p className="guide-kicker">Seam {join.id}</p>}
              <SeamWalk key={index + '/' + join.id} pattern={pattern} join={join} />
            </> : diagram ? <div className="ink-on-paper" dangerouslySetInnerHTML={{ __html: diagram }} /> : null}
          </div>
          <div className="guide-operation">
            <p className="guide-instruction">{step.instruction}</p>
            {operation.pieces.length > 0 && <details open={operation.pieces.length <= 4}>
              <summary>Pick up the fabric pieces ({operation.pieces.length})</summary>
              <ul>{operation.pieces.map(item => <li key={item.piece.pieceKey}>{copyLabel(item)}</li>)}</ul>
            </details>}
            {service && !blocked && <StepQuestion
              key={[storageKey, index, pattern.proficiencyLevel, service.provider, join?.id].join('/')}
              pattern={pattern} index={index} seamId={join?.id} service={service} />}
          </div>
        </div>
        <div className="guide-controls" role="group" aria-label="Sewing step controls">
          <IconButton label="Previous step" tip="above" disabled={!index} onClick={() => go(index - 1)}><ArrowLeft aria-hidden /></IconButton>
          <IconButton label={done ? 'Mark step incomplete' : 'Mark step complete'} tip="above" tone={done ? 'quiet' : 'primary'}
            aria-pressed={done} onClick={() => update({}, index)}>{done ? <Undo2 aria-hidden /> : <Check aria-hidden />}</IconButton>
          <IconButton label="Next step" tip="above" disabled={index === steps.length - 1} onClick={() => go(index + 1)}><ArrowRight aria-hidden /></IconButton>
        </div>
      </article>
      {showAll && <StudioSheet title="Sewing steps" onClose={() => setShowAll(false)}>
        <label className="guide-picker">Sewing step
          <select value={index} onChange={event => go(Number(event.target.value))}>
            {steps.map((item, i) => <option key={i} value={i}>{item.stepNumber}. {item.title}{completed.includes(i) ? ' · complete' : ''}</option>)}
          </select>
        </label>
        <ol className="guide-index">{steps.map((item, i) => <li key={i}>
          <button type="button" aria-current={index === i ? 'step' : undefined} onClick={() => go(i)}>
            <span>{item.stepNumber}. {item.title}</span>
            {completed.includes(i) ? <Check size={16} aria-label="Complete" /> : <ArrowRight size={16} aria-hidden />}
          </button>
        </li>)}</ol>
      </StudioSheet>}
    </section>
  );
}
