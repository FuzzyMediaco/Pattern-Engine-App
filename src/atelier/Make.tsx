import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Box, Download, FileText, Layers, Maximize2, Minus, Plus } from 'lucide-react';
import { useStudioAccount } from '../components/AccountGate';
import { PrintStatus } from '../components/PrintStatus';
import { SeamWalk } from '../components/SeamWalk';
import { Sew } from './LessonStudio';
import { MakerPanel, usePrintScope } from './MakerPanel';
import { IconButton } from '../components/StudioControls';
import { libraryWorkspace } from '../local/library';
import { alternateStock, machineSetup, materialList, notionList, practiceList, readKitSettings, saveKitSettings, stockRows, type KitSettings } from '../stitch/shopping';
import { guideIdentity, loadGuideProgress } from '../local/sewingGuide';
import { instructionAtLevel } from '../local/skillGuide';
import type { PaperFormat, PatternPiece, UniversalPatternBundle as Pattern } from '../types/pattern';
import { reusablePaperTemplates } from '../utils/printTemplates';
import { exportBlockers } from '../utils/exportReadiness';
import {
  buildStandaloneSvg,
  downloadTextFile,
  exportPatternPdf,
  exportTechPackPdf,
  packPatternPieces,
  paperTileLayout,
  patternPageMap,
  pieceDrawing,
  sheetHeader,
  sheetRowLabel,
} from '../utils/patternExporter';
import '../components/sewingGuide.css';
import './make.css';
import './Lesson.css';

export type MakeMode = 'pattern' | 'materials' | 'sew' | 'print';
type MakeProps = {
  autoPlay?: boolean;
  onNavigate?: (mode: 'pattern' | 'materials' | 'print') => void;
  pattern: Pattern;
  mode: MakeMode;
  selected: string | null;
  onSelect: (key: string | null) => void;
  provider: 'openai' | 'anthropic' | null;
  onView3D: () => void;
};
type Shared = MakeProps & {
  workspace: string | null | undefined;
  storageKey: string | null;
  blockers: string[];
};
type PaperProps = Shared & { settings: KitSettings; update: (changes: Partial<KitSettings>) => void };
const defaults = { multiSize: false, showSeamAllowance: true };
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : noun === 'notch' ? 'es' : 's');
const mm = (n: number) => Number(n.toFixed(1)) + ' mm';
const lengthFor = (pattern: Pattern, n: number) =>
  pattern.unitSystem === 'in'
    ? Number((n / 25.4).toFixed(2)) + ' in'
    : pattern.unitSystem === 'cm'
      ? Number((n / 10).toFixed(2)) + ' cm'
      : mm(n);
const pieceLabel = (p: PatternPiece) =>
  'Cut ' +
  p.cutQty +
  (p.cutOnFold ? ' on fold' : '') +
  (p.mirror ? ' mirrored' : '') +
  (p.flipForLayout ? ' · flip paper' : '') +
  ' · ' +
  (p.materialGroup || p.fabricZone);

