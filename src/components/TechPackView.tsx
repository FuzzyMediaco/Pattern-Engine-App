import React, { useMemo, useState } from 'react';
import {SewingGuide} from './SewingGuide';
import {guideIdentity} from '../local/sewingGuide';
import type {LibraryWorkspace} from '../local/library';
import type {DesignConnection} from '../ai/client';
import { PrintStatus } from './PrintStatus';
import { SkillControl } from './SkillControl';
import { Printer } from 'lucide-react';
import type { UniversalPatternBundle } from '../types/pattern';
import { exportTechPackPdf } from '../utils/patternExporter';
import { safePreviewUrl, sanitizeDiagramSvg } from '../local/librarySvg';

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
  const progressKey = useMemo(() => pattern ? guideIdentity(pattern,workspace) : undefined, [pattern,workspace]);
  const preview = useMemo(() => safePreviewUrl(pattern?.finishedPreviewImageUrl), [pattern?.finishedPreviewImageUrl]);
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
      <div className="bg-paper border border-line rounded-2xl p-10 text-center space-y-2 shadow-xs">
        <h2 className="text-base font-display font-semibold text-ink">Your sewing instructions will appear here</h2>
        <p className="text-sm text-muted max-w-md mx-auto">
          Choose a project to get a materials list, cutting layout and illustrated sewing steps.
        </p>
        <button type="button" className="studio-primary" onClick={onStart}>Choose a project</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-paper border border-line rounded-2xl p-6 flex flex-wrap items-center justify-between gap-5 shadow-xs">
        <div className="flex items-center gap-4">
          {preview && (
            <img
              src={preview}
              alt={pattern.finishedPreviewCaption || pattern.title}
              referrerPolicy="no-referrer"
              className="w-20 h-16 rounded-xl object-cover border border-line shrink-0"
            />
          )}
          <div className="space-y-1">
            <h2 className="text-xl font-display font-semibold text-ink">
              {pattern.title}
            </h2>
            <p className="text-xs text-muted font-mono tabular-nums">
              {pattern.category} · {pattern.subSilhouette} · Size {pattern.baseSize} · SA{' '}
              {pattern.seamAllowanceMm}mm · {pattern.pieces.length} pieces · Skill{' '}
              {pattern.proficiencyLevel ?? 4}/10
            </p>
          </div>
        </div>
        <button
          disabled={exporting || blockers.length > 0}
          aria-busy={exporting}
          onClick={() => void downloadPack()}
          className="min-h-[44px] px-4 py-2 text-sm font-medium bg-action text-white rounded-xl hover:bg-action-hover transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <Printer className="w-4 h-4" />
          <span>{exporting ? 'Preparing PDF…' : 'Download Tech Pack PDF'}</span>
        </button>
      </div>

      <PrintStatus pattern={pattern} blockers={blockers}/>
      {exportError && <p role="alert" className="text-sm text-urgent">{exportError}</p>}

      {progressKey && <SewingGuide key={progressKey} storageKey={workspace===null?null:progressKey} pattern={pattern} service={guideService} blocked={blockers.length>0}/>}
      <details className="guide-skill"><summary>Instruction level · {pattern.proficiencyLevel}/10</summary>
      <SkillControl level={level} onChange={onLevelChange} onApply={onUpdateGuide} applied={pattern.proficiencyLevel} busy={busy}/></details>
      {/* Fabric and supplies & Notions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-paper border border-line rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-semibold text-ink">Fabric and supplies</h3>
            <span className="text-xs font-mono tabular-nums text-berry">
              {pattern.techPack.estimatedYardage}
            </span>
          </div>
          <p className="text-sm text-muted">{pattern.techPack.fabricSummary}</p>
          <div className="divide-y divide-line border-t border-line">
            {pattern.techPack.materials.map((m, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-ink">{m.item}</div>
                  <div className="text-xs text-muted">{m.spec}</div>
                </div>
                <span className="font-mono tabular-nums text-xs text-ink shrink-0">
                  {m.quantity}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-paper border border-line rounded-2xl p-6 space-y-4 shadow-xs">
          <h3 className="text-base font-display font-semibold text-ink">
            Fasteners and cutting notes
          </h3>
          <div className="divide-y divide-line border-t border-line">
            {pattern.techPack.notions.map((n, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-ink">{n.item}</div>
                  <div className="text-xs text-muted">{n.spec}</div>
                </div>
                <span className="font-mono tabular-nums text-xs text-ink shrink-0">
                  {n.quantity}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-line space-y-1.5">
            <div className="text-xs font-semibold text-ink">Cutting Notes</div>
            <ul className="text-xs text-muted space-y-1">
              {pattern.techPack.cuttingInstructions.map((line, i) => (
                <li key={i}>• {line}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Optimal Fabric Cutting Layout Diagram */}
      <div className="bg-paper border border-line rounded-2xl p-6 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-display font-semibold text-ink">Fabric Cutting Layout</h3>
          <span className="text-xs text-muted">Arrangement across the fabric width</span>
        </div>
        <div
          className="ink-on-paper w-full overflow-auto rounded-xl border border-line p-4"
          dangerouslySetInnerHTML={{
            __html: layout,
          }}
        />
      </div>

    </div>
  );
};
