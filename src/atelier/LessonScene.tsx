import { useId, useMemo, useState } from 'react';
import type { ConstructionJoin, Point2D, UniversalPatternBundle as Pattern } from '../types/pattern';
import { seamWalk } from '../local/sewingGuide';
import { windowPractice } from '../stitch/jacketWindow';
import { pocketWindow } from '../stitch/lesson';

const points = (line: Point2D[]) => line.map((p) => p.x + ',' + p.y).join(' ');
const mm = (n: number) => Number(n.toFixed(3)) + ' mm';
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// Use measured path distance for the needle and for the line behind it.
// The order of points carries the direction on a matched, reversed seam.
export function traced(line: Point2D[], t: number) {
  if (line.length < 2) return line;
  const lengths = line.slice(1).map((p, i) => Math.hypot(p.x - line[i].x, p.y - line[i].y));
  let distance = lengths.reduce((sum, l) => sum + l, 0) * clamp(t);
  for (let i = 0; i < lengths.length; i++) {
    if (distance <= lengths[i] && lengths[i] > 0) {
      const f = distance / lengths[i],
        a = line[i],
        b = line[i + 1];
      return [...line.slice(0, i + 1), { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }];
    }
    distance -= lengths[i];
  }
  return line;
}

function Needle({ at }: { at: Point2D }) {
  return (
    <g transform={'translate(' + at.x + ' ' + at.y + ')'}>
      <circle r={5.5} fill="#fff" stroke="#672744" strokeWidth="1.5" />
      <circle r={2.5} fill="#672744" />
      <path d="M1 -1L12 -19Q16 -24 17 -20L1 -1" fill="#fff" stroke="#573249" strokeWidth="1.1" />
    </g>
  );
}

function Fabric({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x2=".9" y2=".45">
        <stop stopColor="#12534f" />
        <stop offset=".27" stopColor="#498777" />
        <stop offset=".65" stopColor="#164c46" />
        <stop offset="1" stopColor="#28665e" />
      </linearGradient>
      <pattern id={id + 'weave'} width="4" height="4" patternUnits="userSpaceOnUse">
        <path d="M0 1H4M2 0V4" stroke="#fff" opacity=".15" strokeWidth=".6" />
      </pattern>
    </defs>
  );
}

const captions = [
  'Baste the organza to the wrong side of the left lining. Leave the opening intact.',
  'Sew one closed rectangle. Pivot at each corner with the needle down.',
  'Open the center, then snip outwards to the four corners. Stop short of the stitches.',
  'Pull the bag through to the back and press the opening flat.',
  'Center the zipper under the opening. Check the slider moves freely.',
  'Lift the lining away. Stitch the pocket bag only.',
];

