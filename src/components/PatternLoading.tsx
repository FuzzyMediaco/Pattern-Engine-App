import {useId} from 'react';
import { X } from 'lucide-react';
import mark from '../../brand/pattern-engine/icon-primary.svg?raw';
import { IconButton } from './StudioControls';

// Follow the original octopus's calligraphic strokes with broad nibs. The
// masks expose the approved filled artwork, including its tapered ends.
const strokes = [
  'M227 897 C121 771 216 638 365 687 C468 724 557 678 475 558 C359 380 495 237 636 248 C809 254 871 455 751 587 C620 732 490 837 504 943 C514 1068 732 1042 684 803',
  'M941 919 C878 892 805 833 747 770 C879 670 998 635 1055 751 Q1094 809 1008 906',
  'M502 761 Q437 853 329 881 L278 914',
];
const outlines = Array.from(mark.matchAll(/<path d="([^"]+)"/g), match => match[1]);

export function PatternMark({ animated = false, intro = false }: { animated?: boolean; intro?: boolean }) {
  const id = useId();
  const motion = animated || intro;
  return <span className={'pattern-mark' + (animated ? ' pattern-mark-in-motion' : intro ? ' pattern-mark-intro' : '')} aria-hidden="true">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--silk-plum)"/><stop offset=".56" stopColor="var(--silk-rose)"/>
          <stop offset="1" stopColor="var(--silk-iris)"/>
        </linearGradient>
        {motion && strokes.map((d,i)=><mask key={i} id={id+'-'+i} maskUnits="userSpaceOnUse" x="0" y="0" width="1270" height="1280">
          <path d={d} pathLength="1" className={'nib-'+i} fill="none" stroke="white" strokeWidth={i===1?200:172} strokeLinecap="round"/>
        </mask>)}
      </defs>
      <g transform="translate(20.791 18.437) scale(0.784679)">
        {outlines.map((d,i)=><path key={i} d={d} fill={'url(#'+id+')'} mask={motion?'url(#'+id+'-'+i+')':undefined}/>)}
      </g>
    </svg>
  </span>;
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
