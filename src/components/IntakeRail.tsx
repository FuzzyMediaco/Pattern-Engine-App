import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ClipboardList,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import ConstructionMeasurements from './ConstructionMeasurements';
import { useLiveTranscription } from '../hooks/useLiveTranscription';
import type {
  ConfirmedDraftSpec,
  IntakeMessage,
  UnitSystem,
  UniversalPatternBundle,
} from '../types/pattern';

interface Props {
  messages: IntakeMessage[];
  unitSystem: UnitSystem;
  onUnitSystemChange: (unit: UnitSystem) => void;
  proficiencyLevel: number;
  onProficiencyLevelChange: (level: number) => void;
  showQuickOptions: boolean;
  onToggleQuickOptions: () => void;
  rejectionCount: number;
  showQuizFailsafe: boolean;
  pendingSpec: ConfirmedDraftSpec | null;
  onSpecChange: (spec: ConfirmedDraftSpec) => void;
  draftError?: string | null;
  isSending: boolean;
  isDrafting: boolean;
  activePattern?: UniversalPatternBundle | null;
  onRedraftAtLevel?: () => void;
  isStudioOpen?: boolean;
  onToggleStudio?: () => void;
  onOpenQuiz: () => void;
  onSendTurn: (params: {
    text: string;
    imageBase64?: string;
    imageMimeType?: string;
    imagePreviewUrl?: string;
    sourceType?: 'voice' | 'image' | 'prompt';
  }) => Promise<void>;
  onRetryLastTurn: () => Promise<void>;
  onDraftFromSpec: (spec: ConfirmedDraftSpec) => Promise<void>;
  onNewSession: () => void;
}

function getProficiencyTierLabel(level: number): string {
  if (level <= 2) return 'Brand-New';
  if (level <= 4) return 'Beginner';
  if (level <= 6) return 'Intermediate';
  if (level <= 8) return 'Advanced';
  return 'Master';
}

