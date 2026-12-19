import { useMemo, useRef, useState } from 'react';
import { Download, FolderOpen, Search, Save, Trash2, Undo2, Upload, X } from 'lucide-react';
import { IconButton } from './StudioControls';
import { safePreviewUrl } from '../local/librarySvg';
import type { UniversalPatternBundle } from '../types/pattern';
import { deletePattern, importPattern, libraryTitle, savePattern, type LibraryWorkspace } from '../local/library';
import { comparePatterns } from '../local/libraryCompare';
import { readSvgReference } from '../local/libraryReference';
import { ReferenceReview, visualReference, type Reference } from './ReferenceReview';
import { maxProjectBytes, readProjectFile } from '../local/libraryFormat';
import { downloadTextFile } from '../utils/patternExporter';

interface Props {
  workspace: LibraryWorkspace;
  activePattern: UniversalPatternBundle | null;
  patterns: UniversalPatternBundle[];
  onLoad: (pattern: UniversalPatternBundle) => void;
  onRefresh: () => void | Promise<void>;
  onNotice: (message: string) => void;
}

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

export function LocalLibrary({ workspace, activePattern, patterns, onLoad, onRefresh, onNotice }: Props) {
  const [referenceFile, setReferenceFile] = useState<UniversalPatternBundle | null>(null);
  const [referenceId, setReferenceId] = useState('');
  const [external, setExternal] = useState<Reference | null>(null);
  const [deleting, setDeleting] = useState('');
  const [lastDeleted, setLastDeleted] = useState<UniversalPatternBundle | null>(null);
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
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

  const visible = patterns.filter(pattern => libraryTitle(pattern).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));

  function importFile(file?: File) {
    if (!file || busy) return;
    void run(async () => {
      const pattern = await importPattern(await readProjectFile(file), workspace);
      await onRefresh();
      onLoad(pattern);
      onNotice('Opened “' + libraryTitle(pattern) + '” from this device.');
    });
  }

  function compareFile(file?: File) {
    if (!file || busy) return;
    void run(async () => {
      if (file.size > maxProjectBytes) throw new Error('Choose a reference file smaller than 32 MB.');
      if (/\.json$/i.test(file.name) || file.type === 'application/json') {
        setReferenceFile(await readProjectFile(file));
        setExternal(null);
      } else {
        const ref: Reference = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
          ? { kind: 'vector', vector: readSvgReference(await file.text(), file.name) }
          : await visualReference(file);
        setReferenceFile(null);
        setExternal(ref);
      }
      setReferenceId('');
    });
  }

  return (
    <div className="library-workspace">
      {error && <p role="alert" className="library-alert">{error}</p>}
      <section className="library-projects" aria-labelledby="project-heading">
        <header className="library-heading"
          data-file-drag={dragging || undefined}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            importFile(event.dataTransfer.files[0]);
          }}>
          <div>
            <h2 id="project-heading">{dragging ? 'Drop a project JSON' : 'Saved projects'}</h2>
            <p className="studio-subtle">Stored in this browser</p>
          </div>
          <IconButton label="Import project" tone="primary" disabled={busy} onClick={() => importInput.current?.click()}><Upload aria-hidden /></IconButton>
        </header>
        <input type="file" accept=".json,application/json" aria-label="Import project JSON" hidden ref={importInput}
          onChange={event => {
            importFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = '';
          }} />
        {activePattern && <div className="library-active">
          <div><span className="studio-subtle">In the studio</span><p>{libraryTitle(activePattern)}</p></div>
          <div className="library-actions">
            <IconButton label="Save project" disabled={busy} onClick={() => void run(async () => {
              await savePattern(activePattern, workspace);
              await onRefresh();
              onNotice('Project saved on this device.');
            })}><Save aria-hidden /></IconButton>
            <IconButton label="Export JSON" onClick={() => exportJson(activePattern.title, 'spec', activePattern)}><Download aria-hidden /></IconButton>
          </div>
        </div>}
        {patterns.length > 0 && <label className="library-search">
          <Search size={17} aria-hidden />
          <input type="search" aria-label="Search projects" placeholder="Search projects" value={search} onChange={event => setSearch(event.target.value)} />
        </label>}
        {lastDeleted && <div className="library-active" role="status">
          <p>Removed {libraryTitle(lastDeleted)}</p>
          <IconButton label="Undo project deletion" disabled={busy} onClick={() => void run(async () => {
            await savePattern(lastDeleted, workspace);
            await onRefresh();
            setLastDeleted(null);
            onNotice('Project restored.');
          })}><Undo2 aria-hidden /></IconButton>
        </div>}
        {!visible.length ? <p className="studio-subtle">{patterns.length ? 'No matching projects.' : 'Saved projects will appear here.'}</p> :
          <ul className="library-list">
            {visible.map(pattern => {
              const preview = safePreviewUrl(pattern.finishedPreviewImageUrl);
              return <li key={pattern.id}>
                <div className="library-item">
                  {preview && <img src={preview} alt="" loading="lazy" />}
                  <div><p>{libraryTitle(pattern)}</p><span className="studio-subtle">{pattern.pieces.length} pieces · {pattern.baseSize} · {new Date(pattern.createdAt).toLocaleDateString()}</span></div>
                </div>
                {deleting === pattern.id ? <div className="library-actions">
                  <span className="studio-subtle">Delete this saved copy?</span>
                  <IconButton label="Confirm deletion" tone="danger" disabled={busy} onClick={() => void run(async () => {
                    await deletePattern(pattern.id, workspace);
                    setDeleting('');
                    setLastDeleted(pattern);
                    await onRefresh();
                  })}><Trash2 aria-hidden /></IconButton>
                  <IconButton label="Cancel deletion" onClick={() => setDeleting('')}><X aria-hidden /></IconButton>
                </div> : <div className="library-actions">
                  <IconButton label={'Open ' + libraryTitle(pattern)} onClick={() => onLoad(pattern)}><FolderOpen aria-hidden /></IconButton>
                  <IconButton label={'Export ' + libraryTitle(pattern)} onClick={() => exportJson(pattern.title, 'spec', pattern)}><Download aria-hidden /></IconButton>
                  <IconButton label={'Delete ' + libraryTitle(pattern)} onClick={() => setDeleting(pattern.id)}><Trash2 aria-hidden /></IconButton>
                </div>}
              </li>;
            })}
          </ul>}
      </section>
      <details className="studio-disclosure library-comparison" onDragOver={event => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }} onDrop={event => {
        event.preventDefault();
        if (!activePattern) return;
        event.currentTarget.open = true;
        compareFile(event.dataTransfer.files[0]);
      }}>
        <summary>Compare pattern geometry</summary>
        {activePattern ? (
          <>
            <p className="text-sm text-muted">
              Compare “{libraryTitle(activePattern)}” with a saved project, an exported SVG, a PDF or an image.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Saved reference project" value={referenceId} className="studio-input max-w-72"
                onChange={event => { setReferenceFile(null); setExternal(null); setReferenceId(event.target.value); }}>
                <option value="">Choose saved reference</option>
                {patterns.map(pattern => <option key={pattern.id} value={pattern.id}>{libraryTitle(pattern)}</option>)}
              </select>
              <IconButton label="Compare reference file" disabled={busy} onClick={() => compareInput.current?.click()}><Upload aria-hidden /></IconButton>
            </div>
            <input type="file" accept=".json,.svg,.pdf,.png,.jpg,.jpeg,.webp" aria-label="Reference project or drawing" hidden ref={compareInput}
              onChange={event => { compareFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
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
                  <IconButton label="Export comparison" onClick={() => exportJson(activePattern.title, 'comparison', report)}><Download aria-hidden /></IconButton>
                </div>
                {report.added.length > 0 && (
                  <p className="text-sm">Added pieces · {report.added.join(', ')}</p>
                )}
                {report.removed.length > 0 && (
                  <p className="text-sm">Removed pieces · {report.removed.join(', ')}</p>
                )}
                {report.matched.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">
                      Measurements show the active draft minus the reference. Outline deviation is the largest
                      sampled distance between aligned stitch lines.
                    </p>
                    {report.matched.map((p) => (
                      <details
                        key={p.pieceKey}
                        className="rounded-xl border border-line px-3 py-2 text-sm"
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
          <p className="text-sm text-muted">
            Open or draft a pattern to compare it against a reference project.
          </p>
        )}
      </details>
    </div>
  );
}
