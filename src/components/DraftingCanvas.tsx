import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Download,
  Expand,
  FileText,
  FolderUp,
  Grid,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  PanelRightClose,
  Printer,
  RefreshCw,
  Scissors,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PaperFormat, PatternPiece, UniversalPatternBundle } from '../types/pattern';
import {
  buildStandaloneSvg,
  downloadTextFile,
  exportPatternPdf,
  packPatternPieces,
} from '../utils/patternExporter';
import { Object3DViewer } from './Object3DViewer';

type StudioViewMode = 'split' | '2d' | '3d';

interface Props {
  pattern: UniversalPatternBundle | null;
  isDrafting: boolean;
  draftStageText: string;
  paperFormat: PaperFormat;
  selectedPieceKey: string | null;
  onSelectPieceKey: (pieceKey: string | null) => void;
  onPaperFormatChange: (fmt: PaperFormat) => void;
  onRequestSaveToDrive: (pattern: UniversalPatternBundle, svgContent: string) => void;
  canSaveToDrive: boolean;
  savedPatterns: Array<UniversalPatternBundle & { driveBuildFileId?: string }>;
  onSelectSavedPattern: (pattern: UniversalPatternBundle) => void;
  onCollapseStudio?: () => void;
  onRegeneratePreview?: (pattern: UniversalPatternBundle) => Promise<void>;
  isGeneratingPreview?: boolean;
}

