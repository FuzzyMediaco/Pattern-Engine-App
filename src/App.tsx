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
import { listPatterns, savePattern } from './local/library';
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
};

function PatternEngineStudio() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<DesktopTab>('studio');
  const [mobilePane, setMobilePane] = useState<MobilePane>('intake');
  const [isStudioOpen, setIsStudioOpen] = useState(true);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('in');
  const [printedPattern, setPrintedPattern] = useState<string | null>(null);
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
  const [draftError, setDraftError] = useState<string | null>(null);
  const [activePattern, setActivePattern] = useState<UniversalPatternBundle | null>(null);
  const [savedPatterns, setSavedPatterns] = useState<UniversalPatternBundle[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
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
    setSavedPatterns(await listPatterns());
  }

  useEffect(() => {
    void refreshLibrary().catch(() =>
      showToast('Device storage is unavailable. Export a project JSON to keep your work.'),
    );
    return () => {
      job.current?.abort();
      clearTimeout(toastTimer.current);
    };
  }, []);

  async function persist(pattern: UniversalPatternBundle, announce: boolean) {
    try {
      await savePattern(pattern);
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
    job.current?.abort();
    job.current = null;
    setIsSending(false);
    setIsDrafting(false);
    setMessages([]);
    setRejectionCount(0);
    setShowQuizFailsafe(false);
    setPendingSpec(null);
    setPrintedPattern(null);
    setDraftError(null);
    setLastTurnPayload(null);
    setSelectedPieceKey(null);
  }

  function loadPattern(pattern: UniversalPatternBundle) {
    clearSession();
    setActivePattern(pattern);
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
    setDraftError(null);
    try {
      let pattern = await runDraftJob(
        spec
          ? { type: 'draft', spec: { ...spec, proficiencyLevel } }
          : { type: 'guide', pattern: activePattern!, level: proficiencyLevel },
        controller.signal,
      );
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
      setSelectedPieceKey(null);
      setPendingSpec(null);
      setIsStudioOpen(true);
      if (spec) {
        setPrintedPattern(null);
        setMobilePane('canvas');
      }
      showToast(spec ? 'Drafted ' + pattern.title : 'Updated sewing instructions.');
      await persist(pattern, false);
    } catch (error) {
      if (!controller.signal.aborted) {
        const message =
          error instanceof Error ? error.message : 'Unable to draft these measurements.';
        setDraftError(message);
        showToast(message);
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
    if (isSending || isDrafting) return;
    const turnSession = session.current;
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
    try {
      const result = await processLocalIntake({
        userText: params.text,
        history,
        rejectionCount,
        unitSystem,
        proficiencyLevel,
        includeQuickOptions: showQuickOptions,
        previousSpec: pendingSpec ?? activePattern?.draftSpec,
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
          text: error instanceof Error ? error.message : 'Unable to read this request.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      if (session.current === turnSession) setIsSending(false);
    }
  }

  const intakeProps = {
    messages,
    unitSystem,
    onUnitSystemChange: (unit: UnitSystem) => {
      setUnitSystem(unit);
      setPendingSpec(spec => {
        if (!spec) return null;
        const dimensions = getRecipeInfo(spec.constructionId)?.dimensions;
        const summary = dimensions?.map(axis => formatLength(spec.scaleMm[axis] ?? 0, unit) + ' ' + axis).join(' × ');
        return { ...spec, unitSystem:unit, targetDimensionsSummary:summary || spec.targetDimensionsSummary };
      });
    },
    proficiencyLevel,
    onProficiencyLevelChange: setProficiencyLevel,
    showQuickOptions,
    onToggleQuickOptions: () => setShowQuickOptions((v) => !v),
    rejectionCount,
    showQuizFailsafe,
    pendingSpec,
    onSpecChange: setPendingSpec,
    draftError,
    isSending,
    isDrafting,
    activePattern,
    onRedraftAtLevel: () => void generate(),
    isStudioOpen,
    onToggleStudio: () => setIsStudioOpen((v) => !v),
    onOpenQuiz: () => setIsQuizOpen(true),
    onSendTurn: handleSendTurn,
    onRetryLastTurn: async () => {
      if (lastTurnPayload) await handleSendTurn(lastTurnPayload, true);
    },
    onDraftFromSpec: generate,
    onNewSession: () => {
      clearSession();
      setActivePattern(null);
    },
  };

  return (
    <div className="studio-app relative min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip">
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
          <PWAInstallButton />
        </div>
      </header>

      <div className="studio-context">
        <div><p className="studio-context-label">{activeTab === 'library' ? 'On this device' : activeTab === 'techpack' ? 'Construction guide' : 'Sewing workspace'}</p>
        <h1>{activeTab==='library'?'Pattern library':activeTab==='techpack'?'Sewing instructions':pendingSpec?'Prepare your pattern':activePattern?activePattern.title:'Drafting studio'}</h1></div>
        {activeTab==='studio' && <ol aria-label="Project progress" className="studio-progress">
          {['Project','Measurements','Preview','Print'].map((name,index)=>{
            const stage=pendingSpec?1:activePattern?(printedPattern===activePattern.id?3:2):0;
            return <li key={name} aria-current={index===stage?'step':undefined} data-complete={index<stage}>{name}</li>;
          })}
        </ol>}
      </div>
      {/* Main Content */}
      <main id="main-content" className="studio-main relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 md:px-6 py-4 pb-20 md:pb-6">
        {/* Desktop Studio Split / Chat-Only Focus Mode */}
        <div className={`${activeTab === 'studio' ? 'block' : 'hidden'} h-full`}>
          {isStudioOpen ? (
            <div className="studio-split grid grid-cols-1 md:grid-cols-12 gap-4 md:h-[calc(100vh-7.5rem)]">
              <div
                className={`md:col-span-5 lg:col-span-4 h-[calc(100vh-9.5rem)] md:h-full ${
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
                  draftStageText="Calculating pieces, seam lengths and assembly diagrams on this device…"
                  paperFormat={paperFormat}
                  onChooseProject={() => setIsQuizOpen(true)}
                  onPrinted={setPrintedPattern}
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
            <div className="max-w-3xl mx-auto w-full h-[calc(100vh-9.5rem)] md:h-[calc(100vh-7.5rem)]">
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
          <TechPackView pattern={activePattern} blockers={printBlockers} level={proficiencyLevel} onLevelChange={setProficiencyLevel} onUpdateGuide={() => void generate()} busy={isDrafting} onStart={() => {setActiveTab('studio');setMobilePane('intake');}} />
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
            activePattern={activePattern}
            patterns={savedPatterns}
            onLoad={loadPattern}
            onRefresh={refreshLibrary}
            onNotice={showToast}
          />
        </div>
      </main>

      {/* Mobile Bottom Thumb Bar (<= 15% sticky height cap) */}
      <nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-paper/95 border-t border-line grid grid-cols-4 h-14">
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
          setDraftError(null);
          setShowQuizFailsafe(false);
          setRejectionCount(0);
          setActiveTab('studio');
          setMobilePane('intake');
          setIsQuizOpen(false);
        }}
      />

      <OfflineIndicator />

      {toastMessage && (
        <div role="status" className="fixed bottom-16 md:bottom-5 right-4 z-50 bg-fixed-plum text-white border border-accent/40 text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg max-w-sm">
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
