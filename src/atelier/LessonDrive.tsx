import { useLayoutEffect, useRef, useState, useMemo } from 'react';
import { ArrowRight, RotateCcw, X, FlipVertical, Hand } from 'lucide-react';
import { IconButton } from '../components/StudioControls';
import { upperBound } from '../engineering/stitchMotion';
import { copyName, type ConstructionAction } from '../stitch/timeline';
import type { Frame } from '../stitch/playback';
import { tracingFrame, traceAdvice, traceMove, traceTime, type Slip } from './LessonTrace';

const wheelGuide = {
  lower: 'The foot holds the work steady. Keep fingers clear of the needle.',
  pierce: 'The needle carries the rose thread through the fabric. The cloth stays still.',
  pivot: 'The needle anchors the turn. The foot lifts, the work turns, then the foot comes down.',
  catch: 'As the needle rises, the hook catches a loop of rose thread and carries it around the bobbin.',
  tighten: 'The take-up pulls the rose thread tight around the gold bobbin thread.',
  feed: 'The needle is clear. The feed dogs lift and move the cloth for the next stitch.',
};

type DriveProps = {
  action: ConstructionAction;
  pose: Frame;
  seek: (time: number) => void;
  under: boolean;
  changeView: () => void;
  close: () => void;
  still: boolean;
};

