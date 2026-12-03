import { useEffect, useRef, useState } from 'react';
import { Check, Trash2, Undo2 } from 'lucide-react';
import { IconButton } from './StudioControls';
import type { Geometry, Point } from '../local/developable/geometry';
import type { UnitSystem } from '../types/pattern';
import { singleLength } from '../local/intakeDimensions';

export default function OutlineSketch({ units, onApply }: { units: UnitSystem; onApply: (geometry: Geometry) => void }) {
  const [points, setPoints] = useState<Point[]>([]);
  const [image, setImage] = useState<string>();
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [error, setError] = useState('');
  const canvas = useRef<SVGSVGElement>(null);
  useEffect(() => {
    return () => { if (image) URL.revokeObjectURL(image); };
  }, [image]);
  const control = 'min-h-11 rounded-lg border border-edge bg-paper px-2 text-sm text-ink';
  return <details className="space-y-2">
    <summary className="min-h-11 cursor-pointer py-3 text-sm">Sketch or trace a flat outline</summary>
    <p className="text-sm text-muted">Tap the corners in perimeter order. Enter the real finished width and height of the traced shape. Use a straight-on image to judge proportions.</p>
    <input aria-label="Reference image for tracing" className={control + ' w-full py-2'} type="file"
      accept="image/jpeg,image/png,image/webp" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (file && /^(image\/jpeg|image\/png|image\/webp)$/.test(file.type) && file.size <= 20 * 1024 * 1024) {
          setImage(URL.createObjectURL(file));
          setPoints([]);
          setError('');
        } else if (file) setError('Choose a JPEG, PNG or WebP under 20 MB.');
      }} />
    <div className="relative aspect-square overflow-hidden rounded-lg border border-edge bg-tinted">
      {image && <img className="absolute h-full w-full object-contain" src={image} alt="Local reference for tracing" />}
      <svg ref={canvas} role="img" aria-label="Sketch surface, coordinates can also be entered in the outline data editor" viewBox="0 0 300 300"
        className="absolute h-full w-full cursor-crosshair" onClick={event => {
          if (!canvas.current || points.length >= 80) return;
          const matrix = canvas.current.getScreenCTM();
          if (!matrix) return;
          const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
          setPoints([...points, { x: p.x, y: p.y }]);
        }}>
        <polyline points={points.map(p => p.x + ',' + p.y).join(' ')} fill="none" stroke="#994665" strokeWidth={2.5} />
        {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={3.5} fill="#994665" stroke="white" />)}
      </svg>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-sm">Known width ({units})<input className={control + ' w-full'} inputMode="decimal" value={width} onChange={e => setWidth(e.currentTarget.value)} /></label>
      <label className="text-sm">Known height ({units})<input className={control + ' w-full'} inputMode="decimal" value={height} onChange={e => setHeight(e.currentTarget.value)} /></label>
    </div>
    <div className="flex flex-wrap gap-2">
      <IconButton label="Remove last point" disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}><Undo2 aria-hidden /></IconButton>
      <IconButton label="Clear sketch" disabled={!points.length && !image} onClick={() => { setPoints([]); setImage(undefined); }}><Trash2 aria-hidden /></IconButton>
      <IconButton label="Use measured outline" tone="primary" onClick={() => {
        const w = singleLength(width, units), h = singleLength(height, units);
        if (!w || !h || w < 10 || h < 10 || w > 3500 || h > 3500 || points.length < 3) {
          setError('Mark at least three corners and enter two real dimensions between 10 and 3500 mm.');
          return;
        }
        const xs = points.map(p => p.x), ys = points.map(p => p.y);
        const x = Math.min(...xs), y = Math.min(...ys), dx = Math.max(...xs) - x, dy = Math.max(...ys) - y;
        if (dx < 1 || dy < 1) {
          setError('Trace an outline with both width and height.');
          return;
        }
        const scaled = points.map(p => ({ x: (p.x-x)*w/dx, y: (p.y-y)*h/dy }));
        const edges = [...scaled.slice(1), scaled[0]].map((to, i) => ({ kind: 'line' as const, id: 'edge' + (i+1), to }));
        onApply({ version: 1, start: scaled[0], edges });
        setError('');
      }}><Check aria-hidden /></IconButton>
    </div>
    {error && <p role="alert" className="text-sm">{error}</p>}
  </details>;
}