export function WindowScene({
  spec,
  stage,
  t,
  placement,
}: {
  spec: NonNullable<ReturnType<typeof pocketWindow>>;
  stage: number;
  t: number;
  placement?: { bagWidthMm: number; dropMm: number };
}) {
  const id = useId();
  const [back, setBack] = useState(stage === 0 || stage === 5);
  const paper = useMemo(() => windowPractice(spec), [spec]);
  const w = Math.min((280 * spec.widthMm) / spec.zipMm, (92 * spec.widthMm) / paper.supportHeightMm),
    h = (w * spec.heightMm) / spec.widthMm;
  const x = 180 - w / 2,
    y = (160 - h) / 2;
  const supportW = (paper.supportWidthMm * w) / spec.widthMm,
    supportH = (paper.supportHeightMm * w) / spec.widthMm;
  const x0 = Math.min(...paper.box.map((p) => p.x)),
    y0 = Math.min(...paper.box.map((p) => p.y));
  const transform = (p: Point2D) => ({
    x: x + ((p.x - x0) * w) / spec.widthMm,
    y: y + ((p.y - y0) * w) / spec.widthMm,
  });
  const box = paper.box.map(transform);
  const trail = traced(box, stage === 0 ? 0 : stage === 1 ? t : 1);
  const open = stage === 3 ? t : stage > 3 ? 1 : 0;
  const offset = stage === 0 ? Math.min(18, (124 - supportH) / 2) * (1 - t) : 0;
  const slit = stage === 2 ? 1 : 0;
  const zipWidth = (spec.zipMm * w) / spec.widthMm;
  const edge = '#592b41',
    silk = 'url(#' + id + ')';
  const bag = stage === 5;
  const bagWidth = placement?.bagWidthMm ?? paper.sheetWidthMm;
  const drop = placement?.dropMm ?? bagWidth;
  const reduction = Math.min(212 / bagWidth, 98 / drop);
  const left = 180 - (bagWidth * reduction) / 2,
    right = 360 - left;
  const top = 93 - (drop * reduction) / 2,
    fold = 186 - top;
  const bagLine = [
    { x: left, y: fold },
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: fold },
  ];
  const corner = paper.box[1];
  const diagonal = paper.cuts[2];
  const gap = Math.hypot(diagonal[1].x - corner.x, diagonal[1].y - corner.y);
  const zoom = (p: Point2D) => ({ x: 282 + (p.x - corner.x) * 10, y: 111 + (p.y - corner.y) * 10 });
  return (
    <>
      <svg
        className="ls-graphic"
        viewBox="0 0 360 198"
        role="img"
        aria-label={captions[stage] + ' Teaching view, ' + (back ? 'wrong side' : 'right side')}
      >
        <Fabric id={id} />
        <g textAnchor="middle" fill="#603f4b" fontSize="11" fontWeight="620">
          <text x="180" y="18">
            {mm(spec.widthMm) + ' × ' + mm(spec.heightMm) + ' opening'}
          </text>
          <text x="180" y="187">
            {bag
              ? 'Pocket bag only'
              : (back ? 'Wrong side · organza' : 'Right side · wearer’s left') +
                (stage >= 4 ? ' · ' + mm(spec.zipMm) + ' zip' : '')}
          </text>
        </g>
        {bag ? (
          <g>
            <rect x="42" y="30" width="276" height="134" fill={silk} rx="3" />
            <path d="M42 30L318 30L318 42Q171 52 42 150Z" fill="#bad5c7" />
            <rect
              x={left - 6}
              y={top - 6}
              width={right - left + 12}
              height={fold - top + 6}
              fill="#e4c8a8"
              stroke="#996e5b"
            />
            <rect
              x={left - 6}
              y={top - 6}
              width={right - left + 12}
              height={fold - top + 6}
              fill={'url(#' + id + 'weave)'}
            />
            <polyline points={points(bagLine)} stroke={edge} fill="none" strokeDasharray="3 3" />
            <polyline points={points(traced(bagLine, t))} stroke={edge} fill="none" strokeWidth="2" />
            <text x="180" y={fold - 6} textAnchor="middle" fontSize="10" fontWeight="650" fill={edge}>
              Fold
            </text>
            <Needle at={traced(bagLine, t).at(-1)!} />
          </g>
        ) : (
          <g transform={back ? 'translate(360 0) scale(-1 1)' : undefined}>
            <rect x={15} width="330" y="31" height="124" fill={silk} rx="3" />
            <rect x={15} width="330" y="31" height="124" fill={'url(#' + id + 'weave)'} />
            {(stage > 0 || back) && (
              <g opacity={back ? 1 : 1 - open}>
                <rect
                  x={back ? 180 - supportW / 2 : 34}
                  width={back ? supportW : 292}
                  y={back ? 80 - supportH / 2 + offset : 47}
                  height={back ? supportH : 105}
                  fill={back ? '#bacfc0' : '#ebd1b3'}
                  opacity={back ? 0.72 : 1}
                  stroke={back ? '#e9f4e4' : '#8c6353'}
                />
                {stage === 0 && (
                  <rect
                    x={180 - supportW / 2}
                    y={80 - supportH / 2}
                    width={supportW}
                    height={supportH}
                    stroke="#fff"
                    fill="none"
                    strokeDasharray="4 3"
                  />
                )}
              </g>
            )}
            {stage > 0 && stage <= 3 && (
              <polyline
                points={points(box)}
                stroke={edge}
                strokeDasharray="3 2"
                fill="none"
                strokeWidth="1.1"
              />
            )}
            {stage >= 1 && stage <= 3 && (
              <polyline points={points(trail)} stroke={edge} fill="none" strokeWidth="2" />
            )}
            {stage === 1 && <Needle at={trail.at(-1)!} />}
            {slit === 1 &&
              paper.cuts.map((segment, i) => {
                const line = segment.map(transform);
                // The long center slit takes half the time. Each corner is a separate snip.
                return (
                  <g key={i}>
                    <polyline
                      points={points(line)}
                      stroke="#a72a31"
                      strokeDasharray="2 2"
                      strokeWidth="1.3"
                      fill="none"
                    />
                    <polyline
                      points={points(traced(line, i === 0 ? t * 2 : (t - 0.5) * 8 - (i - 1)))}
                      stroke="#7c1028"
                      strokeWidth="1.8"
                      fill="none"
                    />
                  </g>
                );
              })}
            {open > 0 && (
              <rect
                x={x}
                y={80 - (h * open) / 2}
                width={w}
                height={h * open}
                fill="#18292a"
                stroke="#e3cbad"
                strokeWidth="1.4"
              />
            )}
            {stage === 4 && (
              <g transform={'translate(0 ' + (1 - t) * 44 + ')'}>
                {(back || t < 0.97) && (
                  <rect
                    x={180 - zipWidth / 2}
                    y={77 - h / 2}
                    width={zipWidth}
                    height={h + 6}
                    rx="1"
                    fill="#1a342f"
                  />
                )}
                <path
                  d={'M' + x + ' 80H' + (x + w)}
                  stroke="#d5b271"
                  strokeWidth={Math.min(7, h * 0.72)}
                  strokeDasharray="2 1"
                />
                <rect
                  x={x + 10}
                  y={80 - h * 0.41}
                  width="9"
                  height={h * 0.82}
                  fill="#ce995b"
                  stroke="#634b32"
                  rx="1"
                />
              </g>
            )}
          </g>
        )}
        {slit === 1 && (
          <g>
            <clipPath id={id + 'detail'}>
              <rect x="229" y="99" width="72" height="49" rx="8" />
            </clipPath>
            <rect x="229" y="99" width="72" height="49" rx="8" fill="#fff8ed" stroke="#674a41" />
            <g clipPath={'url(#' + id + 'detail)'}>
              <path d="M229 111H282V148" fill="none" stroke={edge} strokeWidth="2" strokeDasharray="4 1" />
              <polyline points={points(diagonal.map(zoom))} fill="none" stroke="#a72a31" strokeWidth="2.5" />
              <circle cx={zoom(diagonal[1]).x} cy={zoom(diagonal[1]).y} r="2.5" fill="#a72a31" />
            </g>
            <text x="220" y="131" textAnchor="end" fontSize="11" fontWeight="620" fill={edge}>
              {'Stop ' + mm(gap) + ' short'}
            </text>
          </g>
        )}
      </svg>
      <div className="ls-note">
        <span>{captions[stage]}</span>
        {!bag && (
          <button className="mk-text" onClick={() => setBack(!back)}>
            Flip fabric
          </button>
        )}
      </div>
    </>
  );
}

