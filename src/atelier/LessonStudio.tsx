import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  StepBack,
  StepForward,
  Scissors,
  Search,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { IconButton, StudioSheet } from '../components/StudioControls';
import { StepQuestion } from '../components/StepQuestion';

import { copyLabel } from '../local/sewingGuide';
import { skillLevels } from '../local/skillGuide';
import { windowIds } from '../stitch/jacketWindow';
import { printPractice } from '../stitch/practice';
import { physical, updatePhysical, reportPocket } from '../stitch/progress';
import {
  canTeach,
  changeLesson,
  includesPiece,
  lessons,
  loadLessons,
  saveLessons,
  type Lesson,
  type LessonProgress,
} from '../stitch/lesson';
import type { UniversalPatternBundle as Pattern } from '../types/pattern';
import { swatchResult, type Swatch } from '../stitch/timelineTeaching';
import { LessonScene } from './LessonScene';
import { PracticeStage } from './PracticeStage';
import { paperPlan } from './Worktable';
import { readKitSettings, type KitSettings } from '../stitch/shopping';
import {
  actionNames,
  constructionTimeline,
  copyName,
  copyId,
  type Timeline,
  type ConstructionAction,
  type Copy,
} from '../stitch/timeline';
import {
  actionAt,
  advance,
  captionFor,
  frameAt,
  resumeTime,
  retimeStitch,
  singleStep,
} from '../stitch/playback';
import type { WatchBookmark } from '../stitch/record';
import { guideStepPages } from '../utils/patternExporter';
import { materialGroup } from '../local/materialLayout';

type Props = {
  autoPlay?: boolean;
  onNavigate?: (mode: 'pattern' | 'materials' | 'print') => void;
  pattern: Pattern;
  selected: string | null;
  workspace: string | null | undefined;
  provider: 'openai' | 'anthropic' | null;
  onSelect: (key: string | null) => void;
  onView3D: () => void;
  blockers: string[];
  changeLevel: (level: number) => void;
};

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

const clock = (time: number) => Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
const directions = [0.25, 0.5, 1, 1.5, 2, 3, 4];
const machineLengths = [1, 1.5, 2, 2.5, 3, 3.5, 4, 5];
const textFor = (a: ConstructionAction) =>
  actionNames[a.kind] + (a.join ? ' · ' + a.join.id : a.copies[0] ? ' · ' + copyName(a.copies[0]) : '');
const ActionOptions = memo(function ActionOptions({ timeline }: { timeline: Timeline }) {
  return timeline.actions.map((a, i) => (
    <option value={i} key={a.id}>
      {i + 1}. {textFor(a)}
    </option>
  ));
});
const StepOptions = memo(function StepOptions({ list, completed }: { list: Lesson[]; completed: number[] }) {
  return list.map((l, i) => (
    <option key={l.id} value={i}>
      {i + 1}. {l.title}
      {completed.includes(i) ? ' ✓' : ''}
    </option>
  ));
});

// Speech stays on the device and follows the same event boundary as the
// caption. Seeking or changing direction cancels the previous utterance.
function Coach({
  line,
  speaking,
  event,
  running,
  enabled,
  toggle,
}: {
  line: string;
  speaking: {current: boolean};
  event: string;
  running: boolean;
  enabled: boolean;
  toggle: (value: boolean) => void;
}) {
  const [error, report] = useState('');
  const local = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  useEffect(() => {
    if (!local || !enabled || !running) return;
    // Chromium can populate local voices asynchronously on first use.
    // A cue may outlast the clip. The clock parks at its boundary until
    // the voice finishes, with a watchdog for broken speech engines.
    let phrase: SpeechSynthesisUtterance | undefined, disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    speaking.current = false;
    function finish(message='') {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      speechSynthesis.removeEventListener('voiceschanged', start);
      if (phrase) {
        phrase.onerror = phrase.onend = null;
        if (message) speechSynthesis.cancel();
      }
      speaking.current = false;
      if (message) report(message);
    }
    function start() {
      if (disposed || phrase) return;
      const voice = speechSynthesis.getVoices().find((v) => v.localService && /^en\b/i.test(v.lang));
      if (!voice) return;
      report('');
      clearTimeout(timer);
      speaking.current = true;
      phrase = new SpeechSynthesisUtterance(line);
      phrase.voice = voice;
      phrase.onend = () => finish();
      phrase.onerror = () => finish('Voice unavailable. Follow the captions.');
      timer = setTimeout(()=>finish('Speech timed out. Follow the captions.'), Math.max(10000,line.length*150));
      speechSynthesis.speak(phrase);
    }
    speechSynthesis.addEventListener('voiceschanged',start);
    timer = setTimeout(()=>finish('No English voice is installed on this device.'),1800);
    start();
    return () => {
      if (!disposed) {
        finish();
        if (phrase) speechSynthesis.cancel();
      }
    };
  }, [local, line, event, enabled, running, speaking]);
  if (!local) return null;
  return (
    <>
      <button
        className="mk-text"
        aria-pressed={enabled}
        onClick={() => {
          report('');
          toggle(!enabled);
        }}
      >
        {enabled ? <VolumeX size={16} /> : <Volume2 size={16} />}
        {enabled ? 'Mute coach' : 'Read aloud'}
      </button>
      {error && <small role="status">{error}</small>}
    </>
  );
}

