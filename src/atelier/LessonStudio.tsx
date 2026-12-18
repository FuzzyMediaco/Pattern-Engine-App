import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronDown,
  ListOrdered,
  LockKeyhole,
  Pause,
  Play,
  Printer,
  Repeat,
  RotateCcw,
  Rewind,
  Search,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { IconButton, StudioSheet } from '../components/StudioControls';
import { StepQuestion } from '../components/StepQuestion';
import { sanitizeDiagramSvg } from '../local/librarySvg';
import { copyLabel } from '../local/sewingGuide';
import { skillLevels } from '../local/skillGuide';
import { windowIds } from '../stitch/jacketWindow';
import { printPractice } from '../stitch/practice';
import { physical, updatePhysical } from '../stitch/progress';
import {
  canTeach,
  changeLesson,
  includesPiece,
  lessons,
  loadLessons,
  pocketWindow,
  saveLessons,
  type Lesson,
  type LessonProgress,
} from '../stitch/lesson';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { JoinScene, WindowScene, ClipScene } from './LessonScene';

type Props = {
  pattern: Pattern;
  selected: string | null;
  workspace: string | null | undefined;
  provider: 'openai' | 'anthropic' | null;
  onSelect: (key: string | null) => void;
  onView3D: () => void;
  blockers: string[];
  changeLevel: (level: number) => void;
};

