import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CircleCheck,
  CircleAlert,
  Download,
  Expand,
  FileText,
  Save,
  Grid,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  PanelRightClose,
  Printer,
  RotateCw,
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
  paperTileLayout,
  pieceDrawing,
  tileCounts,
  sheetRowLabel,
} from '../utils/patternExporter';
import { renderAssemblyPreview } from '../utils/assemblyPreview';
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
  onSavePattern: (pattern: UniversalPatternBundle) => void;
  savedPatterns: UniversalPatternBundle[];
  onSelectSavedPattern: (pattern: UniversalPatternBundle) => void;
  onCollapseStudio?: () => void;
}

export const DraftingCanvas: React.FC<Props> = ({
  pattern,
  isDrafting,
  draftStageText,
  paperFormat,
  selectedPieceKey,
  onSelectPieceKey,
  onPaperFormatChange,
  onSavePattern,
  savedPatterns,
  onSelectSavedPattern,
  onCollapseStudio,
}) => {
  const [viewMode, setViewMode] = useState<StudioViewMode>('split');
  const [preferMultiSize, setMultiSize] = useState(true);
  const [showSeamAllowance, setShowSeamAllowance] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(false);
  const [zoom, setZoom] = useState(1);
  const previewDialog = useRef<HTMLDialogElement | null>(null);
  const [previewAngle, setPreviewAngle] = useState({ id: '', index: 0 });
  const [isPrinting, setIsPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const angle = pattern?.id === previewAngle.id ? previewAngle.index : 0;
  const previewUrl = useMemo(() => {
    if (!pattern) return undefined;
    if (!angle && /^data:image\/(?:png|jpeg|webp);base64,/i.test(pattern.finishedPreviewImageUrl || '')) {
      return pattern.finishedPreviewImageUrl;
    }
    return renderAssemblyPreview(pattern, angle);
  }, [pattern, angle]);
  const hasGrades = Boolean(pattern?.pieces.some((piece) =>
    piece.gradedContours.some((contour) => contour.sizeLabel !== pattern.baseSize)
  ));
  const multiSize = preferMultiSize && hasGrades;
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
    const targetEl = svgContainerRef.current.querySelector(`[data-piece-key="${CSS.escape(selectedPieceKey)}"]`);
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
    return packPatternPieces(pattern.pieces);
  }, [pattern]);

  const selectedPiece: PatternPiece | null = useMemo(() => {
    if (!pattern || pattern.pieces.length === 0) return null;
    return (
      pattern.pieces.find((p) => p.pieceKey === selectedPieceKey) || pattern.pieces[0]
    );
  }, [pattern, selectedPieceKey]);

  const tileGridRects = useMemo(() => {
    if (!packed || !showTileGrid) return [];
    const { tileWidth, tileHeight } = paperTileLayout(paperFormat);
    const { cols, rows } = tileCounts(packed.totalWidthMm, packed.totalHeightMm, paperFormat);
    const rects: Array<{ x: number; y: number; w: number; h: number; code: string }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        rects.push({
          x: c * (tileWidth - 5),
          y: r * (tileHeight - 5),
          w: tileWidth,
          h: tileHeight,
          code: `${sheetRowLabel(r)}${c + 1}`,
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
            Describe your project in Intake or open the guided quiz to choose a shape, measurements and fabric.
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

  const handlePrint = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    setPrintError('');
    try {
      await exportPatternPdf(pattern, paperFormat, { multiSize, showSeamAllowance });
    } catch (error) {
      setPrintError(error instanceof Error ? error.message : 'Unable to create the PDF.');
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white border border-[#EADFE6] rounded-2xl overflow-hidden shadow-xs">
      {/* Canvas Control Bar */}
      <div className="px-3.5 py-2.5 border-b border-[#EADFE6] bg-[#FDFBFC] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 2D / 3D / Split View Mode Switcher */}
          <div className="flex items-center p-0.5 bg-[#F4EBF0] rounded-xl border border-[#EADFE6]">
            <button
              aria-pressed={viewMode === 'split'}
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
              aria-pressed={viewMode === '2d'}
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
              aria-pressed={viewMode === '3d'}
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

          {hasGrades ? (
            <div className="flex items-center p-0.5 bg-[#F4EBF0] rounded-xl">
              <button
                aria-pressed={multiSize}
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
                aria-pressed={!multiSize}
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
          ) : (
            <span className="rounded-xl border border-[#EADFE6] bg-white px-2.5 py-2 text-xs text-[#6E5A67]">
              Size {pattern.baseSize}
            </span>
          )}
          <button
            aria-pressed={showSeamAllowance}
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
            aria-pressed={showTileGrid}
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
            onClick={() => void handlePrint()}
            disabled={isPrinting}
            aria-busy={isPrinting}
            className="min-h-[34px] px-3 py-1 text-xs font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {isPrinting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            <span>{isPrinting ? 'Preparing PDF…' : 'Print PDF'}</span>
          </button>

          <button
            onClick={() => onSavePattern(pattern)}
            title="Save to the library on this device"
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl text-[#271C24] hover:bg-[#FAF4F7] transition-colors flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5 text-[#9D5C7A]" />
            <span>Save</span>
          </button>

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

      {printError && <p role="alert" className="px-4 py-2 text-xs text-[#9D2445]">{printError}</p>}
      {/* Main Viewport Area: Interactive 2D Pattern + Interactive 3D Object + Piece Inspector */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-[440px] overflow-hidden">
        <div className="xl:col-span-8 flex flex-col border-b xl:border-b-0 xl:border-r border-[#EADFE6] min-h-[420px] overflow-hidden">
          {viewMode === 'split' ? (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-[420px] overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-[#EADFE6]">
              {/* Interactive 3D Viewport */}
              <div className="min-h-[260px] lg:min-h-full relative overflow-hidden">
                <Object3DViewer
                  pattern={pattern}
                  previewUrl={previewUrl}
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
                previewUrl={previewUrl}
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
          {previewUrl && (
            <section className="space-y-2 pb-3 border-b border-[#EADFE6]">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#271C24] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#9D5C7A]" />
                  Assembly preview
                </h4>
                <button
                  type="button"
                  onClick={() => setPreviewAngle({ id: pattern.id, index: (angle + 1) % 4 })}
                  className="inline-flex items-center gap-1 rounded-md p-1.5 text-xs text-[#7C3F5B] hover:bg-[#FAF1F5]"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Turn
                </button>
              </div>
              <button
                type="button"
                onClick={() => previewDialog.current?.showModal()}
                className="relative block w-full overflow-hidden rounded-xl border border-[#EADFE6] bg-[#F9F4F6]"
                aria-label="Expand assembly preview"
              >
                <img src={previewUrl} alt={`Assembly illustration of ${pattern.title}`} className="w-full h-40 object-contain" />
                <Expand className="absolute bottom-2 right-2 rounded bg-white/95 p-1 w-6 h-6 text-[#7C3F5B]" />
              </button>
            </section>
          )}

          {multiSize && Boolean(selectedPiece?.gradedContours.length) && (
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
              <span className="text-xs font-semibold text-[#271C24]">Seam length checks</span>
              {pattern.validation.seamParityChecks.length > 0 ? (
                <span className={`flex items-center gap-1 text-xs font-medium ${pattern.validation.passed ? 'text-[#267040]' : 'text-[#914624]'}`}>
                  {pattern.validation.passed ? <CircleCheck className="w-3.5 h-3.5" /> : <CircleAlert className="w-3.5 h-3.5" />}
                  {pattern.validation.seamParityChecks.length} measured
                </span>
              ) : <span className="text-xs text-[#6E5A67]">No pairs measured</span>}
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
                <span>Pattern references</span>
              </div>
              <p className="text-xs text-[#6E5A67] leading-relaxed">
                {pattern.driveReferencesUsed.slice(0, 4).join(' · ')}
              </p>
            </div>
          )}
        </div>
      </div>

      {previewUrl && (
        <dialog
          ref={previewDialog}
          aria-labelledby="assembly-preview-title"
          onClick={(event) => {
            if (event.target === previewDialog.current) previewDialog.current.close();
          }}
          className="fixed inset-0 m-auto w-[min(92vw,44rem)] max-h-[90dvh] overflow-auto rounded-2xl border border-[#EADFE6] bg-white shadow-2xl backdrop:bg-[#271C24]/50"
        >
          <div className="px-5 py-3 border-b border-[#EADFE6] flex items-center justify-between gap-3">
            <div>
              <h3 id="assembly-preview-title" className="text-base font-display font-semibold text-[#271C24]">{pattern.title}</h3>
              <p className="text-xs text-[#6E5A67]">Assembly preview</p>
            </div>
            <button type="button" autoFocus onClick={() => previewDialog.current?.close()} aria-label="Close preview" className="p-3 rounded-lg hover:bg-[#FAF4F7]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <img src={previewUrl} alt={`Assembly illustration of ${pattern.title}`} className="w-full max-h-[70dvh] object-contain bg-[#FAF6F8]" />
        </dialog>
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

const SelectablePatternPiece = React.memo(function SelectablePatternPiece({
  piece, x, y, selected, multiSize, showSeamAllowance, onSelect,
}: {
  piece: PatternPiece; x: number; y: number; selected: boolean; multiSize: boolean;
  showSeamAllowance: boolean; onSelect: (key: string) => void;
}) {
  const drawing = useMemo(() => pieceDrawing(piece, { multiSize, showSeamAllowance }), [piece, multiSize, showSeamAllowance]);
  return (
    <g
      data-piece-key={piece.pieceKey}
      transform={`translate(${x}, ${y})`}
      aria-label={`Inspect ${piece.name}`}
      aria-pressed={selected}
      role="button"
      tabIndex={0}
      className="cursor-pointer"
      onClick={() => onSelect(piece.pieceKey)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(piece.pieceKey);
        }
      }}
    >
      <title>{piece.name}</title>
      <path d={piece.pathD} fill={selected ? '#F4E6ED' : 'white'} fillOpacity={0.85} />
      <g dangerouslySetInnerHTML={{ __html: drawing }} />
    </g>
  );
});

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
        {packed.slots.map(({ piece, x, y }) => (
          <SelectablePatternPiece
            key={piece.pieceKey} piece={piece} x={x} y={y}
            selected={selectedPieceKey === piece.pieceKey}
            multiSize={multiSize} showSeamAllowance={showSeamAllowance}
            onSelect={onSelectPieceKey}
          />
        ))}
      </svg>
    </div>
  </>
);
