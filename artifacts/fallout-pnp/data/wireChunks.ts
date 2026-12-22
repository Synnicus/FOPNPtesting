import { assetIdFor } from './multiplayerSync.ts';
import {
  jsonUtf8ByteLength, splitJsonStringToPackets, utf8ByteLength,
} from './utf8Chunks.ts';

/**
 * Transport-free helpers that keep each serialized P2P payload below the 12,000-byte app limit:
 *  - payloads are serialized to JSON and split into envelopes of at most WIRE_CHUNK_BYTES bytes,
 *  - every inline `data:` URI is moved into a content-hashed asset map and replaced by `asset://<id>`.
 */
export const WIRE_CHUNK_BYTES = 12_000;
export const MAX_WIRE_TRANSFER_CHARS = 64_000_000;
export const MAX_WIRE_ASSET_CHARS = 48_000_000;

export interface WireChunk {
  /** Transfer ID. */
  t: string;
  /** Chunk index. */
  i: number;
  /** Total chunk count. */
  n: number;
  /** Payload slice. */
  d: string;
}

export function utf8Bytes(text: string): number {
  return utf8ByteLength(text);
}

export function wireChunkBytes(chunk: WireChunk): number {
  return jsonUtf8ByteLength(chunk);
}

/** Splits `data` so every serialized envelope is at most WIRE_CHUNK_BYTES bytes. */
export function splitIntoWireChunks(transferId: string, data: string): WireChunk[] {
  if (!transferId || transferId.length > 64) throw new Error('Invalid transfer ID.');
  if (data.length > MAX_WIRE_TRANSFER_CHARS) throw new Error('The payload exceeds the multiplayer transfer limit.');
  return splitJsonStringToPackets(data, (i, n, d) => ({ t: transferId, i, n, d }), WIRE_CHUNK_BYTES);
}

export function isWireChunk(value: unknown): value is WireChunk {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const chunk = value as Partial<WireChunk>;
  return typeof chunk.t === 'string' && chunk.t.length > 0 && chunk.t.length <= 64
    && Number.isSafeInteger(chunk.i) && Number.isSafeInteger(chunk.n)
    && (chunk.n as number) >= 1 && (chunk.n as number) <= Math.ceil(MAX_WIRE_TRANSFER_CHARS / 1000)
    && (chunk.i as number) >= 0 && (chunk.i as number) < (chunk.n as number)
    && typeof chunk.d === 'string' && utf8Bytes(JSON.stringify(chunk)) <= WIRE_CHUNK_BYTES;
}

export type WireAssembleResult =
  | { status: 'partial'; received: number; count: number }
  | { status: 'complete'; id: string; data: string }
  | { status: 'rejected'; reason: string };

/** Reassembles transfers from one sender; the newest transfers evict stale partial ones. */
export class WireChunkAssembler {
  private partial = new Map<string, { chunks: (string | undefined)[]; received: number }>();
  private readonly maxConcurrent: number;
  constructor(maxConcurrent = 8) { this.maxConcurrent = maxConcurrent; }

  accept(chunk: WireChunk): WireAssembleResult {
    if (!isWireChunk(chunk)) return { status: 'rejected', reason: 'bad chunk' };
    let entry = this.partial.get(chunk.t);
    if (!entry) {
      if (this.partial.size >= this.maxConcurrent) this.partial.delete(this.partial.keys().next().value as string);
      entry = { chunks: new Array(chunk.n), received: 0 };
      this.partial.set(chunk.t, entry);
    } else if (entry.chunks.length !== chunk.n) {
      this.partial.delete(chunk.t);
      return { status: 'rejected', reason: 'count changed' };
    }
    if (entry.chunks[chunk.i] === undefined) { entry.chunks[chunk.i] = chunk.d; entry.received += 1; }
    if (entry.received < chunk.n) return { status: 'partial', received: entry.received, count: chunk.n };
    this.partial.delete(chunk.t);
    return { status: 'complete', id: chunk.t, data: entry.chunks.join('') };
  }

  clear() { this.partial.clear(); }
}

// ── asset externalization ──────────────────────────────────────────────────

const DATA_URI = /^data:[^,]{0,200},/;
export const ASSET_URI_PREFIX = 'asset://';
const ASSET_URI = /^asset:\/\/(a1:[0-9a-f]{1,14}-[0-9a-z]{1,8})$/;

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map(item => mapStrings(item, fn));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = mapStrings(item, fn);
    return out;
  }
  return value;
}

/** Replaces every inline data: URI (images, sprites, maps, icons, 3D models) with `asset://<hash>`. */
export function externalizeDataUris<T>(value: T): { value: T; assets: Map<string, string> } {
  const assets = new Map<string, string>();
  const next = mapStrings(value, text => {
    if (!DATA_URI.test(text) || text.length > MAX_WIRE_ASSET_CHARS) return text;
    const id = assetIdFor(text);
    assets.set(id, text);
    return `${ASSET_URI_PREFIX}${id}`;
  });
  return { value: next as T, assets };
}

export function collectExternalAssetIds(value: unknown): string[] {
  const ids = new Set<string>();
  mapStrings(value, text => {
    const match = ASSET_URI.exec(text);
    if (match) ids.add(match[1]);
    return text;
  });
  return [...ids];
}

/** Restores `asset://` refs; refs whose data is still missing are left untouched. */
export function internalizeAssets<T>(value: T, getAsset: (id: string) => string | undefined): T {
  return mapStrings(value, text => {
    const match = ASSET_URI.exec(text);
    return match ? getAsset(match[1]) ?? text : text;
  }) as T;
}

/** True when `data` matches its content-addressed id (used before caching a received asset). */
export function assetMatchesId(id: string, data: string): boolean {
  return DATA_URI.test(data) && assetIdFor(data) === id;
}
