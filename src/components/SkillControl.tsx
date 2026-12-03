import { useId } from 'react';
import { Check } from 'lucide-react';
import { skillLevels } from '../local/skillGuide';
import { IconButton } from './StudioControls';

interface Props {
  level: number;
  onChange: (level: number) => void;
  onApply?: () => void;
  busy?: boolean;
  applied?: number;
}
export function SkillControl({ level, onChange, onApply, busy, applied }: Props) {
  const id = useId();
  return (
    <div className="skill-control">
      <label htmlFor={id}>
        <span>Instruction level</span>
        <strong>{level} / 10</strong>
      </label>
      <input
        id={id}
        type="range"
        min="1"
        max="10"
        step="1"
        value={level}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={level + ' of 10. ' + skillLevels[level - 1]}
        aria-describedby={id + '-help'}
      />
      <p id={id + '-help'}>{skillLevels[level - 1]}</p>
      {onApply && applied !== level && <IconButton tone="primary" label="Update instructions" onClick={onApply} disabled={busy}>
        <Check aria-hidden />
      </IconButton>}
    </div>
  );
}
