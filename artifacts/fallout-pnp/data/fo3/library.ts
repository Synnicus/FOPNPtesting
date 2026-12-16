import { bufferSource, normalizeAssetPath, openBsa, type BsaArchive, type ByteSource } from './bsa.ts';
import { buildRecordIndex, parseEsm, type Fo3Plugin, type Fo3RecordIndex } from './esm.ts';

/**
 * Bring-your-own game files. Nothing from the games is bundled, uploaded or stored by the
 * app; archives are read from the folder the GM selects, and only the folder handle is kept
 * (in the browser's IndexedDB) so the GM can re-grant access on the next visit.
 */

export type Fo3LibraryStatus = 'empty' | 'loading' | 'ready' | 'error';

export interface Fo3LibrarySnapshot {
  status: Fo3LibraryStatus;
  message: string;
  archives: string[];
  plugins: string[];
  index: Fo3RecordIndex | null;
}

interface DirHandle {
  name: string;
  values(): AsyncIterable<{ kind: string; name: string; getFile?: () => Promise<File> }>;
}

const EMPTY: Fo3LibrarySnapshot = { status: 'empty', message: '', archives: [], plugins: [], index: null };
let snapshot: Fo3LibrarySnapshot = EMPTY;
let archives: BsaArchive[] = [];
const listeners = new Set<() => void>();

function publish(next: Fo3LibrarySnapshot) {
  snapshot = next;
  listeners.forEach(listener => listener());
}

export function getFo3Library(): Fo3LibrarySnapshot { return snapshot; }
export function subscribeFo3Library(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function isFo3LibraryReady(): boolean { return snapshot.status === 'ready'; }

export function fileSource(file: Blob): ByteSource {
  return {
    size: file.size,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
}

/** Load order: base game masters first, then DLC; later archives override earlier ones. */
const ARCHIVE_ORDER = [/^fallout - /i, /^fallout3?\b/i, /^(?:meshes|textures|misc|sound|voices|animations)/i];

export function sortGameFiles(names: string[]): string[] {
  const rank = (name: string) => {
    const index = ARCHIVE_ORDER.findIndex(pattern => pattern.test(name));
    return index === -1 ? ARCHIVE_ORDER.length : index;
  };
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export async function loadFo3Files(files: { name: string; file: Blob }[]): Promise<void> {
  publish({ ...EMPTY, status: 'loading', message: 'Reading game archives…' });
  try {
    const byName = new Map(files.map(entry => [entry.name, entry.file]));
    const bsaNames = sortGameFiles([...byName.keys()].filter(name => /\.bsa$/i.test(name)));
    const espNames = sortGameFiles([...byName.keys()].filter(name => /\.(esm|esp)$/i.test(name)))
      .sort((a, b) => Number(/\.esp$/i.test(a)) - Number(/\.esp$/i.test(b)));
    if (bsaNames.length === 0) throw new Error('No .bsa archives were found. Choose the game\'s Data folder.');
    const opened: BsaArchive[] = [];
    for (const name of bsaNames) opened.push(await openBsa(name, fileSource(byName.get(name)!)));
    const plugins: Fo3Plugin[] = [];
    for (const name of espNames) {
      const bytes = new Uint8Array(await byName.get(name)!.arrayBuffer());
      try { plugins.push(parseEsm(name, bytes)); } catch { /* skip unreadable plugin */ }
    }
    archives = opened;
    publish({
      status: 'ready',
      message: `Loaded ${opened.length} archives and ${plugins.length} plugins.`,
      archives: bsaNames,
      plugins: plugins.map(plugin => plugin.name),
      index: buildRecordIndex(plugins),
    });
  } catch (error) {
    archives = [];
    publish({ ...EMPTY, status: 'error', message: error instanceof Error ? error.message : 'Could not read the game files.' });
  }
}

export function unloadFo3Library(): void {
  archives = [];
  publish(EMPTY);
}

export function isFo3PickerSupported(): boolean {
  return typeof globalThis !== 'undefined' && typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

async function collectFromDirectory(dir: DirHandle) {
  const files: { name: string; file: Blob }[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind === 'file' && /\.(bsa|esm|esp)$/i.test(entry.name) && entry.getFile) {
      files.push({ name: entry.name, file: await entry.getFile() });
    }
  }
  return files;
}

/** Web: let the GM pick the game's Data folder with the File System Access API. */
export async function pickFo3DataFolder(): Promise<void> {
  const picker = (globalThis as { showDirectoryPicker?: (options?: object) => Promise<DirHandle> }).showDirectoryPicker;
  if (!picker) {
    publish({ ...EMPTY, status: 'error', message: 'This browser cannot open folders. Use Chrome or Edge on desktop.' });
    return;
  }
  let dir: DirHandle;
  try {
    dir = await picker({ mode: 'read' });
  } catch {
    return; // The GM cancelled the picker.
  }
  await loadFo3Files(await collectFromDirectory(dir));
  void rememberHandle(dir);
}

const DB_NAME = 'fallout-pnp-fo3';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('handles');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function rememberHandle(dir: DirHandle) {
  try {
    const db = await openDb();
    db.transaction('handles', 'readwrite').objectStore('handles').put(dir, 'data');
  } catch { /* storing the handle is optional */ }
}

/** Re-open the remembered folder when the browser still grants permission without a prompt. */
export async function restoreFo3DataFolder(): Promise<boolean> {
  if (typeof indexedDB === 'undefined' || snapshot.status !== 'empty') return false;
  try {
    const db = await openDb();
    const dir = await new Promise<(DirHandle & { queryPermission?: (o: object) => Promise<string> }) | undefined>(resolve => {
      const request = db.transaction('handles').objectStore('handles').get('data');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    });
    if (!dir || (await dir.queryPermission?.({ mode: 'read' })) !== 'granted') return false;
    await loadFo3Files(await collectFromDirectory(dir));
    return isFo3LibraryReady();
  } catch { return false; }
}

export function hasFo3Asset(path: string): boolean {
  const key = normalizeAssetPath(path);
  return archives.some(archive => archive.files.has(key));
}

export async function readFo3Asset(path: string): Promise<Uint8Array> {
  const key = normalizeAssetPath(path);
  for (let i = archives.length - 1; i >= 0; i--) {
    if (archives[i].files.has(key)) return archives[i].read(key);
  }
  throw new Error(`${path} was not found in the loaded game archives.`);
}

/** All archived paths under a folder prefix whose file name matches (used to find animations). */
export function listFo3Assets(prefix: string, pattern?: RegExp): string[] {
  const start = normalizeAssetPath(prefix);
  const found = new Set<string>();
  for (const archive of archives) {
    for (const path of archive.files.keys()) {
      if (path.startsWith(start) && (!pattern || pattern.test(path))) found.add(path);
    }
  }
  return [...found].sort();
}

export { bufferSource };
