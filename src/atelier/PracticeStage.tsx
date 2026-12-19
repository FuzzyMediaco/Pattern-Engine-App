import { useRef, useState } from 'react';
import { RotateCw, Undo2 } from 'lucide-react';
import { StudioSheet } from '../components/StudioControls';
import { actionNames, copyName, type ConstructionAction } from '../stitch/timeline';
import {
  inspectAttempt,
  practiceLine,
  practiceMarks,
  practiceSetup,
  type Attempt,
  type Correction,
} from '../stitch/rehearsal';
import type { Point2D } from '../types/pattern';

const points = (path: Point2D[]) => path.map((p) => p.x + ',' + p.y).join(' ');

export function PracticeStage({ action: a, close }: { action: ConstructionAction; close: () => void }) {
  const clip = a.kind === 'clip',
    fold = a.kind === 'fold';
  const [attempt, tryMove] = useState(() => practiceSetup(a));
  const [result, report] = useState<Correction | null>();
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; pointer: number } | null>(null);
  const patch = (change: Partial<Attempt>) => {
    tryMove((v) => ({ ...v, ...change }));
    report(undefined);
  };
  const samples = practiceMarks(a);
  const path = clip ? a.paths.at(-1)! : a.paths[0];
  const spanX = path.map((q) => q.x),
    spanY = path.map((q) => q.y);
  const x = (Math.max(...spanX) + Math.min(...spanX)) / 2;
  const y = (Math.max(...spanY) + Math.min(...spanY)) / 2;
  const w = Math.max(clip ? 18 : 75, Math.max(...spanX) - Math.min(...spanX) + 30);
  const h = Math.max(clip ? 15 : 70, Math.max(...spanY) - Math.min(...spanY) + 25);
  const unit = Math.max(w / 360, h / 190);
  const moving = !clip && a.join && a.copies.length > 1 ? 1 : 0;
  const offset =
    'translate(' +
    attempt.x +
    ' ' +
    attempt.y +
    ') rotate(' +
    (attempt.rotation + (attempt.reversed ? 180 : 0)) +
    ' ' +
    x +
    ' ' +
    y +
    ')';
  const checked = result === null;
  const lines = practiceLine(a, attempt);
  return (
    <StudioSheet className="ls-sheet ls-exercise" title={'Practice · ' + actionNames[a.kind]} onClose={close}>
      <p>
        {a.copies
          .slice(0, moving + 1)
          .map(copyName)
          .join(' + ')}
      </p>
      <p className="mk-caption">
        {clip
          ? 'Follow the last diagonal to its printed stop.'
          : fold
            ? 'Fold on the marked line.'
            : 'Match the circle, notches and square. Pin the marks. Keep coral edges open.'}
      </p>
      <svg
        className="ls-mat"
        viewBox={[x - w / 2, y - h / 2, w, h].join(' ')}
        role="img"
        aria-label="Move the fabric by dragging, using arrow keys or changing the offsets below"
        tabIndex={0}
        onKeyDown={(e) => {
          const keys: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          };
          if (!keys[e.key]) return;
          e.preventDefault();
          const [dx, dy] = keys[e.key];
          patch({ x: attempt.x + dx, y: attempt.y + dy, pinned: false });
        }}
        onPointerDown={(e) => {
          const m = e.currentTarget.getScreenCTM();
          if (!m) return;
          const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
          drag.current = { x: q.x, y: q.y, tx: attempt.x, ty: attempt.y, pointer: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current,
            m = e.currentTarget.getScreenCTM();
          if (!d || !m || d.pointer !== e.pointerId) return;
          const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
          patch({
            x: Math.round((d.tx + q.x - d.x) * 10) / 10,
            y: Math.round((d.ty + q.y - d.y) * 10) / 10,
            pinned: false,
          });
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        {a.copies.slice(0, moving + 1).map(({ piece, copy }, i) => {
          const anchor = a.tools[0].at(0),
            tool = a.tools[i],
            origin = tool.at(0);
          const closed = origin.x === tool.points.at(-1)!.x && origin.y === tool.points.at(-1)!.y;
          const reverse =
            i === 1 &&
            !!(piece.mirror && copy % 2 === 1) !== (attempt.face === 'right sides together' && !closed);
          const dir = reverse ? Math.PI - origin.angle : origin.angle;
          const rot = ((anchor.angle - dir) * 180) / Math.PI;
          const align =
            'translate(' +
            anchor.x +
            ' ' +
            anchor.y +
            ') rotate(' +
            rot +
            ') scale(' +
            (reverse ? -1 : 1) +
            ' 1) translate(' +
            -origin.x +
            ' ' +
            -origin.y +
            ')';
          const fill = i === moving ? (attempt.face === a.face ? '#518777' : '#a76b84') : '#ecd9b0';
          const dots = clip ? [path[0], path.at(-1)!] : samples[i];
          return (
            <g key={i} transform={(i === moving ? offset + ' ' : '') + align}>
              <path
                d={piece.seamAllowancePathD}
                fill={fill}
                fillOpacity=".64"
                stroke="#3d574c"
                strokeWidth={unit}
              />
              <polyline
                points={points(clip ? path : tool.points)}
                stroke={i === moving ? '#f7f7e4' : '#55434a'}
                strokeWidth={3 * unit}
                strokeDasharray={5 * unit + ' ' + 3 * unit}
                fill="none"
              />
              {a.protectedEdges
                .filter((e) => e.copy.copy === copy && e.copy.piece.pieceKey === piece.pieceKey)
                .map((e, j) => (
                  <polyline
                    key={j}
                    points={points(e.path)}
                    fill="none"
                    stroke="#c43824"
                    strokeWidth={(attempt.mouth ? 6 : 2) * unit}
                  />
                ))}
              {dots.map((p, j) =>
                j === dots.length - 1 ? (
                  <rect
                    key={j}
                    x={p.x - 3 * unit}
                    y={p.y - 3 * unit}
                    width={6 * unit}
                    height={6 * unit}
                    fill="#fef6d6"
                    stroke="#452531"
                    strokeWidth={unit}
                  />
                ) : (
                  <circle
                    key={j}
                    cx={p.x}
                    cy={p.y}
                    r={unit * (i === moving ? 3 : 5)}
                    fill={attempt.pinned ? '#e7a039' : '#fff5d6'}
                    stroke="#502537"
                    strokeWidth={unit}
                  />
                ),
              )}
            </g>
          );
        })}
        {fold && (
          <polygon
            points={points([
              path[0],
              path.at(-1)!,
              ...lines
                .slice()
                .reverse()
                .map((q) => ({ ...q, y: q.y + (attempt.fold === 'under' ? 1 : -1) * unit * 10 })),
            ])}
            fill="#fbdd91"
            opacity=".63"
          />
        )}
        <polyline
          points={points(lines)}
          stroke={checked ? '#0e503a' : '#782548'}
          strokeWidth={unit * 1.9}
          fill="none"
        />
      </svg>
      <div className="ls-numbers">
        <label>
          Fabric faces
          <select
            value={attempt.face}
            onChange={(e) => patch({ face: e.target.value as Attempt['face'], pinned: false })}
          >
            {['right sides together', 'wrong sides together', 'right side', 'wrong side'].map((face) => (
              <option key={face}>{face}</option>
            ))}
          </select>
        </label>
        <label>
          Fold
          <select value={attempt.fold} onChange={(e) => patch({ fold: e.target.value as Attempt['fold'] })}>
            <option value="under">Under</option>
            <option value="over">Out</option>
          </select>
        </label>
        {(
          [
            'x',
            'y',
            ...(clip
              ? ['clipExtension']
              : [...(a.allowanceMm !== undefined ? ['allowance'] : []), ...(fold ? [] : ['start', 'stop'])]),
          ] as const
        ).map((id) => {
          const key = id as 'x' | 'y' | 'allowance' | 'start' | 'stop' | 'clipExtension';
          const label = {
            x: 'Across',
            y: 'Down',
            allowance: 'Allowance',
            start: 'Start offset',
            stop: 'Stop offset',
            clipExtension: 'Extra clip',
          }[key];
          return (
            <label key={key}>
              {label} (mm)
              <input
                type="number"
                step=".25"
                value={attempt[key]}
                onChange={(e) => patch({ [key]: +e.target.value })}
              />
            </label>
          );
        })}
      </div>
      <div className="ls-links">
        <button
          className="mk-text"
          onClick={() => patch({ rotation: (attempt.rotation + 90) % 360, pinned: false })}
        >
          <RotateCw size={16} />
          Rotate · {attempt.rotation}°
        </button>
        {!clip && (
          <button
            className="mk-text"
            aria-pressed={attempt.reversed}
            onClick={() => patch({ reversed: !attempt.reversed, pinned: false })}
          >
            Reverse ends
          </button>
        )}
        {!clip && !fold && (
          <button
            className="mk-text"
            aria-pressed={attempt.pinned}
            onClick={() => patch({ pinned: !attempt.pinned })}
          >
            {attempt.pinned ? 'Unpin' : 'Pin marks'}
          </button>
        )}
        {!clip && !!a.protectedEdges.length && (
          <label>
            <input
              type="checkbox"
              checked={attempt.mouth}
              onChange={(e) => patch({ mouth: e.target.checked })}
            />{' '}
            Stitch across {a.protectedEdges[0].label}
          </label>
        )}
      </div>
      <div role="status">
        {result ? (
          <div className="ls-feedback">
            <strong>{result.message}</strong> {result.consequence} {result.fix}
            <button className="mk-text" onClick={() => patch(result.patch)}>
              Apply correction
            </button>
          </div>
        ) : checked ? (
          <p className="ls-feedback">
            The marks agree. Check the same points on a scrap before using the project fabric.
          </p>
        ) : null}
      </div>
      <div className="mk-row">
        <button className="mk-text" onClick={() => patch(practiceSetup(a))}>
          <Undo2 size={15} />
          Reset
        </button>
        <button className="mk-primary" onClick={() => report(inspectAttempt(a, attempt) ?? null)}>
          {clip ? 'Try clip' : fold ? 'Check fold' : 'Try stitching'}
        </button>
      </div>
    </StudioSheet>
  );
}
