import { useMemo, useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload } from 'lucide-react';
import type { UniversalPatternBundle } from '../types/pattern';
import { deletePattern, importPattern, savePattern } from '../local/library';
import { comparePatterns } from '../local/libraryCompare';
import { readSvgReference } from '../local/libraryReference';
import { ReferenceReview, visualReference, type Reference } from './ReferenceReview';
import { maxProjectBytes, readProjectFile } from '../local/libraryFormat';
import { downloadTextFile } from '../utils/patternExporter';

interface Props {
  activePattern: UniversalPatternBundle | null;
  patterns: UniversalPatternBundle[];
  onLoad: (pattern: UniversalPatternBundle) => void;
  onRefresh: () => void | Promise<void>;
  onNotice: (message: string) => void;
}

const panelClass = 'rounded-2xl border border-[#EADFE6] bg-white p-4 md:p-6 space-y-4';
const buttonClass =
  'min-h-10 inline-flex items-center justify-center gap-2 rounded-xl border border-[#DFC6D3] bg-white px-3 py-2 text-sm font-medium text-[#70384F] hover:bg-[#FAF2F6] disabled:opacity-50';
const signed = (n: number) => (n > 0 ? '+' + n : String(n));

function exportJson(title: string, suffix: string, value: unknown) {
  const name =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'pattern';
  downloadTextFile(name + '-' + suffix + '.json', JSON.stringify(value, null, 2), 'application/json');
}