export function JoinScene({ pattern, join, t }: { pattern: Pattern; join: ConstructionJoin; t: number }) {
  const id = useId();
  const walk = useMemo(() => seamWalk(pattern, join), [pattern, join]);
  const [zoom, setZoom] = useState(false);
  if (!walk) return <p role="status">This seam has no measured path. Review the written instruction.</p>;
  const one = join.overlay === 'both' && JSON.stringify(join.a) === JSON.stringify(join.b);
  const sides = one ? [walk.a] : [walk.a, walk.b];
  const width = 360 / sides.length;
  const panels = sides.map(({ piece, path, copy }, i) => {
    const mirror = piece.mirror && copy % 2 === 0;
    const xs = path.map((p) => p.x),
      ys = path.map((p) => p.y);
    const x0 = zoom ? Math.min(...xs) : 0,
      y0 = zoom ? Math.min(...ys) : 0;
    const x1 = zoom ? Math.max(...xs) : piece.widthMm,
      y1 = zoom ? Math.max(...ys) : piece.heightMm;
    const center = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    return {
      cx: (0.5 + i) * width,
      center,
      mirror,
      scale: Math.min((width - 32) / Math.max(1, x1 - x0), 120 / Math.max(1, y1 - y0)),
    };
  });
  const scale = Math.min(...panels.map((p) => p.scale));
  return (
    <>
      <svg
        className="ls-graphic"
        viewBox="0 0 360 198"
        data-seam-id={join.id}
        data-direction={join.orientation}
        role="img"
        aria-label={'Matched stitch positions for ' + join.id}
      >
        <defs>
          {sides.map((_, i) => (
            <clipPath key={i} id={id + i}>
              <rect x={i * width + 4} y="5" width={width - 8} height="153" rx="8" />
            </clipPath>
          ))}
        </defs>
        {sides.map(({ piece, copy, path, length, at }, i) => {
          const { cx, center, mirror } = panels[i];
          const project = (p: Point2D) => ({
            x: cx + (p.x - center.x) * scale * (mirror ? -1 : 1),
            y: 85 + (p.y - center.y) * scale,
          });
          const line = (i && join.orientation === 'opposite' ? [...path].reverse() : path).map(project);
          const color = i ? '#17675a' : '#8c3d66';
          return (
            <g key={i}>
              <g clipPath={'url(#' + id + i + ')'}>
                <g
                  data-piece-key={piece.pieceKey}
                  data-copy={copy}
                  transform={
                    'translate(' +
                    cx +
                    ' 85) scale(' +
                    (mirror ? -scale : scale) +
                    ' ' +
                    scale +
                    ') translate(' +
                    -center.x +
                    ' ' +
                    -center.y +
                    ')'
                  }
                >
                  <path
                    d={piece.seamAllowancePathD}
                    fill={i ? '#bad5c7' : '#ead2da'}
                    stroke={color}
                    strokeWidth={1 / scale}
                  />
                  <path
                    d={piece.pathD}
                    stroke={color}
                    strokeDasharray={3 / scale + ' ' + 3 / scale}
                    strokeWidth={1 / scale}
                    fill="none"
                  />
                  {piece.constructionMarks
                    ?.filter(
                      (m) =>
                        (m.copy == null || m.copy === copy - 1) &&
                        !/clip after sewing|wipe slit|cut only after sewing/i.test(m.label),
                    )
                    .map((m, j) => (
                      <polyline
                        key={j}
                        points={points(m.points)}
                        stroke={color}
                        fill="none"
                        strokeWidth={1 / scale}
                      />
                    ))}
                </g>
                <polyline points={points(line)} stroke={color} strokeWidth="4" opacity=".28" fill="none" />
                <polyline points={points(traced(line, t))} stroke={color} strokeWidth="3" fill="none" />
                {piece.notches.map((notch, j) => (
                  <circle
                    key={j}
                    {...{ cx: project(notch).x, cy: project(notch).y }}
                    r="2.1"
                    fill="#fff"
                    stroke={color}
                  />
                ))}
                <Needle at={project(at(t))} />
              </g>
              <g textAnchor="middle" fontSize="11" fontWeight="620" fill={color}>
                <text x={cx} y="170">
                  {piece.name.length > 23 ? piece.name.slice(0, 21) + '…' : piece.name}
                </text>
                <text x={cx} y="187">
                  {'Copy ' + copy + ' · ' + mm(length)}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
      <div className="ls-note">
        <span>{one ? 'Trace the marked line.' : 'Match the dots as you sew.'}</span>
        <button className="mk-text" onClick={() => setZoom(!zoom)}>
          {zoom ? 'Whole pieces' : 'Zoom seam'}
        </button>
      </div>
    </>
  );
}

// The facing marks already carry the slit directions, including vertical
// ports and square openings without a central straight segment.
export function ClipScene({ lesson, t }: { lesson: import('../stitch/lesson').Lesson; t: number }) {
  const panels = lesson.operation.pieces.flatMap(({ piece }) => {
    const marks = piece.constructionMarks ?? [];
    return Array.from({ length: piece.cutQty }, (_, i) => i).flatMap((copy) => {
      const cuts = marks.filter((m) => m.copy === copy && m.label === 'Cut only after sewing box');
      const box = marks.find(
        (m) => m.copy === copy && m.points.length === 5 && /Exit rectangle|Wipe window/.test(m.label),
      );
      return box && cuts.length >= 4 ? [{ piece, copy, cuts, box }] : [];
    });
  });
  if (!panels.length) return <p>Review the printed facing marks before proceeding.</p>;
  const width = 360 / panels.length;
  return (
    <>
      <svg
        className="ls-graphic"
        viewBox="0 0 360 198"
        role="img"
        aria-label="Clip inside the closed stitching, following the red lines"
      >
        {panels.map(({ piece, copy, cuts, box }, i) => {
          const scale = Math.min((width - 28) / piece.widthMm, 130 / piece.heightMm);
          const cx = (i + 0.5) * width,
            project = (p: Point2D) => ({
              x: cx + scale * (p.x - piece.widthMm / 2),
              y: 84 + scale * (p.y - piece.heightMm / 2),
            });
          return (
            <g key={copy} data-copy={copy + 1} data-piece-key={piece.pieceKey}>
              <path
                d={piece.pathD}
                fill="#bad5c7"
                stroke="#287064"
                strokeWidth={1 / scale}
                transform={
                  'translate(' +
                  cx +
                  ' 84) scale(' +
                  scale +
                  ') translate(' +
                  -piece.widthMm / 2 +
                  ' ' +
                  -piece.heightMm / 2 +
                  ')'
                }
              />
              <polyline
                points={points(box.points.map(project))}
                stroke="#264b45"
                strokeWidth="1.4"
                fill="none"
              />
              {cuts.map((m, j) => {
                const line = m.points.map(project);
                return (
                  <g key={j}>
                    <polyline points={points(line)} stroke="#8c3d66" strokeDasharray="2 2" fill="none" />
                    <polyline
                      points={points(traced(line, (t * panels.length - i) * cuts.length - j))}
                      stroke="#941631"
                      strokeWidth="1.7"
                      fill="none"
                    />
                  </g>
                );
              })}
              <text textAnchor="middle" x={cx} y="177" fill="#3c4742" fontSize="11" fontWeight="620">
                {piece.name + ' · ' + (copy + 1)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="ls-note">Clip each faced opening separately. Stop short of every corner stitch.</div>
    </>
  );
}
