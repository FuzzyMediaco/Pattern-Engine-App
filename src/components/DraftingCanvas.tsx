import React, { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Box, CircleCheck, ClipboardList, Columns2, Download, FilePlus2, FolderOpen, Maximize2,
  Save, Scissors, SlidersHorizontal, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { PaperFormat, PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { packPatternPieces, paperTileLayout, pieceDrawing, sheetHeader, sheetRowLabel, tileCounts } from '../utils/patternExporter';
import type { GarmentPose } from '../utils/garmentPose';
import { safePreviewUrl } from '../local/librarySvg';
import { PatternExportSheet } from './PatternExportSheet';
import { PatternLoading } from './PatternLoading';
import { PieceInspector } from './PieceInspector';
import { PrintStatus } from './PrintStatus';
import { IconButton, StudioSheet } from './StudioControls';

export type StudioViewMode = 'split' | '2d' | '3d';
const Object3DViewer = lazy(async () => {
  try {
    const module = await import('./Object3DViewer');
    return { default: module.Object3DViewer };
  } catch {
    return { default: AssemblyUnavailable };
  }
});
const wideViewport = '(min-width: 1024px)';
const isWide = () => window.matchMedia(wideViewport).matches;
const subscribeWidth = (notify: () => void) => {
  const query = window.matchMedia(wideViewport);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

interface Props {
  pattern: UniversalPatternBundle | null;
  isDrafting: boolean;
  draftStageText: string;
  onCancelDraft: () => void;
  viewMode: StudioViewMode;
  onViewChange: (mode: StudioViewMode) => void;
  paperFormat: PaperFormat;
  selectedPieceKey: string | null;
  onSelectPieceKey: (pieceKey: string | null) => void;
  onPaperFormatChange: (format: PaperFormat) => void;
  onSavePattern: (pattern: UniversalPatternBundle) => void;
  savedPatterns: UniversalPatternBundle[];
  onSelectSavedPattern: (pattern: UniversalPatternBundle) => void;
  onChooseProject: () => void;
  onEditDesign?: () => void;
  exportRequest: number;
  blockers: string[];
}

export function DraftingCanvas({ pattern, isDrafting, draftStageText, onCancelDraft, viewMode, onViewChange, paperFormat,
  selectedPieceKey, onSelectPieceKey, onPaperFormatChange, onSavePattern, savedPatterns, onSelectSavedPattern,
  onChooseProject, onEditDesign, exportRequest, blockers }: Props) {
  const [preferMultiSize, setMultiSize] = useState(true);
  const [showSeamAllowance, setShowSeamAllowance] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const lastExportRequest = useRef(exportRequest);
  useEffect(() => {
    if (lastExportRequest.current === exportRequest) return;
    lastExportRequest.current = exportRequest;
    setExportOpen(true);
  }, [exportRequest]);
  const [garmentPose, setGarmentPose] = useState<{ id: string; value: GarmentPose }>();
  const [focusNonce, setFocusNonce] = useState(0);
  const svgContainer = useRef<HTMLDivElement | null>(null);
  const wide = useSyncExternalStore(subscribeWidth, isWide);
  const view = viewMode === 'split' && !wide ? '2d' : viewMode;
  const pose = garmentPose && garmentPose.id === pattern?.id ? garmentPose.value : 'relaxed';
  const hasGrades = Boolean(pattern?.pieces.some(piece =>
    piece.gradedContours.some(contour => contour.sizeLabel !== pattern.baseSize)));
  const multiSize = preferMultiSize && hasGrades;

  function selectFromPattern(pieceKey: string | null) {
    onSelectPieceKey(pieceKey);
    if (pieceKey) setFocusNonce(nonce => nonce + 1);
  }

  useEffect(() => {
    const container = svgContainer.current;
    if (!selectedPieceKey || !container) return;
    const target = container.querySelector(`[data-piece-key="${CSS.escape(selectedPieceKey)}"]`);
    if (!target) return;
    const frame = container.getBoundingClientRect();
    const piece = target.getBoundingClientRect();
    if (piece.top >= frame.top && piece.bottom <= frame.bottom && piece.left >= frame.left && piece.right <= frame.right) return;
    container.scrollTo({
      left: container.scrollLeft + piece.left - frame.left + (piece.width - frame.width) / 2,
      top: container.scrollTop + piece.top - frame.top + (piece.height - frame.height) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [pattern?.id, selectedPieceKey, view]);

  const packed = useMemo(() => pattern ? packPatternPieces(pattern.pieces) : null, [pattern]);
  const selectedPiece = pattern?.pieces.find(piece => piece.pieceKey === selectedPieceKey) ?? pattern?.pieces[0];
  const tileGridRects = useMemo(() => {
    if (!packed || !showTileGrid) return [];
    const { tileWidth, tileHeight } = paperTileLayout(paperFormat);
    const { cols, rows } = tileCounts(packed.totalWidthMm, packed.totalHeightMm, paperFormat);
    return Array.from({ length: rows * cols }, (_, index) => {
      const row = Math.floor(index / cols), col = index % cols;
      return { x: col * (tileWidth - 5), y: row * (tileHeight - 5), w: tileWidth, h: tileHeight, code: sheetRowLabel(row) + (col + 1) };
    });
  }, [packed, showTileGrid, paperFormat]);

  if (isDrafting) return (
    <div className="studio-canvas-empty drafting-grid">
      <PatternLoading title="Drawing your pattern pieces" stage={draftStageText} onCancel={onCancelDraft} />
    </div>
  );

  if (!pattern || !packed) return (
    <div className="studio-canvas-empty drafting-grid">
      <div className="canvas-start">
        <svg viewBox="0 0 160 116" width="160" height="116" aria-hidden="true">
          <path d="M37 15 90 24 127 87 41 100 26 48Z" fill="var(--mauve-soft)" stroke="var(--mauve-accent)" strokeWidth="1.5" />
          <path d="M42 22 85 30 116 82 46 92 33 49Z" fill="none" stroke="var(--mauve-accent)" strokeWidth="1" strokeDasharray="4 3" />
          <path d="M63 72V40m-5 6 5-6 5 6M58 66l5 6 5-6M77 98l-1-8" fill="none" stroke="var(--mauve-accent)" strokeWidth="1.25" />
        </svg>
        <h2>Your pattern pieces</h2>
        <p>Choose a project or describe what to sew.</p>
        <IconButton label="Choose a project" tone="primary" onClick={onChooseProject}><FilePlus2 aria-hidden /></IconButton>
        {savedPatterns.length > 0 && <div className="canvas-recent">
          <h3>Recent projects</h3>
          {savedPatterns.slice(0, 3).map(item => <button type="button" key={item.id} onClick={() => onSelectSavedPattern(item)}>
            <FolderOpen size={16} aria-hidden /><span>{item.title}</span>
          </button>)}
        </div>}
      </div>
    </div>
  );

  const inspector = selectedPiece && <PieceInspector pattern={pattern} selected={selectedPiece}
    highlighted={Boolean(selectedPieceKey)} multiSize={multiSize} onSelect={selectFromPattern} />;

  return (
    <div className="cutting-workspace">
      <div className="canvas-toolbar">
        <div className="canvas-mode" role="group" aria-label="Pattern view">
          <IconButton label="Pattern pieces" aria-pressed={view === '2d'} onClick={() => onViewChange('2d')}><Scissors aria-hidden /></IconButton>
          <IconButton label="Assembly" aria-pressed={view === '3d'} onClick={() => onViewChange('3d')}><Box aria-hidden /></IconButton>
          {wide && <IconButton label="2D + 3D" aria-pressed={view === 'split'} onClick={() => onViewChange('split')}><Columns2 aria-hidden /></IconButton>}
        </div>
        <div className="canvas-commands">
          {onEditDesign && <IconButton label="Edit component design" onClick={onEditDesign}><SlidersHorizontal aria-hidden /></IconButton>}
          {selectedPiece && <IconButton label="Piece inspector" aria-haspopup={wide ? undefined : 'dialog'}
            aria-expanded={inspectorOpen} onClick={() => setInspectorOpen(open => !open)}><ClipboardList aria-hidden /></IconButton>}
          <IconButton className="canvas-save" label="Save to the library on this device" onClick={() => onSavePattern(pattern)}><Save aria-hidden /></IconButton>
          <IconButton label="Export pattern" tone="primary" aria-haspopup="dialog" onClick={() => setExportOpen(true)}>
            <Download aria-hidden />
          </IconButton>
        </div>
      </div>
      {blockers.length > 0 && (
        <div className="canvas-blocked" role="status">
          <span>Printing needs a correction</span>
          <IconButton label="Review print requirements" aria-haspopup="dialog" onClick={() => setExportOpen(true)}><ClipboardList aria-hidden /></IconButton>
        </div>
      )}
      {blockers.length===0 && pattern.draftSpec?.cloudDesign?.review?.status==='needs-work' &&
        <PrintStatus pattern={pattern} blockers={blockers} />}
      <div className="workbench-layout" data-inspector={wide && inspectorOpen && inspector ? '' : undefined}>
        <div className="pattern-views" data-view={view} key={pattern.id}>
          {view !== '3d' && <section className="pattern-view pattern-view-2d" aria-label="Cutting pattern">
            <div ref={svgContainer} className="pattern-scroll drafting-grid">
              <PatternSvgViewport pattern={pattern} packed={packed} tileGridRects={tileGridRects}
                zoom={zoom} selectedPieceKey={selectedPiece?.pieceKey ?? null} onSelectPieceKey={selectFromPattern}
                multiSize={multiSize} showSeamAllowance={showSeamAllowance} />
            </div>
            <div className="canvas-dock" role="group" aria-label="Pattern zoom">
              <IconButton label="Zoom out" tip="above" disabled={zoom <= 0.4}
                onClick={() => setZoom(value => Math.max(0.4, Number((value / 1.5).toFixed(2))))}><ZoomOut aria-hidden /></IconButton>
              <span className="canvas-zoom-value">{Math.round(zoom * 100)}%</span>
              <IconButton label="Zoom in" tip="above" disabled={zoom >= 12}
                onClick={() => setZoom(value => Math.min(12, Number((value * 1.5).toFixed(2))))}><ZoomIn aria-hidden /></IconButton>
              <IconButton label="Reset zoom" tip="above" onClick={() => {
                setZoom(1);
                svgContainer.current?.scrollTo({ top: 0, left: 0 });
              }}><Maximize2 aria-hidden /></IconButton>
              <span className="canvas-check" title={blockers.length ? 'Review print requirements' : 'Construction checked'}>
                {blockers.length === 0 && <CircleCheck size={15} aria-hidden />}
                <span>{blockers.length ? 'Review before printing' : 'Construction checked'}</span>
              </span>
            </div>
          </section>}
          {view !== '2d' && <section className="pattern-view" aria-label="Assembly view">
            <Suspense fallback={<AssemblyLoading preview={safePreviewUrl(pattern.finishedPreviewImageUrl)} />}>
              <Object3DViewer pattern={pattern} pose={pose} onPoseChange={value => setGarmentPose({ id: pattern.id, value })}
                selectedPieceKey={selectedPieceKey} onSelectPiece={onSelectPieceKey} focusTriggerNonce={focusNonce} />
            </Suspense>
          </section>}
        </div>
        {wide && inspectorOpen && inspector && <aside className="canvas-inspector" aria-label="Piece details">{inspector}</aside>}
      </div>
      {!wide && inspectorOpen && inspector && <StudioSheet title="Piece details" onClose={() => setInspectorOpen(false)}>{inspector}</StudioSheet>}
      <PatternExportSheet open={exportOpen} pattern={pattern} packed={packed} blockers={blockers} paperFormat={paperFormat}
        onPaperFormatChange={onPaperFormatChange} hasGrades={hasGrades} multiSize={multiSize} onMultiSizeChange={setMultiSize}
        showSeamAllowance={showSeamAllowance} onSeamAllowanceChange={setShowSeamAllowance}
        showTileGrid={showTileGrid} onTileGridChange={setShowTileGrid} onClose={() => setExportOpen(false)} />
    </div>
  );
}

function AssemblyUnavailable({ pattern }: { pattern: UniversalPatternBundle }) {
  return <AssemblyLoading preview={safePreviewUrl(pattern.finishedPreviewImageUrl)} unavailable />;
}

function AssemblyLoading({ preview, unavailable = false }: { preview?: string; unavailable?: boolean }) {
  return <div className="assembly-viewer">
    <p role="status" className="assembly-caption">
      {unavailable ? 'Interactive assembly unavailable. Reopen the studio to retry.' : 'Preparing interactive assembly…'}
    </p>
    <div className="assembly-scene">
      {preview && <img src={preview} className="assembly-placeholder" alt="Approximate assembly" />}
    </div>
  </div>;
}

interface SvgViewportProps {
  pattern: UniversalPatternBundle;
  packed: ReturnType<typeof packPatternPieces>;
  tileGridRects: Array<{ x: number; y: number; w: number; h: number; code: string }>;
  zoom: number;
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
  selectedPieceKey,
  onSelectPieceKey,
  multiSize,
  showSeamAllowance,
}) => (
  <>
    <div
      className="pattern-paper origin-top-left"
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