function PracticePdf({ pattern, settings }: { pattern: Pattern; settings: KitSettings }) {
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  return (
    <>
      <button
        className="mk-text"
        disabled={busy}
        onClick={async () => {
          report('');
          setBusy(true);
          try {
            await printPractice(pattern, settings.paper === 'letter' ? 'letter' : 'a4', settings.stock);
          } catch (e) {
            report(e instanceof Error ? e.message : 'Practice sheet unavailable.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Printer size={16} />
        {busy ? 'Preparing…' : 'Practice on scraps'}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

type CopyInfoProps = Pick<Props, 'pattern' | 'onSelect' | 'onNavigate' | 'onView3D'> & {
  timeline: Timeline;
  settings: KitSettings;
  paper: ReturnType<typeof paperPlan>;
  action: ConstructionAction;
  selected: Copy;
  go: (a: ConstructionAction) => void;
};
function CopyInfo({
  pattern,
  timeline,
  settings,
  paper,
  action,
  selected,
  onSelect,
  onView3D,
  onNavigate,
  go,
}: CopyInfoProps) {
  const [pages, show] = useState<number[]>();
  const { piece, copy } = selected;
  const related = timeline.actions.filter((a) => a.copies.some((c) => copyId(c) === copyId(selected)));
  const cuts = related.find((a) => a.kind === 'cut');
  const tileCodes = paper.sheetsFor(piece.pieceKey);
  const seams = related.filter((a) => a.stitches || a.kind === 'hardware');
  const requirements = timeline.actions.filter((a) => action.requires.includes(a.id));
  const page = pages?.[action.lessonIndex];
  useEffect(() => {
    let current = true;
    void guideStepPages(pattern, settings.stock, settings.multiSize)
      .then((nums) => {
        if (current) show(nums);
      })
      .catch(() => {
        if (current) show([]);
      });
    return () => {
      current = false;
    };
  }, [pattern, settings]);
  return (
    <div className="ls-inspect">
      <strong>{copyName(selected)}</strong>
      <p>
        {materialGroup(piece)}
        {piece.materialSpec ? ' · ' + piece.materialSpec : ''} · Copy {copy + 1} of {piece.cutQty}
        {piece.mirror && copy % 2 === 1 ? ' · Mirrored' : ''}
        {piece.cutOnFold ? ' · On fold' : ''}
      </p>
      <p>
        {settings.paper.toUpperCase()} ·{' '}
        {tileCodes.length ? 'Tiles ' + tileCodes.join(', ') : 'Check the print layout'}
        {page ? ' · Kit guide p. ' + page : ''}
      </p>
      <div className="ls-links">
        {cuts && (
          <button className="mk-text" onClick={() => go(cuts)}>
            Cut this copy
          </button>
        )}
        {onNavigate &&
          (['pattern', 'materials', 'print'] as const).map((mode, i) => (
            <button
              className="mk-text"
              key={mode}
              onClick={() => {
                onSelect(piece.pieceKey);
                onNavigate(mode);
              }}
            >
              {['Pattern', 'Supplies', 'Print guide'][i]}
            </button>
          ))}
        <button
          className="mk-text"
          onClick={() => {
            onSelect(piece.pieceKey);
            onView3D();
          }}
        >
          <Box size={15} />
          Locate in 3D
        </button>
      </div>
      {!!seams.length && (
        <select
          aria-label="Seams and fittings for this copy"
          value=""
          onChange={(e) => go(timeline.actions[Number(e.target.value)])}
        >
          <option value="" disabled>
            Jump to a seam or fitting
          </option>
          {seams.map((a) => (
            <option key={a.id} value={a.index}>
              {timeline.list[a.lessonIndex]?.title} · {a.join?.id ?? a.opening?.label ?? actionNames[a.kind]}
            </option>
          ))}
        </select>
      )}
      {!!requirements.length && (
        <div className="ls-links">
          Before this action
          {requirements.map((a) => (
            <button className="mk-text" key={a.id} onClick={() => go(a)}>
              {textFor(a)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function startTime(t: Timeline, saved: LessonProgress, selected: string | null) {
  const resume = resumeTime(t, saved.watch);
  if (
    resume !== undefined &&
    (!selected || actionAt(t, resume).copies.some((c) => c.piece.pieceKey === selected))
  )
    return resume;
  if (selected) {
    const related = t.actions.filter((a) => a.copies.some((c) => c.piece.pieceKey === selected));
    const joins = related.filter((a) => a.join && a.join.a.piece !== a.join.b.piece);
    const pool = joins.length ? joins : related;
    const match = pool.find((a) => !saved.completed.includes(a.lessonIndex)) ?? pool[0];
    if (match) return match.start;
  }
  return saved.index > 0 ? (t.actions.find((a) => a.lessonIndex === saved.index)?.start ?? 0) : 0;
}

function ReachCheck({ temporary, pause }: { temporary?: boolean; pause: () => void }) {
  const [reach,setReach]=useState(''), [wrist,setWrist]=useState('');
  const feedback= reach==='pulls'?
    temporary?'Mark where the sample pulls. Check the shoulder seams and try more ease there before cutting.':'Check for a twisted sleeve or tight lining. Keep the opening accessible and try again.'
    : wrist==='short'||wrist==='long' ?
    temporary?'Mark the desired length with both elbows bent. Measure the change on the sample and try it on both paper pieces.':'Compare both wrist positions and check that the lining hangs freely before closing.'
    : reach&&wrist?'You reported free movement and the intended length. Have a helper check the back hem as you sit.'
    :'These observations stay in this exercise. They do not change the draft.';
  return (
    <details onToggle={e=>{if(e.currentTarget.open)pause()}}>
      <summary>Try it on and check movement</summary>
      <p>Wear the intended layers, including straps or suspenders if worn. Sit, reach across your body and bend both elbows.</p>
      <div className="mk-row">
        <label>
          Seated reach
          <select value={reach} onFocus={pause} onChange={e=>setReach(e.target.value)}>
            <option value="">Check reach</option>
            <option value="free">Moves freely</option>
            <option value="pulls">Pulls</option>
          </select>
        </label>
        <label>
          Sleeve length
          <select value={wrist} onFocus={pause} onChange={e=>setWrist(e.target.value)}>
            <option value="">Check wrist</option>
            <option value="short">Too short</option>
            <option value="long">Too long</option>
            <option value="fits">As intended</option>
          </select>
        </label>
      </div>
      <output aria-live="polite">{feedback}</output>
    </details>
  );
}

function StretchCheck({ target }: { target: Swatch }) {
  const [stretched, extend] = useState(''),
    [released, release] = useState('');
  const result = swatchResult(target, +stretched, +released);
  return (
    <fieldset className="ls-measures">
      <legend>Check a real swatch</legend>
      <p>
        Mark {target.length} mm. Extend to {target.stretched} mm, then release and let the strip rest.
      </p>
      <div className="mk-row">
        <label>
          Stretched (mm)
          <input
            type="number"
            min="1"
            step="0.5"
            value={stretched}
            onChange={(e) => extend(e.target.value)}
          />
        </label>
        <label>
          Released (mm)
          <input
            type="number"
            min="1"
            step="0.5"
            value={released}
            onChange={(e) => release(e.target.value)}
          />
        </label>
      </div>
      <output aria-live="polite">
        {result || 'Enter both readings. This check is local to this exercise.'}
      </output>
    </fieldset>
  );
}

export function Sew(props: Props) {
  if (props.blockers.length)
    return (
      <p className="mk-page" role="status">
        Resolve the draft checks before opening the sewing lesson.
      </p>
    );
  if (!props.pattern.techPack.assemblySteps.length)
    return <p className="mk-page">No sewing steps were recorded for this design.</p>;
  return <Course {...props} />;
}

function Course({
  pattern,
  workspace,
  onSelect,
  onNavigate,
  onView3D,
  changeLevel,
  provider,
  selected,
  autoPlay,
}: Props) {
  const settings = useMemo(() => readKitSettings(pattern, workspace), [pattern, workspace]);
  const [state, setState] = useState(() => loadLessons(pattern, workspace));
  const [stitchMm, changeStitch] = useState(state.watch?.stitchMm ?? 2.5);
  const timeline = useMemo(
    () => constructionTimeline(pattern, { paper: settings.paper, stock: settings.stock, stitchMm }),
    [pattern, settings, stitchMm],
  );
  const paper = useMemo(
    () => paperPlan(pattern, settings.paper, settings.reuseTemplates, settings.multiSize),
    [pattern, settings],
  );
  const { actions, duration, list } = timeline;
  const [delta, setDelta] = useState(0);
  const [time, tick] = useState(() => startTime(timeline, state, selected));
  const [still, reduce] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [direction, run] = useState<0 | 1 | -1>(() => (autoPlay && !still && time < duration ? 1 : 0));
  const [speed, setSpeed] = useState(1);
  const [loop, repeat] = useState(false);
  const [pauseEach, setPauseEach] = useState(false);
  const [voice, speak] = useState(false),
    [reading, read] = useState(false);
  const [practice, tryIt] = useState(false),
    [browse, search] = useState(false);
  const [hit, pick] = useState<{ id: string; copy: Copy }>();
  const [privateOnly, privacy] = useState(false),
    [physicalError, report] = useState(false);
  const position = useRef(time);
  const speaking=useRef(false);
  const view = useRef({ id: state.watch?.id, camera: state.watch?.camera });
  const top = useRef<HTMLDivElement>(null);
  const pose = frameAt(timeline, time);
  const { action: a, cue } = pose;
  const index = a.lessonIndex;
  const current = list[index],
    step = pattern.techPack.assemblySteps[index];
  const done = state.completed.includes(index);
  const ready = current && canTeach(current, state) && !a.incomplete;
  const requires = current?.requires.find((req) => !state.checked.includes(req));
  const requiredIndex = list.findIndex((l) => l.id === requires);
  const selection = hit?.id === a.id ? hit.copy : undefined;
  const caption = captionFor(pose, pattern.proficiencyLevel);
  const warning = [a.warning, cue.hint]
    .filter((s, i, all) => s && all.indexOf(s) === i && !caption.includes(s))
    .join(' ');
  const exercise =
    !!a.tools[0]?.total &&
    !a.incomplete &&
    !a.crossing&&!(a.kind === 'sew' && a.copies.length === 1) &&
    ['pair', 'pin', 'fold', 'clip', 'hand', 'sew'].includes(a.kind);
  const save = useCallback(() => {
    const action = actionAt(timeline, position.current);
    const watch = {
      id: action.id,
      offset: position.current - action.start,
      stitchMm,
      paper: settings.paper,
      camera: view.current.id === action.id ? view.current.camera : undefined,
    };
    const lesson = list[action.lessonIndex];
    const progress = { ...state, cursor: lesson?.id ?? '', watch };
    const stored = saveLessons(pattern, workspace, progress, list);
    privacy(!stored);
  }, [pattern, workspace, list, timeline, state, settings, stitchMm]);
  const persist = useRef(save);
  persist.current = save;
  const pause = useCallback(() => {
    run(0);
    read(false);
  }, []);
  useEffect(() => {
    save();
    if (!direction) return;
    const timer = setInterval(save, 1500);
    return () => clearInterval(timer);
  }, [save, direction, a, direction === 0 ? time : 0]);
  useEffect(() => {
    const away = () => {
      if (document.hidden) {
        pause();
        persist.current();
      }
    };
    const flush = () => persist.current();
    document.addEventListener('visibilitychange', away);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [pause]);
  useEffect(() => {
    if (!direction || still) return;
    let last = performance.now(),
      request = 0;
    function move(now: number) {
      const seconds = Math.max(0, Math.min(0.12, (now - last) * 0.001));
      if (seconds < 1 / 45) {
        request = requestAnimationFrame(move);
        return;
      }
      last = now;
      const result = advance(timeline, position.current, seconds, {
        direction: direction as 1 | -1,
        speed,
        loop,
        pauseEach,
      });
      if (direction === 1 && speaking.current) {
        const active = actionAt(timeline,position.current);
        if (result.time < position.current || result.time >= active.start+active.duration ||
            active.events.some(e=>active.start+e.at>position.current && active.start+e.at<=result.time)) {
          request = requestAnimationFrame(move);
          return;
        }
      }
      position.current = result.time;
      tick(result.time);
      if (result.stopped) return run(0);
      request = requestAnimationFrame(move);
    }
    request = requestAnimationFrame(move);
    return () => cancelAnimationFrame(request);
  }, [direction, still, speed, loop, pauseEach, timeline]);
  function seek(next: number) {
    pause();
    pick(undefined);
    const value = Math.max(0, Math.min(duration, next));
    position.current = value;
    tick(value);
  }
  function play(dir: 1 | -1) {
    if (dir === direction) return pause();
    if (dir === 1 && time >= duration) seek(0);
    if (dir === -1 && time <= 0) seek(duration);
    read(false);
    run(dir);
  }
  function jump(action?: ConstructionAction) {
    if (!action) return;
    seek(action.start);
    search(false);
    top.current?.parentElement?.scrollTo({ top: 0 });
  }
  function go(i: number) {
    jump(actions.find((x) => x.lessonIndex === i));
  }
  function mark(kind: 'toggle' | 'inspect') {
    pause();
    const next = changeLesson(list, state, index, kind);
    if (kind === 'toggle' && !done && next.checked.includes(current.id) && current.windowIndex >= 0) {
      const lining = physical(pattern, workspace).find((r) => r.piece === windowIds.lining && r.copy === 0);
      const status = current.windowIndex;
      const ok =
        status === 0 && !lining
          ? updatePhysical(pattern, windowIds.lining, 0, 'marked', workspace)
          : status === 2
            ? reportPocket(pattern, workspace, 'slit')
            : status === 5
              ? updatePhysical(pattern, windowIds.bag, 0, 'sewn', workspace)
              : true;
      report(!ok);
    }
    setState(next);
  }
  function setLength(length: number) {
    pause();
    const next = constructionTimeline(pattern, {
      paper: settings.paper,
      stock: settings.stock,
      stitchMm: length,
    });
    const action = next.actions.find((x) => x.id === a.id);
    const offset = action?.stitches && a.stitches ? retimeStitch(pose, action.stitches) : pose.offset;
    const value = action ? action.start + Math.min(action.duration - 0.00001, offset) : 0;
    position.current = value;
    tick(value);
    changeStitch(length);
  }
  function selectCopy(c: Copy) {
    pause();
    pick({ copy: c, id: a.id });
  }
  const chapter =
    index >= 0 ? current.title : a.kind === 'finish' ? actionNames.finish : 'Paper & preparation';
  const copies = useMemo(() => [...new Map(a.copies.map((c) => [copyId(c), c])).values()], [a]);
  const next = actions[a.index + 1];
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
            <select
              aria-label="Sewing step"
              value={index < 0 ? (a.kind === 'finish' ? 'finish' : 'start') : index}
              onChange={(e) =>
                e.target.value === 'start'
                  ? jump(actions[0])
                  : e.target.value === 'finish'
                    ? jump(actions.at(-1))
                    : go(+e.target.value)
              }
            >
              <StepOptions list={list} completed={state.completed} />
              <option value="start">Paper & preparation</option>
              <option value="finish">Final inspection</option>
            </select>
          </div>
          <IconButton
            label="Browse steps"
            onClick={() => {
              pause();
              search(true);
            }}
          >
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
            onChange={(e) => {
              pause();
              changeLevel(+e.target.value);
            }}
          >
            {skillLevels.map((name, i) => (
              <option key={i} value={i + 1}>
                {i + 1} · {name.split(' ·')[0]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {browse && (
        <Browser
          {...{ pattern, list, selected, go }}
          state={{ ...state, index }}
          close={() => search(false)}
        />
      )}
      <div className="mk-caption ls-counter">
        {current ? 'Step ' + (index + 1) + ' of ' + list.length + ' · ' : ''}Action {a.index + 1} of{' '}
        {actions.length}
        {' · '}
        {state.completed.length} {state.completed.length===1?'step':'steps'} complete{privateOnly ? ' · Session only' : ''}
      </div>
      <h2>{chapter}</h2>
      <section className="mk-columns">
        <div
          className="ls-player"
          role="group"
          aria-label="Construction playback"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === ' ' && !still) {
              e.preventDefault();
              play(1);
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              seek(singleStep(timeline, time, e.key === 'ArrowLeft' ? -1 : 1));
            }
          }}
        >
          <LessonScene
            {...{ pattern, timeline, paper, pause }}
            playing={!!direction}
            still={still}
            frame={pose}
            adjustmentMm={a.adjustment ? delta : 0}
            selected={selection}
            pick={selectCopy}
            recall={() => (view.current.id === a.id ? view.current.camera : undefined)}
            remember={(camera) => {
              view.current = { id: a.id, camera };
              persist.current();
            }}
          />
          <div className="ls-story">
            <strong>{cue.label}</strong>
            <span>{caption}</span>
            {warning && <span className="ls-warning">{warning}</span>}
          </div>
          {a.adjustment && (
            <fieldset className="ls-measures">
              <legend>Practice on a tracing</legend>
              <label>
                Length change in mm
                <input
                  type="range"
                  aria-label="Length change in mm"
                  min={-a.adjustment.limitMm}
                  max={a.adjustment.limitMm}
                  step={1}
                  value={delta}
                  onFocus={pause}
                  onChange={(e) => {
                    setDelta(+e.target.value);
                    seek(a.start + a.duration * 0.98);
                  }}
                />
              </label>
              <output>
                {delta > 0 ? '+' : ''}
                {delta} mm · Finished length {+(a.adjustment.targetMm + delta).toFixed(2)} mm
              </output>
              <p>
                {delta === 0
                  ? 'Choose a practice change to preview it on both templates.'
                  : delta > 0
                    ? 'Spread the two sections. Insert paper and tape the gap.'
                    : 'Overlap the two sections on the grain line and tape them.'}{' '}
                Repeat on both sides. Print files stay unchanged.
              </p>
            </fieldset>
          )}
          {a.fit && (
            <div className="ls-measures">
              {a.fit.some(m=>/chest|bust/i.test(m.label))&&a.fit.some(m=>/sleeve/i.test(m.label))&&(
                <ReachCheck key={a.id} temporary={a.temporary} pause={pause} />
              )}
              <strong>Check finished measurements</strong>
              {a.fit.map((m, i) => (
                <button
                  key={m.label}
                  className="mk-text"
                  aria-current={pose.cueIndex === i + 1 ? 'step' : undefined}
                  onClick={() => seek(a.start + a.events[i + 1].at + 0.25)}
                >
                  {m.label} · {+m.targetMm.toFixed(2)} mm
                </button>
              ))}
            </div>
          )}
          <div className="ls-clock">
            <input
              type="range"
              min="0"
              max={duration}
              step="any"
              value={time}
              aria-label="Sewing animation position"
              aria-valuetext={clock(time) + ' of ' + clock(duration) + '. ' + actionNames[a.kind]}
              onChange={(e) => seek(+e.target.value)}
            />
            <span className="mk-caption">
              {clock(time)} / {clock(duration)}
            </span>
          </div>
          <div className="ls-controls">
            <IconButton
              label="Replay"
              onClick={() => {
                seek(0);
                if (!still) run(1);
              }}
            >
              <RotateCcw size={16} />
            </IconButton>
            {!still && (
              <IconButton
                label={direction === -1 ? 'Pause reverse' : 'Play backward'}
                onClick={() => play(-1)}
              >
                {direction === -1 ? <Pause /> : <Rewind size={17} />}
              </IconButton>
            )}
            <IconButton
              label="Step backward"
              disabled={!time}
              onClick={() => seek(singleStep(timeline, time, -1))}
            >
              <StepBack size={17} />
            </IconButton>
            {!still && (
              <IconButton label={direction === 1 ? 'Pause' : 'Play'} tone="primary" onClick={() => play(1)}>
                {direction === 1 ? <Pause /> : <Play />}
              </IconButton>
            )}
            <IconButton
              label="Step forward"
              disabled={time >= duration}
              onClick={() => seek(singleStep(timeline, time, 1))}
            >
              <StepForward size={17} />
            </IconButton>
            {!still && (
              <>
                <IconButton label="Loop" aria-pressed={loop} onClick={() => repeat(!loop)}>
                  <Repeat size={16} />
                </IconButton>
                <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
                  {directions.map((n) => (
                    <option key={n} value={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <select
            aria-label="Construction action"
            value={a.index}
            onChange={(e) => jump(actions[+e.target.value])}
          >
            <ActionOptions timeline={timeline} />
          </select>
          <div className="ls-options">
            {!still && (
              <label>
                <input type="checkbox" checked={pauseEach} onChange={(e) => setPauseEach(e.target.checked)} />{' '}
                Pause after each action
              </label>
            )}
            <button
              className="mk-text"
              aria-pressed={still}
              onClick={() => {
                pause();
                reduce(!still);
              }}
            >
              {still ? 'Enable motion' : 'Still view'}
            </button>
          </div>
          <details
            className="ls-fine"
            onToggle={(e) => {
              if (e.currentTarget.open) pause();
            }}
          >
            <summary>
              Scrub this action · {clock(pose.offset)} / {clock(a.duration)}
            </summary>
            <input
              type="range"
              min="0"
              max={a.duration}
              step="any"
              value={pose.offset}
              aria-label="Current action position"
              aria-valuetext={Math.round(pose.f * 100) + ' percent'}
              onChange={(e) => seek(a.start + Math.min(a.duration - 0.00001, +e.target.value))}
            />
          </details>
          {a.stitches && (
            <div className="mk-row ls-meter">
              <span>
                {a.kind === 'hand' ? 'Hand stitch' : 'Needle'} {pose.machine?.count} /{' '}
                {a.stitches.marks.length}
                {a.kind === 'sew' || a.kind === 'baste' ? ' · ' + pose.machine?.event : ''}
                {a.kind === 'baste' && ' · 4 mm'}
              </span>
              {a.kind === 'sew' && (a.fixedStitchMm ? <span>{a.stitches.stitchMm} mm</span> :
                <select
                  aria-label="Stitch length"
                  value={stitchMm}
                  onChange={(e) => setLength(+e.target.value)}
                >
                  {machineLengths.map((n) => (
                    <option key={n} value={n}>
                      {n} mm
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
        <div
          className="mk-instructions"
          onFocusCapture={(e) => {
            if ((e.target as HTMLElement).matches('input,textarea,summary')) pause();
          }}
        >
          {current && !ready && !a.incomplete && (
            <div className="ls-lock">
              {requires ? (
                <>
                  <p>Preview only. Finish the earlier work before sewing this step.</p>
                  {requiredIndex >= 0 && (
                    <button className="mk-text" onClick={() => go(requiredIndex)}>
                      Step {requiredIndex + 1} · {list[requiredIndex].title}
                      <ArrowRight size={15} />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <strong>Stop before cutting.</strong>
                  <label className="mk-check">
                    <input type="checkbox" checked={false} onChange={() => mark('inspect')} />I checked both
                    faces. The corners are secure and each stitch line is closed.
                  </label>
                </>
              )}
            </div>
          )}
          {a.swatch && <StretchCheck key={a.id} target={a.swatch} />}
          {a.help ? (
            <p>{a.help}</p>
          ) : step ? (
            <p>{step.instruction}</p>
          ) : (
            <p>
              {a.kind === 'finish'
                ? 'Check the finished piece against your pattern and note any changes for the next make.'
                : 'Use the ' +
                  settings.paper.toUpperCase() +
                  ' sheets for this project. Check the scale before you assemble the tiles.'}
            </p>
          )}
          <div className="ls-tools">
            <Coach
              speaking={speaking}
              line={[caption, warning].filter(Boolean).join(' ')}
              event={[a.id, pose.cueIndex].join('/')}
              running={!!direction || reading}
              enabled={voice}
              toggle={(on) => {
                speak(on);
                read(on);
              }}
            />
            {exercise && (
              <button
                className="mk-text"
                onClick={() => {
                  pause();
                  tryIt(true);
                }}
              >
                <Scissors size={16} />
                Try this action
              </button>
            )}
            <PracticePdf pattern={pattern} settings={settings} />
          </div>
          {current?.operation.joins.length > 1 && (
            <select
              aria-label="Inspect seam"
              value={a.join?.id ?? ''}
              onChange={(e) =>
                jump(
                  actions.find((x) => x.lessonIndex === index && x.join?.id === e.target.value && x.stitches),
                )
              }
            >
              <option value="" disabled>
                Inspect a seam
              </option>
              {current.operation.joins.map((j) => (
                <option key={j.id} value={j.id}>
                  Seam {j.id}
                </option>
              ))}
            </select>
          )}
          {copies.length > 0 && (
            <div className="ls-parts">
              <strong>{a.face[0].toUpperCase() + a.face.slice(1)}</strong>
              {copies.length > 3 ? (
                <select
                  aria-label="Inspect active copy"
                  value={selection ? copyId(selection) : ''}
                  onChange={(e) => selectCopy(copies.find((c) => copyId(c) === e.target.value)!)}
                >
                  <option value="" disabled>
                    Inspect a copy ({copies.length})
                  </option>
                  {copies.map((c) => (
                    <option key={copyId(c)} value={copyId(c)}>
                      {copyName(c)}
                    </option>
                  ))}
                </select>
              ) : (
                copies.map((c) => (
                  <button
                    className="mk-text"
                    key={copyId(c)}
                    aria-pressed={selection && copyId(c) === copyId(selection)}
                    onClick={() => selectCopy(c)}
                  >
                    <Box size={15} />
                    {copyName(c)}
                  </button>
                ))
              )}
              {selection && (
                <CopyInfo
                  {...{ pattern, onSelect, onNavigate, onView3D, settings, paper, timeline }}
                  action={a}
                  selected={selection}
                  go={jump}
                />
              )}
            </div>
          )}
          <details
            onToggle={(e) => {
              if (e.currentTarget.open) pause();
            }}
          >
            <summary>Transcript & next action</summary>
            {a.events.map((c, i) => (
              <button className="mk-text" key={i} onClick={() => seek(a.start + c.at)}>
                {clock(a.start + c.at)} · {c.text} {c.hint}
              </button>
            ))}
            {next && (
              <button className="mk-text" onClick={() => jump(next)}>
                Next · {textFor(next)}
                <ArrowRight size={16} />
              </button>
            )}
          </details>
          {provider && current && ready && (
            <div onPointerDownCapture={pause}>
              <StepQuestion
                key={[a.id, provider, pattern.proficiencyLevel].join('/')}
                pattern={pattern}
                index={index}
                seamId={a.join?.id}
                service={{ provider, connection: {} }}
              />
            </div>
          )}
          {!!timeline.problems.length && (
            <details className="ls-problems">
              <summary>Incomplete motion · {timeline.problems.length}</summary>
              {timeline.problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </details>
          )}
          {physicalError && <p role="alert">Could not update this copy. Review its record under Supplies.</p>}
        </div>
      </section>
      {practice && <PracticeStage action={a} close={() => tryIt(false)} />}
      <div className="mk-row mk-navigate">
        <IconButton
          label="Previous step"
          disabled={a.index === 0}
          onClick={() =>
            index < 0
              ? jump(a.kind === 'finish' ? actions.at(-2) : actions[a.index - 1])
              : index
                ? go(index - 1)
                : jump(actions[0])
          }
        >
          <ArrowLeft />
        </IconButton>
        {current ? (
          <button
            className={done ? 'mk-text' : 'mk-primary'}
            aria-pressed={done}
            disabled={!ready}
            onClick={() => mark('toggle')}
          >
            {done ? <Undo2 size={16} /> : <Check size={16} />}
            {done ? 'Mark incomplete' : 'Mark complete'}
          </button>
        ) : (
          <button className="mk-primary" onClick={() => (a.kind === 'finish' ? onView3D() : jump(next))}>
            {a.kind === 'finish' ? 'View finished design' : 'Next action'}
          </button>
        )}
        <IconButton
          label="Next step"
          disabled={!next}
          onClick={() =>
            index < 0 ? jump(next) : index === list.length - 1 ? jump(actions.at(-1)) : go(index + 1)
          }
        >
          <ArrowRight />
        </IconButton>
      </div>
    </div>
  );
}
