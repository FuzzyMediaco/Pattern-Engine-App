import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RotateCcw } from 'lucide-react';
import { IconButton, StudioSheet } from './StudioControls';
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

  const question = useRef<HTMLHeadingElement>(null);
  function focusQuestion() {
    requestAnimationFrame(() => question.current?.focus());
  }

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
    focusQuestion();
  };

  const handleBack = () => {
    if (history.length === 0) return;
    const prevHistory = history.slice(0, -1);
    setHistory(prevHistory);
    setError(null);
    setCustomInput('');
    focusQuestion();
  };

  const handleReset = () => {
    setHistory([]);
    setError(null);
    setCustomInput('');
    focusQuestion();
  };

  const stepDisplay = currentPayload?.step ?? Math.min(10, history.length + 1);
  const result = currentPayload.isComplete ? currentPayload.synthesizedSpec : undefined;

  return (
    <StudioSheet title="Choose your project" closeLabel="Close quiz" onClose={onClose} className="studio-quiz"
      footer={<>
        <div className="quiz-progress"><span>Question {stepDisplay} of 10</span><progress value={stepDisplay} max={10} aria-label="Quiz progress" /></div>
        <IconButton label="Previous Step" tip="above" disabled={history.length === 0} onClick={handleBack}><ArrowLeft aria-hidden /></IconButton>
        <IconButton label="Reset Quiz" tip="above" onClick={handleReset}><RotateCcw aria-hidden /></IconButton>
        {result && <IconButton label="Review Measurements" tone="primary" tip="above" onClick={() => {
          onComplete({ ...result, sourceType: 'quiz', proficiencyLevel }, history);
          handleReset();
          onClose();
        }}><Check aria-hidden /></IconButton>}
      </>}>
      {error && <p role="alert" className="text-sm text-urgent">{error}</p>}
      {result ? <div className="quiz-result">
        <h3 ref={question} tabIndex={-1}>{result.objectName}</h3>
        <p className="studio-subtle">{result.category} · {result.subSilhouette} · {result.primaryColor}</p>
        <dl>
          <div><dt>Measurements</dt><dd>{result.targetDimensionsSummary}</dd></div>
          <div><dt>Fabric</dt><dd>{result.fabricType}</dd></div>
          <div><dt>Seam allowance</dt><dd>{result.seamAllowanceMm} mm</dd></div>
          <div><dt>Grading</dt><dd>{result.gradingStyle}</dd></div>
        </dl>
      </div> : <>
        <h3 ref={question} tabIndex={-1} className="quiz-question">{currentPayload.question}</h3>
        <p className="studio-subtle">{currentPayload.rationale}</p>
        <div className="quiz-options">
          {currentPayload.options.map(option => <button type="button" key={option.label} onClick={() => handleSelectOption(option.label)}>
            <span>{option.label}{option.detail && <small>{option.detail}</small>}</span>
            <ArrowRight size={17} aria-hidden />
          </button>)}
        </div>
        <form className="quiz-custom" onSubmit={event => {
          event.preventDefault();
          if (customInput.trim()) handleSelectOption(customInput.trim());
        }}>
          <label className="studio-field-label">Custom answer
            <input type="text" className="studio-input" value={customInput} aria-label="Custom quiz answer"
              onChange={event => setCustomInput(event.target.value)} />
          </label>
          <IconButton label="Next" tone="primary" type="submit" disabled={!customInput.trim()}><ArrowRight aria-hidden /></IconButton>
        </form>
      </>}
    </StudioSheet>
  );
};
