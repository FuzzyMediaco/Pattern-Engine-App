import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  FolderUp,
  Loader2,
  RefreshCw,
  Scale,
} from 'lucide-react';
import type {
  DriveFileNode,
  DriveWorkspaceSummary,
  QaComparisonResult,
  UniversalPatternBundle,
} from '../types/pattern';

interface Props {
  isSignedIn: boolean;
  hasDriveToken: boolean;
  driveWorkspace: DriveWorkspaceSummary | null;
  isSyncingDrive: boolean;
  driveError: string | null;
  activePattern: UniversalPatternBundle | null;
  savedPatterns: UniversalPatternBundle[];
  qaResults: QaComparisonResult[];
  onSignIn: () => void;
  onSyncDrive: () => void;
  onRunQaComparison: (
    pattern: UniversalPatternBundle,
    referenceFile: DriveFileNode
  ) => Promise<void>;
  onRequestSaveQaToDrive: (qa: QaComparisonResult) => void;
}

export const DriveQaLabView: React.FC<Props> = ({
  isSignedIn,
  hasDriveToken,
  driveWorkspace,
  isSyncingDrive,
  driveError,
  activePattern,
  savedPatterns,
  qaResults,
  onSignIn,
  onSyncDrive,
  onRunQaComparison,
  onRequestSaveQaToDrive,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedPatternId, setSelectedPatternId] = useState<string>(
    activePattern?.id || savedPatterns[0]?.id || ''
  );
  const [selectedRefFileId, setSelectedRefFileId] = useState<string>('');
  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  const allPatterns = useMemo(() => {
    const map = new Map<string, UniversalPatternBundle>();
    if (activePattern) map.set(activePattern.id, activePattern);
    for (const p of savedPatterns) map.set(p.id, p);
    return Array.from(map.values());
  }, [activePattern, savedPatterns]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const f of driveWorkspace?.dataFiles || []) {
      if (f.category) set.add(f.category);
    }
    return Array.from(set);
  }, [driveWorkspace]);

  const filteredDataFiles = useMemo(() => {
    const files = driveWorkspace?.dataFiles || [];
    if (categoryFilter === 'All') return files;
    return files.filter((f) => f.category === categoryFilter);
  }, [driveWorkspace, categoryFilter]);

  const handleCompare = async () => {
    const pattern =
      allPatterns.find((p) => p.id === selectedPatternId) || activePattern || allPatterns[0];
    const refFile = filteredDataFiles.find((f) => f.id === selectedRefFileId) || filteredDataFiles[0];
    if (!pattern || !refFile) return;

    setIsComparing(true);
    setCompareError(null);
    try {
      await onRunQaComparison(pattern, refFile);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setIsComparing(false);
    }
  };

  if (!isSignedIn || !hasDriveToken) {
    return (
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-10 text-center space-y-4 shadow-xs">
        <div className="w-11 h-11 rounded-xl bg-[#FAF1F5] border border-[#E6CEDB] text-[#7C3F5B] flex items-center justify-center mx-auto">
          <FolderOpen className="w-5 h-5" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-base font-display font-semibold text-[#271C24]">
            Connect Google Drive Research &amp; Visual QA
          </h2>
          <p className="text-sm text-[#6E5A67] leading-relaxed">
            Sign in with Google to automatically index your Pattern Engine Drive folder
            (Data, Build, Tools, Tests), ground AI drafting in your pattern research, and run
            visual comparisons against your reference patterns.
          </p>
        </div>
        <button
          onClick={onSignIn}
          className="min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] transition-colors"
        >
          Connect Google Drive
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Drive Workspace Summary */}
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-display font-semibold text-[#271C24]">
              Pattern Engine Google Drive Library
            </h2>
            <p className="text-xs text-[#6E5A67] font-mono tabular-nums">
              Data: {driveWorkspace?.dataFiles.length ?? 0} files · Build:{' '}
              {driveWorkspace?.buildFiles.length ?? 0} · Tools:{' '}
              {driveWorkspace?.toolFiles.length ?? 0} · Tests:{' '}
              {driveWorkspace?.testFiles.length ?? 0}
            </p>
          </div>
          <button
            onClick={onSyncDrive}
            disabled={isSyncingDrive}
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[#FDFBFC] border border-[#EADFE6] rounded-xl hover:border-[#9D5C7A] transition-colors flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#9D5C7A] ${isSyncingDrive ? 'animate-spin' : ''}`} />
            <span>{isSyncingDrive ? 'Indexing Drive...' : 'Refresh Drive Index'}</span>
          </button>
        </div>

        {driveError && (
          <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700">
            {driveError}
          </div>
        )}

        {driveWorkspace?.researchContextSummary && (
          <div className="p-4 rounded-xl bg-[#FDFBFC] border border-[#EADFE6] text-xs text-[#6E5A67] whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto">
            {driveWorkspace.researchContextSummary}
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FAF4F7] rounded-xl w-fit border border-[#EADFE6]">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg transition-colors ${
                categoryFilter === cat
                  ? 'bg-white text-[#7C3F5B] shadow-xs'
                  : 'text-[#6E5A67] hover:text-[#271C24]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Indexed Data Table */}
        <div className="border border-[#EADFE6] rounded-xl overflow-hidden">
          <div className="max-h-64 overflow-y-auto divide-y divide-[#EADFE6]">
            {filteredDataFiles.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6E5A67]">
                No files indexed in this category yet. Click Refresh Drive Index to scan your
                &apos;Pattern Engine/Data&apos; folder.
              </div>
            ) : (
              filteredDataFiles.map((file) => (
                <div
                  key={file.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-[#FAF4F7] text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#271C24] truncate">{file.name}</div>
                    <div className="text-[#6E5A67]">
                      {file.category || file.folderRole}
                      {file.subCategory ? ` / ${file.subCategory}` : ''} · {file.mimeType}
                    </div>
                  </div>
                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#7C3F5B] hover:underline flex items-center gap-1 shrink-0"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Visual QA & Reference Comparison Runner */}
      <div className="bg-white border border-[#EADFE6] rounded-2xl p-6 space-y-4 shadow-xs">
        <div className="flex items-center gap-2.5">
          <Scale className="w-4 h-4 text-[#9D5C7A]" />
          <h3 className="text-base font-display font-semibold text-[#271C24]">
            Visual &amp; Geometric QA Comparison Lab
          </h3>
        </div>
        <p className="text-xs text-[#6E5A67]">
          Benchmark any generated pattern against a comparable reference pattern in your Drive
          &apos;Data&apos; folder, inspect seam-parity &amp; symbol coverage scores, and archive test
          reports to &apos;Pattern Engine/Tests&apos;.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <select
            value={selectedPatternId || allPatterns[0]?.id || ''}
            onChange={(e) => setSelectedPatternId(e.target.value)}
            className="min-h-[42px] px-3 py-2 text-xs bg-white border border-[#EADFE6] rounded-xl text-[#271C24] focus:outline-none focus:border-[#9D5C7A]"
          >
            {allPatterns.length === 0 ? (
              <option value="">Draft a pattern first...</option>
            ) : (
              allPatterns.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.pieces.length} pcs)
                </option>
              ))
            )}
          </select>

          <select
            value={selectedRefFileId || filteredDataFiles[0]?.id || ''}
            onChange={(e) => setSelectedRefFileId(e.target.value)}
            className="min-h-[42px] px-3 py-2 text-xs bg-white border border-[#EADFE6] rounded-xl text-[#271C24] focus:outline-none focus:border-[#9D5C7A]"
          >
            {filteredDataFiles.length === 0 ? (
              <option value="">No Drive reference files found</option>
            ) : (
              filteredDataFiles.map((f) => (
                <option key={f.id} value={f.id}>
                  [{f.category || 'Data'}] {f.name}
                </option>
              ))
            )}
          </select>

          <button
            onClick={() => void handleCompare()}
            disabled={isComparing || allPatterns.length === 0 || filteredDataFiles.length === 0}
            className="min-h-[42px] px-4 py-2 text-xs font-medium bg-[#9D5C7A] text-white rounded-xl hover:bg-[#7C3F5B] disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
          >
            {isComparing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Comparing...</span>
              </>
            ) : (
              <span>Run Visual QA Comparison</span>
            )}
          </button>
        </div>

        {compareError && (
          <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700">
            {compareError}
          </div>
        )}

        {qaResults.length > 0 && (
          <div className="space-y-3 pt-2">
            {qaResults.map((qa) => (
              <div
                key={qa.id}
                className="p-4 rounded-xl border border-[#EADFE6] bg-[#FDFBFC] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#271C24]">
                      {qa.patternTitle} vs. {qa.referenceFileName}
                    </div>
                    <div className="text-xs text-[#6E5A67] font-mono tabular-nums">
                      Seam Parity: {qa.seamParityScore}% · Symbol Coverage: {qa.symbolCoverageScore}%
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 text-xs font-medium text-[#16A34A]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Verified</span>
                    </span>
                    <button
                      onClick={() => onRequestSaveQaToDrive(qa)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-medium bg-white border border-[#EADFE6] rounded-xl hover:border-[#9D5C7A] flex items-center gap-1.5"
                    >
                      <FolderUp className="w-3.5 h-3.5 text-[#9D5C7A]" />
                      <span>Save to Tests</span>
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#18181B] leading-relaxed">{qa.visualNotes}</p>
                {qa.recommendedRefinements.length > 0 && (
                  <ul className="text-xs text-[#52525B] space-y-0.5">
                    {qa.recommendedRefinements.map((r, ri) => (
                      <li key={ri}>• {r}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