export function LessonDrive({ action, pose, seek, under, changeView, close, still }: DriveProps) {
  const plan = action.stitches!,
    { path, marks, starts, cycle, pivots } = plan;
  const first = action.copies[0],
    crossing = action.crossing;
  const mirrored = !!first.piece.mirror && first.copy % 2 === 1;
  const { transform, box, unit } = useMemo(() => tracingFrame(plan, mirrored), [plan, mirrored]);
  const nextPanel = crossing?.transforms[0];
  const guide = useRef<SVGGElement>(null);
  const rail = useMemo(() => path.points.map((q) => q.x + ',' + q.y).join(' '), [path]);
  const pointer = useRef<number | null>(null);
  const [distance, travel] = useState(0);
  const [turned, turn] = useState(false);
  const [slip, warn] = useState<Slip>();
  const [wheel, study] = useState(false);
  const [cyclePos, rotate] = useState(0);
  const [spinning, spin] = useState(false);
  const ref = useRef({ distance, turned });
  const current = path.at(distance);
  const i = Math.max(0, upperBound(marks, distance) - 1);
  const mark = marks[i];
  const pivot = pivots.has(i);
  const mustTurn = pivot && distance === mark && !turned;
  const complete = distance >= path.total;
  const end = path.at(path.total);
  const duration = cycle + (pivot ? plan.hold : 0);
  const progress = distance / path.total;
  const target = traceTime(plan, distance, turned);
  const from = useRef(0);
  const output = useRef(seek);
  output.current = seek;

  // A rehearsal owns a separate local timer. It never advances the project
  // bookmark, marks a step as sewn or alters the construction timeline.
  useLayoutEffect(() => {
    if (wheel) {
      output.current(starts[i] + cyclePos * (duration - 0.000001));
      return;
    }
    const previous = from.current;
    if (still || previous >= target) {
      output.current((from.current = target));
      return;
    }
    const start = performance.now();
    let id = 0;
    function animate(now: number) {
      const span = Math.min(turned ? 1250 : 145, (target - previous) * 1850);
      const fraction = Math.min(1, Math.max(0, (now - start) / span));
      output.current((from.current = previous + (target - previous) * fraction));
      if (fraction < 1) id = requestAnimationFrame(animate);
    }
    id = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(id);
  }, [target, turned, wheel, cyclePos, starts, i, duration, still]);

  useLayoutEffect(() => {
    if (!wheel || !spinning || still) return;
    const start = performance.now() - cyclePos * 6000;
    let id = 0;
    function animate(now: number) {
      if (document.hidden) {
        spin(false);
        return;
      }
      const next = Math.min(1, (now - start) / 6000);
      rotate(next);
      if (next < 1) id = requestAnimationFrame(animate);
      else spin(false);
    }
    id = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(id);
  }, [spinning, wheel, still]);

  function set(at: number, turned = false) {
    warn(undefined);
    ref.current = { distance: at, turned };
    travel(at);
    turn(turned);
  }
  function next() {
    if (mustTurn) set(distance, true);
    else set(marks[i + 1] ?? path.total);
  }
  function trace(e: React.PointerEvent<SVGSVGElement>, down: boolean) {
    if (!down && pointer.current !== e.pointerId) return;
    if (down && pointer.current !== null) return;
    const { distance, turned } = ref.current;
    const m = guide.current?.getScreenCTM();
    if (!m || distance >= path.total) return;
    const index = upperBound(marks, distance) - 1;
    if (pivots.has(index) && marks[index] === distance && !turned) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const result = traceMove(plan, distance, p, 17 / Math.hypot(m.a, m.b), down);
    if (result.slip) {
      warn(result.slip);
      return;
    }
    if (down) {
      pointer.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    set(result.distance, result.distance === distance && turned);
  }
  const gradientId = 'drive-fill-' + action.index;
  return (
    <div className="ls-drive" role="group" aria-label="Interactive seam rehearsal">
      <div className="ls-drive-head">
        <strong>
          {wheel
            ? 'One stitch in slow motion'
            : copyName(crossing && distance >= crossing.offset ? crossing.to.copies[0] : first)}
        </strong>
        <IconButton
          label="Restart seam rehearsal"
          onClick={() => {
            spin(false);
            rotate(0);
            set(0);
          }}
        >
          <RotateCcw size={16} />
        </IconButton>
        <IconButton label="Exit seam rehearsal" onClick={close}>
          <X size={17} />
        </IconButton>
      </div>
      {wheel ? (
        <>
          <input
            aria-label="Turn the handwheel"
            type="range"
            min="0"
            step=".001"
            max="1"
            value={cyclePos}
            onChange={(e) => {
              spin(false);
              rotate(+e.target.value);
            }}
          />
          <div className="ls-drive-tip" role="status">
            {wheelGuide[pose.machine!.event as keyof typeof wheelGuide]}
          </div>
        </>
      ) : (
        <>
          <svg
            viewBox={box}
            role="slider"
            tabIndex={0}
            aria-label="Follow the seam"
            aria-valuemin={0}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemax={100}
            aria-valuetext={
              Math.round(progress * 100) +
              ' percent. ' +
              (mustTurn ? 'Turn at this corner.' : 'Use right arrow to advance.')
            }
            onPointerDown={(e) => trace(e, true)}
            onPointerMove={(e) => trace(e, false)}
            onLostPointerCapture={() => (pointer.current = null)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                next();
              }
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                set(marks[Math.max(0, distance > mark ? i : i - 1)]);
              }
              if (e.key === 'Home') {
                e.preventDefault();
                set(0);
              }
            }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ad6f85" stopOpacity=".21" />
                <stop offset="1" stopColor="#936daf" stopOpacity=".08" />
              </linearGradient>
            </defs>
            <g ref={guide} transform={transform}>
              <path d={first.piece.seamAllowancePathD} fill={'url(#' + gradientId + ')'} />
              {crossing && nextPanel && (
                <path
                  d={crossing.to.copies[0].piece.seamAllowancePathD}
                  transform={`translate(${nextPanel.x} ${nextPanel.y}) rotate(${(nextPanel.angle * 180) / Math.PI}) scale(1 ${nextPanel.flip})`}
                  fill={'url(#' + gradientId + ')'}
                />
              )}
              <polyline
                points={rail}
                fill="none"
                stroke="currentColor"
                strokeOpacity=".64"
                strokeWidth={unit * 2.1}
                strokeDasharray={unit * 5 + ' ' + unit * 4}
              />
              <polyline
                points={rail}
                fill="none"
                stroke="#348874"
                strokeWidth={unit * 3.1}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={distance + ' ' + (path.total + 1)}
              />
              <rect
                x={end.x - unit * 4}
                y={end.y - unit * 4}
                width={unit * 8}
                height={unit * 8}
                fill="currentColor"
              />
              <g
                transform={
                  'translate(' +
                  current.x +
                  ' ' +
                  current.y +
                  ') rotate(' +
                  (current.angle * 180) / Math.PI +
                  ') scale(' +
                  unit +
                  ')'
                }
              >
                <circle r={17} opacity=".18" fill="#b34570" />
                <circle r={10} fill={complete ? '#287364' : '#a33663'} />
                {!complete && (
                  <path
                    d="M-2 -4L2 0L-2 4"
                    fill="none"
                    stroke="white"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                )}
              </g>
            </g>
          </svg>
          <div className="ls-drive-tip" role="status" data-slip={slip}>
            {complete
              ? 'End mark reached. Raise the needle and foot before moving your work. Practice leaves the lesson unchanged.'
              : mustTurn
                ? 'Hold the needle down. Lift the foot, turn the fabric and lower the foot before continuing.'
                : slip
                  ? traceAdvice[slip]
                  : 'Drag the dot along the dashes. Follow the arrow, stop at each corner and pivot.'}
          </div>
        </>
      )}
      <div className="ls-drive-controls">
        <button
          className="mk-text"
          onClick={() => {
            spin(false);
            study(!wheel);
            rotate(0);
            if (under) changeView();
          }}
        >
          <Hand size={16} />
          {wheel ? 'Trace seam' : 'Handwheel'}
        </button>
        {wheel && (
          <button className="mk-text" onClick={changeView}>
            <FlipVertical size={16} />
            {under ? 'Needle' : 'Bobbin'}
          </button>
        )}
        {wheel ? (
          !still && (
            <button
              className="mk-text"
              onClick={() => {
                if (cyclePos >= 1) rotate(0);
                spin(!spinning);
              }}
            >
              {spinning ? 'Pause' : 'Slow stitch'}
            </button>
          )
        ) : (
          <button className="mk-text" onClick={complete ? close : next}>
            {mustTurn ? 'Pivot' : complete ? 'Done' : 'One stitch'}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
