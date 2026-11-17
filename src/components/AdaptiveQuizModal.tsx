import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, X } from 'lucide-react';
import type {
  ConfirmedDraftSpec,
  QuizHistoryEntry,
  QuizQuestionPayload,
  UnitSystem,
} from '../types/pattern';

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
  const [currentPayload, setCurrentPayload] = useState<QuizQuestionPayload | null>(null);
  const [customInput, setCustomInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStep = async (nextHistory: QuizHistoryEntry[]) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/agents/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ history: nextHistory, unitSystem, proficiencyLevel }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to load next question.');
      }
      const data = (await res.json()) as QuizQuestionPayload;
      setCurrentPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to advance quiz.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && !currentPayload && history.length === 0) {
      void fetchStep([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectOption = (answerText: string) => {
    if (!currentPayload || isLoading) return;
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
    void fetchStep(updatedHistory);
  };

  const handleBack = () => {
    if (history.length === 0 || isLoading) return;
    const prevHistory = history.slice(0, -1);
    setHistory(prevHistory);
    void fetchStep(prevHistory);
  };

  const handleReset = () => {
    setHistory([]);
    setCurrentPayload(null);
    setCustomInput('');
    void fetchStep([]);
  };

  const stepDisplay = currentPayload?.step ?? Math.min(10, history.length + 1);
  const progressPct = Math.round((stepDisplay / 10) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#271C24]/35 p-4">
      <div className="w-full max-w-xl bg-white border border-[#EADFE6] rounded-2xl overflow-hidden flex flex-col max-h-[90vh] shadow-xl">
        <div className="px-6 py-4 border-b border-[#EADFE6] flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-base font-display font-semibold text-[#271C24]">
              Adaptive Pattern Specification
            </h2>
            <p className="text-xs text-[#6E5A67] tabular-nums">
              Question {stepDisplay} of 10 · Adapted to Skill Level {proficiencyLevel}/10
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close quiz"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#6E5A67] hover:text-[#271C24] hover:bg-[#FAF4F7] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="h-1 w-full bg-[#F4EBF0]">
          <div
            className="h-full bg-[#9D5C7A] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                onClick={() => void fetchStep(history)}
                className="font-medium underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-sm text-[#6E5A67]">
              <Loader2 className="w-5 h-5 animate-spin text-[#9D5C7A]" />
              <span>Adapting next question to your answers...</span>
            </div>
          ) : currentPayload?.isComplete && currentPayload.synthesizedSpec ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#FDFBFC] border border-[#EADFE6] space-y-2">
                <div className="text-xs font-medium text-[#7C3F5B]">
                  Specification Complete (10 / 10)
                </div>
                <h3 className="text-lg font-display font-semibold text-[#271C24]">
                  {currentPayload.synthesizedSpec.objectName}
                </h3>
                <p className="text-xs text-[#6E5A67]">
                  {currentPayload.synthesizedSpec.category} ·{' '}
                  {currentPayload.synthesizedSpec.subSilhouette} ·{' '}
                  {currentPayload.synthesizedSpec.primaryColor}
                </p>
                <div className="pt-2 border-t border-[#EADFE6] grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[#6E5A67]">Target Scale: </span>
                    <span className="font-mono tabular-nums text-[#271C24]">
                      {currentPayload.synthesizedSpec.targetDimensionsSummary}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6E5A67]">Fabric: </span>
                    <span className="text-[#271C24]">
                      {currentPayload.synthesizedSpec.fabricType}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6E5A67]">Seam Allowance: </span>
                    <span className="font-mono tabular-nums text-[#271C24]">
                      {currentPayload.synthesizedSpec.seamAllowanceMm}mm
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6E5A67]">Grading: </span>
                    <span className="text-[#271C24]">
                      {currentPayload.synthesizedSpec.gradingStyle}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  onClick={handleReset}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#6E5A67] border border-[#EADFE6] rounded-xl hover:bg-[#FAF4F7] transition-colors"
                >
                  Start Over
                </button>
                <button
                  onClick={() => {
                    onComplete(
                      { ...currentPayload.synthesizedSpec!, sourceType: 'quiz', proficiencyLevel },
                      history
                    );
                    onClose();
                  }}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-[#9D5C7A] rounded-xl hover:bg-[#7C3F5B] transition-colors flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Confirm &amp; Draft Pattern</span>
                </button>
              </div>
            </div>
          ) : currentPayload ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-lg font-display font-semibold text-[#271C24] leading-snug">
                  {currentPayload.question}
                </h3>
                <p className="text-xs text-[#6E5A67]">{currentPayload.rationale}</p>
              </div>

              <div className="space-y-2">
                {currentPayload.options.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSelectOption(opt.label)}
                    className="w-full min-h-[48px] text-left px-4 py-3 rounded-xl border border-[#EADFE6] bg-white hover:border-[#9D5C7A] hover:bg-[#FAF1F5] transition-colors flex items-center justify-between gap-3 group"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-[#271C24] group-hover:text-[#7C3F5B]">
                        {opt.label}
                      </div>
                      {opt.detail && (
                        <div className="text-xs text-[#6E5A67]">{opt.detail}</div>
                      )}
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#B07D95] group-hover:text-[#7C3F5B] shrink-0" />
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
                  placeholder="Or type a custom answer..."
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-sm border border-[#EADFE6] rounded-xl focus:outline-none focus:border-[#9D5C7A]"
                />
                <button
                  type="submit"
                  disabled={!customInput.trim()}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium bg-[#271C24] text-white rounded-xl disabled:opacity-40 hover:bg-[#3B2B36] transition-colors"
                >
                  Next
                </button>
              </form>
            </div>
          ) : null}
        </div>

        <div className="px-6 py-3 border-t border-[#EADFE6] bg-[#FDFBFC] flex items-center justify-between text-xs text-[#6E5A67]">
          <button
            onClick={handleBack}
            disabled={history.length === 0 || isLoading}
            className="min-h-[40px] px-2 flex items-center gap-1.5 disabled:opacity-40 hover:text-[#271C24]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Previous Step</span>
          </button>
          <button onClick={handleReset} className="min-h-[40px] px-2 hover:text-[#271C24]">
            Reset Quiz
          </button>
        </div>
      </div>
    </div>
  );
};
