import { X } from 'lucide-react';
import mark from '../../brand/pattern-engine/icon-primary.svg?raw';
import { IconButton } from './StudioControls';

export function PatternMark({ animated = false }: { animated?: boolean }) {
  // Use the approved source artwork so the individual curls can move together.
  return <span className={animated ? 'pattern-mark pattern-mark-in-motion' : 'pattern-mark'} aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: mark }} />;
}

export function PatternLoading({ title, stage, onCancel }: { title: string; stage?: string; onCancel?: () => void }) {
  return (
    <div className="pattern-loading">
      <PatternMark animated />
      <div role="status" aria-live="polite">
        <h2>{title}</h2>
        {stage && <p>{stage}</p>}
      </div>
      {onCancel && <IconButton label="Cancel drafting" onClick={onCancel}><X size={20} aria-hidden /></IconButton>}
    </div>
  );
}
