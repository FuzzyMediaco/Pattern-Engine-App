import {useStudioAccount} from './components/AccountGate';
import {sewingEvidence} from './ai/sewingEvidence';
import {AccountMenu} from './components/AccountMenu';
import { sameDraftGeometry } from './ai/draftComparison';
import { useDesignService } from './hooks/useDesignService';
import { providerNames, designContext, resizeReference, sendPlan, sendReview, transcribeVoiceClip } from './ai/client';
import { buildCloudSpec, describeCloudRevision, summarizeCloudDesign } from './ai/compile';
import type { Context, DesignProvider, VisionImage } from './ai/protocol';
import { formatDesignSummary } from './local/generativeIntake';
import React, { useMemo, useEffect, useRef, useState } from 'react';
import { FolderOpen, Layers, MessageSquare, PanelRightOpen, Scissors } from 'lucide-react';
import wordmark from '../brand/pattern-engine/wordmark-horizontal.svg?inline';
import reversedWordmark from '../brand/pattern-engine/wordmark-horizontal-reversed.svg?inline';
import { AdaptiveQuizModal } from './components/AdaptiveQuizModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntakeRail } from './components/IntakeRail';
import { LocalLibrary } from './components/LocalLibrary';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { TechPackView } from './components/TechPackView';
import { formatLength } from './local/intakeDimensions';
import { getRecipeInfo } from './local/recipeInfo';
import { processLocalIntake } from './local/intake';
import { libraryWorkspace, listPatterns, savePattern } from './local/library';
import { runDraftJob } from './local/draftClient';
import { exportBlockers } from './utils/exportReadiness';
import { renderAssemblyPreview } from './utils/assemblyPreview';
import type {
  ConfirmedDraftSpec,
  IntakeMessage,
  PaperFormat,
  SourceType,
  UnitSystem,
  UniversalPatternBundle,
} from './types/pattern';

type DesktopTab = 'studio' | 'techpack' | 'library';
type MobilePane = 'intake' | 'canvas' | 'techpack' | 'library';
type IntakeTurn = {
  text: string;
  imageBase64?: string;
  imageMimeType?: string;
  imagePreviewUrls?: string[];
  referencePhotos?: { base64: string; mimeType: string }[];
  sourceType?: SourceType;
  photoConsentFor?: DesignProvider;
};

