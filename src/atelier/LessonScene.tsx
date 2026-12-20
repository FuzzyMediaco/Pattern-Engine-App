import { useId, useMemo, useState, useLayoutEffect, useRef } from 'react';
import type { ConstructionJoin, Point2D, UniversalPatternBundle as Pattern } from '../types/pattern';
import { seamWalk } from '../local/sewingGuide';
import { windowPractice } from '../stitch/jacketWindow';
import { pocketWindow } from '../stitch/lesson';

import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Hand, ZoomIn, ZoomOut, RotateCcw, Layers } from 'lucide-react';
import { IconButton } from '../components/StudioControls';
import { actionNames, copyId, copyName, type Copy, type Timeline } from '../stitch/timeline';
import { actionPose, type Frame } from '../stitch/playback';
import { cornerStudy, cuffJunction, tabJunction } from './LessonJunctions';
import { cuffStage, tabMachineStage, tabStage } from './LessonLayers';
import type { WatchBookmark } from '../stitch/record';
import { assemblyStage, disposeStage, v, type Stage } from './LessonRig';
import { ringStage, ladderStage } from './LessonFinishes';
import { fusingStage, gradingStage, turningEdgeStage } from './LessonEdges';
import { crossingStage, turnStage } from './LessonAccess';
import { LessonDrive } from './LessonDrive';
import { machineStage } from './MachineStage';
import { paperStage, paperPlan, layoutStage, workStage, swatchStage, adjustmentStage } from './Worktable';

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

type CameraState = NonNullable<WatchBookmark['camera']>;
type Shot = 'work' | 'over' | 'under' | 'assembly' | 'lines';
type SceneProps = {
  pattern: Pattern;
  timeline: Timeline;
  paper: ReturnType<typeof paperPlan>;
  frame: Frame;
  adjustmentMm?: number;
  playing: boolean;
  still: boolean;
  selected?: Copy;
  pause: () => void;
  pick: (c: Copy) => void;
  recall: () => CameraState | undefined;
  remember: (view?: CameraState) => void;
};
function diagram({ pattern, timeline, frame, paper }: SceneProps) {
  const { action: a, progress } = frame;
  const lesson = timeline.list[a.lessonIndex];
  const spec = pocketWindow(pattern);
  if (a.join && !a.fused) return <JoinScene key={a.id} pattern={pattern} join={a.join} t={progress} />;
  if (lesson?.windowIndex >= 0 && spec)
    return (
      <WindowScene
        key={a.id}
        spec={spec}
        stage={lesson.windowIndex}
        placement={pattern.draftSpec?.componentDesign?.bomber?.window}
        t={progress}
      />
    );
  if (a.kind === 'clip' && lesson) return <ClipScene lesson={lesson} t={progress} />;
  if (a.kind === 'calibrate')
    return (
      <svg
        className="ls-graphic"
        viewBox="0 0 240 140"
        role="img"
        aria-label="Check the two printed scale squares"
      >
        <g stroke="#903652" strokeWidth=".6" fill="none">
          <rect x="10" y="10" width="100" height="100" />
          <rect x="128" y="10" width="101.6" height="101.6" />
        </g>
        <g fontSize="9" textAnchor="middle" fill="#453240">
          <text x="60" y="65">
            100 mm
          </text>
          <text x="179" y="65">
            4 inches
          </text>
          <text x="120" y="128">
            Measure the printed copy at 100%
          </text>
        </g>
      </svg>
    );
  if (!a.copies.length) {
    const { w, h, rows, cols, tiles, overlap } = paper;
    return (
      <svg
        className="ls-graphic"
        viewBox={'0 0 ' + cols * w + ' ' + rows * h}
        role="img"
        aria-label="Printed tile positions"
      >
        {tiles.map(({ x, y, code }) => (
          <g key={code} transform={'translate(' + x + ' ' + y + ')'}>
            <rect width={w - overlap} height={h - overlap} stroke="#94345a" strokeWidth={2} fill="#fffbf2" />
            <text x={w / 2} y={h / 2} fontSize={w * 0.25} textAnchor="middle" fill="#533640">
              {code}
            </text>
          </g>
        ))}
      </svg>
    );
  }
  const layout = a.kind === 'layout' ? timeline.layouts[a.layoutIndex!] : undefined;
  const piece = a.copies[0].piece;
  const margin = pattern.seamAllowanceMm + 10;
  return (
    <svg
      className="ls-graphic"
      role="img"
      aria-label={'Measured outline · ' + copyName(a.copies[0])}
      viewBox={[
        -margin,
        -margin,
        (layout?.width ?? piece.widthMm) + 2 * margin,
        (layout?.lengthMm ?? piece.heightMm) + 2 * margin,
      ].join(' ')}
    >
      {layout ? (
        layout.placements.map((c) => (
          <path
            key={copyId(c)}
            transform={'matrix(' + c.transform.join(' ') + ')'}
            d={c.piece.seamAllowancePathD}
            stroke="#723456"
            strokeWidth={2}
            fill="#b7d3ca"
          />
        ))
      ) : (
        <g
          transform={
            a.copies[0].copy % 2 && piece.mirror
              ? 'translate(' + piece.widthMm + ' 0) scale(-1 1)'
              : undefined
          }
        >
          <path d={piece.seamAllowancePathD} stroke="#20574a" fill="#bad5c7" />
          <path d={piece.pathD} stroke="#20574a" strokeDasharray="3 3" fill="none" />
          {a.fused
            ? a.paths[0].map((p, i, stations) => (
                <rect
                  key={i}
                  x={p.x - 19}
                  y={p.y - 28}
                  width={38}
                  height={56}
                  rx={5}
                  fill="#653b30"
                  opacity={i < Math.floor(stations.length * clamp((progress - 0.26) / 0.65)) ? 0.46 : 0.09}
                />
              ))
            : a.paths.map((path, i) => (
                <polyline
                  key={i}
                  points={points(
                    traced(path, i < frame.toolIndex ? 1 : i === frame.toolIndex ? frame.travel : 0),
                  )}
                  stroke="#932650"
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                  fill="none"
                />
              ))}
        </g>
      )}
    </svg>
  );
}