function read(key: string | null) {
  try {
    return key ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}
function write(key: string | null, value: unknown) {
  try {
    if (key) localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* A private browser may still keep the active session in memory. */
  }
}

export function Make(props: MakeProps) {
  const { pattern } = props;
  const workspace = libraryWorkspace(useStudioAccount());
  const identity = useMemo(() => guideIdentity(pattern, workspace), [pattern, workspace]);
  const blockers = useMemo(() => exportBlockers(pattern), [pattern]);
  return (
    <Workshop
      {...props}
      key={identity}
      workspace={workspace}
      storageKey={workspace === null ? null : identity}
      blockers={blockers}
    />
  );
}

function Workshop(props: Shared) {
  const { mode, pattern, storageKey, blockers } = props;
  const [settings, setSettings] = useState(() => readKitSettings(pattern, props.workspace));
  const update = (changes: Partial<KitSettings>) => {
    const next = { ...settings, ...changes };
    saveKitSettings(pattern, props.workspace, next);
    setSettings(next);
  };
  const levelKey = storageKey && storageKey + '.level';
  const [level, setLevel] = useState(() => {
    const stored = Number(read(levelKey));
    return Number.isInteger(stored) && stored >= 1 && stored <= 10 ? stored : pattern.proficiencyLevel;
  });
  // Only the amount of explanation changes. IDs, geometry, order and illustrations
  // are identical in the guide, step Q&A and its printable counterpart.
  const edition = useMemo(() => {
    if (level === pattern.proficiencyLevel) return pattern;
    const assemblySteps = pattern.techPack.assemblySteps.map((s) => ({
      ...s,
      sourceInstruction: s.sourceInstruction ?? s.instruction,
      instruction: instructionAtLevel(s.sourceInstruction ?? s.instruction, s.title, level),
    }));
    return { ...pattern, proficiencyLevel: level, techPack: { ...pattern.techPack, assemblySteps } };
  }, [level, pattern]);
  return (
    <div className="at-make" data-mode={mode} key={mode}>
      {blockers.length > 0 && mode !== 'print' && <PrintStatus pattern={pattern} blockers={blockers} />}
      {mode === 'pattern' && <Inspect {...props} />}
      {mode === 'materials' && (
        <Supplies key={JSON.stringify([pattern.techPack.materials, pattern.techPack.notions])} {...props} settings={settings} update={update} />
      )}
      {mode === 'sew' && (
        <Sew
          {...props}
          pattern={edition}
          changeLevel={(n) => {
            setLevel(n);
            write(levelKey, n);
          }}
        />
      )}
      {mode === 'print' && <Print {...props} pattern={edition} settings={settings} update={update} />}
    </div>
  );
}

type Packed = ReturnType<typeof packPatternPieces>;
// Keep every piece on the same physical scale while filling a wide monitor
// or a narrow phone. Only the inspection view moves these paper rectangles.
// The print view uses the very same packing and page map as the PDF.
function inspectionLayout(sheet: Packed, aspect: number): Packed {
  const gap = 14;
  const items = sheet.slots.map((slot) => ({
    slot,
    w: slot.bounds.right - slot.bounds.left,
    h: slot.bounds.bottom - slot.bounds.top,
  }));
  const ideal = Math.sqrt(items.reduce((sum, p) => sum + (p.w + gap) * (p.h + gap), 0) * aspect);
  let best = sheet,
    score = Infinity;
  for (let i = 0; i <= 12; i++) {
    const target = ideal * (0.72 + 0.055 * i);
    let x = 0,
      y = 0,
      row = 0,
      totalWidthMm = 0;
    const slots = items.map(({ slot, w, h }) => {
      if (x > 0 && x + w > target) {
        x = 0;
        y += row + gap;
        row = 0;
      }
      const result = {
        ...slot,
        x: slot.x + x - slot.bounds.left,
        y: slot.y + y - slot.bounds.top,
        bounds: { left: x, top: y, right: x + w, bottom: y + h },
      };
      totalWidthMm = Math.max(totalWidthMm, x + w);
      row = Math.max(row, h);
      x += w + gap;
      return result;
    });
    const totalHeightMm = y + row;
    const fit = Math.max(totalWidthMm / aspect, totalHeightMm);
    if (fit < score) {
      score = fit;
      best = { slots, totalWidthMm, totalHeightMm };
    }
  }
  return best;
}

type PageMap = ReturnType<typeof patternPageMap> & ReturnType<typeof paperTileLayout>;
function Sheet({
  packed: source,
  selected,
  onSelect,
  header,
  map,
  multiSize,
}: {
  packed: Packed;
  selected?: string | null;
  onSelect?: MakeProps['onSelect'];
  header?: string;
  map?: PageMap;
  multiSize?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const container = useRef<HTMLDivElement>(null);
  const overview = !selected && !header;
  const [aspect, resize] = useState(1);
  useEffect(() => {
    if (!overview || !container.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) resize(Math.round((100 * r.width) / r.height) / 100);
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [overview]);
  const packed = useMemo(
    () => (overview ? inspectionLayout(source, aspect) : source),
    [source, overview, aspect],
  );
  const options = useMemo(() => ({ ...defaults, multiSize: !!multiSize }), [multiSize]);
  const drawings = useMemo(
    () => source.slots.map(({ piece }) => pieceDrawing(piece, options)),
    [source, options],
  );
  const focus = packed.slots.find((slot) => slot.piece.pieceKey === selected);
  const all = packed.slots.map((slot) => slot.bounds);
  const left = focus?.bounds.left ?? 0;
  const top = focus?.bounds.top ?? (header ? 0 : Math.min(...all.map((b) => b.top)));
  const width = (focus?.bounds.right ?? packed.totalWidthMm) - left;
  const height = (focus?.bounds.bottom ?? packed.totalHeightMm) - top;
  const padding = 0.025 * Math.max(width, height);
  useEffect(() => {
    const paper = container.current;
    if (paper)
      paper.scrollTo(
        (paper.scrollWidth - paper.clientWidth) / 2,
        (paper.scrollHeight - paper.clientHeight) / 2,
      );
  }, [zoom, selected]);
  return (
    <div className="mk-sheet">
      <div className="mk-paper" ref={container} tabIndex={0} aria-label="Pattern drawing" role="region">
        <svg
          viewBox={[left - padding, top - padding, width + 2 * padding, height + 2 * padding].join(' ')}
          style={{ width: zoom * 100 + '%', height: zoom * 100 + '%', maxWidth: 'none' }}
        >
          {header && <g dangerouslySetInnerHTML={{ __html: header }} />}
          {packed.slots.map(({ piece, x, y }, i) => {
            if (focus && focus.piece !== piece) return null;
            const inspect = onSelect && !focus ? () => onSelect(piece.pieceKey) : undefined;
            return (
              <g
                key={piece.pieceKey}
                transform={`translate(${x} ${y})`}
                data-piece-key={piece.pieceKey}
                role={inspect ? 'button' : undefined}
                tabIndex={inspect ? 0 : undefined}
                aria-label={'Inspect ' + piece.name}
                onClick={inspect}
                onKeyDown={(e) => {
                  if (inspect && ['Enter', ' '].includes(e.key)) {
                    e.preventDefault();
                    inspect();
                  }
                }}
              >
                <title>
                  {piece.name} · {pieceLabel(piece)}
                </title>
                <path
                  d={piece.seamAllowancePathD}
                  fill={
                    header
                      ? 'white'
                      : piece.fabricZone === 'Contrast'
                        ? '#f5e8d9'
                        : piece.fabricZone === 'Lining'
                          ? '#e3ecf0'
                          : '#f8eef1'
                  }
                  stroke="#703651"
                  strokeWidth={0.85}
                  vectorEffect="non-scaling-stroke"
                />
                <g dangerouslySetInnerHTML={{ __html: drawings[i] }} />
              </g>
            );
          })}
          {map && (
            <g fill="#8b3553" pointerEvents="none">
              {Array.from({ length: map.rows * map.cols }, (_, i) => {
                const row = Math.floor(i / map.cols),
                  col = i % map.cols;
                const code = sheetRowLabel(row) + (col + 1);
                if (!map.occupied.has(code)) return null;
                return (
                  <g
                    key={code}
                    transform={`translate(${(map.tileWidth - 5) * col} ${(map.tileHeight - 5) * row})`}
                  >
                    <rect
                      width={map.tileWidth}
                      height={map.tileHeight}
                      fill="none"
                      stroke="#994665"
                      vectorEffect="non-scaling-stroke"
                      strokeOpacity=".6"
                      strokeDasharray="2 3"
                    />
                    <text x="5" y={Math.min(22, map.tileHeight / 4)} fontSize="17" fontWeight="650">
                      {code}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>
      <div className="mk-zoom" role="group" aria-label="Zoom">
        <IconButton
          label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => setZoom((z) => Math.max(1, z / 1.5))}
        >
          <Minus />
        </IconButton>
        <IconButton
          label="Fit drawing"
          onClick={() => {
            setZoom(1);
            container.current?.scrollTo(0, 0);
          }}
        >
          <Maximize2 />
        </IconButton>
        <IconButton
          label="Zoom in"
          disabled={zoom >= 12}
          onClick={() => setZoom((z) => Math.min(12, z * 1.5))}
        >
          <Plus />
        </IconButton>
      </div>
    </div>
  );
}

function Inspect({ pattern, selected, onSelect, onView3D }: Shared) {
  const packed = useMemo(() => packPatternPieces(pattern.pieces), [pattern]);
  const piece = pattern.pieces.find((p) => p.pieceKey === selected);
  const joins = pattern.constructionGraph?.sizes.find((s) => s.size === pattern.baseSize)?.joins ?? [];
  const seams = joins.filter((j) => j.a.piece === selected || j.b.piece === selected);
  const [seamId, setSeamId] = useState('');
  const notches = piece
    ? piece.notches.length + (piece.constructionMarks?.filter((m) => m.kind === 'notch').length ?? 0)
    : 0;
  const seam = seams.find((j) => j.id === seamId) ?? seams[0];
  const [walking, setWalking] = useState(false);
  const walk = seam && walking;
  const choose = (id: string | null) => {
    setSeamId('');
    setWalking(false);
    onSelect(id);
  };
  return (
    <div className="mk-inspect">
      <div className="mk-row">
        <select
          aria-label="Inspect piece"
          value={piece?.pieceKey ?? ''}
          onChange={(e) => choose(e.target.value || null)}
        >
          <option value="">All {count(pattern.pieces.length, 'piece')}</option>
          {pattern.pieces.map((p, i) => (
            <option key={p.pieceKey} value={p.pieceKey}>
              {i + 1}. {p.name} · {pieceLabel(p)}
            </option>
          ))}
        </select>
        {piece && (
          <IconButton label="All pattern pieces" onClick={() => choose(null)}>
            <Layers />
          </IconButton>
        )}
        <IconButton label="View in 3D" onClick={onView3D}>
          <Box />
        </IconButton>
      </div>
      {walk ? (
        <div className="mk-pair">
          <select aria-label="Matching seam" value={seam.id} onChange={(e) => setSeamId(e.target.value)}>
            {seams.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id} · {j.step}
              </option>
            ))}
          </select>
          <SeamWalk key={seam.id} pattern={pattern} join={seam} />
          <div className="mk-row">
            {[...new Set([seam.a.piece, seam.b.piece])].map((id) => (
              <button key={id} className="mk-text" onClick={() => choose(id)}>
                {pattern.pieces.find((p) => p.pieceKey === id)?.name}
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Sheet key={piece?.pieceKey ?? ''} packed={packed} selected={selected} onSelect={choose} />
      )}
      <div className="mk-row mk-legend">
        <div>
          {piece ? (
            <>
              <strong>{piece.name}</strong>
              <p>
                {pieceLabel(piece)} · {lengthFor(pattern, piece.widthMm)} ×{' '}
                {lengthFor(pattern, piece.heightMm)}
                {piece.geometry ? ' stitch' : ''}
              </p>
            </>
          ) : (
            <>
              <strong>
                {count(
                  pattern.pieces.reduce((sum, p) => sum + p.cutQty, 0),
                  'fabric cut',
                )}{' '}
                · {count(joins.length, 'join')}
              </strong>
              <p>Choose a piece to see its details and matching seams.</p>
            </>
          )}
        </div>
        {seam && (
          <button className="mk-text" aria-pressed={walking} onClick={() => setWalking((v) => !v)}>
            {walking ? 'Back to outline' : 'Walk seams'}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
      {piece && (
        <details>
          <summary>Cutting marks and notes</summary>
          <p>
            {piece.geometry &&
              pattern.unitSystem !== 'mm' &&
              mm(piece.widthMm) + ' × ' + mm(piece.heightMm) + ' stitch · '}
            {count(notches, 'notch')} · {count(piece.darts.length, 'dart')} · {mm(pattern.seamAllowanceMm)}{' '}
            default allowance
          </p>
          {piece.sewingNotes && <p>{piece.sewingNotes}</p>}
          <ul>
            {[...new Set(piece.constructionMarks?.map((m) => m.label))].map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Supplies({ pattern, selected, onSelect, storageKey, onView3D, workspace, blockers, settings, update }: PaperProps) {
  const { cuttingInstructions } = pattern.techPack;
  const layouts = useMemo(() => stockRows(pattern,settings.stock), [pattern, settings.stock]);
  const items = [...materialList(layouts), ...notionList(pattern)];
  const key = storageKey && storageKey + '.supplies';
  const signature = JSON.stringify(items);
  const [gathered, setGathered] = useState<string[]>(() => {
    const state = read(key);
    try {
      const before = state ? JSON.parse(JSON.parse(state).signature) : [];
      return loadGuideProgress(state, before.length).completed.map(i => JSON.stringify(before[i]));
    } catch {
      return [];
    }
  });
  const packed = items.flatMap((item,i) => gathered.includes(JSON.stringify(item)) ? [i] : []);
  function toggle(id: number) {
    const completed = packed.includes(id) ? packed.filter((i) => i !== id) : [...packed, id];
    setGathered(completed.map(i => JSON.stringify(items[i])));
    write(key, { index: 0, completed, signature });
  }
  return (
    <div className="mk-page mk-supplies">
      <div className="mk-caption" role="status">
        {packed.length} of {items.length} gathered
      </div>
      <h2>Shopping list</h2>
      <MakerPanel pattern={pattern} workspace={workspace} settings={settings} update={update} blocked={!!blockers.length} />
      <div className="mk-columns">
        <section>
          {items.map(({ item, spec, quantity }, i) => (
            <label className="mk-check" key={i}>
              <input type="checkbox" checked={packed.includes(i)} disabled={layouts[i]?.ok===false} onChange={() => toggle(i)} />
              <span>
                <strong>{item}</strong>
                <span>{spec}</span>
              </span>
              <span>{quantity}</span>
            </label>
          ))}
          <p className="mk-footnote">Lengths include practice cloth and {settings.stock.shrink}% length shrinkage. Allow extra for a fitting sample.</p>
          <details>
            <summary>Practice cuts and machine setup</summary>
            {layouts.filter(r=>r.practice.length).map(row=><div key={row.zone}>
              <strong>{row.zone} · Reserve the last {mm(row.practiceMm)}</strong>
              <ul>{practiceList(row).map(text=><li key={text}>{text}</li>)}</ul>
            </div>)}
            <ul>{machineSetup(pattern).map(text=><li key={text}>{text}</li>)}</ul>
          </details>
          <details>
            <summary>Cutting instructions</summary>
            <ol>
              {cuttingInstructions.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          </details>
        </section>
        <section>
          <h3>Cutting layout</h3>
          <p className="mk-footnote">
            Lay the fabric open with the grain along its length.
            {pattern.pieces.some((piece) => piece.cutOnFold) &&
              ' A lighter half shows fabric reserved for a fold.'}
          </p>
          {layouts.map(({ zone, width, lengthMm, placements, problem, scrapAreaMm2, cutAreaMm2 }) => (
            <figure key={zone} className="mk-layout">
              <figcaption>
                {zone}{!problem && <> · {count(placements.length, 'cut')} · {mm(width)} wide × {mm(lengthMm)} long
                  <br/>{(cutAreaMm2 / 1e6).toFixed(3)} m² in cuts · {(scrapAreaMm2 / 1e6).toFixed(3)} m² offcuts including practice waste</>}
              </figcaption>
              {problem ? (
                <p role="alert">{problem}</p>
              ) : (
                <svg viewBox={`-4 -4 ${width + 8} ${lengthMm + 8}`} aria-label={zone + ' fabric layout'}>
                  <rect
                    width={width}
                    height={lengthMm}
                    fill="#faf3ef"
                    stroke="#b59d8e"
                    vectorEffect="non-scaling-stroke"
                  />
                  {placements.map(({ piece, copy, transform, unfolded }) => (
                    <g
                      key={piece.pieceKey + '-' + copy}
                      role="button"
                      tabIndex={0}
                      aria-label={piece.name + ' copy ' + (copy + 1)}
                      aria-pressed={piece.pieceKey === selected}
                      onClick={() => onSelect(piece.pieceKey)}
                      onKeyDown={(e) => {
                        if (['Enter', ' '].includes(e.key)) {
                          e.preventDefault();
                          onSelect(piece.pieceKey);
                        }
                      }}
                    >
                      <title>
                        {piece.name} · {copy + 1} of {piece.cutQty}
                      </title>
                      {[transform, unfolded].map(
                        (matrix, i) =>
                          matrix && (
                            <path
                              key={i}
                              transform={'matrix(' + matrix.join(' ') + ')'}
                              d={piece.seamAllowancePathD}
                              opacity={i ? 0.45 : 1}
                              vectorEffect="non-scaling-stroke"
                              stroke="#703651"
                              strokeWidth={1}
                            />
                          ),
                      )}
                    </g>
                  ))}
                </svg>
              )}
            </figure>
          ))}
          {selected && (
            <button className="mk-text" onClick={onView3D}>
              <Box size={16} />
              {pattern.pieces.find((p) => p.pieceKey === selected)?.name} in 3D
            </button>
          )}
        </section>
      </div>
    </div>
  );
}

function Print({ pattern, blockers, workspace, settings, update }: PaperProps) {
  const begin=usePrintScope(pattern,settings);
  const [svg, setSvg] = useState(false);
  const {paper,multiSize,stock,reuseTemplates:reuse}=settings;
  const format:PaperFormat|'svg' = svg ? 'svg' : paper;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const problems = useMemo(() => {
    const base=stockRows(pattern,stock).flatMap(r=>r.ok?[]:[r.zone+' · '+r.problem]);
    if(multiSize&&!blockers.length)for(const {size,rows} of alternateStock(pattern,stock))
      for(const row of rows)if(!row.ok)base.push(size+' · '+row.zone+' · '+row.problem);
    return base;
  },[pattern,stock,multiSize,blockers]);
  const paired = useMemo(() => reusablePaperTemplates(pattern.pieces), [pattern]);
  const mayReuse = format !== 'svg' && paired.length < pattern.pieces.length;
  const reuseTemplates = mayReuse && reuse;
  const packed = useMemo(
    () => packPatternPieces(reuseTemplates ? paired : pattern.pieces),
    [pattern, paired, reuseTemplates],
  );
  const { header, headerWidth } = useMemo(
    () => sheetHeader(pattern, { ...defaults, multiSize }, packed.totalWidthMm),
    [pattern, multiSize, packed],
  );
  const map = useMemo(
    () =>
      format === 'svg'
        ? undefined
        : { ...patternPageMap(packed, format, headerWidth), ...paperTileLayout(format) },
    [packed, format, headerWidth],
  );
  const disabled = !!busy || !!blockers.length || !!problems.length;
  const hasGrades = pattern.pieces.some((p) =>
    p.gradedContours.some((g) => g.sizeLabel !== pattern.baseSize),
  );
  async function save(type: 'guide' | 'pattern') {
    if (disabled) return;
    setError('');
    setStatus('');
    setBusy(type);
    try {
      const options = { ...defaults, multiSize, reuseTemplates, stock };
      if (type === 'guide') await exportTechPackPdf(pattern,stock,true,multiSize,begin());
      else if (format === 'svg') {
        const name = pattern.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 50);
        downloadTextFile((name || 'pattern') + '.svg', buildStandaloneSvg(pattern, options), 'image/svg+xml');
      } else await exportPatternPdf(pattern, format, options,begin());
      setStatus(type === 'guide' ? 'Guide download started.' : 'Pattern download started.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to prepare this file.');
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="mk-page mk-print">
      <div className="mk-caption">
        Size {pattern.baseSize} · {count(packed.slots.length, 'template')} ·{' '}
        {count(
          pattern.pieces.reduce((n, p) => n + p.cutQty, 0),
          'cut',
        )}
      </div>
      <h2>Print & download</h2>
      <MakerPanel
        pattern={pattern}
        workspace={workspace}
        format={format}
        settings={settings}
        update={update}
        blocked={disabled}
      />
      <div className="mk-columns">
        <Sheet packed={packed} header={header} map={map} multiSize={multiSize} />
        <section>
          <label className="mk-field">
            File and paper size
            <select
              value={format}
              disabled={!!busy}
              onChange={(e) => {
                const next=e.target.value as typeof format;
                setSvg(next==='svg');
                if(next!=='svg')update({paper:next});
                setStatus('');
                setError('');
              }}
            >
              <option value="letter">US Letter · tiled PDF</option>
              <option value="a4">A4 · tiled PDF</option>
              <option value="a0">A0 · plotter PDF</option>
              <option value="svg">SVG · full-scale vector</option>
            </select>
          </label>
          {mayReuse && (
            <div>
              <label className="mk-nested">
                <input
                  type="checkbox"
                  checked={reuse}
                  disabled={!!busy}
                  onChange={(e) => {
                    update({reuseTemplates:e.target.checked});
                    setStatus('');
                  }}
                />{' '}
                Reuse identical templates
              </label>
              {reuse && (
                <p className="mk-caption">
                  On shared templates, transfer the mark before the slash to cut 1 and the mark after it to
                  cut 2.
                </p>
              )}
            </div>
          )}
          {hasGrades && (
            <label className="mk-nested">
              <input
                type="checkbox"
                checked={multiSize}
                disabled={!!busy}
                onChange={(e) => {
                  update({multiSize:e.target.checked});
                  setStatus('');
                }}
              />{' '}
              Include all sizes
            </label>
          )}
          <p className="mk-caption">
            {map
              ? count(map.occupied.size, 'pattern sheet')
              : mm(packed.totalWidthMm) + ' × ' + mm(packed.totalHeightMm)}
          </p>
          <p>
            Print at 100%. Check the 100 mm and 4 in squares.{' '}
            {map && map.occupied.size > 1 && 'Overlap the sheets by 5 mm at the crosses.'}
          </p>
          <PrintStatus pattern={pattern} blockers={[...blockers,...problems]} />
          <button className="mk-primary" disabled={disabled} onClick={() => void save('pattern')}>
            <Download size={17} />
            {busy === 'pattern'
              ? 'Preparing pattern…'
              : format === 'svg'
                ? 'Download SVG'
                : 'Download pattern PDF'}
          </button>
          <button className="mk-text" disabled={disabled} onClick={() => void save('guide')}>
            <FileText size={17} />
            {busy === 'guide' ? 'Preparing guide…' : 'Download sewing guide PDF'}
          </button>
          {error ? <p role="alert">{error}</p> : <p role="status">{status}</p>}
        </section>
      </div>
    </div>
  );
}
