import React, { useMemo, useState } from 'react';
import {StepQuestion} from './StepQuestion';
import type {DesignConnection} from '../ai/client';
import { PrintStatus } from './PrintStatus';
import { SkillControl } from './SkillControl';
import { Printer } from 'lucide-react';
import type { UniversalPatternBundle } from '../types/pattern';
import { exportTechPackPdf } from '../utils/patternExporter';
import { safePreviewUrl, sanitizeDiagramSvg } from '../local/librarySvg';

interface Props {
  guideService?: {provider:'openai'|'anthropic';connection:DesignConnection};
  pattern: UniversalPatternBundle | null;
  blockers: string[];
  level:number; onLevelChange:(n:number)=>void; onUpdateGuide:()=>void; busy:boolean; onStart:()=>void;
}

export const TechPackView: React.FC<Props> = ({ pattern, blockers, level, onLevelChange, onUpdateGuide, busy, onStart, guideService }) => {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [focusStep, setFocusStep] = useState<{id:string;index:number}>();
  const preview = useMemo(() => safePreviewUrl(pattern?.finishedPreviewImageUrl), [pattern?.finishedPreviewImageUrl]);
  const diagrams = useMemo(() => pattern ? {
    layout: sanitizeDiagramSvg(pattern.techPack.cuttingLayoutSvg),
    steps: pattern.techPack.assemblySteps.map(step => sanitizeDiagramSvg(step.diagramSvg)),
  } : { layout: '', steps: [] }, [pattern]);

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

  const steps = pattern.techPack.assemblySteps;
  const activeStep = focusStep?.id === pattern.id && focusStep.index < steps.length ? focusStep.index : undefined;
  const showStep = (index:number) => setFocusStep({id:pattern.id,index});
  const joins = pattern.constructionGraph?.sizes.find(size => size.size === pattern.baseSize)?.joins ?? [];
  const names = new Map(pattern.pieces.map(piece => [piece.pieceKey, piece.name]));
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

      <SkillControl level={level} onChange={onLevelChange} onApply={onUpdateGuide} applied={pattern.proficiencyLevel} busy={busy}/>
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
            __html: diagrams.layout,
          }}
        />
      </div>

      {/* Step-by-Step Illustrated Assembly Instructions */}
      <div className="bg-paper border border-line rounded-2xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-display font-semibold text-ink">
            Illustrated Assembly Sequence ({pattern.techPack.assemblySteps.length} Steps)
          </h3>
          <span className="text-xs text-berry">
            Instruction level {pattern.proficiencyLevel ?? 4}/10
          </span>
        </div>
        {steps.length > 1 && <div className="flex flex-wrap items-center gap-2" aria-label="Sewing step controls" role="group">
          <button type="button" className="min-h-11 rounded-lg border border-line bg-paper px-3 text-sm text-ink hover:bg-tinted disabled:opacity-50" onClick={()=>activeStep === undefined ? showStep(0) : setFocusStep(undefined)}>
            {activeStep === undefined ? 'Follow one step at a time' : 'Show all steps'}
          </button>
          {activeStep !== undefined && <>
            <button type="button" className="min-h-11 rounded-lg border border-line bg-paper px-3 text-sm text-ink hover:bg-tinted disabled:opacity-50" disabled={activeStep === 0} onClick={()=>showStep(activeStep-1)}>Previous step</button>
            <button type="button" className="min-h-11 rounded-lg border border-line bg-paper px-3 text-sm text-ink hover:bg-tinted disabled:opacity-50" disabled={activeStep === steps.length-1} onClick={()=>showStep(activeStep+1)}>Next step</button>
            <span className="text-xs text-muted" aria-live="polite">Step {activeStep+1} of {steps.length}</span>
          </>}
        </div>}
        {activeStep !== undefined && guideService && !blockers.length &&
          <StepQuestion key={[pattern.id,activeStep,pattern.proficiencyLevel,guideService.provider].join('/')}
            pattern={pattern} index={activeStep} service={guideService} />}
        <div className={activeStep === undefined ? 'grid grid-cols-1 md:grid-cols-2 gap-5' : 'grid max-w-3xl grid-cols-1'}>
          {steps.map((step, index) => (activeStep === undefined || index === activeStep) && (
            <div
              key={step.stepNumber}
              className="border border-line rounded-2xl overflow-hidden flex flex-col bg-canvas"
            >
              <div
                className="ink-on-paper border-b border-line p-3 flex items-center justify-center min-h-[185px]"
                dangerouslySetInnerHTML={{
                  __html: diagrams.steps[index],
                }}
              />
              <div className="p-4 space-y-1.5 flex-1">
                <div className="text-xs font-mono tabular-nums text-berry">
                  Step {step.stepNumber} · {step.piecesUsed.join(', ')}
                </div>
                <h4 className="text-sm font-display font-semibold text-ink">{step.title}</h4>
                <p className="text-sm text-muted leading-relaxed whitespace-pre-line">{step.instruction}</p>
                {!!step.joinIds?.length && <details className="studio-joins">
                  <summary>Seams in this step ({step.joinIds.length})</summary>
                  <ul>{step.joinIds.map(id => {
                    const join = joins.find(item => item.id === id);
                    return <li key={id}>{join
                      ? (names.get(join.a.piece) ?? join.a.piece) + ' (copy ' + (join.a.copy+1) + ') to ' + (names.get(join.b.piece) ?? join.b.piece) + ' (copy ' + (join.b.copy+1) + ') · ' + id.replace(/[-_]/g,' ')
                      : id.replace(/[-_]/g,' ')}</li>;
                  })}</ul>
                </details>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
