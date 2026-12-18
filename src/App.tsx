import Atelier from './atelier/Atelier';
import {useStudioAccount} from './components/AccountGate';
import {sewingEvidence} from './ai/sewingEvidence';
import {AccountMenu} from './components/AccountMenu';
import { sameDraftGeometry } from './ai/draftComparison';
import { useDesignService } from './hooks/useDesignService';
import { providerNames, designContext, startsNewDesign, resizeReference, sendPlan, sendReview, transcribeVoiceClip } from './ai/client';
import { buildCloudSpec, describeCloudRevision, summarizeCloudDesign } from './ai/compile';
import type { Context, DesignProvider, VisionImage } from './ai/protocol';
import { formatDesignSummary } from './local/generativeIntake';
import React, { useMemo, useEffect, useRef, useState } from 'react';
import { BookOpen, Box, Download, FolderOpen, MessageSquare, PanelLeftClose, PanelLeftOpen, PanelRightOpen, Scissors, Search } from 'lucide-react';
import wordmark from '../brand/pattern-engine/wordmark-horizontal.svg?inline';
import reversedWordmark from '../brand/pattern-engine/wordmark-horizontal-reversed.svg?inline';
import { AdaptiveQuizModal } from './components/AdaptiveQuizModal';
import { CorpusWorkspace } from './components/CorpusWorkspace';
import { DraftingCanvas, type StudioViewMode } from './components/DraftingCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntakeRail } from './components/IntakeRail';
import { LocalLibrary } from './components/LocalLibrary';
import { TechPackView } from './components/TechPackView';
import { IconButton } from './components/StudioControls';
import { formatLength } from './local/intakeDimensions';
import { getRecipeInfo } from './local/recipeInfo';
import { processLocalIntake } from './local/intake';
import { libraryWorkspace, listPatterns, savePattern } from './local/library';
import { runDraftJob } from './local/draftClient';
import { exportBlockers } from './utils/exportReadiness';
import {usesCatalogCutView} from './utils/garmentPose';
import type {
  ConfirmedDraftSpec,
  IntakeMessage,
  PaperFormat,
  SourceType,
  UnitSystem,
  UniversalPatternBundle,
} from './types/pattern';

