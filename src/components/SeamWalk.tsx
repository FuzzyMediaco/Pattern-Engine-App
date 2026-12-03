import { useEffect, useId, useMemo, useState } from 'react';
import { Pause, Play, Scan, ZoomIn } from 'lucide-react';
import { IconButton } from './StudioControls';
import type { ConstructionJoin, Point2D, UniversalPatternBundle } from '../types/pattern';
import { seamWalk } from '../local/sewingGuide';

export function SeamWalk({ pattern, join }: { pattern: UniversalPatternBundle; join: ConstructionJoin }) {
  const walk = useMemo(() => seamWalk(pattern, join), [pattern, join]);
  const [percent, setPercent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [detailChoice, setDetailChoice] = useState<boolean | null>(null);
  const rangeId = useId();
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const start = performance.now() - percent * 50;
    const tick = (now: number) => {
      const next = Math.min(100, (now - start) / 50);
      setPercent(next);
      if (next >= 100) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // A manual scrub pauses the animation and preserves the new position.
  }, [playing]);
  if (!walk) return <p role="status">The saved seam has no usable stitch path to walk.</p>;
  const sameCopy = walk.a.piece === walk.b.piece && walk.a.copy === walk.b.copy;
  const marking = sameCopy && join.overlay === 'both' && JSON.stringify(join.a) === JSON.stringify(join.b);
  const sides = marking ? [walk.a] : [walk.a, walk.b];
  const label = (side: typeof walk.a) =>
    side.piece.name + ' · copy ' + side.copy + (side.piece.cutOnFold ? ' · shown folded' : '');
  const mm = (n: number) => Number(n.toFixed(1)) + ' mm';
  // Both cut copies share one physical scale. Keep their original outlines
  // stationary while registration markers walk the two actual stitch paths.
  const mirrored = sides.map((side) => side.piece.mirror && side.copy % 2 === 0);
  const detail =
    detailChoice ??
    sides.some((side) => side.length / Math.max(side.piece.widthMm, side.piece.heightMm) < 0.35);
  const windows = sides.map((side, i) => {
    const xs = side.path.map((p) => (mirrored[i] ? side.piece.widthMm - p.x : p.x)),
      ys = side.path.map((p) => p.y);
    return detail
      ? { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
      : { left: 0, right: side.piece.widthMm, top: 0, bottom: side.piece.heightMm };
  });
  const scale = Math.min(
    ...windows.flatMap((r) => [140 / Math.max(1, r.right - r.left), 104 / Math.max(1, r.bottom - r.top)]),
  );
  const offsets = windows.map((r, i) => ({
    x: (marking ? 170 : 85 + 170 * i) - (scale * (r.left + r.right)) / 2,
    y: 68 - (scale * (r.top + r.bottom)) / 2,
  }));
  const project = (p: Point2D, i: number) => ({
    x: offsets[i].x + (mirrored[i] ? sides[i].piece.widthMm - p.x : p.x) * scale,
    y: offsets[i].y + p.y * scale,
  });
  const markers = sides.map((s, i) => project(s.at(percent / 100), i));
  return (
    <div className="sewing-walk">
      <svg
        data-seam-id={join.id}
        data-direction={join.orientation}
        viewBox="0 0 340 140"
        role="img"
        aria-label={'Matched stitch positions for ' + join.id}
      >
        <defs>
          {sides.map((_, i) => (
            <clipPath key={i} id={rangeId + '-side-' + i}>
              <rect x={marking ? 2 : 170 * i + 2} y="2" width={marking ? 336 : 166} height="135" />
            </clipPath>
          ))}
        </defs>
        {sides.map((s, i) => (
          <g key={i} clipPath={`url(#${rangeId}-side-${i})`}>
            <g
              data-piece-key={s.piece.pieceKey}
              data-copy={s.copy}
              transform={`translate(${offsets[i].x} ${offsets[i].y}) scale(${scale}) ${mirrored[i] ? `translate(${s.piece.widthMm} 0) scale(-1 1)` : ''}`}
            >
              <path d={s.piece.seamAllowancePathD} fill="#f6eef2" stroke="#8c7c86" strokeWidth={1 / scale} />
              <path
                d={s.piece.pathD}
                fill="none"
                stroke="#72636d"
                strokeWidth={1 / scale}
                strokeDasharray={`${2 / scale} ${2 / scale}`}
              />
              <polyline
                points={s.path.map((p) => p.x + ',' + p.y).join(' ')}
                stroke={i ? '#226b73' : '#8c3d66'}
                strokeWidth={3 / scale}
                fill="none"
                strokeLinecap="round"
              />
              {s.piece.constructionMarks
                ?.filter(
                  (m) =>
                    m.copy === s.copy - 1 &&
                    [join.id, join.id + ' A', join.id + ' B', join.id + ' start', join.id + ' end'].includes(
                      m.label,
                    ),
                )
                .map((m, j) => (
                  <polyline
                    key={j}
                    points={m.points.map((q) => q.x + ',' + q.y).join(' ')}
                    fill="none"
                    stroke="#302534"
                    strokeWidth={1.6 / scale}
                  >
                    <title>{m.label}</title>
                  </polyline>
                ))}
            </g>
          </g>
        ))}
        {!marking && (
          <line
            x1={markers[0].x}
            y1={markers[0].y}
            x2={markers[1].x}
            y2={markers[1].y}
            stroke="#5a4d55"
            strokeDasharray="3 3"
          />
        )}
        {markers.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="5" fill="white" stroke={i ? '#226b73' : '#8c3d66'} strokeWidth="2" />
            <circle cx={p.x} cy={p.y} r="1.8" fill="#352833" />
          </g>
        ))}
      </svg>
      {sameCopy && !marking && <p>Two views of the same fabric copy.</p>}
      <IconButton
        label={detail ? 'View whole pieces' : 'Inspect stitch edges'}
        className="walk-zoom"
        aria-pressed={detail}
        onClick={() => setDetailChoice(!detail)}
      >
        {detail ? <Scan aria-hidden /> : <ZoomIn aria-hidden />}
      </IconButton>
      <div className="walk-copies">
        {sides.map((s, i) => (
          <div key={i}>
            <strong>{label(s)}</strong>
            <span>{mm(s.length)} stitch line</span>
          </div>
        ))}
      </div>
      <label htmlFor={rangeId}>
        Walk the stitch lines <output>{Math.round(percent)}%</output>
      </label>
      <input
        id={rangeId}
        type="range"
        min="0"
        max="100"
        value={Math.round(percent)}
        onChange={(e) => {
          setPlaying(false);
          setPercent(+e.target.value);
        }}
      />
      <div className="walk-actions">
        <IconButton
          label={playing ? 'Pause' : percent >= 100 ? 'Replay seam walk' : 'Play seam walk'}
          onClick={() => {
            if (!playing && percent >= 100) setPercent(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </IconButton>
        <span>
          {sides.map((s) => mm((s.length * percent) / 100)).join(' / ')}{' '}
          {marking ? 'along marked line' : 'from matched starts'}
        </span>
      </div>
      <p>
        {marking
          ? 'Follow the marked line on this fabric copy.'
          : join.mechanics === 'gather'
            ? 'Distribute the gathers between registration marks.'
            : join.mechanics === 'stretch'
              ? 'Stretch the shorter edge between registration marks.'
              : join.mechanics === 'ease'
                ? 'Distribute the intentional ease between registration marks.'
                : 'Match the two highlighted stitch lines at the moving dots.'}
        {join.insertion ? ' ' + join.insertion : ''}
      </p>
    </div>
  );
}
