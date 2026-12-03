import {VoiceClip} from './VoiceClip';
import { providerNames } from '../ai/client';
import type { DesignProvider } from '../ai/protocol';
import { GarmentSampleMeasurements } from './GarmentSampleMeasurements';
import { CloudDesignParameters } from './CloudDesignParameters';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Camera,
  ClipboardList,
  FileAudio,
  Eye,
  FilePlus2,
  ImagePlus,
  Loader2,
  LockKeyhole,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  UnlockKeyhole,
  X,
} from 'lucide-react';
import { DesignParameters } from './DesignParameters';
import { ReferenceCrop } from './ReferenceCrop';
import { SkillControl } from './SkillControl';
import { IconButton, StudioSheet } from './StudioControls';
import {PatternMark} from './PatternLoading';
import sampleAssembly from '../assets/studio-octopus.webp';
import ConstructionMeasurements from './ConstructionMeasurements';
import { useLiveTranscription } from '../hooks/useLiveTranscription';
import type {
  ConfirmedDraftSpec,
  IntakeMessage,
  UnitSystem,
  UniversalPatternBundle,
} from '../types/pattern';

interface Props {
  provider: DesignProvider | null;
  providers: DesignProvider[];
  transcribeClip?:(clip:ArrayBuffer,signal:AbortSignal)=>Promise<string>;
  pausedProviders: Exclude<DesignProvider,'cloudflare'>[];
  onProviderChange: (choice: DesignProvider | 'on-device') => void;
  trialAvailable: boolean;
  trialUnlocked: boolean;
  checkingTrial: boolean;
  trialError: string;
  statusError: boolean;
  onTrialAccess: (pass: string) => Promise<void>;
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
  measurementRequest: number;
  onSpecChange: (spec: ConfirmedDraftSpec) => void;
  draftError?: string | null;
  isSending: boolean;
  isDrafting: boolean;
  draftStage?: string;
  onCancelDraft?: () => void;
  onCancelSend?: () => void;
  onUndoDesign?: () => void;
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
    photoConsentFor?: DesignProvider;
  }) => Promise<boolean>;
  onRetryLastTurn?: () => Promise<boolean>;
  onDraftFromSpec: (spec: ConfirmedDraftSpec) => Promise<void>;
  onNewSession: () => void;
}

