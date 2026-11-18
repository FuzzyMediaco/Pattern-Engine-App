import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  FolderOpen,
  Layers,
  MessageSquare,
  PanelRightOpen,
  Scissors,
} from 'lucide-react';
import { AdaptiveQuizModal } from './components/AdaptiveQuizModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { DriveConfirmModal } from './components/DriveConfirmModal';
import { DriveQaLabView } from './components/DriveQaLabView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { IntakeRail } from './components/IntakeRail';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { TechPackView } from './components/TechPackView';
import {
  getDriveAccessToken,
  saveDriveResearchBatch,
  savePatternToFirestore,
  saveQaComparisonToFirestore,
  saveSessionToFirestore,
  signInWithGoogleDrive,
  signOutUser,
  subscribeAuthState,
  subscribeUserPatterns,
} from './lib/firebase';
import type {
  ConfirmedDraftSpec,
  DriveFileNode,
  DriveWorkspaceSummary,
  IdentifiedObjectSpec,
  IntakeMessage,
  PaperFormat,
  QaComparisonResult,
  SearchCitation,
  UnitSystem,
  UniversalPatternBundle,
} from './types/pattern';
import { buildStandaloneSvg } from './utils/patternExporter';

type DesktopTab = 'studio' | 'techpack' | 'drive';
type MobilePane = 'intake' | 'canvas' | 'techpack' | 'drive';

