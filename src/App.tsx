import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Layers, MessageSquare, PanelRightOpen, Scissors } from 'lucide-react';
import brandSymbol from '../public/brand-symbol.svg?inline';
import { AdaptiveQuizModal } from './components/AdaptiveQuizModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IntakeRail } from './components/IntakeRail';
import { LocalLibrary } from './components/LocalLibrary';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { TechPackView } from './components/TechPackView';
import { processLocalIntake } from './local/intake';
import { listPatterns, savePattern } from './local/library';
import { runDraftJob } from './local/draftClient';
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
  imagePreviewUrl?: string;
  sourceType?: SourceType;
};

function PatternEngineStudio() {
  const isOnline = useOnlineStatus();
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
  const [draftError, setDraftError] = useState<string | null>(null);
  const [activePattern, setActivePattern] = useState<UniversalPatternBundle | null>(null);
  const [savedPatterns, setSavedPatterns] = useState<UniversalPatternBundle[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [lastTurnPayload, setLastTurnPayload] = useState<IntakeTurn | null>(null);
  const job = useRef<AbortController | null>(null);
  const session = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Compositor-only cursor-following mauve orb ref (no React re-renders per mousemove)
  const cursorOrbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const orb = cursorOrbRef.current;
    if (!orb || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      orb.style.transform = `translate3d(${Math.round(window.innerWidth * 0.45)}px, ${Math.round(
        window.innerHeight * 0.35,
      )}px, 0)`;
      return;
    }

    let targetX = window.innerWidth * 0.48;
    let targetY = window.innerHeight * 0.34;
    let currentX = targetX;
    let currentY = targetY;
    let rafId = 0;
    let active = false;

    const tick = () => {
      const dx = targetX - currentX;
      const dy = targetY - currentY;
      currentX += dx * 0.085;
      currentY += dy * 0.085;
      orb.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;

      if (Math.abs(dx) > 0.35 || Math.abs(dy) > 0.35) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        active = false;
      }
    };

    const scheduleTick = () => {
      if (!active) {
        active = true;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      scheduleTick();
    };

    orb.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Chat-reactive drift coordinates & warmth for the secondary ambient mauve gradient
  const chatAmbientTransform = useMemo(() => {
    const step = messages.length % 6;
    const offsets = [
      { x: 6, y: 12, scale: 1.0 },
      { x: 22, y: 4, scale: 1.07 },
      { x: 38, y: 20, scale: 1.12 },
      { x: 18, y: 34, scale: 1.05 },
      { x: 46, y: 10, scale: 1.1 },
      { x: 12, y: 26, scale: 1.03 },
    ];
    const current = offsets[step];
    const boostScale = isSending || isDrafting ? current.scale + 0.14 : current.scale;
    return {
      transform: `translate3d(${current.x}vw, ${current.y}vh, 0) scale(${boostScale})`,
      opacity: isSending || isDrafting ? 0.92 : 0.68,
    };
  }, [messages.length, isSending, isDrafting]);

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
          pattern.finishedPreviewCaption = 'Assembly preview from the drafted pieces.';
        }
      }
      controller.signal.throwIfAborted();
      setActivePattern(pattern);
      setSelectedPieceKey(null);
      setPendingSpec(null);
      setIsStudioOpen(true);
      setMobilePane('canvas');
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
            text: params.text || 'Use this reference photo.',
            imagePreviewUrl: params.imagePreviewUrl,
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
      setPendingSpec((spec) => (spec ? { ...spec, unitSystem: unit } : null));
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
    <div className="relative min-h-screen flex flex-col bg-[#FDFBFC] text-[#271C24] overflow-x-clip">
      {/* Global Soft Flowing Mauve Cursor-Following & Chat-Reactive Gradient Layer */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        {/* Top-right warm atelier rose-mauve wash */}
        <div
          className="absolute -top-36 right-[-10%] w-[640px] h-[640px] rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(214, 168, 190, 0.22) 0%, rgba(244, 224, 234, 0.1) 48%, rgba(253, 251, 252, 0) 75%)',
          }}
        />

        {/* Chat-reactive flowing mauve orb */}
        <div
          className="absolute top-0 left-0 w-[560px] h-[560px] rounded-full transition-all duration-1000 ease-out"
          style={{
            transform: chatAmbientTransform.transform,
            opacity: chatAmbientTransform.opacity,
            background:
              'radial-gradient(circle, rgba(186, 126, 158, 0.2) 0%, rgba(235, 203, 220, 0.12) 45%, rgba(253, 251, 252, 0) 72%)',
          }}
        />

        {/* Bottom-left soft dusty blush wash */}
        <div
          className="absolute -bottom-44 -left-24 w-[520px] h-[520px] rounded-full transition-transform duration-1000 ease-out"
          style={{
            transform: isStudioOpen
              ? 'translate3d(0, 0, 0)'
              : 'translate3d(18vw, -6vh, 0) scale(1.08)',
            background:
              'radial-gradient(circle, rgba(226, 186, 206, 0.2) 0%, rgba(248, 236, 242, 0.1) 50%, rgba(253, 251, 252, 0) 76%)',
          }}
        />

        {/* Smooth cursor-following mauve aura (compositor-only translate3d) */}
        <div
          ref={cursorOrbRef}
          className="fixed top-0 left-0 w-[560px] h-[560px] -ml-[280px] -mt-[280px] rounded-full will-change-transform"
          style={{
            background:
              'radial-gradient(circle, rgba(157, 92, 122, 0.18) 0%, rgba(221, 175, 198, 0.11) 40%, rgba(253, 251, 252, 0) 70%)',
          }}
        />
      </div>

      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 border-b border-[#EADFE6] px-4 md:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          onClick={() => {
            setActiveTab('studio');
            setMobilePane('intake');
          }}
          className="inline-flex items-center gap-2 text-base md:text-lg font-display font-bold tracking-tight text-[#271C24] whitespace-nowrap shrink-0"
        >
          <img
            src={brandSymbol}
            alt=""
            aria-hidden="true"
            width="28"
            height="28"
            className="h-7 w-7 shrink-0 object-contain"
          />
          <span>Pattern Engine</span>
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#6E5A67]">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'studio'
                ? 'border-[#9D5C7A] text-[#271C24]'
                : 'border-transparent hover:text-[#271C24]'
            }`}
          >
            Drafting Studio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('techpack')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'techpack'
                ? 'border-[#9D5C7A] text-[#271C24]'
                : 'border-transparent hover:text-[#271C24]'
            }`}
          >
            Tech Pack
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'library'
                ? 'border-[#9D5C7A] text-[#271C24]'
                : 'border-transparent hover:text-[#271C24]'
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
              className="hidden md:inline-flex min-h-[34px] px-3 items-center gap-1.5 text-xs font-medium bg-[#F9F4F7] border border-[#EADFE6] text-[#7C3F5B] rounded-xl hover:border-[#9D5C7A] transition-colors"
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span>Show Studio Grid</span>
            </button>
          )}
          {import.meta.env.PROD && import.meta.env.MODE !== 'portable' && isOnline && (
            <a
              href="./Pattern-Engine.html"
              download="Pattern-Engine.html"
              className="rounded-lg border border-[#EADFE6] bg-white px-3 py-2 text-xs font-medium text-[#7C3F5B]"
            >
              Offline app
            </a>
          )}
          <PWAInstallButton />
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-3 md:px-6 py-4 pb-20 md:pb-6">
        {/* Desktop Studio Split / Chat-Only Focus Mode */}
        <div className={`${activeTab === 'studio' ? 'block' : 'hidden'} h-full`}>
          {isStudioOpen ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:h-[calc(100vh-7.5rem)]">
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
          <TechPackView pattern={activePattern} />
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
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 border-t border-[#EADFE6] grid grid-cols-4 h-14">
        <button
          type="button"
          onClick={() => {
            setActiveTab('studio');
            setMobilePane('intake');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'studio' && mobilePane === 'intake' ? 'text-[#7C3F5B]' : 'text-[#6E5A67]'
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
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'studio' && mobilePane === 'canvas' ? 'text-[#7C3F5B]' : 'text-[#6E5A67]'
          }`}
        >
          <Scissors className="w-4 h-4" />
          <span>Studio</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('techpack');
            setMobilePane('techpack');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'techpack' ? 'text-[#7C3F5B]' : 'text-[#6E5A67]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Tech Pack</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('library');
            setMobilePane('library');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'library' ? 'text-[#7C3F5B]' : 'text-[#6E5A67]'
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
        <div className="fixed bottom-16 md:bottom-5 right-4 z-50 bg-[#3A2431] text-white border border-[#9D5C7A]/40 text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg max-w-sm">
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
