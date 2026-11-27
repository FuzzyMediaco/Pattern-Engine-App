import { useEffect, useMemo, useState } from 'react';
import type { UniversalPatternBundle } from '../types/pattern';
import { buildStandaloneSvg } from '../utils/patternExporter';
import { compareSvgReference, type SvgReference } from '../local/libraryReference';

export type Reference =
  { kind: 'vector'; vector: SvgReference } | { kind: 'pdf' | 'image'; blob: Blob; name: string };

export async function visualReference(file: File): Promise<Reference> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith('%PDF-'))
    return { kind: 'pdf', blob: file.slice(0, file.size, 'application/pdf'), name: file.name };
  const type = header.startsWith('\x89PNG\r\n\x1a\n')
    ? 'image/png'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? 'image/jpeg'
      : header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP'
        ? 'image/webp'
        : '';
  if (!type)
    throw new Error('Choose a project JSON, a Pattern Engine SVG, a PDF, or a PNG, JPEG or WebP image.');
  return { kind: 'image', blob: file.slice(0, file.size, type), name: file.name };
}

function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) {
      setUrl('');
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

interface Pixel {
  x: number;
  y: number;
}
const separation = (p: Pixel[]) => (p.length === 2 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0);
const control = 'min-h-10 rounded-lg border border-[#DFC6D3] bg-white px-3 text-sm text-[#70384F]';

function RasterMeasure({ url, name }: { url: string; name: string }) {
  const [known, setKnown] = useState('50');
  const [calibration, setCalibration] = useState<Pixel[]>([]);
  const [points, setPoints] = useState<Pixel[]>([]);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const real = Number(known);
  const ratio =
    real > 0 && Number.isFinite(real) && separation(calibration) > 0 ? real / separation(calibration) : null;
  const drawing = (selection: Pixel[], color: string) => (
    <>
      {selection.length === 2 && (
        <line
          x1={selection[0].x}
          y1={selection[0].y}
          x2={selection[1].x}
          y2={selection[1].y}
          stroke={color}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {selection.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={size.width / 110}
          fill={color}
          stroke="white"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </>
  );
  const reset = () => {
    setCalibration([]);
    setPoints([]);
  };
  return (
    <div className="space-y-2">
      <div className="relative bg-white">
        <img
          src={url}
          alt={name}
          className="block h-auto w-full cursor-crosshair"
          onLoad={(e) =>
            setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
          }
          onClick={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect();
            const p = {
              x: ((e.clientX - bounds.left) * size.width) / bounds.width,
              y: ((e.clientY - bounds.top) * size.height) / bounds.height,
            };
            if (!ratio) setCalibration((c) => (c.length === 1 ? [c[0], p] : [p]));
            else setPoints((previous) => (previous.length === 1 ? [previous[0], p] : [p]));
          }}
        />
        <svg
          aria-hidden="true"
          viewBox={'0 0 ' + size.width + ' ' + size.height}
          className="absolute inset-0 h-full w-full pointer-events-none"
        >
          {drawing(calibration, '#115e59')}
          {drawing(points, '#994665')}
        </svg>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Known reference length (mm)
        <input
          aria-label="Known reference length in millimetres"
          type="number"
          min="0.01"
          step="any"
          value={known}
          onChange={(e) => {
            setKnown(e.target.value);
            setPoints([]);
          }}
          className={control + ' w-20'}
        />
      </label>
      <p className="text-sm">
        {ratio
          ? 'Select two points to measure a straight-line distance.'
          : 'Select both ends of a known length on the reference to calibrate it.'}
      </p>
      {ratio && points.length === 2 && (
        <p className="font-semibold">Measured distance · {(separation(points) * ratio).toFixed(1)} mm</p>
      )}
      {calibration.length > 0 && (
        <button type="button" className={control} onClick={reset}>
          Reset ruler
        </button>
      )}
    </div>
  );
}

function ManualReference({
  active,
  reference,
}: {
  active: UniversalPatternBundle;
  reference: Extract<Reference, { blob: Blob }>;
}) {
  const sheet = useMemo(
    () =>
      new Blob([buildStandaloneSvg(active, { multiSize: false, showSeamAllowance: true })], {
        type: 'image/svg+xml',
      }),
    [active],
  );
  const sheetUrl = useObjectUrl(sheet),
    referenceUrl = useObjectUrl(reference.blob);
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Visual comparison · {reference.name}. The active pattern includes a 50 mm calibration square.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <figure className="min-w-0 rounded-lg border border-[#EADFE6] p-2">
          <figcaption className="mb-2 text-sm font-semibold">{active.title}</figcaption>
          {sheetUrl && (
            <img alt="Active pattern sheet at base size" src={sheetUrl} className="w-full bg-white" />
          )}
        </figure>
        <figure className="min-w-0 rounded-lg border border-[#EADFE6] p-2">
          <figcaption className="mb-2 text-sm font-semibold break-words">{reference.name}</figcaption>
          {referenceUrl &&
            (reference.kind === 'pdf' ? (
              <>
                <object
                  data={referenceUrl}
                  type="application/pdf"
                  aria-label="Local reference PDF"
                  className="h-96 w-full"
                >
                  <p className="text-sm">Use your device’s PDF viewer to inspect this reference.</p>
                </object>
                <a
                  href={referenceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block py-2 text-sm underline"
                >
                  Open reference PDF
                </a>
              </>
            ) : (
              <RasterMeasure key={referenceUrl} url={referenceUrl} name={reference.name} />
            ))}
        </figure>
      </div>
    </div>
  );
}

export function ReferenceReview({
  active,
  reference,
  onExport,
}: {
  active: UniversalPatternBundle;
  reference: Reference;
  onExport: (report: unknown) => void;
}) {
  const vector = reference.kind === 'vector' ? reference.vector : null;
  const result = useMemo(() => {
    if (!vector) return null;
    try {
      return { report: compareSvgReference(active, vector) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Unable to compare these outlines.' };
    }
  }, [active, vector]);
  if (reference.kind !== 'vector') return <ManualReference active={active} reference={reference} />;
  if (!result?.report)
    return (
      <p role="alert" className="text-sm">
        {result?.error || 'Unable to compare this drawing.'}
      </p>
    );
  const report = result.report;
  return (
    <div className="space-y-3 text-sm">
      <p className="font-semibold">SVG reference · {report.referenceTitle}</p>
      <p>
        {report.matched.length} matching pieces · {report.added.length} added · {report.removed.length}{' '}
        removed. Compared base stitch outlines at printed scale.
      </p>
      {report.added.length > 0 && <p>Added pieces · {report.added.join(', ')}</p>}
      {report.removed.length > 0 && <p>Removed pieces · {report.removed.join(', ')}</p>}
      <ul className="space-y-1">
        {report.matched.map((p) => (
          <li key={p.pieceKey}>
            {p.name} ·{' '}
            {p.maxOutlineDeviationMm === null
              ? p.status
              : p.maxOutlineDeviationMm + ' mm maximum path deviation'}{' '}
            · {p.pathLengthDeltaMm} mm stitch length change
          </li>
        ))}
      </ul>
      <button type="button" className={control} onClick={() => onExport(report)}>
        Export comparison
      </button>
    </div>
  );
}
