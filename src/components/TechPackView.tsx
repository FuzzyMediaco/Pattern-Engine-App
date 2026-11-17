import React from 'react';
import { Printer } from 'lucide-react';
import type { UniversalPatternBundle } from '../types/pattern';
import { exportTechPackPdf } from '../utils/patternExporter';

interface Props {
  pattern: UniversalPatternBundle | null;
}

function sanitizeInlineSvg(rawSvg: string): string {
  if (!rawSvg) return '';
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');
}

export const TechPackView: React.FC<Props> = ({ pattern }) => {
  if (!pattern) {
    return (
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-10 text-center space-y-2 shadow-xs">
        <h2 className="text-base font-display font-semibold text-[#271C24]">No Active Tech Pack</h2>
        <p className="text-sm text-[#6E5A67] max-w-md mx-auto">
          Draft a sewing pattern in the Studio tab first to inspect its Bill of Materials, fabric
          cutting layout, and step-by-step piece-accurate assembly illustrations.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-5 shadow-xs">
        <div className="flex items-center gap-4">
          {pattern.finishedPreviewImageUrl && (
            <img
              src={pattern.finishedPreviewImageUrl}
              alt={pattern.finishedPreviewCaption || pattern.title}
              referrerPolicy="no-referrer"
              className="w-20 h-16 rounded-xl object-cover border border-[#EADFE6] shrink-0"
            />
          )}
          <div className="space-y-1">
            <h2 className="text-xl font-display font-semibold text-[#271C24]">
              {pattern.title} — Technical Pack
            </h2>
            <p className="text-xs text-[#6E5A67] font-mono tabular-nums">
              {pattern.category} · {pattern.subSilhouette} · Size {pattern.baseSize} · SA{' '}
              {pattern.seamAllowanceMm}mm · {pattern.pieces.length} pieces · Skill{' '}
              {pattern.proficiencyLevel ?? 4}/10
            </p>
          </div>
        </div>
        <button
          onClick={() => exportTechPackPdf(pattern)}
          className="min-h-[44px] px-4 py-2 text-sm font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <Printer className="w-4 h-4" />
          <span>Download Tech Pack PDF</span>
        </button>
      </div>

      {/* Bill of Materials & Notions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-semibold text-[#271C24]">Bill of Materials</h3>
            <span className="text-xs font-mono tabular-nums text-[#7C3F5B]">
              {pattern.techPack.estimatedYardage}
            </span>
          </div>
          <p className="text-sm text-[#6E5A67]">{pattern.techPack.fabricSummary}</p>
          <div className="divide-y divide-[#EADFE6] border-t border-[#EADFE6]">
            {pattern.techPack.materials.map((m, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-[#271C24]">{m.item}</div>
                  <div className="text-xs text-[#6E5A67]">{m.spec}</div>
                </div>
                <span className="font-mono tabular-nums text-xs text-[#271C24] shrink-0">
                  {m.quantity}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-4 shadow-xs">
          <h3 className="text-base font-display font-semibold text-[#271C24]">
            Notions &amp; Cutting Prep
          </h3>
          <div className="divide-y divide-[#EADFE6] border-t border-[#EADFE6]">
            {pattern.techPack.notions.map((n, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-[#271C24]">{n.item}</div>
                  <div className="text-xs text-[#6E5A67]">{n.spec}</div>
                </div>
                <span className="font-mono tabular-nums text-xs text-[#271C24] shrink-0">
                  {n.quantity}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#EADFE6] space-y-1.5">
            <div className="text-xs font-semibold text-[#271C24]">Cutting Notes</div>
            <ul className="text-xs text-[#6E5A67] space-y-1">
              {pattern.techPack.cuttingInstructions.map((line, i) => (
                <li key={i}>• {line}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Optimal Fabric Cutting Layout Diagram */}
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-display font-semibold text-[#271C24]">Fabric Cutting Layout</h3>
          <span className="text-xs text-[#6E5A67]">Selvedge-to-selvedge nesting plan</span>
        </div>
        <div
          className="w-full overflow-auto rounded-xl border border-[#EADFE6] bg-[#FDFBFC] p-4"
          dangerouslySetInnerHTML={{
            __html: sanitizeInlineSvg(pattern.techPack.cuttingLayoutSvg),
          }}
        />
      </div>

      {/* Step-by-Step Illustrated Assembly Instructions */}
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-display font-semibold text-[#271C24]">
            Illustrated Assembly Sequence ({pattern.techPack.assemblySteps.length} Steps)
          </h3>
          <span className="text-xs text-[#7C3F5B]">
            Written for Skill Level {pattern.proficiencyLevel ?? 4}/10 using actual drafted pieces
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {pattern.techPack.assemblySteps.map((step) => (
            <div
              key={step.stepNumber}
              className="border border-[#EADFE6] rounded-2xl overflow-hidden flex flex-col bg-[#FDFBFC]"
            >
              <div
                className="bg-white border-b border-[#EADFE6] p-3 flex items-center justify-center min-h-[185px]"
                dangerouslySetInnerHTML={{
                  __html: sanitizeInlineSvg(step.diagramSvg),
                }}
              />
              <div className="p-4 space-y-1.5 flex-1">
                <div className="text-xs font-mono tabular-nums text-[#7C3F5B]">
                  Step {step.stepNumber} · {step.piecesUsed.join(', ')}
                </div>
                <h4 className="text-sm font-display font-semibold text-[#271C24]">{step.title}</h4>
                <p className="text-xs text-[#6E5A67] leading-relaxed">{step.instruction}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
