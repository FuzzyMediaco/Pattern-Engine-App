import type { UniversalPatternBundle } from '../types/pattern';
import type { StudioSession } from '../ai/plans';

// undefined preserves the existing owner/standalone library. null refuses a
// member library whose server-issued identity is absent or malformed.
export type LibraryWorkspace = string | undefined | null;
export function libraryWorkspace(
  session: Pick<StudioSession, 'workspaceId' | 'legacyWorkspace' | 'account'>,
): LibraryWorkspace {
  if (session.account?.role === 'owner') return undefined;
  if (session.workspaceId === undefined && !session.legacyWorkspace && !session.account)
    return undefined;
  const id = session.workspaceId;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return null;
  if (session.account === null && session.legacyWorkspace === true) return undefined;
  return id.toLowerCase();
}
function libraryName(workspace: LibraryWorkspace) {
  if (workspace === null)
    throw Error('This account’s device library is unavailable until its workspace is confirmed.');
  return workspace === undefined
    ? 'pattern-engine-library'
    : 'pattern-engine-library-member-' + workspace;
}

const storeName = 'patterns';
interface SavedProject {
  id: string;
  pattern: UniversalPatternBundle;
  updatedAt: number;
}

function openLibrary(workspace: LibraryWorkspace): Promise<IDBDatabase> {
  const name = libraryName(workspace);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function withStore<T>(
  workspace: LibraryWorkspace,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openLibrary(workspace);
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () =>
        reject(
          request.error || transaction.error || new Error('The library operation was interrupted.'),
        );
    });
  } finally {
    db.close();
  }
}

export async function listPatterns(workspace?: LibraryWorkspace): Promise<UniversalPatternBundle[]> {
  const records: SavedProject[] = await withStore(workspace, 'readonly', (store) => store.getAll());
  return records
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    .map((record) => record.pattern);
}

export async function savePattern(
  pattern: UniversalPatternBundle,
  workspace?: LibraryWorkspace,
): Promise<void> {
  await withStore(workspace, 'readwrite', (store) =>
    store.put({ id: pattern.id, pattern, updatedAt: Date.now() } satisfies SavedProject),
  );
}

// A previously exported id can still be in the library. Add atomically, preserving
// that saved revision even if another tab imports or drafts the same id concurrently.
export async function importPattern(
  pattern: UniversalPatternBundle,
  workspace?: LibraryWorkspace,
): Promise<UniversalPatternBundle> {
  const add = (project: UniversalPatternBundle) =>
    withStore(workspace, 'readwrite', (store) =>
      store.add({ id: project.id, pattern: project, updatedAt: Date.now() } satisfies SavedProject),
    );
  try {
    await add(pattern);
    return pattern;
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'ConstraintError') throw error;
    const copy = { ...pattern, id: crypto.randomUUID(), title: pattern.title.slice(0, 500) + ' (copy)' };
    await add(copy);
    return copy;
  }
}

export async function deletePattern(id: string, workspace?: LibraryWorkspace): Promise<void> {
  await withStore(workspace, 'readwrite', (store) => store.delete(id));
}