function PatternEngineStudio() {
  const [user, setUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<DesktopTab>('studio');
  const [mobilePane, setMobilePane] = useState<MobilePane>('intake');
  const [isStudioOpen, setIsStudioOpen] = useState<boolean>(true);

  const [unitSystem, setUnitSystem] = useState<UnitSystem>('in');
  const [paperFormat, setPaperFormat] = useState<PaperFormat>('letter');
  const [proficiencyLevel, setProficiencyLevel] = useState<number>(4);
  const [showQuickOptions, setShowQuickOptions] = useState<boolean>(true);
  const [selectedPieceKey, setSelectedPieceKey] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string>(() => `sess_${Date.now()}`);
  const [messages, setMessages] = useState<IntakeMessage[]>([]);
  const [rejectionCount, setRejectionCount] = useState(0);
  const [showQuizFailsafe, setShowQuizFailsafe] = useState(false);
  const [pendingSpec, setPendingSpec] = useState<ConfirmedDraftSpec | null>(null);
  const [lastConfirmedSpec, setLastConfirmedSpec] = useState<ConfirmedDraftSpec | null>(null);

  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [lastTurnPayload, setLastTurnPayload] = useState<{
    text: string;
    imageBase64?: string;
    imageMimeType?: string;
    imagePreviewUrl?: string;
    enableSearch: boolean;
  } | null>(null);
  const [draftStageText, setDraftStageText] = useState(
    'Analyzing construction geometry and seam parity...'
  );

  const [activePattern, setActivePattern] = useState<UniversalPatternBundle | null>(null);
  const [savedPatterns, setSavedPatterns] = useState<
    Array<UniversalPatternBundle & { driveBuildFileId?: string }>
  >([]);

  const [driveWorkspace, setDriveWorkspace] = useState<DriveWorkspaceSummary | null>(null);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [qaResults, setQaResults] = useState<QaComparisonResult[]>([]);

  // Drive upload confirmation modal state
  const [confirmSaveState, setConfirmSaveState] = useState<{
    isOpen: boolean;
    targetFolder: 'Build' | 'Tests';
    files: Array<{ name: string; mimeType: string; content: string }>;
    patternId?: string;
    qaId?: string;
  }>({
    isOpen: false,
    targetFolder: 'Build',
    files: [],
  });
  const [isSavingDrive, setIsSavingDrive] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Compositor-only cursor-following mauve orb ref (no React re-renders per mousemove)
  const cursorOrbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const orb = cursorOrbRef.current;
    if (!orb || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      orb.style.transform = `translate3d(${Math.round(window.innerWidth * 0.45)}px, ${Math.round(
        window.innerHeight * 0.35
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

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  useEffect(() => {
    const unsubAuth = subscribeAuthState((u, tok) => {
      setUser(u);
      setDriveToken(tok);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!user) {
      setSavedPatterns([]);
      return;
    }
    const unsubPatterns = subscribeUserPatterns(user.uid, (patterns) => {
      setSavedPatterns(patterns);
    });
    return () => unsubPatterns();
  }, [user]);

  const syncDriveWorkspace = async (tokenOverride?: string | null) => {
    const token = tokenOverride || driveToken || getDriveAccessToken();
    if (!token) return;
    setIsSyncingDrive(true);
    setDriveError(null);
    try {
      const res = await fetch('/api/drive/discover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Drive-Token': token,
        },
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to inspect Google Drive.');
      }
      const summary = (await res.json()) as DriveWorkspaceSummary;
      setDriveWorkspace(summary);
      if (user && summary.dataFiles.length > 0) {
        void saveDriveResearchBatch(
          user.uid,
          summary.dataFiles,
          summary.researchContextSummary
        ).catch(() => {});
      }
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Unable to sync Google Drive.');
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const { user: signedInUser, driveAccessToken } = await signInWithGoogleDrive();
      setUser(signedInUser);
      setDriveToken(driveAccessToken);
      if (driveAccessToken) {
        void syncDriveWorkspace(driveAccessToken);
      }
      showToast('Signed in with Google Drive & Firestore sync');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setUser(null);
    setDriveToken(null);
    setDriveWorkspace(null);
  };

  const buildSpecFromPattern = (
    pattern: UniversalPatternBundle,
    levelOverride = proficiencyLevel
  ): ConfirmedDraftSpec => {
    const firstPiece = pattern.pieces[0];
    return {
      objectName: pattern.title,
      category: pattern.category,
      subSilhouette: pattern.subSilhouette,
      primaryColor: pattern.primaryColor,
      targetDimensionsSummary: `Base ${pattern.baseSize} (${pattern.unitSystem})`,
      scaleMm: {
        height: firstPiece?.heightMm || 280,
        width: firstPiece?.widthMm || 240,
      },
      unitSystem: pattern.unitSystem,
      baseSize: pattern.baseSize,
      seamAllowanceMm: pattern.seamAllowanceMm,
      fabricType: pattern.techPack.fabricSummary,
      closures: pattern.techPack.notions.slice(0, 4).map((n) => n.item),
      gradingStyle: pattern.availableSizes.length > 1 ? 'multi-size' : 'single-size',
      sourceType: pattern.sourceType,
      proficiencyLevel: levelOverride,
      additionalNotes: '',
    };
  };

  const handleDraftFromSpec = async (spec: ConfirmedDraftSpec, levelOverride?: number) => {
    const effectiveLevel = levelOverride ?? proficiencyLevel;
    const resolvedSpec: ConfirmedDraftSpec = {
      ...spec,
      proficiencyLevel: effectiveLevel,
    };

    setLastConfirmedSpec(resolvedSpec);
    setIsDrafting(true);
    setDraftError(null);
    setIsStudioOpen(true);
    setDraftStageText(
      `Tailoring Skill Level ${effectiveLevel}/10 instructions, 3D forms & preview photography...`
    );
    if (window.innerWidth < 768) {
      setMobilePane('canvas');
    }

    const stageTimer = setTimeout(() => {
      setDraftStageText(
        'Computing closed piece geometry, 3D assembly coordinates & mating edge parity...'
      );
    }, 1800);

    try {
      const token = driveToken || getDriveAccessToken();
      const res = await fetch('/api/agents/draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'X-Drive-Token': token } : {}),
        },
        body: JSON.stringify({
          spec: resolvedSpec,
          proficiencyLevel: effectiveLevel,
          driveResearchSummary: driveWorkspace?.researchContextSummary,
          driveReferencesUsed: driveWorkspace?.dataFiles.slice(0, 8).map((f) => f.name) || [],
          includeWebGrounding: true,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Pattern generation failed.');
      }

      const bundle = (await res.json()) as UniversalPatternBundle;
      setActivePattern(bundle);
      setSelectedPieceKey(null);
      setPendingSpec(null);
      setDraftError(null);

      if (user) {
        void savePatternToFirestore(user.uid, bundle).catch((e) => console.error(e));
      }
      showToast(`Drafted "${bundle.title}" (${bundle.pieces.length} pieces)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to draft pattern.';
      setDraftError(msg);
      showToast(msg);
    } finally {
      clearTimeout(stageTimer);
      setIsDrafting(false);
    }
  };

  const handleRedraftAtSkillLevel = async () => {
    if (!activePattern || isDrafting || isSending) return;
    const baseSpec = lastConfirmedSpec || buildSpecFromPattern(activePattern, proficiencyLevel);
    await handleDraftFromSpec(baseSpec, proficiencyLevel);
  };

  const handleRegeneratePreview = async (pattern: UniversalPatternBundle) => {
    if (isGeneratingPreview) return;
    setIsGeneratingPreview(true);
    try {
      const specForPreview =
        lastConfirmedSpec && lastConfirmedSpec.objectName === pattern.title
          ? lastConfirmedSpec
          : buildSpecFromPattern(pattern, pattern.proficiencyLevel ?? proficiencyLevel);

      const res = await fetch('/api/agents/preview-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec: specForPreview,
          pieces: pattern.pieces.map((p) => ({
            name: p.name,
            fabricZone: p.fabricZone,
          })),
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Preview generation failed.');
      }

      const data = (await res.json()) as { imageUrl?: string; caption?: string };
      if (!data.imageUrl) {
        throw new Error('No preview image returned.');
      }

      const updated: UniversalPatternBundle = {
        ...pattern,
        finishedPreviewImageUrl: data.imageUrl,
        finishedPreviewCaption: data.caption || pattern.finishedPreviewCaption,
      };
      setActivePattern(updated);
      if (user) {
        void savePatternToFirestore(user.uid, updated).catch((e) => console.error(e));
      }
      showToast('Finished-object studio photo updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate finished photo.');
    } finally {
      setIsGeneratingPreview(false);
    }
  };

  const handleSendTurn = async (
    params: {
      text: string;
      imageBase64?: string;
      imageMimeType?: string;
      imagePreviewUrl?: string;
      enableSearch: boolean;
    },
    isRetry = false
  ) => {
    setLastTurnPayload(params);

    const baseMessages = isRetry ? messages.filter((m) => !m.isError) : messages;

    const nextHistory = isRetry
      ? baseMessages
      : [
          ...baseMessages,
          {
            id: `u_${Date.now()}`,
            role: 'user' as const,
            text: params.text || 'Identify this photo and draft a pattern for it.',
            imagePreviewUrl: params.imagePreviewUrl,
            timestamp: new Date().toISOString(),
          },
        ];

    setMessages(nextHistory);
    setIsSending(true);

    try {
      const res = await fetch('/api/agents/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userText: params.text,
          history: nextHistory.filter((m) => !m.isError),
          rejectionCount,
          imageBase64: params.imageBase64,
          imageMimeType: params.imageMimeType,
          enableSearch: params.enableSearch,
          unitSystem,
          proficiencyLevel,
          includeQuickOptions: showQuickOptions,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
          retryable?: boolean;
        };
        const err = new Error(errBody.error || 'Intake request failed.') as Error & {
          retryable?: boolean;
        };
        err.retryable = errBody.retryable ?? res.status >= 500;
        throw err;
      }

      const data = (await res.json()) as {
        assistantReply: string;
        identifiedObject?: IdentifiedObjectSpec;
        confirmedSpec?: ConfirmedDraftSpec;
        quickOptions: string[];
        readyToDraft: boolean;
        isRejection: boolean;
        triggerQuizFailsafe: boolean;
        searchCitations: SearchCitation[];
      };

      const assistantMsg: IntakeMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.assistantReply,
        identifiedObject: data.identifiedObject,
        quickOptions: showQuickOptions ? data.quickOptions : [],
        searchCitations: data.searchCitations,
        timestamp: new Date().toISOString(),
      };

      const updatedMessages = [...nextHistory, assistantMsg];
      setMessages(updatedMessages);

      const nextRej = rejectionCount + (data.isRejection ? 1 : 0);
      setRejectionCount(nextRej);
      if (data.triggerQuizFailsafe) {
        setShowQuizFailsafe(true);
      }

      if (data.confirmedSpec) {
        setPendingSpec(data.confirmedSpec);
      }

      if (user) {
        void saveSessionToFirestore(user.uid, sessionId, {
          title:
            data.confirmedSpec?.objectName ||
            data.identifiedObject?.objectName ||
            'Pattern Draft',
          mode: 'chat',
          rejectionCount: nextRej,
          activeObjectName:
            data.confirmedSpec?.objectName || data.identifiedObject?.objectName,
          quizStep: 0,
          status: data.readyToDraft ? 'drafted' : 'active',
          messages: updatedMessages,
        }).catch((e) => console.error(e));
      }

      if (data.readyToDraft && data.confirmedSpec) {
        await handleDraftFromSpec(data.confirmedSpec);
      }
    } catch (err) {
      const rawText = err instanceof Error ? err.message : 'Unable to process request right now.';
      const retryable =
        typeof (err as { retryable?: boolean })?.retryable === 'boolean'
          ? (err as { retryable?: boolean }).retryable
          : true;
      const errMsg: IntakeMessage = {
        id: `err_${Date.now()}`,
        role: 'assistant',
        text: rawText,
        isError: true,
        retryable,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsSending(false);
    }
  };

  const handleRetryLastTurn = async () => {
    if (!lastTurnPayload || isSending || isDrafting) return;
    await handleSendTurn(lastTurnPayload, true);
  };

  const handleRequestSavePatternToDrive = (
    pattern: UniversalPatternBundle,
    svgContent: string
  ) => {
    const slug =
      pattern.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) || 'pattern';
    setConfirmSaveState({
      isOpen: true,
      targetFolder: 'Build',
      patternId: pattern.id,
      files: [
        {
          name: `${slug}.svg`,
          mimeType: 'image/svg+xml',
          content: svgContent,
        },
        {
          name: `${slug}-spec.json`,
          mimeType: 'application/json',
          content: JSON.stringify(pattern, null, 2),
        },
      ],
    });
  };

  const handleRunQaComparison = async (
    pattern: UniversalPatternBundle,
    referenceFile: DriveFileNode
  ) => {
    const token = driveToken || getDriveAccessToken();
    const res = await fetch('/api/agents/qa-compare', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'X-Drive-Token': token } : {}),
      },
      body: JSON.stringify({
        pattern,
        referenceFileId: referenceFile.id,
        referenceFileName: referenceFile.name,
        referenceMimeType: referenceFile.mimeType,
      }),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || 'QA comparison failed.');
    }

    const qa = (await res.json()) as QaComparisonResult;
    setQaResults((prev) => [qa, ...prev]);

    if (user) {
      void saveQaComparisonToFirestore(user.uid, qa).catch((e) => console.error(e));
    }
  };

  const handleRequestSaveQaToDrive = (qa: QaComparisonResult) => {
    const slug =
      qa.patternTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'qa';
    setConfirmSaveState({
      isOpen: true,
      targetFolder: 'Tests',
      qaId: qa.id,
      files: [
        {
          name: `qa-${slug}-${Date.now()}.json`,
          mimeType: 'application/json',
          content: JSON.stringify(qa, null, 2),
        },
      ],
    });
  };

  const handleConfirmDriveUpload = async () => {
    const token = driveToken || getDriveAccessToken();
    if (!token) {
      showToast('Please reconnect Google Drive first.');
      setConfirmSaveState((s) => ({ ...s, isOpen: false }));
      return;
    }

    setIsSavingDrive(true);
    try {
      let lastFileId = '';
      for (const file of confirmSaveState.files) {
        const res = await fetch('/api/drive/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Drive-Token': token,
          },
          body: JSON.stringify({
            targetRole: confirmSaveState.targetFolder,
            fileName: file.name,
            mimeType: file.mimeType,
            content: file.content,
          }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || 'Drive upload failed.');
        }
        const saved = (await res.json()) as { fileId: string };
        lastFileId = saved.fileId;
      }

      if (
        user &&
        confirmSaveState.patternId &&
        activePattern?.id === confirmSaveState.patternId
      ) {
        void savePatternToFirestore(user.uid, activePattern, lastFileId).catch(() => {});
      }

      showToast(
        `Saved ${confirmSaveState.files.length} file(s) to Pattern Engine/${confirmSaveState.targetFolder}`
      );
      setConfirmSaveState({ isOpen: false, targetFolder: 'Build', files: [] });
      void syncDriveWorkspace(token);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Drive upload failed.');
    } finally {
      setIsSavingDrive(false);
    }
  };

  const handleNewSession = () => {
    setSessionId(`sess_${Date.now()}`);
    setMessages([]);
    setRejectionCount(0);
    setShowQuizFailsafe(false);
    setPendingSpec(null);
    setDraftError(null);
    setLastTurnPayload(null);
    setSelectedPieceKey(null);
  };

  return (
    <div className="relative min-h-screen flex flex-col bg-[#FDFBFC] text-[#271C24] overflow-x-clip">
      {/* Global Soft Flowing Mauve Cursor-Following & Chat-Reactive Gradient Layer */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      >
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
        <a
          href="/"
          className="inline-flex items-center gap-2 text-base md:text-lg font-display font-bold tracking-tight text-[#271C24] whitespace-nowrap shrink-0"
        >
          <img
            src="/brand-symbol.svg"
            alt=""
            aria-hidden="true"
            width="28"
            height="28"
            className="h-7 w-7 shrink-0 object-contain"
          />
          <span>Pattern Engine</span>
        </a>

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
            onClick={() => setActiveTab('drive')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              activeTab === 'drive'
                ? 'border-[#9D5C7A] text-[#271C24]'
                : 'border-transparent hover:text-[#271C24]'
            }`}
          >
            Drive &amp; QA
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
          <PWAInstallButton />
          <GoogleSignInButton
            user={user}
            hasDriveToken={Boolean(driveToken)}
            isSigningIn={isSigningIn}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
          />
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
                <IntakeRail
                  messages={messages}
                  unitSystem={unitSystem}
                  onUnitSystemChange={setUnitSystem}
                  proficiencyLevel={proficiencyLevel}
                  onProficiencyLevelChange={setProficiencyLevel}
                  showQuickOptions={showQuickOptions}
                  onToggleQuickOptions={() => setShowQuickOptions((v) => !v)}
                  rejectionCount={rejectionCount}
                  showQuizFailsafe={showQuizFailsafe}
                  pendingSpec={pendingSpec}
                  draftError={draftError}
                  isSending={isSending}
                  isDrafting={isDrafting}
                  activePattern={activePattern}
                  onRedraftAtLevel={() => void handleRedraftAtSkillLevel()}
                  isStudioOpen={isStudioOpen}
                  onToggleStudio={() => setIsStudioOpen((v) => !v)}
                  onOpenQuiz={() => setIsQuizOpen(true)}
                  onSendTurn={(p) => handleSendTurn(p)}
                  onRetryLastTurn={handleRetryLastTurn}
                  onDraftFromSpec={(spec) => handleDraftFromSpec(spec)}
                  onNewSession={handleNewSession}
                />
              </div>

              <div
                className={`md:col-span-7 lg:col-span-8 min-h-[calc(100vh-9.5rem)] md:h-full ${
                  mobilePane === 'canvas' ? 'block' : 'hidden md:block'
                }`}
              >
                <DraftingCanvas
                  pattern={activePattern}
                  isDrafting={isDrafting}
                  draftStageText={draftStageText}
                  paperFormat={paperFormat}
                  selectedPieceKey={selectedPieceKey}
                  onSelectPieceKey={setSelectedPieceKey}
                  onPaperFormatChange={setPaperFormat}
                  onRequestSaveToDrive={handleRequestSavePatternToDrive}
                  canSaveToDrive={Boolean(driveToken)}
                  savedPatterns={savedPatterns}
                  onSelectSavedPattern={(p) => {
                    setActivePattern(p);
                    setSelectedPieceKey(null);
                    if (window.innerWidth < 768) setMobilePane('canvas');
                  }}
                  onCollapseStudio={() => setIsStudioOpen(false)}
                  onRegeneratePreview={handleRegeneratePreview}
                  isGeneratingPreview={isGeneratingPreview}
                />
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto w-full h-[calc(100vh-9.5rem)] md:h-[calc(100vh-7.5rem)]">
              <IntakeRail
                messages={messages}
                unitSystem={unitSystem}
                onUnitSystemChange={setUnitSystem}
                proficiencyLevel={proficiencyLevel}
                onProficiencyLevelChange={setProficiencyLevel}
                showQuickOptions={showQuickOptions}
                onToggleQuickOptions={() => setShowQuickOptions((v) => !v)}
                rejectionCount={rejectionCount}
                showQuizFailsafe={showQuizFailsafe}
                pendingSpec={pendingSpec}
                draftError={draftError}
                isSending={isSending}
                isDrafting={isDrafting}
                activePattern={activePattern}
                onRedraftAtLevel={() => void handleRedraftAtSkillLevel()}
                isStudioOpen={isStudioOpen}
                onToggleStudio={() => setIsStudioOpen(true)}
                onOpenQuiz={() => setIsQuizOpen(true)}
                onSendTurn={(p) => handleSendTurn(p)}
                onRetryLastTurn={handleRetryLastTurn}
                onDraftFromSpec={(spec) => handleDraftFromSpec(spec)}
                onNewSession={handleNewSession}
              />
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

        {/* Drive & QA View */}
        <div
          className={
            activeTab === 'drive' || (mobilePane === 'drive' && activeTab === 'studio')
              ? 'block'
              : 'hidden'
          }
        >
          <DriveQaLabView
            isSignedIn={Boolean(user)}
            hasDriveToken={Boolean(driveToken)}
            driveWorkspace={driveWorkspace}
            isSyncingDrive={isSyncingDrive}
            driveError={driveError}
            activePattern={activePattern}
            savedPatterns={savedPatterns}
            qaResults={qaResults}
            onSignIn={() => void handleSignIn()}
            onSyncDrive={() => void syncDriveWorkspace()}
            onRunQaComparison={handleRunQaComparison}
            onRequestSaveQaToDrive={handleRequestSaveQaToDrive}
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
            activeTab === 'studio' && mobilePane === 'intake'
              ? 'text-[#7C3F5B]'
              : 'text-[#6E5A67]'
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
            activeTab === 'studio' && mobilePane === 'canvas'
              ? 'text-[#7C3F5B]'
              : 'text-[#6E5A67]'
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
            setActiveTab('drive');
            setMobilePane('drive');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'drive' ? 'text-[#7C3F5B]' : 'text-[#6E5A67]'
          }`}
        >
          <FolderOpen className="w-4 h-4" />
          <span>Drive &amp; QA</span>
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
          setShowQuizFailsafe(false);
          setRejectionCount(0);
          void handleDraftFromSpec(spec);
        }}
      />

      <DriveConfirmModal
        isOpen={confirmSaveState.isOpen}
        targetFolder={confirmSaveState.targetFolder}
        filesToSave={confirmSaveState.files.map((f) => f.name)}
        isSaving={isSavingDrive}
        onConfirm={() => void handleConfirmDriveUpload()}
        onCancel={() =>
          setConfirmSaveState({ isOpen: false, targetFolder: 'Build', files: [] })
        }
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

export { buildStandaloneSvg };
