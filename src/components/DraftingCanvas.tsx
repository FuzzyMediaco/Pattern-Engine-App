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
  sheetHeader,
} from '../utils/patternExporter';
import { renderAssemblyPreview } from '../utils/assemblyPreview';
import {supportsGarmentPose,type GarmentPose} from '../utils/garmentPose';
import { PrintStatus } from './PrintStatus';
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
  onChooseProject: () => void;
  onEditDesign?: () => void;
  blockers: string[];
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
  onChooseProject,
  blockers,
  onEditDesign,
}) => {
  const [viewMode, setViewMode] = useState<StudioViewMode>('2d');
  const [preferMultiSize, setMultiSize] = useState(true);
  const [showSeamAllowance, setShowSeamAllowance] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(false);
  const [moreTools, setMoreTools] = useState(false);
  const [zoom, setZoom] = useState(1);
  const previewDialog = useRef<HTMLDialogElement | null>(null);
  const [previewAngle, setPreviewAngle] = useState({ id: '', index: 0 });
  const [garmentPose, setGarmentPose] = useState<{id:string; value:GarmentPose}>({id:'',value:'relaxed'});
  const [isPrinting, setIsPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const angle = pattern?.id === previewAngle.id ? previewAngle.index : 0;
  const pose = pattern?.id === garmentPose.id ? garmentPose.value : 'relaxed';
  const setPose=(value:GarmentPose)=>{if(pattern)setGarmentPose({id:pattern.id,value});};
  const previewUrl = useMemo(() => {
    if (!pattern) return undefined;
    if (supportsGarmentPose(pattern)) return viewMode==='3d' ? undefined : renderAssemblyPreview(pattern, angle, pose);
    if (!angle && /^data:image\/(?:png|jpeg|webp);base64,/i.test(pattern.finishedPreviewImageUrl || '')) {
      return pattern.finishedPreviewImageUrl;
    }
    return renderAssemblyPreview(pattern, angle);
  }, [pattern, angle, pose, viewMode]);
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
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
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
      <div className="h-full min-h-[480px] drafting-grid border border-line rounded-2xl flex flex-col items-center justify-center p-8 text-center shadow-xs">
        <div className="w-12 h-12 rounded-2xl border border-line bg-paper flex items-center justify-center mb-4 shadow-xs">
          <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
        <h3 className="text-base font-display font-semibold text-ink">
          Drawing your pattern pieces
        </h3>
        <p className="text-sm text-muted mt-1 max-w-md">{draftStageText}</p>
      </div>
    );
  }

  if (!pattern || !packed) {
    return (
      <div className="h-full min-h-[480px] drafting-grid border border-line rounded-2xl relative flex flex-col items-center justify-center p-8 text-center shadow-xs">
        {onCollapseStudio && (
          <button
            onClick={onCollapseStudio}
            className="absolute top-3.5 right-3.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-paper/95 border border-line text-xs font-medium text-muted hover:text-berry hover:border-accent flex items-center gap-1.5 shadow-xs transition-colors"
            title="Hide drafting grid to focus on chat"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
            <span>Chat Only</span>
          </button>
        )}

        <div className="max-w-md space-y-3 bg-paper/95 border border-line rounded-2xl p-6 shadow-sm">
          <svg viewBox="0 0 160 92" width="160" height="92" className="mx-auto" role="img" aria-label="A pattern piece with a cut edge, a stitching line and a grain arrow">
            <path d="M29 75 L35 27 Q59 32 70 12 L121 24 L131 78 Z" fill="var(--mauve-soft)" stroke="var(--mauve-accent-deep)" strokeWidth="2"/>
            <path d="M35 70 L40 33 Q61 37 73 18 L116 29 L125 72 Z" fill="none" stroke="var(--mauve-accent)" strokeDasharray="4 3"/>
            <path d="M74 60 L82 31 M70 53 L74 60 L80 56 M76 36 L82 31 L85 38" fill="none" stroke="var(--mauve-accent-deep)" strokeWidth="1.5"/>
          </svg>
          <h3 className="text-base font-display font-semibold text-ink">
            Your pattern pieces
          </h3>
          <p className="text-sm text-muted leading-relaxed">
            After you enter measurements, the pieces appear here at print scale.
          </p>
          <div className="pt-2 border-t border-line text-xs text-muted">
            Print at 100% and measure the calibration square before cutting.
          </div>

          <div className="md:hidden"><button type="button" className="studio-primary" onClick={onChooseProject}>Choose a project</button></div>
          {savedPatterns.length > 0 && (
            <div className="pt-3 border-t border-line text-left space-y-2">
              <div className="text-xs font-medium text-ink">Recent Saved Patterns</div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {savedPatterns.slice(0, 5).map((sp) => (
                  <button
                    key={sp.id}
                    onClick={() => onSelectSavedPattern(sp)}
                    className="w-full text-left px-3 py-2 rounded-xl border border-line bg-canvas hover:border-accent hover:bg-soft/50 transition-colors flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-ink truncate">{sp.title}</span>
                    <span className="text-muted font-mono tabular-nums shrink-0">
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
    setPrintError('');
    try {
      const svg = buildStandaloneSvg(pattern, { multiSize, showSeamAllowance });
      const slug = pattern.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
      downloadTextFile(`${slug || 'pattern'}.svg`, svg, 'image/svg+xml');
    } catch (error) {
      setPrintError(error instanceof Error ? error.message : 'Unable to create the SVG.');
    }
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
    <div className="cutting-workspace flex flex-col h-full bg-paper border border-line rounded-xl overflow-hidden">
      {/* Canvas Control Bar */}
      <div className="canvas-tools px-3.5 py-2.5 border-b border-line bg-canvas flex flex-wrap items-center justify-between gap-2" data-expanded={moreTools}>
        <div className="canvas-view-tools flex flex-wrap items-center gap-1.5">
          {onEditDesign && <button className="min-h-11 rounded-lg border border-edge px-3 text-xs" type="button" onClick={onEditDesign} aria-label="Edit component design"><span className="md:hidden">Edit</span><span className="hidden md:inline">Edit component design</span></button>}
          {/* 2D / 3D / Split View Mode Switcher */}
          <div className="flex items-center p-0.5 bg-soft rounded-xl border border-line">
            <button
              data-split-button
              aria-pressed={viewMode === 'split'}
              onClick={() => setViewMode('split')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                viewMode === 'split'
                  ? 'bg-paper text-berry shadow-xs'
                  : 'text-muted hover:text-ink'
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
                  ? 'bg-paper text-berry shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Scissors className="w-3 h-3" />
              <span className="md:hidden">Pieces</span><span className="hidden md:inline">Pattern pieces</span>
            </button>
            <button
              aria-pressed={viewMode === '3d'}
              onClick={() => setViewMode('3d')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                viewMode === '3d'
                  ? 'bg-paper text-berry shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Box className="w-3 h-3" />
              <span>Assembly</span>
            </button>
          </div>

          <button type="button" className="md:hidden rounded-lg border border-line bg-paper px-2 text-xs" aria-expanded={moreTools} onClick={()=>setMoreTools(value=>!value)}>Options</button>
          <div className="canvas-more flex flex-wrap items-center gap-1.5">
          {hasGrades ? (
            <div className="flex items-center p-0.5 bg-soft rounded-xl">
              <button
                aria-pressed={multiSize}
                onClick={() => setMultiSize(true)}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  multiSize
                    ? 'bg-paper text-ink shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Multi-Size
              </button>
              <button
                aria-pressed={!multiSize}
                onClick={() => setMultiSize(false)}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  !multiSize
                    ? 'bg-paper text-ink shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Single ({pattern.baseSize})
              </button>
            </div>
          ) : (
            <span className="rounded-xl border border-line bg-paper px-2.5 py-2 text-xs text-muted">
              Size {pattern.baseSize}
            </span>
          )}
          <button
            aria-pressed={showSeamAllowance}
            onClick={() => setShowSeamAllowance((v) => !v)}
            className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-xl border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showSeamAllowance
                ? 'border-accent bg-soft text-berry'
                : 'border-line bg-paper text-muted'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Seam allowance · {pattern.seamAllowanceMm} mm</span>
          </button>

          <button
            aria-pressed={showTileGrid}
            onClick={() => setShowTileGrid((v) => !v)}
            className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-xl border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              showTileGrid
                ? 'border-accent bg-soft text-berry'
                : 'border-line bg-paper text-muted'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>Tiles</span>
          </button>
          </div>
        </div>

        {/* Print Paper + Export Actions + Studio Collapse */}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            data-detail-tool
            aria-label="Print Paper Format"
            value={paperFormat}
            onChange={(e) => onPaperFormatChange(e.target.value as PaperFormat)}
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-paper border border-line rounded-xl text-ink focus:outline-none focus:border-accent"
          >
            <option value="letter">US Letter</option>
            <option value="a4">A4 (Tiled)</option>
            <option value="a0">A0 Plotter</option>
          </select>

          <button
            disabled={blockers.length > 0}
            data-detail-tool
            onClick={handleDownloadSvg}
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-paper border border-line rounded-xl text-ink hover:bg-tinted transition-colors flex items-center gap-1 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>

          <button
            onClick={() => void handlePrint()}
            disabled={isPrinting || blockers.length > 0}
            aria-busy={isPrinting}
            className="min-h-[34px] px-3 py-1 text-xs font-medium bg-action text-white rounded-xl hover:bg-action-hover transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {isPrinting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            <span>{isPrinting ? 'Preparing PDF…' : 'Print PDF'}</span>
          </button>

          <button
            data-detail-tool
            onClick={() => onSavePattern(pattern)}
            title="Save to the library on this device"
            className="min-h-[34px] px-2.5 py-1 text-xs font-medium bg-paper border border-line rounded-xl text-ink hover:bg-tinted transition-colors flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5 text-berry" />
            <span>Save</span>
          </button>

          {onCollapseStudio && (
            <button
              onClick={onCollapseStudio}
              className="min-h-[34px] px-2 py-1 text-xs font-medium bg-paper border border-line rounded-xl text-muted hover:text-berry hover:border-accent transition-colors flex items-center gap-1"
              data-split-button
              title="Close drafting grid (Chat Only mode)"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <PrintStatus pattern={pattern} blockers={blockers}/>
      {printError && <p role="alert" className="px-4 py-2 text-xs text-urgent">{printError}</p>}
      {/* Main Viewport Area: Interactive 2D Pattern + Interactive 3D Object + Piece Inspector */}
      <div className="pattern-workspace flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-[440px]">
        <div className="xl:col-span-8 flex flex-col border-b xl:border-b-0 xl:border-r border-line min-h-[420px] overflow-hidden">
          {viewMode === 'split' ? (
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-[420px] overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-line">
              {/* Interactive 3D Viewport */}
              <div className="min-h-[260px] lg:min-h-full relative overflow-hidden">
                <Object3DViewer
                  pattern={pattern}
                  previewUrl={previewUrl}
                  pose={pose}
                  onPoseChange={setPose}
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
                pose={pose}
                onPoseChange={setPose}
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
        <div className="xl:col-span-4 p-4 bg-canvas overflow-y-auto space-y-4">
          {previewUrl && viewMode !== '3d' && (
            <section className="space-y-2 pb-3 border-b border-line">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-berry" />
                  Approximate assembly
                </h4>
                <button
                  type="button"
                  onClick={() => setPreviewAngle({ id: pattern.id, index: (angle + 1) % 4 })}
                  className="inline-flex items-center gap-1 rounded-md p-1.5 text-xs text-berry hover:bg-soft"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Turn
                </button>
              </div>
              <button
                type="button"
                onClick={() => previewDialog.current?.showModal()}
                className="relative block w-full overflow-hidden rounded-xl border border-line bg-tinted"
                aria-label="Expand assembly preview"
              >
                <img src={previewUrl} alt={`Assembly illustration of ${pattern.title}`} className="w-full h-40 object-contain" />
                <Expand className="absolute bottom-2 right-2 rounded bg-paper/95 p-1 w-6 h-6 text-berry" />
              </button>
            </section>
          )}

          {multiSize && Boolean(selectedPiece?.gradedContours.length) && (
            <div className="space-y-1.5 pb-3 border-b border-line">
              <div className="text-xs font-semibold text-ink">Nested Size Key</div>
              <div className="grid grid-cols-3 gap-1.5 text-xs font-mono tabular-nums">
                {(selectedPiece?.gradedContours || []).map((g) => (
                  <div key={g.sizeLabel} className="flex items-center gap-1.5 text-muted">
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
            <div className="space-y-2 pb-3 border-b border-line">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-display font-semibold text-ink">
                  {selectedPiece.name}
                </h4>
                <span className="text-xs font-mono tabular-nums text-berry">
                  {selectedPiece.fabricZone}
                </span>
              </div>
              <div className="text-xs text-muted font-mono tabular-nums">
                {Math.round(selectedPiece.widthMm)} × {Math.round(selectedPiece.heightMm)} mm · Cut{' '}
                {selectedPiece.cutQty}
                {selectedPiece.cutOnFold ? ' on fold' : ''} · {selectedPiece.notches.length} notches
              </div>
              {selectedPiece.geometry && (
                <details className="text-xs">
                  <summary className="min-h-11 cursor-pointer py-3">Inspect seam lengths</summary>
                  <ul className="space-y-2">
                    {pattern.validation.seamParityChecks.filter(seam => [seam.pieceA, seam.pieceB].includes(selectedPiece.name)).map(seam =>
                      <li key={seam.edgeA}>{seam.edgeA} · {seam.lengthAMm} / {seam.lengthBMm} mm · {seam.status === 'pass' ? 'Matched' : 'Review seam'}</li>
                    )}
                  </ul>
                </details>
              )}
              <p className="text-xs text-muted leading-relaxed">
                {selectedPiece.sewingNotes}
              </p>
            </div>
          )}

          <div className="space-y-2 pb-3 border-b border-line">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                Pieces ({pattern.pieces.length})
              </span>
              {selectedPieceKey && (
                <button
                  onClick={() => onSelectPieceKey(null)}
                  className="text-xs text-berry hover:underline"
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
                        ? 'border-accent bg-soft text-ink'
                        : 'border-line bg-paper text-muted hover:text-ink hover:border-edge'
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
              <span className="text-xs font-semibold text-ink">Seam length checks</span>
              {pattern.validation.seamParityChecks.length > 0 ? (
                <span className={`flex items-center gap-1 text-xs font-medium ${pattern.validation.passed ? 'text-positive' : 'text-urgent'}`}>
                  {pattern.validation.passed ? <CircleCheck className="w-3.5 h-3.5" /> : <CircleAlert className="w-3.5 h-3.5" />}
                  {pattern.validation.seamParityChecks.length} measured
                </span>
              ) : <span className="text-xs text-muted">No pairs measured</span>}
            </div>
            {pattern.validation.seamParityChecks.length > 0 ? (
              <div className="space-y-1.5">
                {pattern.validation.seamParityChecks.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-paper border border-line text-xs space-y-0.5"
                  >
                    <div className="font-medium text-ink truncate">
                      {c.pieceA} ({c.edgeA}) ↔ {c.pieceB} ({c.edgeB})
                    </div>
                    <div className="text-muted font-mono tabular-nums flex items-center justify-between">
                      <span>
                        {c.lengthAMm}mm vs {c.lengthBMm}mm
                      </span>
                      <span
                        className={
                          c.status === 'pass'
                            ? 'text-positive'
                            : c.status === 'adjusted'
                            ? 'text-urgent'
                            : 'text-urgent'
                        }
                      >
                        Δ {c.deltaMm}mm ({c.status})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted leading-relaxed">
                {pattern.validation.summaryNotes[0]}
              </p>
            )}
          </div>

          {pattern.driveReferencesUsed.length > 0 && (
            <div className="pt-2 border-t border-line space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FileText className="w-3.5 h-3.5 text-berry" />
                <span>Pattern references</span>
              </div>
              <p className="text-xs text-muted leading-relaxed">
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
          className="fixed inset-0 m-auto w-[min(92vw,44rem)] max-h-[90dvh] overflow-auto rounded-2xl border border-line bg-paper shadow-2xl backdrop:bg-fixed-plum/50"
        >
          <div className="px-5 py-3 border-b border-line flex items-center justify-between gap-3">
            <div>
              <h3 id="assembly-preview-title" className="text-base font-display font-semibold text-ink">{pattern.title}</h3>
              <p className="text-xs text-muted">Approximate assembly</p>
            </div>
            <button type="button" autoFocus onClick={() => previewDialog.current?.close()} aria-label="Close preview" className="p-3 rounded-lg hover:bg-tinted">
              <X className="w-4 h-4" />
            </button>
          </div>
          <img src={previewUrl} alt={`Assembly illustration of ${pattern.title}`} className="w-full max-h-[70dvh] object-contain bg-tinted" />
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
    <div className="sticky top-2 left-2 z-10 inline-flex items-center gap-1 bg-paper/95 border border-line rounded-xl p-1 mb-2 shadow-xs">
      <button
        onClick={() => onZoomChange((z) => Math.max(0.4, Number((z / 1.5).toFixed(2))))}
        aria-label="Zoom out"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-tinted text-ink"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="px-2 text-xs font-mono tabular-nums text-muted">
        {Math.round(zoom * 100)}%
      </span>
      <button
        onClick={() => onZoomChange((z) => Math.min(12, Number((z * 1.5).toFixed(2))))}
        aria-label="Zoom in"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-tinted text-ink"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onZoomChange(1)}
        aria-label="Reset zoom"
        className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-tinted text-ink"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
    </div>

    <div
      className="pattern-paper origin-top-left transition-transform duration-150"
      style={{
        width: `${zoom * 100}%`,
      }}
    >
      <svg
        viewBox={`0 0 ${packed.totalWidthMm} ${packed.totalHeightMm}`}
        className="w-full h-auto"
      >
        <g dangerouslySetInnerHTML={{__html:sheetHeader(pattern,{multiSize,showSeamAllowance},packed.totalWidthMm).header}}/>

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