function PatternEngineStudio() {
  const workspace = libraryWorkspace(useStudioAccount());
  const isOnline = useOnlineStatus();
  const service = useDesignService(isOnline);
  const provider = service.provider;
  const connection = {trialPass: service.trialPass.current, legacyCloudflare: service.status.legacyCloudflare};
  const cloudTurn = useRef<AbortController | null>(null);
  const cloudContext = useRef<Context | undefined>(undefined);
  const review = useRef<{ provider: DesignProvider; ticket: string; spec: ConfirmedDraftSpec; context: Context; photos: VisionImage[] } | undefined>(undefined);
  const checkedDraft = useRef<{spec:ConfirmedDraftSpec; pattern:UniversalPatternBundle; level:number} | null>(null);
  const [activeTab, setActiveTab] = useState<DesktopTab>('studio');
  const [mobilePane, setMobilePane] = useState<MobilePane>('intake');
  const [isStudioOpen, setIsStudioOpen] = useState(true);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('in');
  const [paperFormat, setPaperFormat] = useState<PaperFormat>('letter');
  const [proficiencyLevel, setProficiencyLevel] = useState(4);
  const [showQuickOptions, setShowQuickOptions] = useState(true);
  const [selectedPieceKey, setSelectedPieceKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<IntakeMessage[]>([]);
  const [rejectionCount, setRejectionCount] = useState(0);
  const [showQuizFailsafe, setShowQuizFailsafe] = useState(false);
  const [pendingSpec, setPendingSpec] = useState<ConfirmedDraftSpec | null>(null);
  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [draftStage, setDraftStage] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [activePattern, setActivePattern] = useState<UniversalPatternBundle | null>(null);
  const [savedPatterns, setSavedPatterns] = useState<UniversalPatternBundle[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [designHistory,setDesignHistory] = useState<{spec:ConfirmedDraftSpec;pattern:UniversalPatternBundle|null}[]>([]);
  const lastDesign = useRef<ConfirmedDraftSpec | null>(null);
  const [lastTurnPayload, setLastTurnPayload] = useState<IntakeTurn | null>(null);
  const printBlockers = useMemo(() => activePattern ? exportBlockers(activePattern) : [], [activePattern]);
  const job = useRef<AbortController | null>(null);
  const session = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function showToast(message: string) {
    clearTimeout(toastTimer.current);
    setToastMessage(message);
    toastTimer.current = setTimeout(() => setToastMessage(null), 5000);
  }

  async function refreshLibrary() {
    setSavedPatterns(await listPatterns(workspace));
  }

  useEffect(() => {
    void refreshLibrary().catch(() =>
      showToast('Device storage is unavailable. Export a project JSON to keep your work.'),
    );
    return () => {
      job.current?.abort();
      cloudTurn.current?.abort();
      clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(()=>{
    const viewport=window.visualViewport;
    const root=document.documentElement;
    let resting=viewport?.height ?? window.innerHeight;
    const resize=()=>{
      const height=viewport?.height ?? window.innerHeight;
      const focused=document.activeElement?.matches('input:not([type=range]):not([type=checkbox]),textarea') ?? false;
      if(!focused) resting=height;
      root.style.setProperty('--studio-viewport', Math.round(height)+'px');
      root.toggleAttribute('data-studio-keyboard',focused && resting-height>96);
    };
    resize();
    viewport?.addEventListener('resize',resize);
    window.addEventListener('resize',resize);
    document.addEventListener('focusin',resize);
    return ()=>{
      viewport?.removeEventListener('resize',resize);
      window.removeEventListener('resize',resize);
      document.removeEventListener('focusin',resize);
      root.style.removeProperty('--studio-viewport');
      root.removeAttribute('data-studio-keyboard');
    };
  },[]);

  async function persist(pattern: UniversalPatternBundle, announce: boolean) {
    try {
      await savePattern(pattern,workspace);
      await refreshLibrary();
      if (announce) showToast('Pattern saved to your device library.');
    } catch {
      showToast(
        'Unable to save on this device. Export the project JSON from the library to keep a copy.',
      );
    }
  }

  function clearSession() {
    session.current++;
    cloudTurn.current?.abort();
    cloudTurn.current = null;
    cloudContext.current = undefined;
    review.current = undefined;
    checkedDraft.current = null;
    job.current?.abort();
    job.current = null;
    setIsSending(false);
    setIsDrafting(false);
    setMessages([]);
    setRejectionCount(0);
    setShowQuizFailsafe(false);
    setPendingSpec(null);
    setDraftError(null);
    setLastTurnPayload(null);
    lastDesign.current=null;
    setDesignHistory([]);
    setSelectedPieceKey(null);
  }

  function loadPattern(pattern: UniversalPatternBundle) {
    clearSession();
    setActivePattern(pattern);
    lastDesign.current=pattern.draftSpec ?? null;
    setUnitSystem(pattern.unitSystem);
    setProficiencyLevel(pattern.proficiencyLevel);
    setActiveTab('studio');
    setMobilePane('canvas');
    setIsStudioOpen(true);
  }

  async function generate(spec?: ConfirmedDraftSpec) {
    if (job.current || (!spec && !activePattern)) return;
    const controller = new AbortController();
    job.current = controller;
    setIsDrafting(true);
    setDraftStage('Calculating and checking pieces…');
    setDraftError(null);
    try {
      const cached=checkedDraft.current;
      checkedDraft.current=null;
      let pattern = spec && cached?.spec===spec && cached.level===proficiencyLevel
        ? cached.pattern : await runDraftJob(
        spec
          ? { type: 'draft', spec: { ...spec, proficiencyLevel } }
          : { type: 'guide', pattern: activePattern!, level: proficiencyLevel },
        controller.signal,
        setDraftStage,
      );
      if (spec?.cloudDesign && review.current?.spec.cloudDesign === spec.cloudDesign) {
        const pending = review.current;
        review.current = undefined;
        if (pending && pending.provider === provider && !exportBlockers(pattern).length) {
          setDraftStage('Reviewing the assembled shape…');
          const proposal = spec.cloudDesign.proposal;
          try {
            const viewUrls = [renderAssemblyPreview(pattern), renderAssemblyPreview(pattern,1)].filter((url): url is string => Boolean(url));
            if (!viewUrls.length) throw Error('An assembled preview could not be rendered.');
            const renders = await Promise.all(viewUrls.map(resizeReference));
            const data = { stage: 'review' as const, provider: pending.provider, context: pending.context, photoConsent: !!pending.photos.length, photos: pending.photos };
            let outcome = await sendReview({ ...data, proposal, ticket: pending.ticket, renders, sewingEvidence:sewingEvidence(pattern) }, controller.signal, connection);
            if (outcome.replacement && outcome.ticket) {
              setDraftStage('Checking the proposed geometry correction…');
              try {
                const replacement = buildCloudSpec({ ...spec.cloudDesign, proposal: outcome.replacement }, unitSystem, spec.sourceType, spec);
                const corrected = await runDraftJob({ type: 'draft', spec: { ...replacement, proficiencyLevel } }, controller.signal, setDraftStage);
                if (sameDraftGeometry(pattern, corrected)) throw Error('The proposed correction did not change the cutting geometry.');
                if (exportBlockers(corrected).length) throw Error('The corrected draft did not pass the sewing checks.');
                const adjustedViews = [renderAssemblyPreview(corrected),renderAssemblyPreview(corrected,1)].filter((url): url is string => Boolean(url));
                if (!adjustedViews.length) throw Error('The corrected draft has no assembled preview.');
                const checked = await sendReview({ ...data, proposal: outcome.replacement, ticket: outcome.ticket, sewingEvidence:sewingEvidence(corrected),
                  renders: await Promise.all(adjustedViews.map(resizeReference)) },controller.signal, connection);
                if (checked.result.verdict === 'pass') {
                  setDesignHistory(items => [...items.slice(-11),{spec,pattern}]);
                  pattern = corrected;
                  outcome = checked;
                  showToast('Applied and reviewed a geometry correction.');
                }
              } catch (error) {
                if (controller.signal.aborted) throw error;
              }
            }
            const draft = pattern.draftSpec ?? spec;
            pattern.draftSpec = { ...draft, cloudDesign: { ...draft.cloudDesign!, review: { model: outcome.model,
              status: outcome.result.verdict === 'pass' ? 'passed' : 'needs-work', findings: outcome.result.findings } } };
          } catch (error) {
            if (controller.signal.aborted) throw error;
            pattern.draftSpec = { ...spec, cloudDesign: { ...spec.cloudDesign, review: { model: providerNames[pending.provider],
              status: 'unavailable', findings: [error instanceof Error ? error.message.slice(0,600) : 'Visual review unavailable.'] } } };
          }
        }
      }
      if (spec) {
        pattern = { ...pattern, draftSpec: pattern.draftSpec ?? { ...spec, proficiencyLevel } };
        const preview = renderAssemblyPreview(pattern);
        if (preview) {
          pattern.finishedPreviewImageUrl = preview;
          pattern.finishedPreviewCaption = 'Approximate assembly based on the drafted pieces.';
        }
      }
      controller.signal.throwIfAborted();
      setActivePattern(pattern);
      lastDesign.current=pattern.draftSpec ?? null;
      setSelectedPieceKey(null);
      setPendingSpec(null);
      setIsStudioOpen(true);
      if (spec) setMobilePane('canvas');
      if (!spec) showToast('Updated sewing instructions.');
      await persist(pattern, false);
    } catch (error) {
      if (!controller.signal.aborted) {
        const message =
          error instanceof Error ? error.message : 'Unable to draft these measurements.';
        setDraftError(message);
        setMobilePane('intake');
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        setIsDrafting(false);
      }
    }
  }

  async function handleSendTurn(params: IntakeTurn, retry = false) {
    if (isSending || isDrafting || cloudTurn.current) return;
    const turnSession = session.current;
    const currentDesign=pendingSpec ?? lastDesign.current ?? activePattern?.draftSpec;
    setLastTurnPayload(params);
    setDraftError(null);
    const history = retry
      ? messages.filter((m) => !m.isError)
      : [
          ...messages,
          {
            id: crypto.randomUUID(),
            role: 'user' as const,
            text: params.text || 'Use these reference photos.',
            imagePreviewUrls: params.imagePreviewUrls,
            timestamp: new Date().toISOString(),
          },
        ];
    setMessages(history);
    setIsSending(true);
    const controller = new AbortController();
    cloudTurn.current = controller;
    try {
      if (provider) {
        if (params.referencePhotos?.length && params.photoConsentFor !== provider)
          throw Error('Attach the photos again and allow ' + providerNames[provider] + ' to use them for this request.');
        const photos = await Promise.all((params.referencePhotos ?? []).map(photo =>
          resizeReference('data:' + photo.mimeType + ';base64,' + photo.base64)));
        const context = designContext(params.text, unitSystem, history, currentDesign, cloudContext.current);
        const reply = await sendPlan({ stage: 'plan', provider, context, photos, photoConsent: params.photoConsentFor === provider },controller.signal, connection);
        if (session.current !== turnSession) return;
        const model = reply.result;
        cloudContext.current = { ...context, grounding: model.grounding };
        if (model.kind !== 'plan') {
          setMessages([...history, { id: crypto.randomUUID(), role: 'assistant', text: model.message,
            quickOptions: model.choices, timestamp: new Date().toISOString() }]);
          return;
        }
        const next = buildCloudSpec({ version: 1, provider, model: reply.model, proposal: model.proposal, locks: context.locks,
          grounding: model.grounding },unitSystem,params.sourceType ?? 'prompt',currentDesign ?? undefined);
        let candidate:UniversalPatternBundle | undefined;
        let unchanged = false;
        if (currentDesign && (currentDesign.cloudDesign || currentDesign.componentDesign)) {
          // Different proposals can compile to the same physical pieces. Compare
          // the printable geometry before telling the maker a revision succeeded.
          const draft = (spec: ConfirmedDraftSpec) => runDraftJob(
            {type:'draft', spec:{...spec,proficiencyLevel}}, controller.signal, () => {},
          );
          const previous = activePattern?.draftSpec === currentDesign ? activePattern : await draft(currentDesign);
          candidate = await draft(next);
          controller.signal.throwIfAborted();
          unchanged = sameDraftGeometry(previous, candidate);
        }
        if (currentDesign && unchanged) {
          const oldShape=currentDesign.cloudDesign?.proposal.shape;
          const newShape=next.cloudDesign?.proposal.shape;
          const pocketColorChanged=oldShape?.kind==='enclosure' && newShape?.kind==='enclosure' &&
            oldShape.pocket?.color!==newShape.pocket?.color;
          const undersideChanged=oldShape?.kind==='surface' && newShape?.kind==='surface' &&
            next.componentDesign?.undersideColor!==currentDesign.componentDesign?.undersideColor;
          const stylingChanged = pocketColorChanged || undersideChanged || next.primaryColor !== currentDesign.primaryColor || next.fabricType !== currentDesign.fabricType ||
            next.componentDesign?.panels.some((pane,i) => pane.material !== currentDesign.componentDesign?.panels[i]?.material);
          if (!stylingChanged) throw Error('This proposal did not change the cutting pieces or seams. Name the part you want to reshape or ask for a different construction.');
          model.changes = ['Updated material or color. Cutting pieces and seams are unchanged.'];
        }
        const prior = currentDesign?.cloudDesign?.proposal;
        const measured = prior ? describeCloudRevision(prior,model.proposal,unitSystem) : [];
        if (measured.length) model.changes = [...measured, ...model.changes.filter(change => change.startsWith('Adjusted the section heights') || change.startsWith('Widened the bottom section') || change.startsWith('Moved the eye marks') || change.startsWith('Restored your confirmed') || change.startsWith('Widened the proposed body') || change.startsWith('Added the requested contrast') || change.startsWith('Changed the underside') || change.startsWith('Simplified the face'))];
        if (reply.ticket) review.current = { provider, ticket: reply.ticket, spec: next, context:{...context,grounding:model.grounding}, photos };
        checkedDraft.current=candidate?{spec:next,pattern:candidate,level:proficiencyLevel}:null;
        if (currentDesign?.cloudDesign || currentDesign?.componentDesign) setDesignHistory(items => [...items.slice(-11),{spec:currentDesign,pattern:activePattern}]);
        lastDesign.current = next;
        setPendingSpec(next);
        setMessages([...history, { id: crypto.randomUUID(), role: 'assistant', text:
            [...model.changes,...model.grounding.observations,...model.grounding.uncertainties].join('\n'),
          timestamp: new Date().toISOString() }]);
        return;
      }
      const result = await processLocalIntake({
        userText: params.text,
        history,
        rejectionCount,
        unitSystem,
        proficiencyLevel,
        includeQuickOptions: showQuickOptions,
        previousSpec: currentDesign,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
        referencePhotos: params.referencePhotos,
        sourceType: params.sourceType,
      });
      if (session.current !== turnSession) return;
      setMessages([
        ...history,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: result.assistantReply,
          identifiedObject: result.identifiedObject,
          quickOptions: result.quickOptions,
          photoHint: result.photoHint,
          timestamp: new Date().toISOString(),
        },
      ]);
      setRejectionCount((n) => n + (result.isRejection ? 1 : 0));
      setShowQuizFailsafe(result.triggerQuizFailsafe);
      if (result.confirmedSpec) {
        if(currentDesign?.componentDesign && result.confirmedSpec.intent &&
            JSON.stringify(result.confirmedSpec.componentDesign)!==JSON.stringify(currentDesign.componentDesign))
          setDesignHistory(items=>[...items.slice(-11),{spec:currentDesign,pattern:activePattern}]);
        lastDesign.current=result.confirmedSpec;
      }
      setPendingSpec(result.confirmedSpec ?? null);
    } catch (error) {
      if (session.current !== turnSession) return;
      setMessages([
        ...history,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          isError: true,
          retryable: true,
          text: controller.signal.aborted ? 'Design request canceled.' : error instanceof Error ? error.message : 'Unable to read this request.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      if (cloudTurn.current === controller) cloudTurn.current = null;
      if (session.current === turnSession) setIsSending(false);
    }
  }

  const intakeProps = {
    provider,
    providers: service.providers,
    transcribeClip: provider && service.status.transcriptionAvailable && service.providers.includes('openai') ? (audio:ArrayBuffer,signal:AbortSignal)=>transcribeVoiceClip(audio,signal,connection) : undefined,
    pausedProviders: isOnline ? service.status.pausedProviders : [],
    onProviderChange: (choice: DesignProvider | 'offline') => {
      review.current = undefined;
      setLastTurnPayload(null);
      service.setSelection(choice);
    },
    trialAvailable: isOnline && service.status.trialAvailable,
    trialUnlocked: isOnline && (service.status.pausedProviders.length > 0 || service.providers.some(p => p !== 'cloudflare')),
    checkingTrial: service.checking,
    trialError: service.accessError,
    statusError: service.statusError,
    onTrialAccess: (pass: string) => {
      review.current = undefined;
      setLastTurnPayload(null);
      return service.setTrialAccess(pass);
    },
    messages,
    unitSystem,
    onUnitSystemChange: (unit: UnitSystem) => {
      setUnitSystem(unit);
      setPendingSpec(spec => {
        if (!spec) return null;
        const dimensions = getRecipeInfo(spec.constructionId)?.dimensions;
        const summary = dimensions?.map(axis => formatLength(spec.scaleMm[axis] ?? 0, unit) + ' ' + axis).join(' × ');
        const shapeKind = spec.cloudDesign?.proposal.shape.kind;
        const cloudSummary = spec.cloudDesign && (shapeKind === 'surface' || shapeKind === 'enclosure')
          ? summarizeCloudDesign(spec.cloudDesign.proposal,unit) : spec.targetDimensionsSummary;
        return { ...spec, unitSystem:unit, targetDimensionsSummary:spec.cloudDesign ? cloudSummary : spec.intent ?
          formatDesignSummary(spec.intent,unit) : summary || spec.targetDimensionsSummary };
      });
    },
    proficiencyLevel,
    onProficiencyLevelChange: setProficiencyLevel,
    showQuickOptions,
    onToggleQuickOptions: () => setShowQuickOptions((v) => !v),
    rejectionCount,
    showQuizFailsafe,
    pendingSpec,
    onSpecChange: (spec:ConfirmedDraftSpec) => {
      checkedDraft.current=null;
      // A hand-edited seam graph owns its geometry. High-level regeneration
      // resumes only on an explicitly started new design.
      const geometryChanged = spec.componentDesign !== pendingSpec?.componentDesign ||
        spec.measurements !== pendingSpec?.measurements || spec.options !== pendingSpec?.options ||
        spec.scaleMm !== pendingSpec?.scaleMm || spec.seamAllowanceMm !== pendingSpec?.seamAllowanceMm;
      const handEdited = geometryChanged && spec.intent === pendingSpec?.intent &&
        spec.cloudDesign === pendingSpec?.cloudDesign;
      const next = handEdited ? { ...spec, intent: undefined, cloudDesign: undefined } : spec;
      if (geometryChanged) review.current = undefined;
      lastDesign.current=next;
      setPendingSpec(next);
    },
    onUndoDesign: designHistory.length && !isDrafting && !isSending ? () => {
      const earlier=designHistory.at(-1)!;
      review.current = undefined;
      cloudContext.current = undefined;
      setDesignHistory(items=>items.slice(0,-1));
      setPendingSpec(earlier.spec);
      lastDesign.current=earlier.spec;
      setActivePattern(earlier.pattern);
      setSelectedPieceKey(null);
      setDraftError(null);
    } : undefined,
    draftError,
    isSending,
    isDrafting,
    draftStage,
    onCancelDraft: () => job.current?.abort(),
    onCancelSend: () => cloudTurn.current?.abort(),
    activePattern,
    onRedraftAtLevel: () => void generate(),
    isStudioOpen,
    onToggleStudio: () => setIsStudioOpen((v) => !v),
    onOpenQuiz: () => setIsQuizOpen(true),
    onSendTurn: handleSendTurn,
    onRetryLastTurn: lastTurnPayload ? () => handleSendTurn(lastTurnPayload, true) : undefined,
    onDraftFromSpec: generate,
    onNewSession: () => {
      clearSession();
      setActivePattern(null);
    },
  };

  return (
    <div className="studio-app relative min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip"
      data-intake-active={activeTab === 'studio' && mobilePane === 'intake' ? '' : undefined}>
      <a className="studio-skip" href="#main-content">Skip to workspace</a>
      <header className="studio-header sticky top-0 z-30 bg-paper/95 border-b border-line px-4 md:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          aria-current={activeTab === 'studio' && mobilePane === 'intake' ? 'page' : undefined}
          onClick={() => {
            setActiveTab('studio');
            setMobilePane('intake');
          }}
          className="inline-flex items-center gap-2 text-base md:text-lg font-display font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
        >
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet={reversedWordmark} />
            <img src={wordmark} alt="Pattern Engine" className="studio-wordmark" width="164" height="35" />
          </picture>
        </button>

        <nav aria-label="Main navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-muted">
          <button
            type="button"
            aria-current={activeTab === 'studio' ? 'page' : undefined}
            onClick={() => setActiveTab('studio')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'studio'
                ? 'border-accent text-ink'
                : 'border-transparent hover:text-ink'
            }`}
          >
            Drafting Studio
          </button>
          <button
            type="button"
            aria-current={activeTab === 'techpack' ? 'page' : undefined}
            onClick={() => setActiveTab('techpack')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'techpack'
                ? 'border-accent text-ink'
                : 'border-transparent hover:text-ink'
            }`}
          >
            Tech Pack
          </button>
          <button
            type="button"
            aria-current={activeTab === 'library' ? 'page' : undefined}
            onClick={() => setActiveTab('library')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'library'
                ? 'border-accent text-ink'
                : 'border-transparent hover:text-ink'
            }`}
          >
            Library &amp; QA
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'studio' && !isStudioOpen && (
            <button
              type="button"
              onClick={() => setIsStudioOpen(true)}
              className="hidden md:inline-flex min-h-[34px] px-3 items-center gap-1.5 text-xs font-medium bg-tinted border border-line text-berry rounded-xl hover:border-accent transition-colors"
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span>Show Studio Grid</span>
            </button>
          )}
          {import.meta.env.PROD && import.meta.env.MODE !== 'portable' && isOnline && (
            <a
              href="./Pattern-Engine.html"
              download="Pattern-Engine.html"
              className="rounded-lg border border-line bg-paper px-3 py-2 text-xs font-medium text-berry"
            >
              Offline app
            </a>
          )}
          <AccountMenu />
          <OfflineIndicator />
          <PWAInstallButton />
        </div>
      </header>

      <div className="studio-context">
        <div><p className="studio-context-label">{activeTab === 'library' ? 'On this device' : activeTab === 'techpack' ? 'Construction guide' : 'Sewing workspace'}</p>
        <h1>{activeTab==='library'?'Pattern library':activeTab==='techpack'?'Sewing instructions':pendingSpec?.objectName ?? activePattern?.title ?? 'Drafting studio'}</h1></div>

      </div>
      {/* Main Content */}
      <main id="main-content" className="studio-main relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 md:px-6 py-4 pb-20 md:pb-6">
        {/* Desktop Studio Split / Chat-Only Focus Mode */}
        <div className={`${activeTab === 'studio' ? 'block' : 'hidden'} h-full`}>
          {isStudioOpen ? (
            <div className="studio-split grid grid-cols-1 md:grid-cols-12 gap-4 md:h-[calc(100vh-7.5rem)]">
              <div
                className={`studio-intake-column md:col-span-5 lg:col-span-4 md:h-full ${
                  mobilePane === 'intake' ? 'block' : 'hidden md:block'
                }`}
              >
                <IntakeRail {...intakeProps} />
              </div>

              <div
                className={`md:col-span-7 lg:col-span-8 min-h-[calc(100vh-9.5rem)] md:h-full ${
                  mobilePane === 'canvas' ? 'block' : 'hidden md:block'
                }`}
              >
                <DraftingCanvas
                  pattern={activePattern}
                  isDrafting={isDrafting}
                  draftStageText={draftStage}
                  paperFormat={paperFormat}
                  onChooseProject={() => setIsQuizOpen(true)}
                  onEditDesign={activePattern?.draftSpec?.componentDesign ? () => {
                    setPendingSpec(structuredClone(activePattern.draftSpec!));
                    setDraftError(null);
                    setMobilePane('intake');
                  } : undefined}
                  blockers={printBlockers}
                  selectedPieceKey={selectedPieceKey}
                  onSelectPieceKey={setSelectedPieceKey}
                  onPaperFormatChange={setPaperFormat}
                  onSavePattern={(pattern) => void persist(pattern, true)}
                  savedPatterns={savedPatterns}
                  onSelectSavedPattern={loadPattern}
                  onCollapseStudio={() => {
                    setIsStudioOpen(false);
                    setMobilePane('intake');
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="studio-intake-column max-w-3xl mx-auto w-full md:h-[calc(100vh-7.5rem)]">
              <IntakeRail {...intakeProps} />
            </div>
          )}
        </div>

        {/* Tech Pack View */}
        <div
          className={
            activeTab === 'techpack' || (mobilePane === 'techpack' && activeTab === 'studio')
              ? 'block'
              : 'hidden'
          }
        >
          <TechPackView workspace={workspace} guideService={provider==='openai'||provider==='anthropic'?{provider,connection}:undefined} pattern={activePattern} blockers={printBlockers} level={proficiencyLevel} onLevelChange={setProficiencyLevel} onUpdateGuide={() => void generate()} busy={isDrafting} onStart={() => {setActiveTab('studio');setMobilePane('intake');}} />
        </div>

        {/* Local projects and comparisons */}
        <div
          className={
            activeTab === 'library' || (mobilePane === 'library' && activeTab === 'studio')
              ? 'block'
              : 'hidden'
          }
        >
          <LocalLibrary
            workspace={workspace}
            activePattern={activePattern}
            patterns={savedPatterns}
            onLoad={loadPattern}
            onRefresh={refreshLibrary}
            onNotice={showToast}
          />
        </div>
      </main>

      {/* Mobile Bottom Thumb Bar (<= 15% sticky height cap) */}
      <nav aria-label="Mobile navigation" className="studio-mobile-nav md:hidden fixed bottom-0 left-0 right-0 z-30 bg-paper/95 border-t border-line grid grid-cols-4 h-14">
        <button
          type="button"
          aria-current={activeTab === 'studio' && mobilePane === 'intake' ? 'page' : undefined}
          onClick={() => {
            setActiveTab('studio');
            setMobilePane('intake');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-medium ${
            activeTab === 'studio' && mobilePane === 'intake' ? 'text-berry' : 'text-muted'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Intake</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('studio');
            setIsStudioOpen(true);
            setMobilePane('canvas');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-medium ${
            activeTab === 'studio' && mobilePane === 'canvas' ? 'text-berry' : 'text-muted'
          }`}
        >
          <Scissors className="w-4 h-4" />
          <span>Studio</span>
        </button>

        <button
          type="button"
          aria-current={activeTab === 'techpack' && mobilePane === 'techpack' ? 'page' : undefined}
          onClick={() => {
            setActiveTab('techpack');
            setMobilePane('techpack');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-medium ${
            activeTab === 'techpack' ? 'text-berry' : 'text-muted'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Tech Pack</span>
        </button>

        <button
          type="button"
          aria-current={activeTab === 'library' && mobilePane === 'library' ? 'page' : undefined}
          onClick={() => {
            setActiveTab('library');
            setMobilePane('library');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-xs font-medium ${
            activeTab === 'library' ? 'text-berry' : 'text-muted'
          }`}
        >
          <FolderOpen className="w-4 h-4" />
          <span>Library &amp; QA</span>
        </button>
      </nav>

      {/* Modals & Indicators */}
      <AdaptiveQuizModal
        isOpen={isQuizOpen}
        unitSystem={unitSystem}
        proficiencyLevel={proficiencyLevel}
        onClose={() => setIsQuizOpen(false)}
        onComplete={(spec) => {
          setPendingSpec(spec);
          lastDesign.current=spec;
          setDraftError(null);
          setShowQuizFailsafe(false);
          setRejectionCount(0);
          setActiveTab('studio');
          setMobilePane('intake');
          setIsQuizOpen(false);
        }}
      />

      {toastMessage && (
        <div role="status" className="studio-toast fixed top-14 md:top-auto md:bottom-5 right-4 z-50 bg-fixed-plum text-white text-xs font-medium px-4 py-2.5 rounded-lg max-w-sm">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PatternEngineStudio />
    </ErrorBoundary>
  );
}