export const IntakeRail: React.FC<Props> = ({
  provider, providers, pausedProviders, onProviderChange, transcribeClip,
  trialAvailable, trialUnlocked, checkingTrial, trialError, statusError, onTrialAccess,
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
  measurementRequest,
  onSpecChange,
  draftError,
  isSending,
  isDrafting,
  draftStage,
  onCancelDraft,
  onCancelSend,
  onUndoDesign,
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
  const lastSubmission = useRef<{ text?: string; photos: typeof attachedImages }>(null);
  const [cropIndex,setCropIndex]=useState<number|null>(null);
  const [consent, setConsent] = useState<{provider: DesignProvider; photos: typeof attachedImages} | null>(null);
  const photoConsent = consent?.provider === provider && consent?.photos === attachedImages;
  const cloudMode = provider !== null;
  const [trialInput, setTrialInput] = useState('');
  useEffect(() => { setConsent(null); setPhotoError(''); }, [provider]);
  const [photoError, setPhotoError] = useState('');
  const [showVoiceBar, setShowVoiceBar] = useState(false);
  const [voiceMode,setVoiceMode]=useState<'device'|'clip'>('device');
  const [toolsOpen, setToolsOpen] = useState(false);
  const [measurementsOpen, setMeasurementsOpen] = useState(false);
  const [photoDrag, setPhotoDrag] = useState(false);
  const planKey = pendingSpec?.intent?.kind ?? pendingSpec?.constructionId;

  useEffect(() => {
    if (!planKey) setMeasurementsOpen(false);
    else if (!pendingSpec?.cloudDesign && (!pendingSpec?.intent || (pendingSpec.intent.kind === 'plush-shell' && !pendingSpec.intent.heightConfirmed))) {
      setMeasurementsOpen(true);
    }
  }, [planKey]);

  useEffect(() => {
    if (measurementRequest) setMeasurementsOpen(true);
  }, [measurementRequest]);

  const streamRef = useRef<HTMLDivElement>(null);
  const latestTurnRef = useRef<HTMLDivElement>(null);
  const proposalRef = useRef<HTMLDivElement>(null);
  const specCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stream = streamRef.current;
    const target = proposalRef.current ?? latestTurnRef.current;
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

  async function attachPhotos(files: File[]) {
    if (!files.length) return;
    const allowed = files.filter(file => /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(file.type) && file.size <= 10 * 1024 * 1024)
      .slice(0, Math.max(0, 3 - attachedImages.length));
    setConsent(null);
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
  }

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    void attachPhotos(files);
  };

  const handleSubmit = async (e?: React.FormEvent, overrideText?: string) => {
    if (e) e.preventDefault();
    const textToSend = (overrideText ?? inputText).trim();
    if (!textToSend && !attachedImages.length) return;
    if (isSending || isDrafting) return;
    if (attachedImages.length && cloudMode && !photoConsent) {
      setPhotoError('Allow ' + providerNames[provider!] + ' to analyze these photos, or choose on-device drafting.');
      return;
    }

    const photos = attachedImages;
    const submission = { text: overrideText === undefined ? inputText : undefined, photos };
    lastSubmission.current = submission;
    setPhotoError('');

    const sent = await onSendTurn({
      text: textToSend,
      photoConsentFor: provider && photoConsent && photos.length ? provider : undefined,
      referencePhotos: photos.length ? photos.map(({base64,mimeType}) => ({base64,mimeType})) : undefined,
      imagePreviewUrls: photos.length ? photos.map(photo => photo.previewUrl) : undefined,
      sourceType: photos.length ? 'image' : hasVoiceInput && !overrideText ? 'voice' : 'prompt',
    });
    if (sent) clearSubmission(submission);
  };

  function clearSubmission(submission: NonNullable<typeof lastSubmission.current>) {
    setInputText(current => current === submission.text ? '' : current);
    setAttachedImages(current => current === submission.photos ? [] : current);
    setConsent(current => current?.photos === submission.photos ? null : current);
    setHasVoiceInput(false);
    lastSubmission.current = null;
  }

  const toggleVoice = () => {
    if (showVoiceBar || isListening || isConnecting) {
      stopListening();clearTranscript();setShowVoiceBar(false);
    } else {
      setShowVoiceBar(true);setVoiceMode(transcribeClip?'clip':'device');
      if(!transcribeClip)void startListening();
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

  const previewDisabled = isSending || isDrafting || (pendingSpec?.intent?.kind === 'plush-shell' && !pendingSpec.intent.heightConfirmed);
  function previewPattern() {
    if (!pendingSpec || previewDisabled) return;
    const field = specCardRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>('input:invalid, select:invalid');
    if (field) {
      for (let parent = field.parentElement; parent; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      field.focus();
      field.reportValidity();
      return;
    }
    setMeasurementsOpen(false);
    void onDraftFromSpec(pendingSpec);
  }

  function resetProject() {
    lastSubmission.current = null;
    setInputText('');
    setAttachedImages([]);
    setConsent(null);
    setPhotoError('');
    setHasVoiceInput(false);
    stopListening();
    clearTranscript();
    setShowVoiceBar(false);
    setToolsOpen(false);
    onNewSession();
  }

  const previewAction = <IconButton tone="primary" label="Preview pattern" onClick={previewPattern} disabled={previewDisabled}>
    <Eye aria-hidden />
  </IconButton>;
  const undoAction = onUndoDesign && <IconButton label="Undo design change" disabled={isSending || isDrafting} onClick={onUndoDesign}>
    <RotateCcw aria-hidden />
  </IconButton>;

  return (
    <div className="intake-rail">
      <div className="intake-heading">
        <h2>{activePattern ? 'Design' : 'Create'}</h2>
        <IconButton label="Project tools" aria-haspopup="dialog" onClick={() => setToolsOpen(true)}>
          <SlidersHorizontal aria-hidden />
        </IconButton>
      </div>
      {toolsOpen && <StudioSheet title="Project tools" onClose={() => setToolsOpen(false)}>
        <div className="studio-setting-row"><span>Guided measurements</span>
          <IconButton label="Open 10-Question Adaptive Quiz" onClick={() => { setToolsOpen(false); onOpenQuiz(); }}><ClipboardList aria-hidden /></IconButton>
        </div>
        <div className="studio-setting-row"><span>Camera</span>
          <IconButton label="Take Photo with Camera" onClick={() => { cameraInputRef.current?.click(); setToolsOpen(false); }}><Camera aria-hidden /></IconButton>
        </div>
        <label className="studio-setting-row">Measurement units
          <select className="studio-input" value={unitSystem} onChange={event => onUnitSystemChange(event.target.value as UnitSystem)}>
            <option value="in">Inches</option><option value="cm">Centimetres</option>
          </select>
        </label>
        <label className="studio-setting-row">Prompt suggestions
          <input type="checkbox" checked={showQuickOptions} onChange={onToggleQuickOptions} />
        </label>
        {onToggleStudio && <div className="studio-setting-row studio-desktop-command"><span>{isStudioOpen ? 'Focus on conversation' : 'Show the cutting canvas'}</span>
          <IconButton label={isStudioOpen ? 'Hide Drafting Studio Grid' : 'Show Drafting Studio Grid'}
            onClick={() => { onToggleStudio(); setToolsOpen(false); }}>
            {isStudioOpen ? <PanelRightClose aria-hidden /> : <PanelRightOpen aria-hidden />}
          </IconButton>
        </div>}
          {providers.length || pausedProviders.length ? <label className="studio-setting-row">
            <span>Design service</span>
            <select className="rounded border border-line bg-paper px-2 py-1 text-ink" value={provider ?? 'on-device'}
              aria-label="Design service" disabled={isSending || isDrafting || checkingTrial}
              onChange={event => onProviderChange(event.target.value as DesignProvider | 'on-device')}>
              <option value="on-device">On-device</option>
              {providers.map(name => <option key={name} value={name}>{providerNames[name]}</option>)}
              {pausedProviders.map(name => <option key={name} value={name} disabled>{providerNames[name]} · paused for billing</option>)}
            </select>
            {provider && <span>Sends project text and assembly views.</span>}
          </label> : <p className="text-xs text-muted">On-device drafting{statusError && ' · Online service unavailable'}{trialAvailable && ' · Unlock online providers in Project tools'}</p>}
          {pausedProviders.length > 0 && <p className="text-xs text-muted">{pausedProviders.map(name => providerNames[name]).join(' and ')} paused for billing.</p>}
        <div className="studio-setting-row"><span>New project</span>
          <IconButton label="New project" onClick={resetProject}><FilePlus2 aria-hidden /></IconButton>
        </div>
        {trialAvailable && <div className="studio-setting-row">
          {trialUnlocked ? <><span>Provider trial</span><IconButton label="Lock provider trial" disabled={isSending || isDrafting || checkingTrial}
            onClick={() => void onTrialAccess('')}><LockKeyhole aria-hidden /></IconButton></> :
            <form className="trial-pass-form" onSubmit={event => {
              event.preventDefault();
              if (!trialInput.trim() || checkingTrial || isSending || isDrafting) return;
              void onTrialAccess(trialInput.trim());
              setTrialInput('');
            }}>
              <label className="studio-field-label">Studio trial pass
                <input className="studio-input" type="password" value={trialInput} autoComplete="off"
                  onChange={event => setTrialInput(event.target.value)} />
              </label>
              <IconButton label="Unlock providers" type="submit" disabled={!trialInput.trim() || checkingTrial || isSending || isDrafting}><UnlockKeyhole aria-hidden /></IconButton>
            </form>}
          {trialError && <p role="alert" className="text-sm text-urgent">{trialError}</p>}
        </div>}
        <SkillControl level={proficiencyLevel} onChange={onProficiencyLevelChange} applied={activePattern?.proficiencyLevel}
          onApply={activePattern ? () => { setToolsOpen(false); onRedraftAtLevel?.(); } : undefined} busy={isDrafting || isSending} />
      </StudioSheet>}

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
        <div className="intake-voice-panel px-4 py-3 border-b border-line bg-soft/75 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              {isConnecting
                ? 'Checking on-device dictation…'
                : isListening
                ? 'Listening — speak naturally'
                : voiceMode==='clip'?'Voice recording':'On-device dictation'}
            </span>
            <div className="flex items-center gap-1.5">
              {(finalTranscript || interimTranscript) && (
                <IconButton label="Insert Prompt" tone="primary" onClick={applyVoiceTranscript}><ArrowDownToLine aria-hidden /></IconButton>
              )}
              <IconButton label="Close voice panel" onClick={toggleVoice}><X aria-hidden /></IconButton>
            </div>
          </div>

          {voiceMode==='clip'&&transcribeClip&&provider&&<VoiceClip key={provider} serviceName={providerNames[provider]} transcribe={transcribeClip} insert={text=>{
            setInputText(prev=>[prev,text].filter(Boolean).join(' '));setHasVoiceInput(true);
            clearTranscript();stopListening();setShowVoiceBar(false);
          }}/>}
          {transcribeClip && <div className="studio-setting-row">
            <span>{voiceMode === 'clip' ? 'Use on-device dictation' : 'Use an OpenAI voice clip'}</span>
            <IconButton label={voiceMode === 'clip' ? 'Use on-device dictation' : 'Use an OpenAI voice clip'} onClick={() => {
              if (voiceMode === 'clip') { setVoiceMode('device'); void startListening(); }
              else { stopListening(); clearTranscript(); setVoiceMode('clip'); }
            }}>{voiceMode === 'clip' ? <Mic aria-hidden /> : <FileAudio aria-hidden />}</IconButton>
          </div>}
          {voiceMode==='device'&&(voiceError ? (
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
          ))}
        </div>
      )}

      {/* Conversation Stream */}
      <div ref={streamRef} className="intake-stream flex-1 min-h-0 overflow-y-auto space-y-3">
        {messages.length === 0 && (
          <div className="intake-welcome">
            <h3 className="text-sm font-display font-semibold text-ink">
              What would you like to sew?
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Start with an idea or a reference photo.
            </p>
            <div className="intake-start-action"><IconButton label="Choose a project" tone="primary" onClick={onOpenQuiz}>
              <ClipboardList aria-hidden />
            </IconButton><span>Choose a project</span></div>
            {showQuickOptions && (
              <div className="intake-examples">
                <button type="button" className="intake-example" onClick={() => void handleSubmit(undefined, 'Stuffed octopus plushie (14 in)')}>
                  <img src={sampleAssembly} alt="" width="116" height="92" />
                  <span><strong>Octopus plush</strong><small>14-inch example</small></span>
                  <ArrowRight size={16} aria-hidden />
                </button>
                <div className="flex flex-wrap gap-1.5">
                {[
                  'Gathered skirt, 28 in long',
                  'Canvas backpack with a pocket',
                ].map((sample) => (
                  <button
                    type="button"
                    key={sample}
                    onClick={() => void handleSubmit(undefined, sample)}
                    className="text-left px-3 py-1.5 text-xs border border-line bg-paper rounded-xl text-ink hover:border-accent hover:text-berry transition-colors"
                  >
                    <span>{sample}</span><ArrowRight size={15} aria-hidden />
                  </button>
                ))}
                </div>
              </div>
            )}
          </div>
        )}

        {messages.map((msg, index) => (
          <div
            key={msg.id}
            ref={index === messages.length - 1 ? latestTurnRef : undefined}
            className={'intake-turn '+(msg.role==='user' ? 'intake-user' : 'intake-assistant')}
          >
            <div
              className="intake-message"
            >
              {(msg.imagePreviewUrls ?? (msg.imagePreviewUrl ? [msg.imagePreviewUrl] : [])).map((url, index) => (
                <img
                  key={index}
                  src={url}
                  alt="Uploaded sewable object reference"
                  className="intake-reference"
                />
              ))}
              {msg.isError ? (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-urgent">
                    <AlertCircle className="w-4 h-4 text-urgent shrink-0 mt-0.5" />
                    <span>{msg.text}</span>
                  </div>
                  {msg.retryable !== false && onRetryLastTurn && msg.id === messages.at(-1)?.id && (
                    <IconButton
                      label="Retry Request"
                      onClick={async () => {
                        const submission = lastSubmission.current;
                        if (!await onRetryLastTurn()) return;
                        if (submission) clearSubmission(submission);
                      }}
                      disabled={isSending || isDrafting}
                    >
                      <RotateCcw aria-hidden />
                    </IconButton>
                  )}
                </div>
              ) : (
                <div className="whitespace-pre-wrap">{msg.text}</div>
              )}

              {msg.designDetails?.length ? <details className="intake-design-details">
                <summary>Design notes</summary>
                <ul>{msg.designDetails.map((detail,i)=><li key={i}>{detail}</li>)}</ul>
              </details> : null}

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
            <IconButton label="Launch Adaptive Quiz" tone="primary" onClick={onOpenQuiz}><ClipboardList aria-hidden /></IconButton>
          </div>
        )}

        {!pendingSpec && activePattern?.draftSpec && (
          <div className="intake-edit">
            <span>Measurements and components</span>
            <IconButton label="Edit dimensions and components" aria-haspopup="dialog" disabled={isDrafting || isSending}
              onClick={() => {
                onSpecChange({ ...activePattern.draftSpec!, unitSystem });
                setMeasurementsOpen(true);
              }}><SlidersHorizontal aria-hidden /></IconButton>
            {undoAction}
          </div>
        )}

        {pendingSpec && (
          <div ref={proposalRef} className="intake-spec">
            <div><p className="font-semibold">{pendingSpec.objectName}</p><p className="studio-subtle">{pendingSpec.targetDimensionsSummary}</p></div>
            <IconButton label="Measurements and fabric" aria-haspopup="dialog" disabled={isDrafting || isSending} onClick={() => setMeasurementsOpen(true)}>
              <SlidersHorizontal aria-hidden />
            </IconButton>
          </div>
        )}

        {isSending && (
          <div className="intake-pending">
            <p role="status">{cloudMode ? <PatternMark animated /> : <Loader2 className="studio-spinner" size={16} aria-hidden />}
              {cloudMode ? 'Planning your design…' : 'Reading your brief…'}</p>
            {cloudMode && <IconButton label="Cancel request" onClick={onCancelSend}><X aria-hidden /></IconButton>}
          </div>
        )}
      </div>

      {pendingSpec && !measurementsOpen && <div className="intake-action" data-drafting={isDrafting || undefined}>
        {draftError && <p className="text-sm text-urgent" role="alert">{draftError}</p>}
        <div className="intake-action-row">
          <span>{isDrafting ? draftStage : 'Preview pattern'}</span>
          {undoAction}
          {isDrafting ? <IconButton label="Cancel drafting" onClick={onCancelDraft}><X aria-hidden /></IconButton> : previewAction}
        </div>
      </div>}
      {pendingSpec && measurementsOpen && <StudioSheet title="Measurements and fabric" onClose={() => setMeasurementsOpen(false)}
        footer={<><span>Preview pattern</span>{undoAction}{previewAction}</>}>
        <div ref={specCardRef} className="measurement-content">
          <p className="studio-subtle">{pendingSpec.targetDimensionsSummary}</p>
          {pendingSpec.cloudDesign && ['surface','enclosure'].includes(pendingSpec.cloudDesign.proposal.shape.kind) && Object.keys(pendingSpec.cloudDesign.locks).length < 3 &&
            <p className="studio-subtle">Check any proposed dimensions you didn’t supply.</p>}
          {draftError && <p className="text-sm text-urgent" role="alert">{draftError}</p>}
          {pendingSpec.cloudDesign?.proposal.shape.kind === 'garment' ?
            <GarmentSampleMeasurements spec={pendingSpec} onChange={onSpecChange} />
            : pendingSpec.cloudDesign && ['surface','enclosure'].includes(pendingSpec.cloudDesign.proposal.shape.kind)
              ? <CloudDesignParameters spec={pendingSpec} onChange={onSpecChange} />
              : pendingSpec.intent ? <DesignParameters spec={pendingSpec} onChange={onSpecChange} />
              : <ConstructionMeasurements spec={pendingSpec} onChange={onSpecChange} />}
          {(pendingSpec.intent || (pendingSpec.cloudDesign && ['surface','enclosure'].includes(pendingSpec.cloudDesign.proposal.shape.kind))) &&
            <details className="studio-disclosure">
              <summary>Advanced component editing</summary>
              <ConstructionMeasurements spec={pendingSpec} onChange={onSpecChange} />
            </details>}
          <div className="design-fields">
            <label className="studio-field-label">Project name
              <input className="studio-input" value={pendingSpec.objectName} maxLength={100}
                onChange={event=>onSpecChange({...pendingSpec,objectName:event.target.value})}/>
            </label>
            <label className="studio-field-label">Fabric
              <input className="studio-input" value={pendingSpec.fabricType} maxLength={250}
                onChange={event=>onSpecChange({...pendingSpec,fabricType:event.target.value})}/>
            </label>
            {pendingSpec.sourceType==='image' && <label className="studio-field-label">Preview fabric color
              <input className="studio-input" value={pendingSpec.primaryColor} maxLength={60}
                onChange={event=>onSpecChange({...pendingSpec,primaryColor:event.target.value})}/>
            </label>}
          </div>
        </div>
      </StudioSheet>}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="intake-composer" data-photo-drag={photoDrag || undefined}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setPhotoDrag(true);
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPhotoDrag(false);
        }}
        onDrop={event => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setPhotoDrag(false);
          void attachPhotos(Array.from(event.dataTransfer.files));
        }}
      >
        <div className="intake-options">
          {photoDrag && <p className="intake-drop-hint">Drop up to three reference photos</p>}
          {attachedImages.length > 0 && <div className="flex flex-wrap items-center gap-2">
            {attachedImages.map((image, index) => <div key={index} className="flex items-center rounded-lg border border-line">
              <IconButton label={'Crop photo '+(index+1)} onClick={()=>setCropIndex(index)} tip="above">
                <img className="h-11 w-11 rounded object-cover" src={image.previewUrl} alt={'Reference photo ' + (index + 1)} />
              </IconButton>
              <IconButton label={'Remove photo ' + (index + 1)} tip="above"
                onClick={() => { setConsent(null); setAttachedImages(images => images.filter((_, i) => i !== index)); }}><X aria-hidden /></IconButton>
            </div>)}
          </div>}
          {cloudMode && attachedImages.length > 0 && <label className="flex items-start gap-2 text-xs text-muted">
            <input type="checkbox" checked={photoConsent} onChange={event => setConsent(event.target.checked && provider ? {provider, photos: attachedImages} : null)} />
            Send these photos to {providerNames[provider!]} for this design and its visual review.
          </label>}
          {photoError && <p role="alert" className="text-xs">{photoError}</p>}


        </div>
        <div className="intake-entry">
          <IconButton label="Upload Reference Image" tip="above" onClick={() => fileInputRef.current?.click()}><ImagePlus aria-hidden /></IconButton>
          <IconButton label={transcribeClip ? 'Voice input' : 'Toggle On-device dictation'} tip="above"
            aria-expanded={showVoiceBar} onClick={toggleVoice}>
            {isListening ? <MicOff aria-hidden /> : <Mic aria-hidden />}
          </IconButton>
          <input
            type="text"
            value={inputText}
            onChange={event => setInputText(event.target.value)}
            aria-label="Project description" placeholder={activePattern ? 'What would you change?' : 'Describe what you want to sew…'}
          />
          <IconButton type="submit" tone="primary" label="Send" tip="above"
            disabled={isSending || isDrafting || (!inputText.trim() && !attachedImages.length)}><Send aria-hidden /></IconButton>
        </div>

      </form>
      {cropIndex!==null && attachedImages[cropIndex] && <ReferenceCrop src={attachedImages[cropIndex].previewUrl}
        onClose={()=>setCropIndex(null)} onApply={previewUrl=>{
          setConsent(null);
          setAttachedImages(images=>images.map((item,i)=>i===cropIndex ?
            { previewUrl,mimeType:'image/jpeg',base64:previewUrl.split(',')[1] } : item));
          setCropIndex(null);
        }} />}
    </div>
  );
};