// Keep one WebGL context for the whole course. Stage geometry changes only
// at action boundaries or when the maker swaps the view. Paused poses render
// on demand, including during orbit, resize and context recovery.
const isMachine = (a: Frame['action']) => a.kind === 'sew' || a.kind === 'baste';
export function buildLessonStage(
  pattern: Pattern,
  timeline: Timeline,
  paper: ReturnType<typeof paperPlan>,
  a: Frame['action'],
  shot: Shot = 'work',
  adjustmentMm = 0,
): Stage {
  if (a.kind === 'nest' || a.kind === 'fit') return assemblyStage(pattern, false, a);
  if (shot === 'assembly' || a.kind === 'finish') return assemblyStage(pattern, a.kind !== 'finish');
  if (['calibrate', 'trim', 'tape', 'trace', 'paperCut'].includes(a.kind))
    return paperStage(timeline, a, paper);
  if (a.kind === 'layout') return layoutStage(pattern, timeline, a);
  if (a.access) return turnStage(pattern, a);
  if (a.kind === 'fuse') return fusingStage(pattern, a);
  if (a.grade) return gradingStage(pattern, a);
  if (a.kind === 'roll') return turningEdgeStage(pattern, a);
  if (a.crossing && a.stitches) return crossingStage(pattern, a, shot === 'under');
  if (a.loop) return ringStage(pattern, a);
  if (a.ladder && a.stitches) return ladderStage(pattern, a);
  if (a.kind === 'adjust') return adjustmentStage(a, adjustmentMm);
  if (a.kind === 'swatch') return swatchStage(pattern, a);
  const cuff = cuffJunction(timeline, a);
  if (cuff && a.kind !== 'sew') return cuffStage(pattern, a, cuff);
  const tab = tabJunction(timeline, a);
  if (tab)
    return a.kind === 'sew' ? tabMachineStage(pattern, a, tab, shot === 'under') : tabStage(pattern, a, tab);
  if (isMachine(a) && a.stitches) return machineStage(pattern, a, shot === 'under');
  return workStage(pattern, a);
}
export function LessonScene(props: SceneProps) {
  const { frame, pattern, timeline, paper, selected, pause, recall, remember } = props;
  const a = frame.action;
  const canvas = useRef<HTMLCanvasElement>(null);
  const cuff = useMemo(() => cuffJunction(timeline, a), [timeline, a]);
  const tab = useMemo(() => tabJunction(timeline, a), [timeline, a]);
  const rehearsal = useMemo(() => {
    const hit = cornerStudy(timeline, a);
    if (!hit) return;
    const practice = {
      ...a,
      kind: 'sew' as const,
      face: 'wrong side' as const,
      tools: hit.tools,
      paths: [hit.first, hit.second],
      stitches: hit.stitches,
      duration: hit.stitches.duration,
      temporary: true,
      after: a.before,
    };
    return { practice, degrees: hit.degrees };
  }, [timeline, a]);
  const [ringId, follow] = useState('');
  const [studyId, study] = useState('');
  const [timer, setTimer] = useState(0);
  const [running, run] = useState(false);
  const drill = studyId === a.id && !props.playing ? rehearsal : undefined;
  const [manual, practice] = useState<Frame['action']>();
  const [head, advance] = useState(0);
  const [bobbin, cutaway] = useState(false);
  const driving = manual === a && !props.playing && !!a.stitches;
  useLayoutEffect(() => {
    if (!driving && manual) practice(undefined);
  }, [manual, driving]);
  const lessonPose = drill ? actionPose(drill.practice, timer) : driving ? actionPose(a, head) : frame;
  useLayoutEffect(() => {
    if (!drill) {
      study('');
      run(false);
      return;
    }
    if (!running) return;
    let prior = performance.now(),
      id = 0,
      time = timer;
    const tick = (now: number) => {
      time = Math.min(drill.practice.duration, time + Math.min(0.09, (now - prior) * 0.001));
      setTimer(time);
      prior = now;
      if (time < drill.practice.duration) id = requestAnimationFrame(tick);
      else run(false);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [drill, running]);
  const callbacks = useRef(props);
  callbacks.current = props;
  const api = useRef<{
    set: (s: Stage, shot: Shot, view?: CameraState) => void;
    pose: (frame: Frame, peel: boolean, selected?: Copy) => void;
    zoom: (factor: number) => void;
    clear: () => void;
    save: () => void;
  } | null>(null);
  const [view, change] = useState(() => {
    const restored = recall();
    return {
      action: a.id,
      shot: (restored?.shot ?? (restored?.under ? 'under' : 'work')) as Shot,
      peel: !!restored?.peel,
      reset: 0,
    };
  });
  const same = view.action === a.id;
  const shot = driving ? (bobbin ? 'under' : 'work') : same ? view.shot : 'work';
  const peel = !driving && same && view.peel;
  const around = ringId === a.id && shot === 'work' && a.kind === 'sew' ? cuff : undefined;
  useLayoutEffect(() => {
    if (!around) follow('');
  }, [around]);
  const [unavailable, fail] = useState('');
  const [broken, skip] = useState('');
  const [retry, refresh] = useState(0);

  const error = unavailable || a.incomplete || (broken === a.id ? 'Motion unavailable for this action.' : '');
  const lines = shot === 'lines' || !!error;
  const active = useRef({ shot, peel });
  active.current = { shot, peel };

  useLayoutEffect(() => {
    const el = canvas.current!;
    let renderer: T.WebGLRenderer;
    const lost = (e?: Event) => {
      e?.preventDefault();
      callbacks.current.pause();
      fail('3D unavailable. The measured diagram and controls still work.');
    };
    try {
      const context = el.getContext('webgl2', { antialias: true, alpha: true });
      if (!context) {
        lost();
        return;
      }
      renderer = new T.WebGLRenderer({ canvas: el, context, antialias: true, alpha: true });
    } catch {
      lost();
      return;
    }
    const detail = Math.min(1.5, devicePixelRatio || 1);
    renderer.setPixelRatio(detail);
    let prior = 0,
      slowFrames = 0;
    renderer.setClearColor(0xf3ece4, 0);
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 10000);
    const controls = new OrbitControls(camera, el);
    controls.rotateSpeed = 0.73;
    controls.minZoom = 0.45;
    controls.maxZoom = 8;
    const sun = new T.DirectionalLight(0xfff3df, 2);
    sun.position.set(-0.5, 1, 1.3);
    const edge = new T.DirectionalLight(0xdae9ff, 1.65);
    edge.position.set(0.95, 0.45, -0.8);
    scene.add(sun, edge, new T.HemisphereLight(0xfffdf7, 0xf0d6d0, 1.62));
    let stage: Stage | undefined,
      setting = false,
      visible = true;
    let targets: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[] = [];
    const clear = () => {
      if (stage) disposeStage(stage.root);
      stage = undefined;
      targets = [];
    };
    function render() {
      if (!stage || !visible || setting || document.hidden || !el.clientWidth || !el.clientHeight) return;
      // Retain every penetration and landmark. Scale only the drawing buffer
      // on consistently slow devices and restore full detail for inspection.
      try {
        const now = performance.now();
        const ratio = renderer.getPixelRatio();
        if (callbacks.current.playing) {
          slowFrames = prior && now - prior > 57 ? slowFrames + 1 : 0;
          if (slowFrames >= 4 && ratio > 0.65) {
            renderer.setPixelRatio(Math.max(0.65, ratio * 0.76));
            slowFrames = 0;
          }
          prior = now;
        } else {
          prior = slowFrames = 0;
          if (ratio !== detail) renderer.setPixelRatio(detail);
        }
        renderer.render(scene, camera);
      } catch {
        lost();
      }
    }
    function resize() {
      if (!stage || !el.clientHeight || !el.clientWidth) return;
      const aspect = el.clientWidth / el.clientHeight;
      const half = Math.max(stage.width / aspect, stage.height) * 0.5;
      camera.left = -half * aspect;
      camera.right = half * aspect;
      camera.top = half;
      camera.bottom = -half;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight, false);
      render();
    }
    const dimensions = new ResizeObserver(resize);
    dimensions.observe(el);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) render();
      else if (!el.hidden) callbacks.current.pause();
    });
    visibility.observe(el);
    function save() {
      if (setting || !stage) return;
      if (el.dataset.practice || el.dataset.around) {
        render();
        return;
      }
      callbacks.current.remember({
        eye: camera.position.toArray(),
        at: controls.target.toArray(),
        zoom: camera.zoom,
        shot: active.current.shot,
        under: active.current.shot === 'under',
        peel: active.current.peel,
      });
      render();
    }
    const ray = new T.Raycaster();
    let x = -1000,
      y = -1000;
    const stop = () => {
      run(false);
      callbacks.current.pause();
    };
    function down(e: PointerEvent) {
      stop();
      x = e.clientX;
      y = e.clientY;
    }
    function pick(e: PointerEvent) {
      if (!stage || Math.hypot(e.clientX - x, e.clientY - y) > 5) return;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2((2 * (e.clientX - r.left)) / r.width - 1, 1 - (2 * (e.clientY - r.top)) / r.height),
        camera,
      );
      const hit = ray.intersectObjects(targets, false)[0]?.object;
      if (hit?.userData.copy) callbacks.current.pick(hit.userData.copy);
    }
    controls.addEventListener('start', stop);
    controls.addEventListener('change', save);
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointerup', pick);
    el.addEventListener('webglcontextlost', lost);
    document.addEventListener('visibilitychange', render);
    api.current = {
      clear,
      save,
      set(s, shot, view) {
        clear();
        stage = s;
        scene.add(s.root);
        s.root.traverse((obj) => {
          if (obj instanceof T.Mesh && obj.userData.copy) targets.push(obj);
        });
        const span = Math.max(s.width, s.height);
        camera.near = span * 0.001;
        camera.far = span * 16;
        const eye = shot === 'over' ? v(0, 1, 0.001) : s.eye.clone();
        if (shot === 'under' && !isMachine(callbacks.current.frame.action)) eye.y = -Math.abs(eye.y);
        camera.position.copy(
          eye
            .normalize()
            .multiplyScalar(span * 4)
            .add(s.at),
        );
        camera.zoom = view?.zoom ?? 1;
        controls.target.copy(s.at);
        if (view) {
          camera.position.fromArray(view.eye);
          controls.target.fromArray(view.at);
        }
        setting = true;
        controls.update();
        resize();
        setting = false;
      },
      pose(frame, peel, selected) {
        if (!stage) return;
        stage.update(frame, peel);
        for (const panel of targets) {
          const hit = selected && copyId(panel.userData.copy) === copyId(selected);
          if (hit) panel.material.emissive.set(0x70431d);
          else if (active.current.shot !== 'assembly' && !['nest', 'fit'].includes(frame.action.kind))
            panel.material.emissive.set(0x000000);
        }
        render();
      },
      zoom(factor) {
        camera.zoom = T.MathUtils.clamp(camera.zoom * factor, 0.45, 8);
        camera.updateProjectionMatrix();
        save();
      },
    };
    return () => {
      dimensions.disconnect();
      visibility.disconnect();
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointerup', pick);
      el.removeEventListener('webglcontextlost', lost);
      document.removeEventListener('visibilitychange', render);
      controls.removeEventListener('start', stop);
      controls.removeEventListener('change', save);
      controls.dispose();
      clear();
      renderer.dispose();
      api.current = null;
    };
  }, [retry]);

  useLayoutEffect(() => {
    const viewer = api.current;
    if (!viewer || lines) {
      if (driving) practice(undefined);
      viewer?.clear();
      return;
    }
    try {
      const stage = drill
        ? machineStage(pattern, drill.practice)
        : around
          ? cuffStage(pattern, a, around)
          : buildLessonStage(pattern, timeline, paper, a, shot, props.adjustmentMm);
      // Selecting a preset clears the bookmark even when playback is paused
      // and the parent does not repaint. Read its current value at this point.
      const saved = drill || around || driving ? undefined : callbacks.current.recall();
      const savedShot = saved?.shot ?? (saved?.under ? 'under' : 'work');
      viewer.set(stage, shot, savedShot === shot ? saved : undefined);
      if (shot !== 'work' && !driving) viewer.save();
    } catch {
      skip(a.id);
      callbacks.current.pause();
    }
    return viewer.clear;
  }, [pattern, timeline, paper, a, lines, shot, view.reset, retry, props.adjustmentMm, drill, around, driving]);
  useLayoutEffect(() => {
    if (!lines)
      api.current?.pose(lessonPose, (!drill && peel) || (shot === 'under' && !isMachine(a)), selected);
  }, [lessonPose, lines, peel, shot, selected, a, view.reset, retry, props.adjustmentMm, around]);

  function choose(next: Shot) {
    pause();
    remember();
    skip('');
    change({ action: a.id, shot: next, peel: false, reset: view.reset + 1 });
  }
  return (
    <div className="ls-viewport">
      <div className="ls-screen" data-lines={lines || undefined}>
        <canvas
          key={retry}
          ref={canvas}
          role="img"
          aria-label={actionNames[a.kind] + '. Drag to orbit. Tap fabric to inspect a copy.'}
          data-action={a.id}
          data-kind={a.kind}
          data-needle={lessonPose.machine?.index}
          data-practice={drill ? 'corner' : driving ? 'seam' : undefined}
          data-around={around ? 'cuff' : undefined}
          hidden={lines}
        />
        {lines && diagram(props)}
      </div>
      {error && (
        <div className="mk-caption" role="status">
          {error}
          {unavailable && (
            <button
              className="mk-text"
              onClick={() => {
                fail('');
                refresh((n) => n + 1);
              }}
            >
              Retry 3D
            </button>
          )}
        </div>
      )}
      {!lines && driving && (
        <LessonDrive
          action={a}
          pose={lessonPose}
          seek={advance}
          still={props.still}
          under={shot==='under'}
          changeView={()=>cutaway(!bobbin)}
          close={()=>practice(undefined)}
        />
      )}
      {!unavailable && !a.incomplete && !drill && !driving && (
        <div className="ls-camera">
          <select aria-label="Camera view" value={shot} onChange={(e) => choose(e.target.value as Shot)}>
            <option value="work">{around ? 'Cuff' : isMachine(a) ? 'Needle' : 'Work view'}</option>
            <option value="over">Overhead</option>
            {a.copies.length > 0 && (
              <option value="under">{isMachine(a) ? 'Hook & bobbin' : 'Underside'}</option>
            )}
            {a.copies.length > 0 && !['finish', 'fit', 'nest', 'swatch', 'adjust'].includes(a.kind) && (
              <option value="assembly">Assembly progress</option>
            )}
            <option value="lines">Diagram</option>
          </select>
          <IconButton
            label="Zoom out"
            disabled={lines}
            onClick={() => {
              pause();
              api.current?.zoom(0.8);
            }}
          >
            <ZoomOut size={17} />
          </IconButton>
          <IconButton
            label="Zoom in"
            disabled={lines}
            onClick={() => {
              pause();
              api.current?.zoom(1.25);
            }}
          >
            <ZoomIn size={17} />
          </IconButton>
          {a.copies.length > 0 && (
            <IconButton
              label="Peel layers"
              disabled={lines}
              aria-pressed={peel}
              onClick={() => {
                pause();
                active.current.peel = !peel;
                api.current?.save();
                change({ ...view, action: a.id, shot, peel: !peel });
              }}
            >
              <Layers size={17} />
            </IconButton>
          )}
          <IconButton label="Reset camera" onClick={() => choose('work')}>
            <RotateCcw size={16} />
          </IconButton>
        </div>
      )}
      {!lines && !drill && !driving && isMachine(a) && a.stitches && !!a.copies.length && (
        <button className="mk-text ls-trace-button" type="button" onClick={()=>{
          pause();
          follow('');
          cutaway(false);
          advance(0);
          practice(a);
        }}>
          <Hand size={17}/> Sew this seam yourself
        </button>
      )}
      {!lines && !driving && shot === 'work' && cuff && a.kind === 'sew' && (
        <div className="ls-note">
          {around && <span>Remove each pin before the needle reaches it.</span>}
          <button type="button" className="mk-text" onClick={() => follow(around ? '' : a.id)}>
            {around ? 'Back to needle' : 'Follow stitches around the cuff'}
          </button>
        </div>
      )}
      {!lines && shot === 'work' && cuff && a.kind !== 'sew' && (
        <div className="ls-note">
          {cuff.previousEdge
            ? 'The outer sleeve is already attached. Bring the lining to the free rib edge.'
            : 'Match the underarm and cuff seams. Keep the second rib edge clear.'}{' '}
          Stretch the rib from {mm(cuff.width)} to {mm(cuff.size)}.
          {cuff.previousEdge &&
            cuff.sleeve.piece.fabricZone === 'Lining' &&
            ' The lining is tinted green in this view.'}
        </div>
      )}
      {!lines && shot === 'work' && !drill && tab && a.kind === 'pair' && (
        <div className="ls-note">
          Fold the tab at the tape stop, {mm(tab.depth)} below the waistband seam. Bring the facing down over
          the tape and match the seams.
        </div>
      )}
      {!lines &&
        shot === 'work' && !driving &&
        rehearsal &&
        (drill ? (
          <div className="ls-measures">
            <strong>Scrap rehearsal · {drill.degrees}° corner</strong>
            <div role="status">
              {lessonPose.machine?.pivot
                ? 'Leave the needle down. Raise the foot, turn around the needle and lower the foot.'
                : timer >= drill.practice.duration
                  ? 'Corner complete. Return to the separate seams in your guide.'
                  : 'Follow the traced front and neck corner on two scraps. The garment seams stay separate.'}
            </div>
            <input
              type="range"
              aria-label="Corner rehearsal position"
              min="0"
              max={drill.practice.duration}
              step="any"
              value={timer}
              onChange={(e) => {
                run(false);
                setTimer(+e.target.value);
              }}
            />
            <div className="mk-row">
              <button
                type="button"
                className="mk-text"
                onClick={() => {
                  if (timer >= drill.practice.duration) setTimer(0);
                  run(!running);
                }}
              >
                {running
                  ? 'Pause rehearsal'
                  : timer >= drill.practice.duration
                    ? 'Replay rehearsal'
                    : 'Play rehearsal'}
              </button>
              <button type="button" className="mk-text" onClick={() => study('')}>
                Back to lesson
              </button>
            </div>
          </div>
        ) : (
          <button
            className="mk-text"
            type="button"
            onClick={() => {
              pause();
              study(a.id);
              setTimer(0);
              run(true);
            }}
          >
            Practice the {rehearsal.degrees}° corner on scraps
          </button>
        ))}
    </div>
  );
}