export function LocalLibrary({ activePattern, patterns, onLoad, onRefresh, onNotice }: Props) {
  const [referenceFile, setReferenceFile] = useState<UniversalPatternBundle | null>(null);
  const [referenceId, setReferenceId] = useState('');
  const [external, setExternal] = useState<Reference | null>(null);
  const [deleting, setDeleting] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const importInput = useRef<HTMLInputElement>(null);
  const compareInput = useRef<HTMLInputElement>(null);
  const reference = referenceFile || patterns.find((pattern) => pattern.id === referenceId);
  const report = useMemo(
    () => (activePattern && reference ? comparePatterns(activePattern, reference) : null),
    [activePattern, reference],
  );

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to access this project.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 text-[#271C24]">
      {error && (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          {error}
        </p>
      )}
      <section className={panelClass} aria-labelledby="project-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="project-heading" className="text-xl font-display font-semibold">
              Project library
            </h2>
            <p className="mt-1 text-sm text-[#6E5A67]">
              Projects are saved in this browser. Export a JSON copy to back up a draft or move it to another
              device.
            </p>
          </div>
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => importInput.current?.click()}
          >
            <Upload size={16} />
            Import project
          </button>
        </div>
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Import project JSON"
          hidden
          ref={importInput}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file)
              void run(async () => {
                const pattern = await importPattern(await readProjectFile(file));
                await onRefresh();
                onLoad(pattern);
                onNotice('Opened “' + pattern.title + '” from this device.');
              });
          }}
        />
        {activePattern && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F9F4F7] p-3 text-sm">
            <div>
              <span className="text-[#6E5A67]">In the studio</span>
              <p className="font-semibold">{activePattern.title}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await savePattern(activePattern);
                    await onRefresh();
                    onNotice('Project saved on this device.');
                  })
                }
              >
                <Save size={15} />
                Save project
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => exportJson(activePattern.title, 'spec', activePattern)}
              >
                <Download size={15} />
                Export JSON
              </button>
            </div>
          </div>
        )}
        {patterns.length === 0 ? (
          <p className="text-sm text-[#6E5A67]">Your saved patterns will appear here.</p>
        ) : (
          <ul className="divide-y divide-[#EADFE6]">
            {patterns.map((pattern) => (
              <li key={pattern.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{pattern.title}</p>
                  <p className="text-xs text-[#6E5A67]">
                    {pattern.pieces.length} pieces · {pattern.baseSize} ·{' '}
                    {new Date(pattern.createdAt).toLocaleDateString()}
                  </p>
                </div>
                {deleting === pattern.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm">Delete this saved copy?</span>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await deletePattern(pattern.id);
                          setDeleting('');
                          await onRefresh();
                          onNotice('Saved copy deleted.');
                        })
                      }
                    >
                      Delete
                    </button>
                    <button type="button" className={buttonClass} onClick={() => setDeleting('')}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => onLoad(pattern)}
                      aria-label={'Open ' + pattern.title}
                    >
                      <FolderOpen size={15} />
                      Open
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => exportJson(pattern.title, 'spec', pattern)}
                      aria-label={'Export ' + pattern.title}
                    >
                      <Download size={16} />
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => setDeleting(pattern.id)}
                      aria-label={'Delete ' + pattern.title}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={panelClass} aria-labelledby="comparison-heading">
        <h2 id="comparison-heading" className="text-lg font-display font-semibold">
          Compare pattern geometry
        </h2>
        {activePattern ? (
          <>
            <p className="text-sm text-[#6E5A67]">
              Compare “{activePattern.title}” with a saved project, an exported SVG, a PDF or an image.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Saved reference project"
                value={referenceId}
                className={buttonClass}
                onChange={(e) => {
                  setReferenceFile(null);
                  setExternal(null);
                  setReferenceId(e.target.value);
                }}
              >
                <option value="">Choose saved reference</option>
                {patterns.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => compareInput.current?.click()}
              >
                <Upload size={15} />
                Compare reference file
              </button>
            </div>
            <input
              type="file"
              accept=".json,.svg,.pdf,.png,.jpg,.jpeg,.webp"
              aria-label="Reference project or drawing"
              hidden
              ref={compareInput}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file)
                  void run(async () => {
                    if (file.size > maxProjectBytes)
                      throw new Error('Choose a reference file smaller than 32 MB.');
                    if (/\.json$/i.test(file.name) || file.type === 'application/json') {
                      const ref = await readProjectFile(file);
                      setReferenceFile(ref);
                      setExternal(null);
                    } else {
                      const ref: Reference =
                        /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
                          ? { kind: 'vector', vector: readSvgReference(await file.text(), file.name) }
                          : await visualReference(file);
                      setReferenceFile(null);
                      setExternal(ref);
                    }
                    setReferenceId('');
                  });
              }}
            />
            {external && (
              <ReferenceReview
                active={activePattern}
                reference={external}
                onExport={(data) => exportJson(activePattern.title, 'comparison', data)}
              />
            )}
            {report && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-semibold">Reference · {report.referenceTitle}</p>
                    <p>
                      {report.matched.length} matched · {report.added.length} added · {report.removed.length}{' '}
                      removed · seam allowance {signed(report.allowanceDeltaMm)} mm
                    </p>
                  </div>
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => exportJson(activePattern.title, 'comparison', report)}
                  >
                    <Download size={15} />
                    Export comparison
                  </button>
                </div>
                {report.added.length > 0 && (
                  <p className="text-sm">Added pieces · {report.added.join(', ')}</p>
                )}
                {report.removed.length > 0 && (
                  <p className="text-sm">Removed pieces · {report.removed.join(', ')}</p>
                )}
                {report.matched.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-sm text-[#6E5A67]">
                      Measurements show the active draft minus the reference. Outline deviation is the largest
                      sampled distance between aligned stitch lines.
                    </p>
                    {report.matched.map((p) => (
                      <details
                        key={p.pieceKey}
                        className="rounded-xl border border-[#EADFE6] px-3 py-2 text-sm"
                      >
                        <summary className="cursor-pointer font-medium">
                          {p.name} · {p.maxOutlineDeviationMm} mm outline deviation
                        </summary>
                        <p className="mt-2">
                          Width {signed(p.widthDeltaMm)} mm · Height {signed(p.heightDeltaMm)} mm · Perimeter{' '}
                          {signed(p.perimeterDeltaMm)} mm · Area {signed(p.areaDeltaMm2)} mm²
                        </p>
                        <p>
                          Cut quantity {signed(p.cutCountDelta)} · Notches {signed(p.notchCountDelta)} · Darts{' '}
                          {signed(p.dartCountDelta)}
                          {p.foldChanged ? ' · Fold changed' : ''}
                        </p>
                        {p.seams.length > 0 && (
                          <ul className="mt-2 list-disc pl-5">
                            {p.seams.map((s) => (
                              <li key={s.name}>
                                {s.name} ·{' '}
                                {s.deltaMm === null
                                  ? 'paired measurement unavailable'
                                  : signed(s.deltaMm) + ' mm'}
                              </li>
                            ))}
                          </ul>
                        )}
                      </details>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-[#6E5A67]">
            Open or draft a pattern to compare it against a reference project.
          </p>
        )}
      </section>
    </div>
  );
}