type DesktopTab = 'corpus' | 'studio' | 'techpack' | 'library';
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
  const service = useDesignService();
  const provider = service.provider;
  const connection = {trialPass: service.trialPass.current, legacyCloudflare: service.status.legacyCloudflare};
  const cloudTurn = useRef<AbortController | null>(null);
  const cloudContext = useRef<Context | undefined>(undefined);
  const review = useRef<{ provider: DesignProvider; ticket: string; spec: ConfirmedDraftSpec; context: Context; photos: VisionImage[] } | undefined>(undefined);
  const checkedDraft = useRef<{spec:ConfirmedDraftSpec; pattern:UniversalPatternBundle; level:number} | null>(null);
  const [activeTab, setActiveTab] = useState<DesktopTab>(
    () => new URLSearchParams(location.search).get('workspace')==='draft' ? 'studio' : 'corpus',
  );
  const [mobilePane, setMobilePane] = useState<MobilePane>('intake');
  const [isStudioOpen, setIsStudioOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(true);
  const [measurementRequest, setMeasurementRequest] = useState(0);
  const [exportRequest,setExportRequest] = useState(0);
  const [viewMode, setViewMode] = useState<StudioViewMode>('2d');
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
    document.addEventListener('focusout',resize);
    return ()=>{
      viewport?.removeEventListener('resize',resize);
      window.removeEventListener('resize',resize);
      document.removeEventListener('focusin',resize);
      document.removeEventListener('focusout',resize);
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
    setViewMode('2d');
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
    if (spec) {
      setIsStudioOpen(true);
      setActiveTab('studio');
      setMobilePane('canvas');
    }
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
      controller.signal.throwIfAborted();
      if (spec) setDraftStage('Preparing the assembly preview…');
      const cutPieceView=usesCatalogCutView(pattern);
      const assembly = spec && !cutPieceView ? await import('./utils/assemblyPreview').catch(() => undefined) : undefined;
      controller.signal.throwIfAborted();
      if (spec?.cloudDesign && review.current?.spec.cloudDesign === spec.cloudDesign) {
        const pending = review.current;
        review.current = undefined;
        if (pending && pending.provider === provider && !cutPieceView && !exportBlockers(pattern).length) {
          setDraftStage('Reviewing the assembled shape…');
          const proposal = spec.cloudDesign.proposal;
          try {
            if (!assembly) throw Error('The assembly viewer could not load.');
            const { renderAssemblyPreview } = assembly;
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
                const correctedView=renderAssemblyPreview(corrected);
                if (!correctedView) throw Error('The corrected draft has no assembled preview.');
                const checked = await sendReview({ ...data, proposal: outcome.replacement, ticket: outcome.ticket, sewingEvidence:sewingEvidence(corrected),
                  renders:[await resizeReference(correctedView)],baselineRender:renders[0] },controller.signal, connection);
                if (checked.result.verdict === 'pass' || checked.closerThanInitial) {
                  setDesignHistory(items => [...items.slice(-11),{spec,pattern}]);
                  pattern = corrected;
                  outcome = checked;
                  showToast(checked.result.verdict==='pass' ? 'Applied and reviewed a geometry correction.' : 'Updated the draft. Review the remaining visual notes.');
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
        setDraftStage('Preparing the assembly preview…');
        const preview = assembly?.renderAssemblyPreview(pattern);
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
      if (spec) {
        setViewMode(pattern.finishedPreviewImageUrl ? '3d' : '2d');
        setMobilePane('canvas');
      }
      if (!spec) showToast('Updated sewing instructions.');
      await persist(pattern, false);
    } catch (error) {
      if (!controller.signal.aborted) {
        const message =
          error instanceof Error ? error.message : 'Unable to draft these measurements.';
        if (spec) {
          setDraftError(message);
          setMobilePane('intake');
        } else showToast('The sewing instructions could not update. ' + message);
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        setIsDrafting(false);
      }
    }
  }

  async function handleSendTurn(params: IntakeTurn, retry = false): Promise<boolean> {
    if (isSending || isDrafting || cloudTurn.current) return false;
    const previousDesign=pendingSpec ?? lastDesign.current ?? activePattern?.draftSpec;
    const startsNew=!retry && previousDesign && startsNewDesign(params.text,previousDesign.objectName);
    if (startsNew) {
      clearSession();
      setActivePattern(null);
    }
    const openDesign=startsNew ? undefined : previousDesign;
    setChatOpen(true);
    const turnSession = session.current;
    setLastTurnPayload(params);
    setDraftError(null);
    const history = retry
      ? messages.filter((m) => !m.isError)
      : [
          ...(startsNew ? [] : messages),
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
        const context = designContext(params.text, unitSystem, history, openDesign, cloudContext.current);
        const reply = await sendPlan({ stage: 'plan', provider, context, photos, photoConsent: params.photoConsentFor === provider },controller.signal, connection);
        if (session.current !== turnSession) return false;
        const model = reply.result;
        cloudContext.current = { ...context, grounding: model.grounding };
        if (model.kind !== 'plan') {
          setMessages([...history, { id: crypto.randomUUID(), role: 'assistant', text: model.message,
            quickOptions: model.choices, designDetails:model.diagnostics, timestamp: new Date().toISOString() }]);
          return true;
        }
        const next = buildCloudSpec({ version: 1, provider, model: reply.model, proposal: model.proposal, locks: context.locks,
          grounding: model.grounding },unitSystem,params.sourceType ?? 'prompt',openDesign ?? undefined);
        let candidate:UniversalPatternBundle | undefined;
        let unchanged = false;
        if (openDesign && (openDesign.cloudDesign || openDesign.componentDesign)) {
          // Different proposals can compile to the same physical pieces. Compare
          // the printable geometry before telling the maker a revision succeeded.
          const draft = (spec: ConfirmedDraftSpec) => runDraftJob(
            {type:'draft', spec:{...spec,proficiencyLevel}}, controller.signal, () => {},
          );
          const previous = activePattern?.draftSpec === openDesign ? activePattern : await draft(openDesign);
          candidate = await draft(next);
          controller.signal.throwIfAborted();
          unchanged = sameDraftGeometry(previous, candidate);
        }
        if (openDesign && unchanged) {
          const oldShape=openDesign.cloudDesign?.proposal.shape;
          const newShape=next.cloudDesign?.proposal.shape;
          const pocketColorChanged=oldShape?.kind==='enclosure' && newShape?.kind==='enclosure' &&
            oldShape.pocket?.color!==newShape.pocket?.color;
          const undersideChanged=oldShape?.kind==='surface' && newShape?.kind==='surface' &&
            next.componentDesign?.undersideColor!==openDesign.componentDesign?.undersideColor;
          const stylingChanged = pocketColorChanged || undersideChanged || next.primaryColor !== openDesign.primaryColor || next.fabricType !== openDesign.fabricType ||
            next.componentDesign?.panels.some((pane,i) => pane.material !== openDesign.componentDesign?.panels[i]?.material);
          if (!stylingChanged) throw Error('I couldn’t make a different cut from that direction. Tell me which part you want to reshape, and I’ll keep the rest of the design.');
          model.changes = ['Updated material or color. Cutting pieces and seams are unchanged.'];
        }
        const prior = openDesign?.cloudDesign?.proposal;
        const measured = prior ? describeCloudRevision(prior,model.proposal,unitSystem) : [];
        if (measured.length) model.changes = [...measured, ...model.changes.filter(change => change.startsWith('Adjusted the section heights') || change.startsWith('Widened the bottom section') || change.startsWith('Moved the eye marks') || change.startsWith('Restored your confirmed') || change.startsWith('Widened the proposed body') || change.startsWith('Added the requested contrast') || change.startsWith('Changed the underside') || change.startsWith('Simplified the face'))];
        if (reply.ticket) review.current = { provider, ticket: reply.ticket, spec: next, context:{...context,grounding:model.grounding}, photos };
        checkedDraft.current=candidate?{spec:next,pattern:candidate,level:proficiencyLevel}:null;
        if (openDesign?.cloudDesign || openDesign?.componentDesign) setDesignHistory(items => [...items.slice(-11),{spec:openDesign,pattern:activePattern}]);
        lastDesign.current = next;
        setPendingSpec(next);
        const shape=model.proposal.shape;
        const caption=shape.kind==='garment' && shape.style==='bridal-slip'
          ? 'Your fitting sample has a shaped bodice, shoulder straps, a flared skirt and an invisible back zipper. Preview it before cutting the final fabric.'
          : model.makerMessage || (openDesign ? 'I’ve revised the design. Take a look at the new draft.' : 'Your design is ready to preview.');
        setMessages([...history, { id: crypto.randomUUID(), role: 'assistant', text:caption,
          designDetails:[...model.changes,...model.grounding.observations,...model.grounding.uncertainties],
          timestamp: new Date().toISOString() }]);
        return true;
      }
      const result = await processLocalIntake({
        userText: params.text,
        history,
        rejectionCount,
        unitSystem,
        proficiencyLevel,
        includeQuickOptions: showQuickOptions,
        previousSpec: openDesign,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
        referencePhotos: params.referencePhotos,
        sourceType: params.sourceType,
      });
      if (session.current !== turnSession) return false;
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
        if(openDesign?.componentDesign && result.confirmedSpec.intent &&
            JSON.stringify(result.confirmedSpec.componentDesign)!==JSON.stringify(openDesign.componentDesign))
          setDesignHistory(items=>[...items.slice(-11),{spec:openDesign,pattern:activePattern}]);
        lastDesign.current=result.confirmedSpec;
      }
      setPendingSpec(result.confirmedSpec ?? null);
      return true;
    } catch (error) {
      if (session.current !== turnSession) return false;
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
      return false;
    } finally {
      if (cloudTurn.current === controller) cloudTurn.current = null;
      if (session.current === turnSession) setIsSending(false);
    }
  }

  const intakeProps = {
    provider,
    providers: service.providers,
    transcribeClip: provider && service.status.transcriptionAvailable && service.providers.includes('openai') ? (audio:ArrayBuffer,signal:AbortSignal)=>transcribeVoiceClip(audio,signal,connection) : undefined,
    pausedProviders: service.status.pausedProviders,
    onProviderChange: (choice: DesignProvider | 'on-device') => {
      review.current = undefined;
      setLastTurnPayload(null);
      service.setSelection(choice);
    },
    trialAvailable: service.status.trialAvailable,
    trialUnlocked: service.status.pausedProviders.length > 0 || service.providers.some(p => p !== 'cloudflare'),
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
    measurementRequest,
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
    onCancelDraft: () => {
      job.current?.abort();
      if (pendingSpec) setMobilePane('intake');
    },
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
      setChatOpen(true);
      setMobilePane('intake');
    },
  };

  function openArea(tab: DesktopTab, pane: MobilePane) {
    setActiveTab(tab);
    setMobilePane(pane);
    if (pane === 'canvas') setIsStudioOpen(true);
    if (pane === 'intake') setChatOpen(true);
  }

  const title = activeTab === 'corpus' ? 'Pattern search' : activeTab === 'library' ? 'Pattern library' : activeTab === 'techpack' ? 'Sewing instructions'
    : pendingSpec?.objectName || activePattern?.title || 'Drafting studio';

  function inspect(mode:StudioViewMode) {
    setViewMode(mode);
    openArea('studio','canvas');
  }
  function customize() {
    if (!activePattern?.draftSpec) return;
    setPendingSpec(structuredClone(activePattern.draftSpec));
    setDraftError(null);
    openArea('studio','intake');
    setMeasurementRequest(request=>request+1);
  }
  function printProject() {
    inspect('2d');
    setExportRequest(n=>n+1);
  }

  return (
    <div className="studio-app" data-workspace={activeTab === 'studio' ? '' : undefined} data-mobile-pane={mobilePane} data-stage={activePattern?'workspace':'create'}>
      <a className="studio-skip" href="#main-content">Skip to workspace</a>
      <header className="studio-header">
        <button type="button" aria-label="Pattern Engine" title="Pattern Engine" className="studio-brand"
          onClick={() => window.location.assign('/')}>
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet={reversedWordmark} />
            <img src={wordmark} alt="" className="studio-wordmark" width="164" height="35" />
          </picture>
        </button>
        <h1 className="studio-title" title={title}>{title}</h1>
        <div className="studio-header-actions">
          {activeTab === 'studio' && isStudioOpen && (
            <IconButton className="studio-desktop-command" label={chatOpen ? 'Collapse conversation' : 'Expand conversation'}
              aria-expanded={chatOpen} aria-controls="studio-conversation" onClick={() => setChatOpen(open => !open)}>
              {chatOpen ? <PanelLeftClose aria-hidden /> : <PanelLeftOpen aria-hidden />}
            </IconButton>
          )}
          {activeTab === 'studio' && !isStudioOpen && (
            <IconButton className="studio-desktop-command" label="Show Studio Grid" onClick={() => setIsStudioOpen(true)}>
              <PanelRightOpen aria-hidden />
            </IconButton>
          )}
          <IconButton className="studio-mobile-library" label="Library & QA" onClick={()=>openArea('library','library')}><FolderOpen aria-hidden /></IconButton>
          <AccountMenu />
        </div>
      </header>

      <div className="studio-body">
        <nav className="studio-navigation" aria-label="Main navigation">
          <IconButton label="Pattern search" aria-current={activeTab==='corpus' ? 'page' : undefined}
            onClick={()=>openArea('corpus','intake')}><Search aria-hidden/></IconButton>
          <IconButton label="Drafting Studio" aria-current={activeTab === 'studio' ? 'page' : undefined}
            onClick={() => openArea('studio', activePattern ? 'canvas' : 'intake')}><Scissors aria-hidden /></IconButton>
          <IconButton label="Tech Pack" aria-current={activeTab === 'techpack' ? 'page' : undefined}
            onClick={() => openArea('techpack', 'techpack')}><BookOpen aria-hidden /></IconButton>
          <IconButton label="Library & QA" aria-current={activeTab === 'library' ? 'page' : undefined}
            onClick={() => openArea('library', 'library')}><FolderOpen aria-hidden /></IconButton>
        </nav>

        <main id="main-content" className="studio-main" tabIndex={-1}>
          <div className="studio-subpage" hidden={activeTab!=='corpus'}>
            <CorpusWorkspace workspace={workspace} providers={service.providers.filter(p=>p==='openai'||p==='anthropic')}
              onOpenStudio={()=>openArea('studio','intake')}/>
          </div>
          <div className="studio-split" hidden={activeTab !== 'studio'} data-chat={chatOpen ? 'expanded' : 'collapsed'}
            data-chat-only={isStudioOpen ? undefined : ''}>
            <div id="studio-conversation" className="studio-intake-column">
              <IntakeRail {...intakeProps} />
            </div>
            <div className="studio-canvas-column">
              <DraftingCanvas
                pattern={activePattern}
                isDrafting={isDrafting}
                draftStageText={draftStage}
                onCancelDraft={intakeProps.onCancelDraft}
                viewMode={viewMode}
                onViewChange={setViewMode}
                paperFormat={paperFormat}
                onChooseProject={() => setIsQuizOpen(true)}
                onEditDesign={activePattern?.draftSpec ? customize : undefined}
                exportRequest={exportRequest}
                blockers={printBlockers}
                selectedPieceKey={selectedPieceKey}
                onSelectPieceKey={setSelectedPieceKey}
                onPaperFormatChange={setPaperFormat}
                onSavePattern={(pattern) => void persist(pattern, true)}
                savedPatterns={savedPatterns}
                onSelectSavedPattern={loadPattern}
              />
            </div>
          </div>

          <div className="studio-subpage" hidden={activeTab !== 'techpack'}>
            <TechPackView workspace={workspace} guideService={provider==='openai'||provider==='anthropic'?{provider,connection}:undefined}
              pattern={activePattern} blockers={printBlockers} level={proficiencyLevel} onLevelChange={setProficiencyLevel}
              onUpdateGuide={() => void generate()} busy={isDrafting} onStart={() => openArea('studio', 'intake')} />
          </div>
          <div className="studio-subpage" hidden={activeTab !== 'library'}>
            <LocalLibrary workspace={workspace} activePattern={activePattern} patterns={savedPatterns}
              onLoad={loadPattern} onRefresh={refreshLibrary} onNotice={showToast} />
          </div>
        </main>
      </div>

      <nav className="studio-mobile-nav" aria-label="Mobile navigation" data-corpus-tab>
        <IconButton label="Pattern search" tip="above" aria-current={activeTab==='corpus' ? 'step' : undefined}
          onClick={()=>openArea('corpus','intake')}><Search aria-hidden/></IconButton>
        <IconButton label="Intake" tip="above" aria-current={activeTab === 'studio' && mobilePane === 'intake' ? 'step' : undefined}
          onClick={() => openArea('studio', 'intake')}><MessageSquare aria-hidden /></IconButton>
        <IconButton label="Preview assembled object" tip="above" disabled={!activePattern} aria-current={activeTab === 'studio' && mobilePane === 'canvas' && viewMode==='3d' ? 'step' : undefined}
          onClick={() => inspect('3d')}><Box aria-hidden /></IconButton>
        <IconButton label="Studio" tip="above" disabled={!activePattern} aria-current={activeTab === 'studio' && mobilePane === 'canvas' && viewMode!=='3d' ? 'step' : undefined}
          onClick={() => inspect('2d')}><Scissors aria-hidden /></IconButton>
        <IconButton label="Tech Pack" tip="above" disabled={!activePattern} aria-current={activeTab === 'techpack' ? 'step' : undefined}
          onClick={() => openArea('techpack', 'techpack')}><BookOpen aria-hidden /></IconButton>
        <IconButton label="Print or export" tip="above" disabled={!activePattern} onClick={printProject}><Download aria-hidden /></IconButton>
      </nav>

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
          setChatOpen(true);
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
      {['draft','references'].includes(new URLSearchParams(location.search).get('workspace')??'')
        ? <PatternEngineStudio /> : <Atelier/>}
    </ErrorBoundary>
  );
}
