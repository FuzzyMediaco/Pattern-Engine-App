import React, { useMemo, useState } from 'react';
import {SewingGuide} from './SewingGuide';
import {guideIdentity} from '../local/sewingGuide';
import type {LibraryWorkspace} from '../local/library';
import type {DesignConnection} from '../ai/client';
import { PrintStatus } from './PrintStatus';
import { SkillControl } from './SkillControl';
import { ClipboardList, Download, LoaderCircle, Settings2 } from 'lucide-react';
import type { UniversalPatternBundle } from '../types/pattern';
import { exportTechPackPdf } from '../utils/patternExporter';
import { sanitizeDiagramSvg } from '../local/librarySvg';
import { IconButton, StudioSheet } from './StudioControls';

interface Props {
  workspace: LibraryWorkspace;
  guideService?: {provider:'openai'|'anthropic';connection:DesignConnection};
  pattern: UniversalPatternBundle | null;
  blockers: string[];
  level:number; onLevelChange:(n:number)=>void; onUpdateGuide:()=>void; busy:boolean; onStart:()=>void;
}

export const TechPackView: React.FC<Props> = ({ workspace, pattern, blockers, level, onLevelChange, onUpdateGuide, busy, onStart, guideService }) => {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [guideTools, setGuideTools] = useState(false);
  const progressKey = useMemo(() => pattern ? guideIdentity(pattern,workspace) : undefined, [pattern,workspace]);
  const layout = useMemo(() => pattern ? sanitizeDiagramSvg(pattern.techPack.cuttingLayoutSvg) : '', [pattern]);

  async function downloadPack() {
    if (!pattern || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      await exportTechPackPdf(pattern);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to export the tech pack.');
    } finally {
      setExporting(false);
    }
  }

  if (!pattern) {
    return (
      <div className="studio-resource-empty">
        <h2>Sewing instructions</h2>
        <p className="studio-subtle">Draft a project to view its materials and illustrated sewing steps.</p>
        <IconButton tone="primary" label="Choose a project" onClick={onStart}><ClipboardList aria-hidden /></IconButton>
      </div>
    );
  }

  return (
    <div className="tech-pack">
      <div className="tech-pack-heading">
        <div>
          <h2>{pattern.title}</h2>
          <p className="studio-subtle">Size {pattern.baseSize} · {pattern.pieces.length} pieces · Seam allowance {pattern.seamAllowanceMm} mm</p>
        </div>
        <div role="group" aria-label="Guide tools">
          <IconButton label="Instruction settings" aria-haspopup="dialog" onClick={() => setGuideTools(true)}><Settings2 aria-hidden /></IconButton>
          <IconButton label="Download Tech Pack PDF" disabled={exporting || blockers.length > 0} aria-busy={exporting}
            onClick={() => void downloadPack()} tone="primary">
            {exporting ? <LoaderCircle className="studio-spinner" aria-hidden /> : <Download aria-hidden />}
          </IconButton>
        </div>
      </div>
      {exporting && <p role="status" className="studio-subtle">Preparing the sewing guide…</p>}
      {busy && <p role="status" className="studio-subtle">Updating the sewing instructions…</p>}
      {blockers.length > 0 && <PrintStatus pattern={pattern} blockers={blockers} />}
      {exportError && <p role="alert" className="text-sm text-urgent">{exportError}</p>}

      {progressKey && <SewingGuide key={progressKey} storageKey={workspace === null ? null : progressKey}
        pattern={pattern} service={guideService} blocked={blockers.length > 0} />}
      {guideTools && <StudioSheet title="Instruction settings" onClose={() => setGuideTools(false)}>
        <SkillControl level={level} onChange={onLevelChange} onApply={() => { setGuideTools(false); onUpdateGuide(); }}
          applied={pattern.proficiencyLevel} busy={busy} />
        <PrintStatus pattern={pattern} blockers={blockers} />
      </StudioSheet>}

      <details className="studio-disclosure tech-pack-resource">
        <summary>Fabric and supplies</summary>
        <p className="studio-subtle">{pattern.techPack.fabricSummary} · {pattern.techPack.estimatedYardage}</p>
        <ul className="tech-pack-list">
          {[...pattern.techPack.materials, ...pattern.techPack.notions].map((item, index) => (
            <li key={index}><div><strong>{item.item}</strong><p className="studio-subtle">{item.spec}</p></div><span>{item.quantity}</span></li>
          ))}
        </ul>
      </details>
      <details className="studio-disclosure tech-pack-resource">
        <summary>Cutting notes</summary>
        <ul className="tech-pack-notes studio-subtle">{pattern.techPack.cuttingInstructions.map((line, index) => <li key={index}>{line}</li>)}</ul>
      </details>
      <details className="studio-disclosure tech-pack-resource">
        <summary>Fabric cutting layout</summary>
        <div className="ink-on-paper tech-pack-layout" dangerouslySetInnerHTML={{ __html: layout }} />
      </details>
    </div>
  );
};
