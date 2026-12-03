import { useMemo, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import type { PaperFormat, UniversalPatternBundle } from '../types/pattern';
import { buildStandaloneSvg, downloadTextFile, exportPatternPdf, packPatternPieces, patternPageMap, sheetHeader, sheetRowLabel } from '../utils/patternExporter';
import { PrintStatus } from './PrintStatus';
import { IconButton, StudioSheet } from './StudioControls';

interface Props {
  open: boolean;
  pattern: UniversalPatternBundle;
  packed: ReturnType<typeof packPatternPieces>;
  blockers: string[];
  paperFormat: PaperFormat;
  onPaperFormatChange: (format: PaperFormat) => void;
  multiSize: boolean;
  hasGrades: boolean;
  onMultiSizeChange: (value: boolean) => void;
  showSeamAllowance: boolean;
  onSeamAllowanceChange: (value: boolean) => void;
  showTileGrid: boolean;
  onTileGridChange: (value: boolean) => void;
  onClose: () => void;
}

export function PatternExportSheet({ open, pattern, packed, blockers, paperFormat, onPaperFormatChange, multiSize, hasGrades,
  onMultiSizeChange, showSeamAllowance, onSeamAllowanceChange, showTileGrid, onTileGridChange, onClose }: Props) {
  const [format, setFormat] = useState<'pdf' | 'svg'>('pdf');
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const map = useMemo(() => {
    if (!open || format !== 'pdf') return null;
    const { headerWidth } = sheetHeader(pattern, { multiSize, showSeamAllowance }, packed.totalWidthMm);
    return patternPageMap(packed, paperFormat, headerWidth);
  }, [open, format, pattern, packed, paperFormat, multiSize, showSeamAllowance]);

  async function download() {
    if (exporting || blockers.length) return;
    setExporting(true);
    setMessage('');
    setError('');
    const options = { multiSize, showSeamAllowance };
    try {
      if (format === 'pdf') await exportPatternPdf(pattern, paperFormat, options);
      else {
        const slug = pattern.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
        downloadTextFile(`${slug || 'pattern'}.svg`, buildStandaloneSvg(pattern, options), 'image/svg+xml');
      }
      setMessage(`${format.toUpperCase()} downloaded.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The file could not be exported. Try again.');
    } finally {
      setExporting(false);
    }
  }

  if (!open) return null;
  return (
    <StudioSheet title="Export pattern" onClose={onClose} footer={<>
      <div className="export-feedback">
        {error ? <p role="alert">{error}</p> : <p role="status">{exporting ? 'Preparing your file…' : message || 'Download ' + format.toUpperCase()}</p>}
      </div>
      <IconButton tone="primary" label={format === 'pdf' ? 'Print PDF' : 'Download SVG'} onClick={() => void download()}
        disabled={exporting || blockers.length > 0} aria-busy={exporting} tip="above">
        {exporting ? <LoaderCircle className="studio-spinner" aria-hidden /> : <Download aria-hidden />}
      </IconButton>
    </>}>
      <PrintStatus pattern={pattern} blockers={blockers} />
      <div className="export-settings">
        <label className="studio-field-label">File format
          <select aria-label="File format" value={format} disabled={exporting} onChange={event => { setFormat(event.target.value as 'pdf' | 'svg'); setMessage(''); setError(''); }}>
            <option value="pdf">PDF</option>
            <option value="svg">SVG</option>
          </select>
        </label>
        {format === 'pdf' && <label className="studio-field-label">Paper size
          <select aria-label="Print Paper Format" value={paperFormat} disabled={exporting}
            onChange={event => onPaperFormatChange(event.target.value as PaperFormat)}>
            <option value="letter">US Letter</option>
            <option value="a4">A4 · tiled</option>
            <option value="a0">A0 · plotter</option>
          </select>
        </label>}
        <label className="studio-field-label">Size
          {hasGrades ? <select value={multiSize ? 'nested' : 'single'} disabled={exporting} onChange={event => onMultiSizeChange(event.target.value === 'nested')}>
            <option value="nested">Nested sizes</option>
            <option value="single">{pattern.baseSize}</option>
          </select> : <span className="export-size">{pattern.baseSize}</span>}
        </label>
        <label className="studio-check-row"><input type="checkbox" checked={showSeamAllowance} disabled={exporting}
          onChange={event => onSeamAllowanceChange(event.target.checked)} /> Seam allowance · {pattern.seamAllowanceMm} mm</label>
      </div>
      {map && <details className="studio-disclosure export-map" open>
        <summary>Page map · {map.occupied.size} {map.occupied.size === 1 ? 'pattern sheet' : 'pattern sheets'}</summary>
        <p className="studio-subtle">Print at 100% and measure the 100 mm and 4 in calibration squares before cutting.</p>
        <div className="export-map-scroll">
          <div className="export-map-grid" style={{ gridTemplateColumns: `repeat(${map.cols}, minmax(1.65rem, 1fr))` }} aria-hidden="true">
            {Array.from({ length: map.rows * map.cols }, (_, i) => {
              const code = sheetRowLabel(Math.floor(i / map.cols)) + (i % map.cols + 1);
              return <span key={code} data-occupied={map.occupied.has(code) || undefined}>{map.occupied.has(code) ? code : ''}</span>;
            })}
          </div>
        </div>
        <label className="studio-check-row"><input type="checkbox" checked={showTileGrid} onChange={event => onTileGridChange(event.target.checked)} /> Show page tiles on canvas</label>
      </details>}
    </StudioSheet>
  );
}
