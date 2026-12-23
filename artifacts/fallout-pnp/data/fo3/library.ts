import { bufferSource, normalizeAssetPath, openBsa, type BsaArchive, type ByteSource } from './bsa.ts';
import { buildRecordIndex, parseEsm, type Fo3Plugin, type Fo3RecordIndex } from './esm.ts';
import { getCachedFo3Asset, putCachedFo3Asset } from '../../components/tactical/fo3AssetCache.ts';

/**
 * Bring-your-own game files. Original game archives are never bundled, uploaded, or copied
 * into app storage. The browser keeps the selected folder handle and parsed derivatives of
 * NIF, DDS, and plugin data in IndexedDB so the GM can re-grant access on the next visit.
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
interface LoadedArchive { archive: BsaArchive; signature: string }
let archives: LoadedArchive[] = [];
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

/** Sampled content fingerprint without reading a large archive into memory. */
export async function fo3FileSignature(name: string, file: Blob): Promise<string> {
  const fileMetadata = file as Blob & { lastModified?: number };
  const sampleSize = Math.min(4096, file.size);
  const maxStart = Math.max(0, file.size - sampleSize);
  const sampleStarts = Array.from(new Set(
    [0, 0.25, 0.5, 0.75, 1].map(fraction => Math.floor(maxStart * fraction)),
  ));
  const samples = await Promise.all(sampleStarts.map(async start =>
    new Uint8Array(await file.slice(start, start + sampleSize).arrayBuffer()),
  ));
  let hash = 0x811c9dc5;
  const update = (value: number) => { hash = Math.imul(hash ^ value, 0x01000193) >>> 0; };
  const metadata = `${name.toLowerCase()}|${file.size}|${fileMetadata.lastModified ?? 0}|`;
  for (let i = 0; i < metadata.length; i++) update(metadata.charCodeAt(i));
  for (const sample of samples) {
    for (const byte of sample) update(byte);
    update(0xff);
  }
  return `fo3-file-v1-${hash.toString(16).padStart(8, '0')}-${file.size.toString(16)}`;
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
    const opened: LoadedArchive[] = [];
    for (const name of bsaNames) {
      const file = byName.get(name)!;
      const signature = await fo3FileSignature(name, file);
      opened.push({ archive: await openBsa(name, fileSource(file)), signature });
    }
    const pluginSignatures = await Promise.all(espNames.map(name => fo3FileSignature(name, byName.get(name)!)));
    const catalogSignature = pluginSignatures.join('|') || 'no-plugins';
    const catalogPath = `catalog-index:${espNames.map(name => name.toLowerCase()).join('|')}`;
    let index = await getCachedFo3Asset<Fo3RecordIndex>('esm-index', catalogSignature, catalogPath);
    const catalogCacheHit = !!index;
    const pluginWarnings: string[] = [];
    const plugins: Fo3Plugin[] = [];
    if (!index) {
      for (const name of espNames) {
        const bytes = new Uint8Array(await byName.get(name)!.arrayBuffer());
        try { plugins.push(parseEsm(name, bytes)); }
        catch (error) { pluginWarnings.push(`${name}: ${error instanceof Error ? error.message : 'could not parse plugin'}`); }
      }
      index = buildRecordIndex(plugins);
      if (pluginSignatures.length) await putCachedFo3Asset('esm-index', catalogSignature, catalogPath, index);
    }
    archives = opened;
    publish({
      status: 'ready',
      message: `Loaded ${opened.length} archives and ${espNames.length} plugins${catalogCacheHit ? ' (catalog cache hit)' : ''}.${
        pluginWarnings.length ? ` Skipped unreadable plugins: ${pluginWarnings.join('; ')}` : ''
      }`,
      archives: bsaNames,
      plugins: espNames,
      index,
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
  return archives.some(({ archive }) => archive.files.has(key));
}

export interface Fo3ResolvedAsset {
  bytes: Uint8Array;
  archiveName: string;
  archiveSignature: string;
  internalPath: string;
}

export async function readFo3AssetSource(path: string): Promise<Fo3ResolvedAsset> {
  const key = normalizeAssetPath(path);
  for (let i = archives.length - 1; i >= 0; i--) {
    const { archive, signature } = archives[i];
    if (archive.files.has(key)) {
      return {
        bytes: await archive.read(key),
        archiveName: archive.name,
        archiveSignature: signature,
        internalPath: key,
      };
    }
  }
  throw new Error(`${path} was not found in the loaded game archives.`);
}

export async function readFo3Asset(path: string): Promise<Uint8Array> {
  return (await readFo3AssetSource(path)).bytes;
}

/** All archived paths under a folder prefix whose file name matches (used to find animations). */
export function listFo3Assets(prefix: string, pattern?: RegExp): string[] {
  const start = normalizeAssetPath(prefix);
  const found = new Set<string>();
  for (const { archive } of archives) {
    for (const path of archive.files.keys()) {
      if (path.startsWith(start) && (!pattern || pattern.test(path))) found.add(path);
    }
  }
  return [...found].sort();
}

export { bufferSource };
