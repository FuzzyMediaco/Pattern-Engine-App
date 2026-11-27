import type { UniversalPatternBundle } from '../types/pattern';

const storeName = 'patterns';
interface SavedProject {
  id: string;
  pattern: UniversalPatternBundle;
  updatedAt: number;
}

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pattern-engine-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openLibrary();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () =>
        reject(request.error || transaction.error || new Error('The library operation was interrupted.'));
    });
  } finally {
    db.close();
  }
}

export async function listPatterns(): Promise<UniversalPatternBundle[]> {
  const records: SavedProject[] = await withStore('readonly', (store) => store.getAll());
  return records
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    .map((record) => record.pattern);
}

export async function savePattern(pattern: UniversalPatternBundle): Promise<void> {
  await withStore('readwrite', (store) =>
    store.put({ id: pattern.id, pattern, updatedAt: Date.now() } satisfies SavedProject),
  );
}

// A previously exported id can still be in the library. Add atomically, preserving
// that saved revision even if another tab imports or drafts the same id concurrently.
export async function importPattern(pattern: UniversalPatternBundle): Promise<UniversalPatternBundle> {
  const add = (project: UniversalPatternBundle) =>
    withStore('readwrite', (store) =>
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

export async function deletePattern(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id));
}
