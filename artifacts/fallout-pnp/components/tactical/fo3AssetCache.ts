export type Fo3AssetCacheKind = 'nif-geometry' | 'dds-texture' | 'esm-index';

interface CacheRecord {
  key: string;
  kind: Fo3AssetCacheKind;
  archiveSignature: string;
  internalPath: string;
  value: unknown;
  savedAt: number;
}

const DB_NAME = 'fallout-pnp-fo3-parsed-cache';
const DB_VERSION = 1;
const STORE_NAME = 'parsed-assets';
const listeners = new Set<() => void>();
let dbPromise: Promise<IDBDatabase> | null = null;

export function fo3AssetCacheKey(kind: Fo3AssetCacheKind, archiveSignature: string, internalPath: string): string {
  return `${kind}\u0000${archiveSignature}\u0000${internalPath.replace(/\//g, '\\').toLowerCase()}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable.'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open the FO3/FNV cache.'));
      request.onblocked = () => reject(new Error('The FO3/FNV cache is blocked by another tab.'));
    }).catch((error): never => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise!;
}

export async function getCachedFo3Asset<T>(
  kind: Fo3AssetCacheKind,
  archiveSignature: string,
  internalPath: string,
): Promise<T | undefined> {
  try {
    const db = await openDb();
    const key = fo3AssetCacheKey(kind, archiveSignature, internalPath);
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve((request.result as CacheRecord | undefined)?.value as T | undefined);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return undefined;
  }
}

export async function putCachedFo3Asset(
  kind: Fo3AssetCacheKind,
  archiveSignature: string,
  internalPath: string,
  value: unknown,
): Promise<boolean> {
  try {
    const db = await openDb();
    const record: CacheRecord = {
      key: fo3AssetCacheKey(kind, archiveSignature, internalPath),
      kind,
      archiveSignature,
      internalPath,
      value,
      savedAt: Date.now(),
    };
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error('FO3/FNV cache write was aborted.'));
    });
    listeners.forEach(listener => listener());
    return true;
  } catch {
    // Cache quota or browser storage failures must not prevent local asset loading.
    return false;
  }
}

export async function getFo3AssetCacheCount(): Promise<number> {
  try {
    const db = await openDb();
    return await new Promise<number>((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return 0;
  }
}

export async function clearFo3AssetCache(): Promise<number> {
  try {
    const db = await openDb();
    const removed = await new Promise<number>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      let count = 0;
      const countRequest = store.count();
      countRequest.onsuccess = () => { count = countRequest.result; };
      countRequest.onerror = () => reject(countRequest.error);
      store.clear();
      transaction.oncomplete = () => resolve(count);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error('FO3/FNV cache clear was aborted.'));
    });
    listeners.forEach(listener => listener());
    return removed;
  } catch (error) {
    throw error instanceof Error ? error : new Error('Could not clear the FO3/FNV cache.');
  }
}

export function subscribeFo3AssetCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