function LessonPlayer({ children }: { children: (t: number) => ReactNode }) {
  const [still, setStill] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [t, setT] = useState(still ? 1 : 0);
  const [direction, setDirection] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const position = useRef(t);
  function seek(next: number) {
    position.current = next;
    setT(next);
  }
  function play(dir: number) {
    if (direction === dir) return setDirection(0);
    if (dir > 0 && position.current >= 1) seek(0);
    if (dir < 0 && position.current <= 0) seek(1);
    setDirection(dir);
  }
  useEffect(() => {
    if (!direction || still) return;
    let frame = 0,
      last = performance.now();
    function tick(time: number) {
      const next = position.current + (direction * speed * Math.max(1, Math.min(80, time - last))) / 7200;
      last = time;
      if (next >= 1 || next <= 0) {
        seek(direction > 0 ? 1 : 0);
        if (!repeat) return setDirection(0);
        seek(direction > 0 ? 0 : 1);
      } else seek(next);
      frame = requestAnimationFrame(tick);
    }
    const pause = () => {
      if (document.hidden) setDirection(0);
    };
    frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', pause);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', pause);
    };
  }, [direction, speed, repeat, still]);
  return (
    <div className="ls-player">
      <div className="mk-row mk-caption">
        Teaching diagram
        <button
          aria-pressed={still}
          className="mk-text"
          onClick={() => {
            setDirection(0);
            setStill(!still);
            seek(still ? 0 : 1);
          }}
        >
          {still ? 'Enable motion' : 'Still view'}
        </button>
      </div>
      {children(t)}
      <input
        type="range"
        min="0"
        max="1000"
        step="1"
        value={Math.round(t * 1000)}
        aria-label="Sewing animation position"
        aria-valuetext={Math.round(t * 100) + ' percent'}
        onChange={(e) => {
          setDirection(0);
          seek(Number(e.target.value) / 1000);
        }}
      />
      {!still && (
        <div className="ls-controls">
          <IconButton
            label="Replay"
            onClick={() => {
              seek(0);
              setDirection(1);
            }}
          >
            <RotateCcw size={17} />
          </IconButton>
          <IconButton label={direction === -1 ? 'Pause reverse' : 'Play backward'} onClick={() => play(-1)}>
            {direction === -1 ? <Pause /> : <Rewind />}
          </IconButton>
          <IconButton label={direction === 1 ? 'Pause' : 'Play'} tone="primary" onClick={() => play(1)}>
            {direction === 1 ? <Pause /> : <Play />}
          </IconButton>
          <IconButton label="Loop" aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>
            <Repeat size={18} />
          </IconButton>
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {[0.25, 0.5, 1, 1.5, 2].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function ReadAloud({ text }: { text: string }) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);
  function stop() {
    if (speaking.current) {
      speaking.current = null;
      speechSynthesis.cancel();
    }
    setActive(false);
  }
  useEffect(() => stop, [text]);
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return null;
  function read() {
    if (active) return stop();
    const voice = speechSynthesis.getVoices().find((v) => v.localService && /^en\b/i.test(v.lang));
    if (!voice) return setError('No local English voice available.');
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice;
    line.rate = 0.92;
    speaking.current = line;
    line.onend = () => {
      if (speaking.current === line) stop();
    };
    line.onerror = () => {
      if (speaking.current === line) {
        stop();
        setError('Could not read this step.');
      }
    };
    setError('');
    setActive(true);
    speechSynthesis.speak(line);
  }
  return (
    <>
      <button className="mk-text" onClick={read}>
        {active ? <VolumeX size={17} /> : <Volume2 size={17} />}
        {active ? 'Stop reading' : 'Read aloud'}
      </button>
      {error && <small role="status">{error}</small>}
    </>
  );
}

function Practice({ pattern }: { pattern: Pattern }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button
        className="mk-text"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          try {
            await printPractice(pattern);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Printer size={16} />
        {busy ? 'Preparing…' : 'Practice on scraps'}
      </button>
      {error && <small role="alert">Practice sheet unavailable. Please try again.</small>}
    </>
  );
}

function Browser({
  list,
  pattern,
  state,
  go,
  close,
  selected,
}: {
  list: Lesson[];
  pattern: Pattern;
  state: LessonProgress;
  go: (i: number) => void;
  close: () => void;
  selected: string | null;
}) {
  const [filter, setFilter] = useState('');
  const [piece, setPiece] = useState(selected || '');
  const [copy, setCopy] = useState('');
  const panel = pattern.pieces.find((p) => p.pieceKey === piece);
  const rows = list.flatMap((item, i) => {
    if (piece && !includesPiece(item, piece, copy ? Number(copy) - 1 : undefined)) return [];
    const description = [
      item.title,
      pattern.techPack.assemblySteps[i].instruction,
      ...item.operation.pieces.map(copyLabel),
    ]
      .join(' ')
      .toLowerCase();
    if (
      !filter
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((word) => description.includes(word))
    )
      return [];
    return (
      <button key={item.id} aria-current={i === state.index ? 'step' : undefined} onClick={() => go(i)}>
        <span>{String(i + 1).padStart(2, '0')}</span>
        {item.title}
        {state.checked.includes(item.id) ? (
          <Check size={17} aria-label="Complete" />
        ) : !canTeach(item, state) ? (
          <LockKeyhole size={15} aria-label="Requires preparation" />
        ) : null}
      </button>
    );
  });
  return (
    <StudioSheet title="Browse steps" onClose={close} className="ls-sheet">
      <div className="ls-filter">
        <input
          type="search"
          aria-label="Search instructions"
          placeholder="Find a step, piece or material"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="mk-row">
          <select
            aria-label="Steps by piece"
            value={piece}
            onChange={(e) => {
              setPiece(e.target.value);
              setCopy('');
            }}
          >
            <option value="">All pieces</option>
            {pattern.pieces.map((p) => (
              <option key={p.pieceKey} value={p.pieceKey}>
                {p.name}
              </option>
            ))}
          </select>
          {panel && panel.cutQty > 1 && (
            <select aria-label="Physical copy" value={copy} onChange={(e) => setCopy(e.target.value)}>
              <option value="">All copies</option>
              {Array.from({ length: panel.cutQty }, (_, i) => (
                <option key={i} value={i + 1}>
                  Copy {i + 1}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="ls-results">
        {rows.length ? (
          rows
        ) : (
          <p role="status">No steps match this search. Try all pieces or a shorter phrase.</p>
        )}
      </div>
    </StudioSheet>
  );
}

export function Sew({
  pattern,
  selected,
  workspace,
  onSelect,
  onView3D,
  provider,
  blockers,
  changeLevel,
}: Props) {
  const list = useMemo(() => lessons(pattern), [pattern]);
  const [state, setState] = useState(() => {
    const saved = loadLessons(pattern, workspace, list);
    if (!selected || (saved.index > 0 && list[saved.index] && includesPiece(list[saved.index], selected)))
      return saved;
    const related = list.filter((l) => includesPiece(l, selected));
    const focused = related.filter((l) => l.operation.joins.length || l.windowIndex >= 0);
    const pool = focused.length ? focused : related;
    const target = pool.find((l) => !saved.checked.includes(l.id)) ?? pool[0];
    return changeLesson(list, saved, list.indexOf(target));
  });
  const [privateOnly, setPrivateOnly] = useState(false);
  const [physicalError, setPhysicalError] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [id, setId] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const { index, completed } = state;
  const current = list[index];
  const step = pattern.techPack.assemblySteps[index];
  const diagram = useMemo(() => (step ? sanitizeDiagramSvg(step.diagramSvg) : ''), [step]);
  if (!step || !current) return <p>No sewing steps were recorded for this design.</p>;
  const { operation, windowIndex } = current;
  const join = operation.joins.find((j) => j.id === id) ?? operation.joins[0];
  const window = pocketWindow(pattern);
  const done = completed.includes(index);
  const requires = current.requires.find((key) => !state.checked.includes(key));
  const ready =
    canTeach(current, state) &&
    !((windowIndex >= 0 || current.inspectFaces || current.requires.length) && blockers.length);
  const requiredIndex = list.findIndex((l) => l.id === requires);

  function go(i: number, action: 'visit' | 'toggle' | 'inspect' = 'visit') {
    const next = changeLesson(list, state, i, action);
    if (action === 'toggle' && !done && next.checked.includes(current.id) && windowIndex >= 0) {
      const lining = physical(pattern, workspace).find((p) => p.piece === windowIds.lining && p.copy === 0);
      const updated =
        windowIndex === 0 && !lining
          ? updatePhysical(pattern, windowIds.lining, 0, 'marked', workspace)
          : windowIndex === 2
            ? updatePhysical(pattern, windowIds.lining, 0, 'cut', workspace)
            : windowIndex === 5
              ? updatePhysical(pattern, windowIds.bag, 0, 'sewn', workspace)
              : true;
      setPhysicalError(updated === false);
    }
    setBrowse(false);
    setPrivateOnly(!saveLessons(pattern, workspace, next));
    setState(next);
    if (i !== index) {
      setId('');
      top.current?.parentElement?.scrollTo({ top: 0 });
    }
  }
  return (
    <div ref={top} className="mk-page mk-sew">
      <div className="mk-row">
        <div className="ls-pick">
          <div className="mk-picker">
            <span aria-hidden>
              <ListOrdered size={17} />
              Steps
              <ChevronDown size={14} />
            </span>
            <select aria-label="Sewing step" value={index} onChange={(e) => go(Number(e.target.value))}>
              {list.map((item, i) => (
                <option key={item.id} value={i}>
                  {i + 1}. {item.title}
                  {completed.includes(i) ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </div>
          <IconButton label="Browse steps" onClick={() => setBrowse(true)}>
            <Search size={18} />
          </IconButton>
        </div>
        <div className="mk-picker" title={skillLevels[pattern.proficiencyLevel - 1]}>
          <span aria-hidden>
            <BookOpen size={17} />
            Level {pattern.proficiencyLevel}
            <ChevronDown size={14} />
          </span>
          <select
            aria-label="Instruction detail"
            value={pattern.proficiencyLevel}
            onChange={(e) => changeLevel(Number(e.target.value))}
          >
            {skillLevels.map((name, i) => (
              <option key={i} value={i + 1}>
                {i + 1} · {name.split(' ·')[0]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {browse && <Browser {...{ pattern, list, state, selected, go }} close={() => setBrowse(false)} />}
      <div
        className="mk-steps"
        role="progressbar"
        data-many={list.length > 36 || undefined}
        aria-label="Completed sewing steps"
        aria-valuemin={0}
        aria-valuemax={list.length}
        aria-valuenow={completed.length}
      >
        {list.length > 36 ? (
          <span data-complete style={{ flex: '0 0 ' + (completed.length / list.length) * 100 + '%' }} />
        ) : (
          list.map((item, i) => (
            <span
              key={item.id}
              data-complete={completed.includes(i) || undefined}
              data-current={i === index || undefined}
            />
          ))
        )}
      </div>
      <div className="mk-caption" role="status">
        Step {index + 1} of {list.length} ·{' '}
        {completed.length === list.length ? 'All steps complete' : completed.length + ' complete'}
        {privateOnly ? ' · Session only' : ''}
      </div>
      <h2>{current.title}</h2>
      {physicalError && (
        <p role="alert">The piece status could not be saved. Check this copy in Materials.</p>
      )}
      {current.inspectFaces && !requires && !blockers.length && (
        <section className="ls-lock" data-ready={ready}>
          {!ready && (
            <p>
              <strong>Stop before cutting.</strong> Check the stitching on the front and back. Repair any gaps
              now.
            </p>
          )}
          <label className="mk-check">
            <input type="checkbox" checked={ready} disabled={done} onChange={() => go(index, 'inspect')} />I
            checked both faces. The corners are secure and each stitch line is closed.
          </label>
        </section>
      )}
      {!ready && (requires || blockers.length > 0) && (
        <section className="ls-lock">
          <LockKeyhole size={21} />
          {requiredIndex >= 0 ? (
            <>
              <p>Finish the earlier step before continuing. Keep all layers intact.</p>
              <button className="mk-text" onClick={() => go(requiredIndex)}>
                Step {requiredIndex + 1} · {list[requiredIndex].title}
                <ArrowRight size={17} />
              </button>
            </>
          ) : (
            <p>Check the pieces, markings and print warnings before sewing.</p>
          )}
        </section>
      )}
      {ready && (
        <section className="mk-columns" key={current.id}>
          <div>
            {windowIndex >= 0 && window ? (
              <LessonPlayer>
                {(t) => (
                  <WindowScene
                    spec={window}
                    placement={pattern.draftSpec?.componentDesign?.bomber?.window}
                    stage={windowIndex}
                    t={t}
                  />
                )}
              </LessonPlayer>
            ) : current.inspectFaces ? (
              <LessonPlayer>{(t) => <ClipScene lesson={current} t={t} />}</LessonPlayer>
            ) : join ? (
              <>
                {operation.joins.length > 1 && (
                  <select aria-label="Inspect seam" value={join.id} onChange={(e) => setId(e.target.value)}>
                    {operation.joins.map((j) => (
                      <option key={j.id} value={j.id}>
                        Seam {j.id}
                      </option>
                    ))}
                  </select>
                )}
                <LessonPlayer key={join.id}>
                  {(t) => <JoinScene pattern={pattern} join={join} t={t} />}
                </LessonPlayer>
              </>
            ) : diagram ? (
              <div className="mk-illustration" dangerouslySetInnerHTML={{ __html: diagram }} />
            ) : null}
          </div>
          <div className="mk-instructions">
            <p>{step.instruction}</p>
            <div className="ls-tools">
              <ReadAloud text={step.instruction} />
              {!blockers.length && <Practice pattern={pattern} />}
            </div>
            {operation.pieces.length > 0 && (
              <details open={operation.pieces.length <= 3}>
                <summary>Pieces for this step ({operation.pieces.length})</summary>
                {operation.pieces.map((item) => (
                  <button
                    key={item.piece.pieceKey}
                    className="mk-text"
                    title="Locate in 3D"
                    onClick={() => {
                      onSelect(item.piece.pieceKey);
                      onView3D();
                    }}
                  >
                    <Box size={16} />
                    {copyLabel(item)}
                  </button>
                ))}
              </details>
            )}
            {provider && !blockers.length && (
              <StepQuestion
                key={[index, join?.id, provider, pattern.proficiencyLevel].join('/')}
                pattern={pattern}
                index={index}
                seamId={join?.id}
                service={{ provider, connection: {} }}
              />
            )}
          </div>
        </section>
      )}
      <div className="mk-row mk-navigate">
        <IconButton label="Previous step" disabled={!index} onClick={() => go(index - 1)}>
          <ArrowLeft />
        </IconButton>
        <button
          className={done ? 'mk-text' : 'mk-primary'}
          aria-pressed={done}
          disabled={!ready}
          onClick={() => go(index, 'toggle')}
        >
          {done ? <Undo2 size={16} /> : <Check size={16} />}
          {done ? 'Mark incomplete' : 'Mark complete'}
        </button>
        <IconButton label="Next step" disabled={index === list.length - 1} onClick={() => go(index + 1)}>
          <ArrowRight />
        </IconButton>
      </div>
    </div>
  );
}