export const IntakeRail: React.FC<Props> = ({
  messages,
  unitSystem,
  onUnitSystemChange,
  proficiencyLevel,
  onProficiencyLevelChange,
  showQuickOptions,
  onToggleQuickOptions,
  rejectionCount,
  showQuizFailsafe,
  pendingSpec,
  onSpecChange,
  draftError,
  isSending,
  isDrafting,
  activePattern,
  onRedraftAtLevel,
  isStudioOpen = true,
  onToggleStudio,
  onOpenQuiz,
  onSendTurn,
  onRetryLastTurn,
  onDraftFromSpec,
  onNewSession,
}) => {
  const [inputText, setInputText] = useState('');
  const [hasVoiceInput, setHasVoiceInput] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [showVoiceBar, setShowVoiceBar] = useState(false);

  const streamRef = useRef<HTMLDivElement>(null);
  const latestTurnRef = useRef<HTMLDivElement>(null);
  const specCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stream = streamRef.current;
    const target = specCardRef.current || latestTurnRef.current;
    if (!stream || !target || !stream.clientHeight) return;
    const top = stream.scrollTop + target.getBoundingClientRect().top - stream.getBoundingClientRect().top - 12;
    stream.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [messages.length, pendingSpec?.constructionId]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const {
    isListening,
    isConnecting,
    finalTranscript,
    interimTranscript,
    error: voiceError,
    start: startListening,
    stop: stopListening,
    clearTranscript,
  } = useLiveTranscription();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      const base64 = dataUrl.slice(commaIdx + 1);
      setAttachedImage({
        base64,
        mimeType: file.type || 'image/jpeg',
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e?: React.FormEvent, overrideText?: string) => {
    if (e) e.preventDefault();
    const textToSend = (overrideText ?? inputText).trim();
    if (!textToSend && !attachedImage) return;
    if (isSending || isDrafting) return;

    const img = attachedImage;
    setInputText('');
    setAttachedImage(null);
    setHasVoiceInput(false);

    await onSendTurn({
      text: textToSend,
      imageBase64: img?.base64,
      imageMimeType: img?.mimeType,
      imagePreviewUrl: img?.previewUrl,
      sourceType: img ? 'image' : hasVoiceInput && !overrideText ? 'voice' : 'prompt',
    });
  };

  const toggleVoice = () => {
    if (isListening || isConnecting) {
      stopListening();
    } else {
      setShowVoiceBar(true);
      void startListening();
    }
  };

  const applyVoiceTranscript = () => {
    const combined = [finalTranscript, interimTranscript].filter(Boolean).join(' ').trim();
    if (!combined) return;
    setInputText((prev) => (prev ? `${prev} ${combined}` : combined));
    setHasVoiceInput(true);
    stopListening();
    clearTranscript();
    setShowVoiceBar(false);
  };

  const skillNeedsRedraft =
    Boolean(activePattern) &&
    typeof activePattern?.proficiencyLevel === 'number' &&
    activePattern.proficiencyLevel !== proficiencyLevel;

  return (
    <div className="flex flex-col h-full bg-white/95 border border-[#EADFE6] rounded-2xl overflow-hidden shadow-xs">
      {/* Top-Left Compact Tool Icon Bar */}
      <div className="px-3 py-2 border-b border-[#EADFE6] bg-[#FDFBFC] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenQuiz}
            title="Adaptive 10-Question Quiz"
            aria-label="Open 10-Question Adaptive Quiz"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#EADFE6] bg-white text-[#271C24] hover:border-[#9D5C7A] hover:text-[#9D5C7A] transition-colors"
          >
            <ClipboardList className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleVoice}
            title="On-device dictation"
            aria-label="Toggle On-device dictation"
            className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border transition-colors ${
              isListening
                ? 'border-rose-500 bg-rose-50 text-rose-600'
                : 'border-[#EADFE6] bg-white text-[#271C24] hover:border-[#9D5C7A] hover:text-[#9D5C7A]'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            title="Take Photo with Camera"
            aria-label="Take Photo with Camera"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#EADFE6] bg-white text-[#271C24] hover:border-[#9D5C7A] hover:text-[#9D5C7A] transition-colors"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload Reference Image"
            aria-label="Upload Reference Image"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-[#EADFE6] bg-white text-[#271C24] hover:border-[#9D5C7A] hover:text-[#9D5C7A] transition-colors"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center p-0.5 bg-[#F2E9EE] rounded-lg">
            <button
              type="button"
              onClick={() => onUnitSystemChange('in')}
              className={`min-h-[30px] px-2 text-xs font-mono rounded-md transition-colors ${
                unitSystem === 'in'
                  ? 'bg-white text-[#271C24] shadow-xs font-medium'
                  : 'text-[#6E5A67]'
              }`}
            >
              in
            </button>
            <button
              type="button"
              onClick={() => onUnitSystemChange('mm')}
              className={`min-h-[30px] px-2 text-xs font-mono rounded-md transition-colors ${
                unitSystem === 'mm'
                  ? 'bg-white text-[#271C24] shadow-xs font-medium'
                  : 'text-[#6E5A67]'
              }`}
            >
              mm
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setInputText('');
              setAttachedImage(null);
              setHasVoiceInput(false);
              stopListening();
              clearTranscript();
              setShowVoiceBar(false);
              onNewSession();
            }}
            className="min-h-[34px] px-2.5 text-xs font-medium text-[#6E5A67] hover:text-[#271C24] border border-[#EADFE6] bg-white rounded-xl transition-colors"
          >
            New
          </button>

          {onToggleStudio && (
            <button
              type="button"
              onClick={onToggleStudio}
              title={isStudioOpen ? 'Switch to Chat-Only Focus' : 'Show Drafting Studio Grid'}
              aria-label={isStudioOpen ? 'Hide Drafting Studio Grid' : 'Show Drafting Studio Grid'}
              className="hidden md:flex min-h-[34px] px-2.5 items-center gap-1.5 text-xs font-medium border border-[#EADFE6] bg-white text-[#6E5A67] hover:text-[#7C3F5B] hover:border-[#9D5C7A] rounded-xl transition-colors"
            >
              {isStudioOpen ? (
                <>
                  <PanelRightClose className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Chat Only</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="w-3.5 h-3.5 text-[#9D5C7A]" />
                  <span>Open Studio</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Sewing Proficiency Level Bar (1–10) */}
      <div className="px-3.5 py-2 border-b border-[#EADFE6] bg-[#F9F4F7] flex items-center gap-3">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-medium text-[#6E5A67]">Skill</span>
          <span className="text-[11px] font-mono tabular-nums font-semibold text-[#7C3F5B]">
            {proficiencyLevel}/10
          </span>
          <span className="text-[11px] text-[#6E5A67]">
            · {getProficiencyTierLabel(proficiencyLevel)}
          </span>
        </div>

        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={proficiencyLevel}
          onChange={(e) => onProficiencyLevelChange(Number(e.target.value))}
          aria-label="Sewing proficiency level from 1 (brand new) to 10 (master)"
          title={`Sewing proficiency level ${proficiencyLevel}/10 (${getProficiencyTierLabel(
            proficiencyLevel
          )}). Level 1 simplifies all terms for brand-new beginners; Level 10 uses industrial CAD & atelier specs.`}
          className="mauve-slider flex-1 h-1.5 cursor-pointer"
        />

        {skillNeedsRedraft && onRedraftAtLevel && (
          <button
            type="button"
            onClick={onRedraftAtLevel}
            disabled={isDrafting || isSending}
            className="shrink-0 px-2.5 py-1 text-[11px] font-medium bg-[#9D5C7A] text-white rounded-lg hover:bg-[#7C3F5B] disabled:opacity-50 transition-colors"
          >
            Update guide
          </button>
        )}
      </div>

      {/* Hidden File & Camera Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Live Audio Transcription Panel */}
      {(showVoiceBar || isListening || isConnecting || voiceError) && (
        <div className="px-4 py-3 border-b border-[#EADFE6] bg-[#F6ECF1]/75 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#271C24]">
              {isConnecting
                ? 'Checking on-device dictation…'
                : isListening
                ? 'Listening — speak naturally'
                : 'Voice Transcript'}
            </span>
            <div className="flex items-center gap-1.5">
              {(finalTranscript || interimTranscript) && (
                <button
                  type="button"
                  onClick={applyVoiceTranscript}
                  className="px-2.5 py-1 text-xs font-medium bg-[#9D5C7A] text-white rounded-lg hover:bg-[#7C3F5B] transition-colors"
                >
                  Insert Prompt
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  stopListening();
                  clearTranscript();
                  setShowVoiceBar(false);
                }}
                aria-label="Close voice panel"
                className="p-1 text-[#6E5A67] hover:text-[#271C24]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {voiceError ? (
            <div className="text-xs text-rose-600">{voiceError}</div>
          ) : (
            <div className="text-xs text-[#271C24] min-h-[28px] bg-white border border-[#EADFE6] rounded-xl px-3 py-2">
              {finalTranscript || interimTranscript ? (
                <>
                  <span>{finalTranscript} </span>
                  <span className="text-[#6E5A67] italic">{interimTranscript}</span>
                </>
              ) : (
                <span className="text-[#6E5A67]">
                  Describe what you want to sew, dimensions, or fabric notes...
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Conversation Stream */}
      <div ref={streamRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="p-4 rounded-2xl border border-[#EADFE6] bg-[#F9F4F7] space-y-2.5">
            <h3 className="text-sm font-display font-semibold text-[#271C24]">
              What would you like to sew?
            </h3>
            <p className="text-xs text-[#6E5A67] leading-relaxed">
              Describe your project and its dimensions, attach a reference photo, or use the guided quiz to explore constructions. You can adjust the measurements before drafting.
            </p>
            {showQuickOptions && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  'Gathered skirt, 28 in long',
                  'Stuffed octopus plushie (14 in)',
                  'Canvas backpack with a pocket',
                ].map((sample) => (
                  <button
                    type="button"
                    key={sample}
                    onClick={() => void handleSubmit(undefined, sample)}
                    className="text-left px-3 py-1.5 text-xs border border-[#EADFE6] bg-white rounded-xl text-[#271C24] hover:border-[#9D5C7A] hover:text-[#7C3F5B] transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {messages.map((msg, index) => (
          <div
            key={msg.id}
            ref={index === messages.length - 1 ? latestTurnRef : undefined}
            className={`space-y-2 ${msg.role === 'user' ? 'ml-6' : 'mr-2'}`}
          >
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#3A2431] text-white shadow-xs'
                  : msg.isError
                  ? 'bg-amber-50/85 border border-amber-200 text-[#271C24]'
                  : 'bg-[#F9F4F7] border border-[#EADFE6] text-[#271C24]'
              }`}
            >
              {msg.imagePreviewUrl && (
                <img
                  src={msg.imagePreviewUrl}
                  alt="Uploaded sewable object reference"
                  className="w-full max-h-48 object-cover rounded-xl mb-2 border border-black/10"
                />
              )}
              {msg.isError ? (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{msg.text}</span>
                  </div>
                  {msg.retryable !== false && (
                    <button
                      type="button"
                      onClick={() => void onRetryLastTurn()}
                      disabled={isSending || isDrafting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-amber-300 text-[#271C24] rounded-xl hover:border-[#9D5C7A] hover:text-[#7C3F5B] transition-colors disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Request</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="whitespace-pre-wrap">{msg.text}</div>
              )}

              {msg.identifiedObject && (
                <div className="mt-2.5 pt-2.5 border-t border-[#EADFE6] space-y-1 text-xs">
                  <div className="font-semibold text-[#271C24]">
                    Identified: {msg.identifiedObject.objectName}
                  </div>
                  <div className="text-[#6E5A67]">
                    {msg.identifiedObject.category} · {msg.identifiedObject.subSilhouette} ·
                    Color: {msg.identifiedObject.primaryColor}
                  </div>
                  <div className="text-[#6E5A67]">
                    Panels: {msg.identifiedObject.constructionPanels.join(', ')}
                  </div>
                </div>
              )}

            </div>

            {showQuickOptions &&
              msg.role === 'assistant' &&
              msg.quickOptions &&
              msg.quickOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.quickOptions.map((opt, oi) => (
                    <button
                      type="button"
                      key={oi}
                      onClick={() => void handleSubmit(undefined, opt)}
                      disabled={isSending || isDrafting}
                      className="min-h-[34px] px-3 py-1.5 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#271C24] hover:border-[#9D5C7A] hover:text-[#7C3F5B] transition-colors disabled:opacity-50"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
          </div>
        ))}

        {/* 2-Strike Adaptive Quiz Fail-Safe Card */}
        {(showQuizFailsafe || rejectionCount >= 2) && (
          <div className="p-3.5 rounded-2xl border border-[#DFC6D3] bg-[#F6ECF1]/75 space-y-2">
            <div className="text-xs font-semibold text-[#271C24]">
              Let&apos;s pinpoint this quickly with the 10-question adaptive quiz
            </div>
            <p className="text-xs text-[#6E5A67]">
              Each question adapts to your previous answer so we lock down the exact sewable object
              and construction details before drafting.
            </p>
            <button
              type="button"
              onClick={onOpenQuiz}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors flex items-center gap-1.5"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Launch Adaptive Quiz</span>
            </button>
          </div>
        )}

        {!pendingSpec && activePattern?.draftSpec && (
          <button type="button" disabled={isDrafting || isSending}
            className="w-full rounded-xl border border-[#DFC6D3] bg-white px-3 py-2.5 text-xs font-medium text-[#7C3F5B]"
            onClick={() => onSpecChange({ ...activePattern.draftSpec!, unitSystem })}>
            Edit dimensions and components
          </button>
        )}

        {/* Ready-to-Draft Confirmation Card */}
        {pendingSpec && (
          <div ref={specCardRef} className="p-3.5 rounded-2xl border border-[#DFC6D3] bg-[#F9F4F7] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#271C24]">
                Ready to Draft: {pendingSpec.objectName}
              </span>
              <span className="text-xs font-mono tabular-nums text-[#6E5A67]">
                {pendingSpec.seamAllowanceMm}mm SA
              </span>
            </div>
            <div className="text-xs text-[#6E5A67]">
              {pendingSpec.subSilhouette} · {pendingSpec.targetDimensionsSummary} ·{' '}
              {pendingSpec.fabricType}
            </div>
            <label className="block text-xs font-medium text-[#49333E]">Project name
              <input value={pendingSpec.objectName} maxLength={100}
                onChange={e => onSpecChange({ ...pendingSpec, objectName: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-[#DFC6D3] bg-white px-2.5 py-2 text-sm" />
            </label>
            {pendingSpec.sourceType === 'image' && (
              <label className="block space-y-1 text-xs text-[#6E5A67]">
                <span>Preview fabric color</span>
                <input
                  type="text" value={pendingSpec.primaryColor} maxLength={60}
                  onChange={e => onSpecChange({...pendingSpec,primaryColor:e.target.value})}
                  className="block min-h-9 w-full rounded-lg border border-[#DFC6D3] bg-white px-2 text-[#271C24]"
                />
              </label>
            )}
            <ConstructionMeasurements spec={pendingSpec} onChange={onSpecChange} />
            {draftError && (
              <div className="p-2.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{draftError}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void onDraftFromSpec(pendingSpec)}
              disabled={isDrafting}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isDrafting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Drafting Pattern...</span>
                </>
              ) : (
                <>
                  {draftError ? (
                    <RotateCcw className="w-3.5 h-3.5" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {draftError ? 'Retry Pattern Generation' : 'Generate Full Pattern & Tech Pack'}
                  </span>
                </>
              )}
            </button>
          </div>
        )}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-[#6E5A67] px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9D5C7A]" />
            <span>Analyzing input...</span>
          </div>
        )}
      </div>

      {/* Bottom Multimodal Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="p-3 border-t border-[#EADFE6] bg-[#FDFBFC] space-y-2"
      >
        {attachedImage && (
          <div className="flex items-center gap-2.5 p-2 bg-white border border-[#EADFE6] rounded-xl">
            <img
              src={attachedImage.previewUrl}
              alt="Attached preview"
              className="w-11 h-11 object-cover rounded-lg border border-[#EADFE6]"
            />
            <div className="flex-1 text-xs text-[#6E5A67] truncate">
              Reference photo ready for outline and color sampling
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached photo"
              className="p-1.5 text-[#6E5A67] hover:text-[#271C24]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            aria-label="Project description" placeholder="Describe your project and its dimensions…"
            className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#EADFE6] rounded-xl text-[#271C24] placeholder:text-[#9A8592] focus:outline-none focus:border-[#9D5C7A]"
          />
          <button
            type="submit"
            disabled={isSending || isDrafting || (!inputText.trim() && !attachedImage)}
            aria-label="Send"
            className="min-h-[44px] min-w-[44px] px-3.5 flex items-center justify-center bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] disabled:opacity-40 transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E5A67] px-0.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleQuickOptions}
              className={`inline-flex items-center gap-1 transition-colors ${
                showQuickOptions ? 'text-[#7C3F5B] font-medium' : 'text-[#6E5A67]'
              }`}
              title="Show or hide suggested quick-reply buttons on assistant responses"
            >
              <Sparkles className="w-3 h-3" />
              <span>Suggestions: {showQuickOptions ? 'On' : 'Off'}</span>
            </button>
          </div>
          <span>Photo + text</span>
        </div>
      </form>
    </div>
  );
};
