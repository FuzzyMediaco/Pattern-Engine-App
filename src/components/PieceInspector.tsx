import { X } from 'lucide-react';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import { IconButton } from './StudioControls';

interface Props {
  pattern: UniversalPatternBundle;
  selected: PatternPiece;
  highlighted: boolean;
  multiSize: boolean;
  onSelect: (key: string | null) => void;
}

export function PieceInspector({ pattern, selected, highlighted, multiSize, onSelect }: Props) {
  const seams = pattern.validation.seamParityChecks;
  return (
    <div className="piece-inspector">
      <div className="piece-inspector-title">
        <h3>{selected.name}</h3>
        {highlighted && <IconButton label="Clear highlight" onClick={() => onSelect(null)}><X aria-hidden /></IconButton>}
      </div>
      <p className="piece-dimensions">{Math.round(selected.widthMm)} × {Math.round(selected.heightMm)} mm</p>
      <p className="studio-subtle">{selected.fabricZone} · Cut {selected.cutQty}{selected.cutOnFold ? ' on fold' : ''} · {selected.notches.length} notches</p>
      {selected.sewingNotes && <p className="studio-subtle">{selected.sewingNotes}</p>}
      <label className="studio-field-label">Pieces ({pattern.pieces.length})
        <select value={selected.pieceKey} onChange={event => onSelect(event.target.value)}>
          {pattern.pieces.map(piece => <option value={piece.pieceKey} key={piece.pieceKey}>{piece.name} ×{piece.cutQty}</option>)}
        </select>
      </label>
      {selected.geometry && <details className="studio-disclosure">
        <summary>Inspect seam lengths</summary>
        <ul className="inspector-seams">{seams.filter(seam => [seam.pieceA, seam.pieceB].includes(selected.name)).map((seam, index) => (
          <li key={index}>{seam.edgeA} · {seam.lengthAMm} / {seam.lengthBMm} mm · {seam.status === 'pass' ? 'Matched' : 'Review seam'}</li>
        ))}</ul>
      </details>}
      <details className="studio-disclosure">
        <summary>All seam length checks · {seams.length}</summary>
        {seams.length ? <ul className="inspector-seams">{seams.map((seam, index) => <li key={index}>
          <strong>{seam.pieceA} ({seam.edgeA}) ↔ {seam.pieceB} ({seam.edgeB})</strong>
          <span>{seam.lengthAMm} / {seam.lengthBMm} mm · Δ {seam.deltaMm} mm ({seam.status})</span>
        </li>)}</ul> : <p className="studio-subtle">{pattern.validation.summaryNotes[0] || 'No seam pairs measured.'}</p>}
      </details>
      {multiSize && selected.gradedContours.length > 0 && <details className="studio-disclosure">
        <summary>Nested size key</summary>
        <ul className="inspector-seams">{selected.gradedContours.map(contour => <li key={contour.sizeLabel}>
          <span className="grade-sample" style={{ borderColor: contour.strokeColor, borderStyle: contour.dashArray === 'none' ? 'solid' : 'dashed' }} /> {contour.sizeLabel}
        </li>)}</ul>
      </details>}
      {pattern.driveReferencesUsed.length > 0 && <details className="studio-disclosure">
        <summary>Pattern references</summary>
        <p className="studio-subtle">{pattern.driveReferencesUsed.slice(0, 4).join(' · ')}</p>
      </details>}
    </div>
  );
}
