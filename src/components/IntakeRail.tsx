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
import { SkillControl } from './SkillControl';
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
    imagePreviewUrls?: string[];
    referencePhotos?: { base64: string; mimeType: string }[];
    sourceType?: 'voice' | 'image' | 'prompt';
  }) => Promise<void>;
  onRetryLastTurn: () => Promise<void>;
  onDraftFromSpec: (spec: ConfirmedDraftSpec) => Promise<void>;
  onNewSession: () => void;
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
  const [attachedImages, setAttachedImages] = useState<{ base64: string; mimeType: string; previewUrl: string }[]>([]);
  const [photoError, setPhotoError] = useState('');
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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.currentTarget.files || [])].slice(0, 3);
    e.currentTarget.value = '';
    if (!files.length) return;
    const allowed = files.filter(file => /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(file.type) && file.size <= 10 * 1024 * 1024);
    setPhotoError(allowed.length < files.length ? 'Choose up to three supported photos of 10 MB each.' : '');
    try {
      const photos = await Promise.all(allowed.map(file => new Promise<{ base64: string; mimeType: string; previewUrl: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const previewUrl = String(reader.result);
          resolve({ base64: previewUrl.slice(previewUrl.indexOf(',') + 1), mimeType: file.type, previewUrl });
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      })));
      setAttachedImages(images => [...images, ...photos].slice(0, 3));
    } catch {
      setPhotoError('A photo could not be read. Choose the file again.');
    }
  };

  const handleSubmit = async (e?: React.FormEvent, overrideText?: string) => {
    if (e) e.preventDefault();
    const textToSend = (overrideText ?? inputText).trim();
    if (!textToSend && !attachedImages.length) return;
    if (isSending || isDrafting) return;

    const photos = attachedImages;
    setInputText('');
    setAttachedImages([]);
    setPhotoError('');
    setHasVoiceInput(false);

    await onSendTurn({
      text: textToSend,
      referencePhotos: photos.length ? photos.map(({base64,mimeType}) => ({base64,mimeType})) : undefined,
      imagePreviewUrls: photos.length ? photos.map(photo => photo.previewUrl) : undefined,
      sourceType: photos.length ? 'image' : hasVoiceInput && !overrideText ? 'voice' : 'prompt',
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

  return (
    <div className="flex flex-col h-full bg-paper/95 border border-line rounded-2xl overflow-hidden shadow-xs">
      {/* Top-Left Compact Tool Icon Bar */}
      <div className="intake-toolbar px-3 py-2 border-b border-line bg-canvas flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenQuiz}
            title="Adaptive 10-Question Quiz"
            aria-label="Open 10-Question Adaptive Quiz"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-line bg-paper text-ink hover:border-accent hover:text-berry transition-colors"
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
                ? 'border-rose-500 bg-soft text-urgent'
                : 'border-line bg-paper text-ink hover:border-accent hover:text-berry'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            title="Take Photo with Camera"
            aria-label="Take Photo with Camera"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-line bg-paper text-ink hover:border-accent hover:text-berry transition-colors"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload Reference Image"
            aria-label="Upload Reference Image"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-line bg-paper text-ink hover:border-accent hover:text-berry transition-colors"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center p-0.5 bg-soft rounded-lg">
            <button
              type="button"
              onClick={() => onUnitSystemChange('in')}
              aria-pressed={unitSystem==='in'}
              aria-label="Inches"
              className={`min-h-[30px] px-2 text-xs font-mono rounded-md transition-colors ${
                unitSystem === 'in'
                  ? 'bg-paper text-ink shadow-xs font-medium'
                  : 'text-muted'
              }`}
            >
              in
            </button>
            <button
              type="button"
              onClick={() => onUnitSystemChange('cm')}
              aria-pressed={unitSystem==='cm'}
              aria-label="Centimetres"
              className={`min-h-[30px] px-2 text-xs font-mono rounded-md transition-colors ${
                unitSystem === 'cm'
                  ? 'bg-paper text-ink shadow-xs font-medium'
                  : 'text-muted'
              }`}
            >
              cm
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setInputText('');
              setAttachedImages([]);
    setPhotoError('');
              setHasVoiceInput(false);
              stopListening();
              clearTranscript();
              setShowVoiceBar(false);
              onNewSession();
            }}
            className="min-h-[34px] px-2.5 text-xs font-medium text-muted hover:text-ink border border-line bg-paper rounded-xl transition-colors"
          >
            New
          </button>

          {onToggleStudio && (
            <button
              type="button"
              onClick={onToggleStudio}
              title={isStudioOpen ? 'Switch to Chat-Only Focus' : 'Show Drafting Studio Grid'}
              aria-label={isStudioOpen ? 'Hide Drafting Studio Grid' : 'Show Drafting Studio Grid'}
              className="hidden md:flex min-h-[34px] px-2.5 items-center gap-1.5 text-xs font-medium border border-line bg-paper text-muted hover:text-berry hover:border-accent rounded-xl transition-colors"
            >
              {isStudioOpen ? (
                <>
                  <PanelRightClose className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Chat Only</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="w-3.5 h-3.5 text-berry" />
                  <span>Open Studio</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Hidden File & Camera Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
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
        <div className="px-4 py-3 border-b border-line bg-soft/75 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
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
                  className="px-2.5 py-1 text-xs font-medium bg-action text-white rounded-lg hover:bg-action-hover transition-colors"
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
                className="p-1 text-muted hover:text-ink"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {voiceError ? (
            <div className="text-xs text-urgent">{voiceError}</div>
          ) : (
            <div className="text-xs text-ink min-h-[28px] bg-paper border border-line rounded-xl px-3 py-2">
              {finalTranscript || interimTranscript ? (
                <>
                  <span>{finalTranscript} </span>
                  <span className="text-muted italic">{interimTranscript}</span>
                </>
              ) : (
                <span className="text-muted">
                  Describe what you want to sew, dimensions, or fabric notes...
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {!pendingSpec && <SkillControl level={proficiencyLevel} onChange={onProficiencyLevelChange} applied={activePattern?.proficiencyLevel} onApply={activePattern ? onRedraftAtLevel : undefined} busy={isDrafting || isSending} />}
      {/* Conversation Stream */}
      <div ref={streamRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="intake-welcome">
            <h3 className="text-sm font-display font-semibold text-ink">
              What would you like to sew?
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Describe your idea or choose a project. You can add a photo and check each measurement before cutting.
            </p>
            <button type="button" className="studio-primary" onClick={onOpenQuiz}><ClipboardList size={17}/> Choose a project</button>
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
                    className="text-left px-3 py-1.5 text-xs border border-line bg-paper rounded-xl text-ink hover:border-accent hover:text-berry transition-colors"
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
                  ? 'bg-fixed-plum text-white shadow-xs'
                  : msg.isError
                  ? 'bg-soft/85 border border-edge text-ink'
                  : 'bg-tinted border border-line text-ink'
              }`}
            >
              {(msg.imagePreviewUrls ?? (msg.imagePreviewUrl ? [msg.imagePreviewUrl] : [])).map((url, index) => (
                <img
                  key={index}
                  src={url}
                  alt="Uploaded sewable object reference"
                  className="w-full max-h-48 object-cover rounded-xl mb-2 border border-black/10"
                />
              ))}
              {msg.isError ? (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-urgent">
                    <AlertCircle className="w-4 h-4 text-urgent shrink-0 mt-0.5" />
                    <span>{msg.text}</span>
                  </div>
                  {msg.retryable !== false && (
                    <button
                      type="button"
                      onClick={() => void onRetryLastTurn()}
                      disabled={isSending || isDrafting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-paper border border-edge text-ink rounded-xl hover:border-accent hover:text-berry transition-colors disabled:opacity-50"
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
                <div className="mt-2.5 pt-2.5 border-t border-line space-y-1 text-xs">
                  <div className="font-semibold text-ink">
                    Identified: {msg.identifiedObject.objectName}
                  </div>
                  <div className="text-muted">
                    {msg.identifiedObject.category} · {msg.identifiedObject.subSilhouette} ·
                    Color: {msg.identifiedObject.primaryColor}
                  </div>
                  <div className="text-muted">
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
                      className="min-h-[34px] px-3 py-1.5 text-xs font-medium bg-paper border border-line rounded-xl text-ink hover:border-accent hover:text-berry transition-colors disabled:opacity-50"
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
          <div className="p-3.5 rounded-2xl border border-edge bg-soft/75 space-y-2">
            <div className="text-xs font-semibold text-ink">
              Let&apos;s pinpoint this quickly with the 10-question adaptive quiz
            </div>
            <p className="text-xs text-muted">
              Each question adapts to your previous answer so we lock down the exact sewable object
              and construction details before drafting.
            </p>
            <button
              type="button"
              onClick={onOpenQuiz}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-action text-white rounded-xl hover:bg-action-hover transition-colors flex items-center gap-1.5"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Launch Adaptive Quiz</span>
            </button>
          </div>
        )}

        {!pendingSpec && activePattern?.draftSpec && (
          <button type="button" disabled={isDrafting || isSending}
            className="w-full rounded-xl border border-edge bg-paper px-3 py-2.5 text-xs font-medium text-berry"
            onClick={() => onSpecChange({ ...activePattern.draftSpec!, unitSystem })}>
            Edit dimensions and components
          </button>
        )}

        {/* Ready-to-Draft Confirmation Card */}
        {pendingSpec && (
          <div ref={specCardRef} className="p-3.5 rounded-2xl border border-edge bg-tinted space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                Measurements for {pendingSpec.objectName}
              </span>
              <span className="text-xs font-mono tabular-nums text-muted">
                {pendingSpec.seamAllowanceMm} mm seam
              </span>
            </div>
            <div className="text-xs text-muted">
              {pendingSpec.subSilhouette} · {pendingSpec.targetDimensionsSummary} ·{' '}
              {pendingSpec.fabricType}
            </div>
            <label className="block text-xs font-medium text-ink">Project name
              <input value={pendingSpec.objectName} maxLength={100}
                onChange={e => onSpecChange({ ...pendingSpec, objectName: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-edge bg-paper px-2.5 py-2 text-sm" />
            </label>
            {pendingSpec.sourceType === 'image' && (
              <label className="block space-y-1 text-xs text-muted">
                <span>Preview fabric color</span>
                <input
                  type="text" value={pendingSpec.primaryColor} maxLength={60}
                  onChange={e => onSpecChange({...pendingSpec,primaryColor:e.target.value})}
                  className="block min-h-9 w-full rounded-lg border border-edge bg-paper px-2 text-ink"
                />
              </label>
            )}
            <ConstructionMeasurements spec={pendingSpec} onChange={onSpecChange} />
            <label className="studio-field-label">Fabric
              <input className="studio-input" value={pendingSpec.fabricType} maxLength={250}
                onChange={e=>onSpecChange({...pendingSpec,fabricType:e.target.value})} />
            </label>
            <SkillControl level={proficiencyLevel} onChange={onProficiencyLevelChange} />
            {draftError && (
              <div className="p-2.5 rounded-xl border border-edge bg-soft text-xs text-urgent flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-urgent shrink-0 mt-0.5" />
                <span>{draftError}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                const invalid = specCardRef.current?.querySelector<HTMLInputElement>('input:invalid, select:invalid');
                if (invalid) {invalid.focus();invalid.reportValidity();return;}
                void onDraftFromSpec(pendingSpec);
              }}
              disabled={isDrafting}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-medium bg-action text-white rounded-xl hover:bg-action-hover transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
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
                    {draftError ? 'Retry Pattern Generation' : 'Preview pattern'}
                  </span>
                </>
              )}
            </button>
          </div>
        )}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-muted px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-berry" />
            <span>Analyzing input...</span>
          </div>
        )}
      </div>

      {/* Bottom Multimodal Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="p-3 border-t border-line bg-canvas space-y-2"
      >
        {attachedImages.length > 0 && <div className="flex flex-wrap items-center gap-2">
          {attachedImages.map((image, index) => <div key={index} className="flex items-center rounded-lg border border-line">
            <img className="h-11 w-11 rounded object-cover" src={image.previewUrl} alt={'Reference photo ' + (index + 1)} />
            <button type="button" className="flex min-h-11 min-w-11 items-center justify-center" aria-label={'Remove photo ' + (index + 1)}
              onClick={() => setAttachedImages(images => images.filter((_, i) => i !== index))}><X className="h-4 w-4" /></button>
          </div>)}
        </div>}
        {photoError && <p role="alert" className="text-xs">{photoError}</p>}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            aria-label="Project description" placeholder="Describe your project and its dimensions…"
            className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-paper border border-line rounded-xl text-ink placeholder:text-muted focus:outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={isSending || isDrafting || (!inputText.trim() && !attachedImages.length)}
            aria-label="Send"
            className="min-h-[44px] min-w-[44px] px-3.5 flex items-center justify-center bg-action text-white rounded-xl hover:bg-action-hover disabled:opacity-40 transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted px-0.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleQuickOptions}
              className={`inline-flex items-center gap-1 transition-colors ${
                showQuickOptions ? 'text-berry font-medium' : 'text-muted'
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