export const DraftingCanvas: React.FC<Props> = ({
  pattern,
  isDrafting,
  draftStageText,
  paperFormat,
  selectedPieceKey,
  onSelectPieceKey,
  onPaperFormatChange,
  onRequestSaveToDrive,
  canSaveToDrive,
  savedPatterns,
  onSelectSavedPattern,
  onCollapseStudio,
  onRegeneratePreview,
  isGeneratingPreview = false,
}) => {
  const [viewMode, setViewMode] = useState<StudioViewMode>('split');
  const [multiSize, setMultiSize] = useState(true);
  const [showSeamAllowance, setShowSeamAllowance] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [isPreviewLightboxOpen, setIsPreviewLightboxOpen] = useState(false);
  const [focusNonce, setFocusNonce] = useState(0);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);

  const handleSelectFrom2D = (pieceKey: string | null) => {
    onSelectPieceKey(pieceKey);
    if (pieceKey) {
      setFocusNonce((n) => n + 1);
    }
  };

  useEffect(() => {
    if (!selectedPieceKey || !svgContainerRef.current) return;
    const escaped = selectedPieceKey.replace(/"/g, '\\"');
    const targetEl = svgContainerRef.current.querySelector(`[data-piece-key="${escaped}"]`);
    if (targetEl && typeof (targetEl as Element).scrollIntoView === 'function') {
      (targetEl as Element).scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [selectedPieceKey]);

  const packed = useMemo(() => {
    if (!pattern) return null;
    return packPatternPieces(pattern.pieces, 920);
  }, [pattern]);

  const selectedPiece: PatternPiece | null = useMemo(() => {
    if (!pattern || pattern.pieces.length === 0) return null;
    return (
      pattern.pieces.find((p) => p.pieceKey === selectedPieceKey) || pattern.pieces[0]
    );
  }, [pattern, selectedPieceKey]);

  const tileGridRects = useMemo(() => {
    if (!packed || !showTileGrid || paperFormat === 'a0') return [];
    const tileW = (paperFormat === 'a4' ? 210 : 215.9) - 24;
    const tileH = (paperFormat === 'a4' ? 297 : 279.4) - 24;
    const cols = Math.ceil(packed.totalWidthMm / tileW);
    const rows = Math.ceil(packed.totalHeightMm / tileH);
    const rects: Array<{ x: number; y: number; w: number; h: number; code: string }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        rects.push({
          x: c * tileW,
          y: r * tileH,
          w: tileW,
          h: tileH,
          code: `${String.fromCharCode(65 + r)}${c + 1}`,
        });
      }
    }
    return rects;
  }, [packed, showTileGrid, paperFormat]);

  if (isDrafting) {
    return (
      <div className="h-full min-h-[480px] drafting-grid border border-[#EADFE6] rounded-2xl flex flex-col items-center justify-center p-8 text-center shadow-xs">
        <div className="w-12 h-12 rounded-2xl border border-[#EADFE6] bg-white flex items-center justify-center mb-4 shadow-xs">
          <div className="w-5 h-5 border-2 border-[#9D5C7A] border-t-transparent rounded-full animate-spin" />
        </div>
        <h3 className="text-base font-display font-semibold text-[#271C24]">
          Drafting True-Scale Pattern &amp; 3D Model
        </h3>
        <p className="text-sm text-[#6E5A67] mt-1 max-w-md">{draftStageText}</p>
      </div>
    );
  }

  if (!pattern || !packed) {
    return (
      <div className="h-full min-h-[480px] drafting-grid border border-[#EADFE6] rounded-2xl relative flex flex-col items-center justify-center p-8 text-center shadow-xs">
        {onCollapseStudio && (
          <button
            onClick={onCollapseStudio}
            className="absolute top-3.5 right-3.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white/95 border border-[#EADFE6] text-xs font-medium text-[#6E5A67] hover:text-[#7C3F5B] hover:border-[#9D5C7A] flex items-center gap-1.5 shadow-xs transition-colors"
            title="Hide drafting grid to focus on chat"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
            <span>Chat Only</span>
          </button>
        )}

        <div className="max-w-md space-y-3 bg-white/95 border border-[#EADFE6] rounded-2xl p-6 shadow-sm">
          <h3 className="text-base font-display font-semibold text-[#271C24]">
            Drafting &amp; 3D Atelier Ready
          </h3>
          <p className="text-sm text-[#6E5A67] leading-relaxed">
            Describe any sewable object, upload a photo, dictate hands-free, or launch the guided
            10-question specification quiz from the left workspace.
          </p>
          <div className="pt-2 border-t border-[#EADFE6] text-xs text-[#6E5A67]">
            Includes multi-size &amp; single-size lines · interactive 3D model · finished preview · tiled PDF
          </div>

          {savedPatterns.length > 0 && (
            <div className="pt-3 border-t border-[#EADFE6] text-left space-y-2">
              <div className="text-xs font-medium text-[#271C24]">Recent Saved Patterns</div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {savedPatterns.slice(0, 5).map((sp) => (
                  <button
                    key={sp.id}
                    onClick={() => onSelectSavedPattern(sp)}
                    className="w-full text-left px-3 py-2 rounded-xl border border-[#EADFE6] bg-[#FDFBFC] hover:border-[#9D5C7A] hover:bg-[#FAF1F5]/50 transition-colors flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-[#271C24] truncate">{sp.title}</span>
                    <span className="text-[#6E5A67] font-mono tabular-nums shrink-0">
                      {sp.pieces.length} pcs
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const handleDownloadSvg = () => {
    const svg = buildStandaloneSvg(pattern, { multiSize, showSeamAllowance });
    const slug = pattern.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
    downloadTextFile(`${slug || 'pattern'}.svg`, svg, 'image/svg+xml');
  };

  return (
    <div className="flex flex-col h-full bg-white border border-[#EADFE6] rounded-2xl overflow-hidden shadow-xs">
      {/* Canvas Control Bar */}
      <div className="px-3.5 py-2.5 border-b border-[#EADFE6] bg-[#FDFBFC] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 2D / 3D / Split View Mode Switcher */}
          <div className="flex items-center p-0.5 bg-[#F4EBF0] rounded-xl border border-[#EADFE6]">
            <button
              onClick={() => setViewMode('split')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                viewMode === 'split'
                  ? 'bg-white text-[#7C3F5B] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
              title="View 2D pattern and 3D model side-by-side"
            >
              <Sparkles className="w-3 h-3" />
              <span>2D + 3D</span>
            </button>
            <button
              onClick={() => setViewMode('2d')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                viewMode === '2d'
                  ? 'bg-white text-[#7C3F5B] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
            >
              <Scissors className="w-3 h-3" />
              <span>2D Pattern</span>
            </button>
            <button
              onClick={() => setViewMode('3d')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                viewMode === '3d'
                  ? 'bg-white text-[#7C3F5B] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
            >
              <Box className="w-3 h-3" />
              <span>3D Model</span>
            </button>
          </div>

          {/* Grading Mode Segmented Toggle */}
          <div className="flex items-center p-0.5 bg-[#F4EBF0] rounded-xl">
            <button
              onClick={() => setMultiSize(true)}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                multiSize
                  ? 'bg-white text-[#271C24] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
            >
              Multi-Size
            </button>
            <button
              onClick={() => setMultiSize(false)}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                !multiSize
                  ? 'bg-white text-[#271C24] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
            >
              Single ({pattern.baseSize})
            </button>
          </div>

          <button
            onClick={() => setShowSeamAllowance((v) => !v)}
            className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-xl border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showSeamAllowance
                ? 'border-[#9D5C7A] bg-[#FAF1F5] text-[#7C3F5B]'
                : 'border-[#EADFE6] bg-white text-[#6E5A67]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>SA {pattern.seamAllowanceMm}mm</span>
          </button>

          <button
            onClick={() => setShowTileGrid((v) => !v)}
            className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-xl border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showTileGrid
                ? 'border-[#9D5C7A] bg-[#FAF1F5] text-[#7C3F5B]'
                : 'border-[#EADFE6] bg-white text-[#6E5A67]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>Tiles</span>
          </button>
        </div>

        {/* Print Paper + Export Actions + Studio Collapse */}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Print Paper Format"
            value={paperFormat}
            onChange={(e) => onPaperFormatChange(e.target.value as PaperFormat)}
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#271C24] focus:outline-none focus:border-[#9D5C7A]"
          >
            <option value="letter">US Letter</option>
            <option value="a4">A4 (Tiled)</option>
            <option value="a0">A0 Plotter</option>
          </select>

          <button
            onClick={handleDownloadSvg}
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#271C24] hover:bg-[#FAF4F7] transition-colors flex items-center gap-1 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>

          <button
            onClick={() =>
              exportPatternPdf(pattern, paperFormat, { multiSize, showSeamAllowance })
            }
            className="min-h-[34px] px-3 py-1 text-xs font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print PDF</span>
          </button>

          {canSaveToDrive && (
            <button
              onClick={() =>
                onRequestSaveToDrive(
                  pattern,
                  buildStandaloneSvg(pattern, { multiSize, showSeamAllowance })
                )
              }
              className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#271C24] hover:border-[#9D5C7A] transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <FolderUp className="w-3.5 h-3.5 text-[#9D5C7A]" />
              <span>Save</span>
            </button>
          )}

          {onCollapseStudio && (
            <button
              onClick={onCollapseStudio}
              className="min-h-[34px] px-2 py-1 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#6E5A67] hover:text-[#7C3F5B] hover:border-[#9D5C7A] transition-colors flex items-center gap-1"
              title="Close drafting grid (Chat Only mode)"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Viewport Area: Interactive 2D Pattern + Interactive 3D Object + Piece Inspector */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-[440px] overflow-hidden">
        <div className="xl:col-span-8 flex flex-col border-b xl:border-b-0 xl:border-r border-[#EADFE6] min-h-[420px] overflow-hidden">
          {viewMode === 'split' ? (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-[420px] overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-[#EADFE6]">
              {/* Interactive 3D Viewport */}
              <div className="min-h-[260px] lg:min-h-full relative overflow-hidden">
                <Object3DViewer
                  pattern={pattern}
                  selectedPieceKey={selectedPieceKey}
                  onSelectPiece={onSelectPieceKey}
                  focusTriggerNonce={focusNonce}
                />
              </div>

              {/* Synced 2D Pattern Drafting Canvas */}
              <div ref={svgContainerRef} className="relative drafting-grid overflow-auto p-3.5">
                <PatternSvgViewport
                  pattern={pattern}
                  packed={packed}
                  tileGridRects={tileGridRects}
                  zoom={zoom}
                  onZoomChange={setZoom}
                  selectedPieceKey={selectedPiece?.pieceKey ?? null}
                  onSelectPieceKey={handleSelectFrom2D}
                  multiSize={multiSize}
                  showSeamAllowance={showSeamAllowance}
                />
              </div>
            </div>
          ) : viewMode === '3d' ? (
            <div className="flex-1 relative min-h-[420px] overflow-hidden">
              <Object3DViewer
                pattern={pattern}
                selectedPieceKey={selectedPieceKey}
                onSelectPiece={onSelectPieceKey}
                focusTriggerNonce={focusNonce}
              />
            </div>
          ) : (
            <div ref={svgContainerRef} className="flex-1 relative drafting-grid overflow-auto p-4">
              <PatternSvgViewport
                pattern={pattern}
                packed={packed}
                tileGridRects={tileGridRects}
                zoom={zoom}
                onZoomChange={setZoom}
                selectedPieceKey={selectedPiece?.pieceKey ?? null}
                onSelectPieceKey={handleSelectFrom2D}
                multiSize={multiSize}
                showSeamAllowance={showSeamAllowance}
              />
            </div>
          )}
        </div>

        {/* Right Finished Preview + Piece & Seam Parity Inspector */}
        <div className="xl:col-span-4 p-4 bg-[#FDFBFC] overflow-y-auto space-y-4">
          {/* Finished-Object Studio Preview Photo (generated when idea did not come from a photo) */}
          {pattern.sourceType !== 'image' && (
            <div className="space-y-2 pb-3 border-b border-[#EADFE6]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#271C24] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#9D5C7A]" />
                  <span>Estimated Finished Look</span>
                </span>
                {onRegeneratePreview && (
                  <button
                    onClick={() => void onRegeneratePreview(pattern)}
                    disabled={isGeneratingPreview}
                    className="text-[11px] font-medium text-[#7C3F5B] hover:underline flex items-center gap-1 disabled:opacity-50"
                  >
                    {isGeneratingPreview ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    <span>{pattern.finishedPreviewImageUrl ? 'Regenerate' : 'Generate Photo'}</span>
                  </button>
                )}
              </div>

              {pattern.finishedPreviewImageUrl ? (
                <div className="relative group rounded-xl overflow-hidden border border-[#EADFE6] bg-white">
                  <img
                    src={pattern.finishedPreviewImageUrl}
                    alt={pattern.finishedPreviewCaption || `Finished ${pattern.title}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-cover"
                  />
                  <button
                    onClick={() => setIsPreviewLightboxOpen(true)}
                    className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-white/95 border border-[#EADFE6] text-[#271C24] hover:border-[#9D5C7A] shadow-xs transition-colors"
                    title="Expand preview image"
                    aria-label="Expand preview image"
                  >
                    <Expand className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-dashed border-[#DFD1DA] bg-white text-[11px] text-[#6E5A67]">
                  {isGeneratingPreview
                    ? 'Rendering studio preview photo...'
                    : 'Studio finished look preview unavailable right now — tap Generate Photo to render.'}
                </div>
              )}
            </div>
          )}

          {multiSize && (
            <div className="space-y-1.5 pb-3 border-b border-[#EADFE6]">
              <div className="text-xs font-semibold text-[#271C24]">Nested Size Key</div>
              <div className="grid grid-cols-3 gap-1.5 text-xs font-mono tabular-nums">
                {(selectedPiece?.gradedContours || []).map((g) => (
                  <div key={g.sizeLabel} className="flex items-center gap-1.5 text-[#6E5A67]">
                    <span
                      className="w-4 h-0.5 inline-block"
                      style={{
                        borderTop: `2px ${g.dashArray === 'none' ? 'solid' : 'dashed'} ${
                          g.strokeColor
                        }`,
                      }}
                    />
                    <span>{g.sizeLabel}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedPiece && (
            <div className="space-y-2 pb-3 border-b border-[#EADFE6]">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-display font-semibold text-[#271C24]">
                  {selectedPiece.name}
                </h4>
                <span className="text-xs font-mono tabular-nums text-[#7C3F5B]">
                  {selectedPiece.fabricZone}
                </span>
              </div>
              <div className="text-xs text-[#6E5A67] font-mono tabular-nums">
                {Math.round(selectedPiece.widthMm)} × {Math.round(selectedPiece.heightMm)} mm · Cut{' '}
                {selectedPiece.cutQty}
                {selectedPiece.cutOnFold ? ' on fold' : ''} · {selectedPiece.notches.length} notches
              </div>
              <p className="text-xs text-[#6E5A67] leading-relaxed">
                {selectedPiece.sewingNotes}
              </p>
            </div>
          )}

          <div className="space-y-2 pb-3 border-b border-[#EADFE6]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#271C24]">
                Pieces ({pattern.pieces.length})
              </span>
              {selectedPieceKey && (
                <button
                  onClick={() => onSelectPieceKey(null)}
                  className="text-[11px] text-[#7C3F5B] hover:underline"
                >
                  Clear highlight
                </button>
              )}
            </div>
            <div className="space-y-1">
              {pattern.pieces.map((p) => {
                const active = selectedPiece?.pieceKey === p.pieceKey;
                return (
                  <button
                    key={p.pieceKey}
                    onClick={() => handleSelectFrom2D(p.pieceKey)}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? 'border-[#9D5C7A] bg-[#FAF1F5] text-[#271C24]'
                        : 'border-[#EADFE6] bg-white text-[#6E5A67] hover:text-[#271C24] hover:border-[#D3B6C6]'
                    }`}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      ×{p.cutQty}
                      {p.cutOnFold ? ' Fold' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#271C24]">Seam Parity Audit</span>
              <span className="flex items-center gap-1 text-xs font-medium text-[#16A34A]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{pattern.validation.symbolCompletenessScore}% symbols</span>
              </span>
            </div>
            {pattern.validation.seamParityChecks.length > 0 ? (
              <div className="space-y-1.5">
                {pattern.validation.seamParityChecks.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-white border border-[#EADFE6] text-xs space-y-0.5"
                  >
                    <div className="font-medium text-[#271C24] truncate">
                      {c.pieceA} ({c.edgeA}) ↔ {c.pieceB} ({c.edgeB})
                    </div>
                    <div className="text-[#6E5A67] font-mono tabular-nums flex items-center justify-between">
                      <span>
                        {c.lengthAMm}mm vs {c.lengthBMm}mm
                      </span>
                      <span
                        className={
                          c.status === 'pass'
                            ? 'text-[#16A34A]'
                            : c.status === 'adjusted'
                            ? 'text-[#D97706]'
                            : 'text-[#B83A4B]'
                        }
                      >
                        Δ {c.deltaMm}mm ({c.status})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#6E5A67] leading-relaxed">
                {pattern.validation.summaryNotes[0]}
              </p>
            )}
          </div>

          {pattern.driveReferencesUsed.length > 0 && (
            <div className="pt-2 border-t border-[#EADFE6] space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#271C24]">
                <FileText className="w-3.5 h-3.5 text-[#9D5C7A]" />
                <span>Drive Research Referenced</span>
              </div>
              <p className="text-xs text-[#6E5A67] leading-relaxed">
                {pattern.driveReferencesUsed.slice(0, 4).join(' · ')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Expanded Finished Preview Modal */}
      {isPreviewLightboxOpen && pattern.finishedPreviewImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#271C24]/50 p-4"
          onClick={() => setIsPreviewLightboxOpen(false)}
        >
          <div
            className="max-w-2xl w-full bg-white border border-[#EADFE6] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#EADFE6] flex items-center justify-between">
              <div>
                <h4 className="text-sm font-display font-semibold text-[#271C24]">
                  {pattern.title} — Estimated Finished Look
                </h4>
                <p className="text-xs text-[#6E5A67]">
                  {pattern.finishedPreviewCaption || `${pattern.primaryColor} · ${pattern.subSilhouette}`}
                </p>
              </div>
              <button
                onClick={() => setIsPreviewLightboxOpen(false)}
                aria-label="Close preview"
                className="p-2 rounded-lg text-[#6E5A67] hover:bg-[#FAF4F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={pattern.finishedPreviewImageUrl}
              alt={pattern.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-contain bg-[#FAF6F8]"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface SvgViewportProps {
  pattern: UniversalPatternBundle;
  packed: ReturnType<typeof packPatternPieces>;
  tileGridRects: Array<{ x: number; y: number; w: number; h: number; code: string }>;
  zoom: number;
  onZoomChange: React.Dispatch<React.SetStateAction<number>>;
  selectedPieceKey: string | null;
  onSelectPieceKey: (key: string | null) => void;
  multiSize: boolean;
  showSeamAllowance: boolean;
}

const PatternSvgViewport: React.FC<SvgViewportProps> = ({
  pattern,
  packed,
  tileGridRects,
  zoom,
  onZoomChange,
  selectedPieceKey,
  onSelectPieceKey,
  multiSize,
  showSeamAllowance,
}) => (
  <>
    <div className="sticky top-2 left-2 z-10 inline-flex items-center gap-1 bg-white/95 border border-[#EADFE6] rounded-xl p-1 mb-2 shadow-xs">
      <button
        onClick={() => onZoomChange((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
        aria-label="Zoom out"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#FAF4F7] text-[#271C24]"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="px-2 text-xs font-mono tabular-nums text-[#6E5A67]">
        {Math.round(zoom * 100)}%
      </span>
      <button
        onClick={() => onZoomChange((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
        aria-label="Zoom in"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#FAF4F7] text-[#271C24]"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onZoomChange(1)}
        aria-label="Reset zoom"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#FAF4F7] text-[#271C24]"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
    </div>

    <div
      className="origin-top-left transition-transform duration-150"
      style={{
        width: `${packed.totalWidthMm * zoom}px`,
        minWidth: '100%',
      }}
    >
      <svg
        viewBox={`0 0 ${packed.totalWidthMm} ${packed.totalHeightMm}`}
        className="w-full h-auto"
      >
        {/* Calibration Block */}
        <g transform={`translate(${packed.totalWidthMm - 86}, 14)`}>
          <rect
            x="0"
            y="0"
            width="50"
            height="50"
            fill="#FFFFFF"
            stroke="#271C24"
            strokeWidth="1.2"
          />
          <rect
            x="0"
            y="0"
            width="25.4"
            height="25.4"
            fill="none"
            stroke="#9D5C7A"
            strokeWidth="1"
          />
          <text
            x="25"
            y="44"
            fontSize="6"
            fontFamily="monospace"
            fill="#271C24"
            textAnchor="middle"
          >
            50mm / 1&quot;
          </text>
        </g>

        <text x="28" y="30" fontSize="14" fontWeight="700" fill="#271C24">
          {pattern.title}
        </text>
        <text x="28" y="46" fontSize="8.5" fontFamily="monospace" fill="#6E5A67">
          {pattern.subSilhouette} · {pattern.pieces.length} pieces · SA {pattern.seamAllowanceMm}mm · Skill {pattern.proficiencyLevel ?? 4}/10
        </text>

        {/* Tile Grid Overlay */}
        {tileGridRects.map((tile) => (
          <g key={tile.code}>
            <rect
              x={tile.x}
              y={tile.y}
              width={tile.w}
              height={tile.h}
              fill="none"
              stroke="#9D5C7A"
              strokeOpacity="0.45"
              strokeWidth="1"
              strokeDasharray="6 4"
            />
            <text
              x={tile.x + 8}
              y={tile.y + 16}
              fontSize="10"
              fontFamily="monospace"
              fill="#9D5C7A"
              fillOpacity="0.75"
            >
              {tile.code}
            </text>
          </g>
        ))}

        {/* Pattern Pieces */}
        {packed.slots.map(({ piece, x, y }) => {
          const isSelected = selectedPieceKey === piece.pieceKey;
          return (
            <g
              key={piece.pieceKey}
              data-piece-key={piece.pieceKey}
              transform={`translate(${x}, ${y})`}
              onClick={() => onSelectPieceKey(piece.pieceKey)}
              className="cursor-pointer"
            >
              {showSeamAllowance && (
                <path
                  d={piece.seamAllowancePathD}
                  fill={isSelected ? 'rgba(157, 92, 122, 0.14)' : 'rgba(255,255,255,0.82)'}
                  stroke="#9D5C7A"
                  strokeWidth={isSelected ? '1.6' : '0.85'}
                  strokeDasharray="4 3"
                />
              )}

              {multiSize && piece.gradedContours.length > 0 ? (
                piece.gradedContours.map((g) => (
                  <path
                    key={g.sizeLabel}
                    d={g.pathD}
                    fill={isSelected ? 'rgba(157, 92, 122, 0.08)' : 'none'}
                    stroke={g.strokeColor}
                    strokeWidth={
                      isSelected
                        ? '1.6'
                        : g.sizeLabel === pattern.baseSize
                          ? '1.4'
                          : '0.85'
                    }
                    strokeDasharray={g.dashArray === 'none' ? undefined : g.dashArray}
                  />
                ))
              ) : (
                <path
                  d={piece.pathD}
                  fill={isSelected ? 'rgba(157, 92, 122, 0.1)' : 'none'}
                  stroke="#271C24"
                  strokeWidth={isSelected ? '1.9' : '1.2'}
                />
              )}

              {/* Cut on Fold line */}
              {piece.cutOnFold && piece.foldEdgeStart && piece.foldEdgeEnd && (
                <g>
                  <line
                    x1={piece.foldEdgeStart.x}
                    y1={piece.foldEdgeStart.y}
                    x2={piece.foldEdgeEnd.x}
                    y2={piece.foldEdgeEnd.y}
                    stroke="#B83A4B"
                    strokeWidth="1.6"
                  />
                  <text
                    x={(piece.foldEdgeStart.x + piece.foldEdgeEnd.x) / 2}
                    y={(piece.foldEdgeStart.y + piece.foldEdgeEnd.y) / 2 - 4}
                    fontSize="6.5"
                    fontWeight="600"
                    fill="#B83A4B"
                    textAnchor="middle"
                  >
                    FOLD
                  </text>
                </g>
              )}

              {/* Grainline */}
              <line
                x1={piece.grainlineStart.x}
                y1={piece.grainlineStart.y}
                x2={piece.grainlineEnd.x}
                y2={piece.grainlineEnd.y}
                stroke="#7C3F5B"
                strokeWidth="1"
              />

              {/* Notches */}
              {piece.notches.map((n, ni) => {
                const rad = (n.angleDeg * Math.PI) / 180;
                const dx = Math.cos(rad) * 4.5;
                const dy = Math.sin(rad) * 4.5;
                return (
                  <line
                    key={ni}
                    x1={n.x - dx}
                    y1={n.y - dy}
                    x2={n.x + dx}
                    y2={n.y + dy}
                    stroke="#271C24"
                    strokeWidth="1.1"
                  />
                );
              })}

              {/* Darts */}
              {piece.darts.map((d, di) => (
                <polyline
                  key={di}
                  points={`${d.leg1.x},${d.leg1.y} ${d.tip.x},${d.tip.y} ${d.leg2.x},${d.leg2.y}`}
                  fill="none"
                  stroke="#271C24"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
              ))}

              <text
                x={piece.widthMm / 2}
                y={piece.heightMm / 2}
                fontSize="9"
                fontWeight="600"
                fill={isSelected ? '#7C3F5B' : '#271C24'}
                textAnchor="middle"
              >
                {piece.name}
              </text>
              <text
                x={piece.widthMm / 2}
                y={piece.heightMm / 2 + 11}
                fontSize="6.5"
                fontFamily="monospace"
                fill="#6E5A67"
                textAnchor="middle"
              >
                Cut {piece.cutQty}
                {piece.cutOnFold ? ' on fold' : ''} · {Math.round(piece.widthMm)}×
                {Math.round(piece.heightMm)}mm
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  </>
);
