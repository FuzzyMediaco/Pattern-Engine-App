import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import type {
  ConfirmedDraftSpec,
  QuizHistoryEntry,
  UnitSystem,
} from '../types/pattern';

import { nextLocalQuizStep, validateQuizAnswer } from '../local/intakeQuiz';

interface Props {
  isOpen: boolean;
  unitSystem: UnitSystem;
  proficiencyLevel: number;
  onClose: () => void;
  onComplete: (spec: ConfirmedDraftSpec, history: QuizHistoryEntry[]) => void;
}

export const AdaptiveQuizModal: React.FC<Props> = ({
  isOpen,
  unitSystem,
  proficiencyLevel,
  onClose,
  onComplete,
}) => {
  const [history, setHistory] = useState<QuizHistoryEntry[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!isOpen || !dialog.current) return;
    const modal = dialog.current;
    modal.showModal();
    return () => modal.close();
  }, [isOpen]);

  if (!isOpen) return null;
  const params = {history, unitSystem, proficiencyLevel};
  const currentPayload = nextLocalQuizStep(params);

  const handleSelectOption = (answerText: string) => {
    const answerError = validateQuizAnswer(params, answerText);
    setError(answerError || null);
    if (answerError) return;
    const updatedHistory: QuizHistoryEntry[] = [
      ...history,
      {
        step: currentPayload.step,
        question: currentPayload.question,
        answer: answerText,
      },
    ];
    setHistory(updatedHistory);
    setCustomInput('');
  };

  const handleBack = () => {
    if (history.length === 0) return;
    const prevHistory = history.slice(0, -1);
    setHistory(prevHistory);
    setError(null);
    setCustomInput('');
  };

  const handleReset = () => {
    setHistory([]);
    setError(null);
    setCustomInput('');
  };

  const stepDisplay = currentPayload?.step ?? Math.min(10, history.length + 1);
  const progressPct = Math.round((stepDisplay / 10) * 100);

  return (
    <dialog ref={dialog} onCancel={event => {event.preventDefault(); onClose();}} aria-labelledby="project-quiz-title" className="studio-dialog max-w-xl bg-paper text-ink border border-line rounded-2xl overflow-hidden shadow-xl">
      <div className="flex flex-col max-h-[85dvh]">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 id="project-quiz-title" className="text-base font-display font-semibold text-ink">
              Choose your project
            </h2>
            <p className="text-xs text-muted tabular-nums">
              Question {stepDisplay} of 10 · Adapted to Skill Level {proficiencyLevel}/10
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close quiz"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-tinted transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="h-1 w-full bg-soft">
          <div
            className="h-full bg-action transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div role="alert" className="p-3.5 rounded-xl border border-edge bg-soft text-xs text-urgent flex items-center justify-between gap-3">
              <span>{error}</span>
            </div>
          )}

          {currentPayload?.isComplete && currentPayload.synthesizedSpec ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-canvas border border-line space-y-2">
                <div className="text-xs font-medium text-berry">
                  Specification Complete (10 / 10)
                </div>
                <h3 className="text-lg font-display font-semibold text-ink">
                  {currentPayload.synthesizedSpec.objectName}
                </h3>
                <p className="text-xs text-muted">
                  {currentPayload.synthesizedSpec.category} ·{' '}
                  {currentPayload.synthesizedSpec.subSilhouette} ·{' '}
                  {currentPayload.synthesizedSpec.primaryColor}
                </p>
                <div className="pt-2 border-t border-line grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-muted">Target Scale: </span>
                    <span className="font-mono tabular-nums text-ink">
                      {currentPayload.synthesizedSpec.targetDimensionsSummary}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">Fabric: </span>
                    <span className="text-ink">
                      {currentPayload.synthesizedSpec.fabricType}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">Seam Allowance: </span>
                    <span className="font-mono tabular-nums text-ink">
                      {currentPayload.synthesizedSpec.seamAllowanceMm}mm
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">Grading: </span>
                    <span className="text-ink">
                      {currentPayload.synthesizedSpec.gradingStyle}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  onClick={handleReset}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-muted border border-line rounded-xl hover:bg-tinted transition-colors"
                >
                  Start Over
                </button>
                <button
                  onClick={() => {
                    onComplete(
                      { ...currentPayload.synthesizedSpec!, sourceType: 'quiz', proficiencyLevel },
                      history
                    );
                    handleReset();
                    onClose();
                  }}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-action rounded-xl hover:bg-action-hover transition-colors flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Review Measurements</span>
                </button>
              </div>
            </div>
          ) : currentPayload ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-lg font-display font-semibold text-ink leading-snug">
                  {currentPayload.question}
                </h3>
                <p className="text-xs text-muted">{currentPayload.rationale}</p>
              </div>

              <div className="space-y-2">
                {currentPayload.options.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSelectOption(opt.label)}
                    className="w-full min-h-[48px] text-left px-4 py-3 rounded-xl border border-line bg-paper hover:border-accent hover:bg-soft transition-colors flex items-center justify-between gap-3 group"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-ink group-hover:text-berry">
                        {opt.label}
                      </div>
                      {opt.detail && (
                        <div className="text-xs text-muted">{opt.detail}</div>
                      )}
                    </div>
                    <ArrowRight className="w-4 h-4 text-berry group-hover:text-berry shrink-0" />
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (customInput.trim()) handleSelectOption(customInput.trim());
                }}
                className="pt-2 flex gap-2"
              >
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  aria-label="Custom quiz answer" placeholder="Or type a custom answer..."
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-sm border border-line rounded-xl focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={!customInput.trim()}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium bg-fixed-plum text-white rounded-xl disabled:opacity-40 hover:bg-fixed-plum transition-colors"
                >
                  Next
                </button>
              </form>
            </div>
          ) : null}
        </div>

        <div className="px-6 py-3 border-t border-line bg-canvas flex items-center justify-between text-xs text-muted">
          <button
            onClick={handleBack}
            disabled={history.length === 0}
            className="min-h-[40px] px-2 flex items-center gap-1.5 disabled:opacity-40 hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Previous Step</span>
          </button>
          <button onClick={handleReset} className="min-h-[40px] px-2 hover:text-ink">
            Reset Quiz
          </button>
        </div>
      </div>
    </dialog>
  );
};
