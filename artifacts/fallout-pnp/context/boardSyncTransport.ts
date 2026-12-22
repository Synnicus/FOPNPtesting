import type { MessageAction, Room } from 'trystero';
import { WireChunkAssembler, isWireChunk, splitIntoWireChunks, type WireChunk } from '../data/wireChunks.ts';
import { jsonUtf8ByteLength } from '../data/utf8Chunks.ts';
import {
  AssetAssembler, MAX_SYNC_ASSET_CHARS, applyValidatedDelta, assetIdFor, assetLengthFromId, buildSyncBoardView, chunkAsset,
  collectAssetRefs, deriveSyncEvents, diffBoardView, isAssetChunk, isAssetWant,
  isSyncBoardView, isSyncDelta, isSyncEventBatch,
  type AssetChunk, type SyncBoardView, type SyncDelta, type SyncEvent, type SyncObservation,
} from '../data/multiplayerSync.ts';
import { isBoardImage, isBoardModel } from '../data/tacticalBoard.ts';

export type BoardSyncSource = Parameters<typeof buildSyncBoardView>[0];

export interface BoardSyncCallbacks {
  onView: (view: SyncBoardView | null) => void;
  onEvents: (events: SyncEvent[]) => void;
  onAssetsChanged: () => void;
  authorizePlayerAsset?: (peerId: string, characterId: string) => boolean;
  onPlayerAsset?: (peerId: string, characterId: string, id: string, data: string) => void;
}

export interface BoardSyncController {
  /** Host only: publish the latest board and what changed since the last call. */
  push: (source: BoardSyncSource | null, observation: SyncObservation) => void;
  asset: (id: string) => string | undefined;
  /** Player only: upload a validated image or custom GLB/STL model for the assigned character. */
  uploadAsset: (characterId: string, data: string) => Promise<string>;
  progress: () => { have: number; total: number };
  dispose: () => void;
}

interface PlayerAssetUploadResult {
  id: string;
  characterId: string;
  ok: boolean;
  message: string;
}

const WANT_RETRY_MS = 8000;
const RESYNC_MIN_MS = 2000;
const MAX_CACHE_CHARS = 64_000_000;
const MAX_DIRECT_MESSAGE_BYTES = 12_000;

type ChunkedBoardMessage =
  | { kind: 'full'; seq: number; view: SyncBoardView }
  | { kind: 'delta'; delta: SyncDelta }
  | { kind: 'events'; events: SyncEvent[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Host: sends the full board to each joining peer, then deltas, events and requested media chunks.
 * Player: validates everything from the GM, requests missing assets and asks for a fresh full
 * view whenever a delta does not follow the sequence it last applied.
 */
export function attachBoardSync(room: Room, asHost: boolean, callbacks: BoardSyncCallbacks): BoardSyncController {
  // Payloads are plain JSON and are validated on receipt, so the transport types stay loose.
  const action = <T>(name: string, admin: boolean) =>
    room.makeAction(name, admin ? { roles: 'admin' } : undefined) as unknown as MessageAction<T>;
  const fullAction = action<{ seq: number; view: SyncBoardView }>('board-full', true);
  const deltaAction = action<SyncDelta>('board-delta', true);
  const eventAction = action<{ events: SyncEvent[] }>('sync-events', true);
  const boardChunkAction = action<WireChunk>('board-payload-chunk', true);
  const chunkAction = action<AssetChunk>('asset-chunk', true);
  const playerAssetAction = action<{ characterId: string; chunk: AssetChunk }>('player-asset-upload', false);
  const playerAssetResultAction = action<PlayerAssetUploadResult>('player-asset-upload-result', true);
  const wantAction = action<{ ids: string[] }>('asset-want', false);
  const resyncAction = action<{ need: true }>('board-resync', false);
  const unsubs: (() => void)[] = [];
  let disposed = false;

  // ── host state ──
  let seq = 0;
  let current: SyncBoardView | null = null;
  let boardTransferSequence = 0;
  const boardAssembler = new WireChunkAssembler(8);
  let hostAssets = new Map<string, string>();
  let observed: SyncObservation | null = null;
  const lastResync = new Map<string, number>();
  const streams = new Map<string, Promise<void>>();
  const queued = new Set<string>();

  // ── player state ──
  let view: SyncBoardView | null = null;
  let hostPeerId: string | null = null;
  let lastResyncAsk = 0;
  const assets = new Map<string, string>();
  const wanted = new Map<string, number>();
  const assembler = new AssetAssembler();
  const uploadAssemblers = new Map<string, AssetAssembler>();
  const uploadRate = new Map<string, number[]>();
  const pendingUploads = new Map<string, {
    characterId: string;
    resolve: (id: string) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }>();
  let cacheChars = 0;

  const sendChunkedBoardMessage = (message: ChunkedBoardMessage, target?: string) => {
    const transferId = `board-${Date.now().toString(36)}-${(++boardTransferSequence).toString(36)}`;
    const chunks = splitIntoWireChunks(transferId, JSON.stringify(message));
    void (async () => {
      for (const chunk of chunks) {
        if (disposed) return;
        await boardChunkAction.send(chunk, target ? { target } : undefined).catch(() => {});
      }
    })();
  };

  const sendFull = (target?: string) => {
    if (!current) return;
    const message = { seq, view: current };
    if (jsonUtf8ByteLength(message) <= MAX_DIRECT_MESSAGE_BYTES) {
      fullAction.send(message, target ? { target } : undefined).catch(() => {});
    } else {
      sendChunkedBoardMessage({ kind: 'full', ...message }, target);
    }
  };

  const sendDelta = (delta: SyncDelta) => {
    if (jsonUtf8ByteLength(delta) <= MAX_DIRECT_MESSAGE_BYTES) {
      deltaAction.send(delta).catch(() => {});
    } else {
      sendChunkedBoardMessage({ kind: 'delta', delta });
    }
  };

  const stream = (peerId: string, ids: string[]) => {
    const todo = ids.filter(id => hostAssets.has(id) && !queued.has(`${peerId}|${id}`));
    todo.forEach(id => queued.add(`${peerId}|${id}`));
    const run = async () => {
      for (const id of todo) {
        const data = hostAssets.get(id);
        if (data && !disposed) {
          let sent = 0;
          for (const chunk of chunkAsset(id, data)) {
            if (disposed) break;
            await chunkAction.send(chunk, { target: peerId }).catch(() => {});
            if (++sent % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
        queued.delete(`${peerId}|${id}`);
      }
    };
    streams.set(peerId, (streams.get(peerId) ?? Promise.resolve()).then(run, run));
  };

  const requestMissing = () => {
    if (asHost || !view || !hostPeerId) return;
    const now = Date.now();
    const missing = collectAssetRefs(view).filter(id => !assets.has(id) && now - (wanted.get(id) ?? 0) > WANT_RETRY_MS);
    if (!missing.length) return;
    const ids = missing.slice(0, 64);
    ids.forEach(id => wanted.set(id, now));
    wantAction.send({ ids }, { target: hostPeerId }).catch(() => {});
  };

  const askResync = () => {
    const now = Date.now();
    if (!hostPeerId || now - lastResyncAsk < RESYNC_MIN_MS) return;
    lastResyncAsk = now;
    resyncAction.send({ need: true }, { target: hostPeerId }).catch(() => {});
  };

  const pruneCache = () => {
    if (cacheChars <= MAX_CACHE_CHARS || !view) return;
    const live = new Set(collectAssetRefs(view));
    for (const [id, data] of assets) {
      if (cacheChars <= MAX_CACHE_CHARS) break;
      if (live.has(id)) continue;
      assets.delete(id);
      cacheChars -= data.length;
    }
  };

  if (asHost) {
    unsubs.push(room.onPeerJoin(peer => { sendFull(peer.peerId); }, { replay: true }));
    unsubs.push(resyncAction.onMessage((_message, ctx) => {
      if (ctx.roles.includes('admin')) return;
      const now = Date.now();
      if (now - (lastResync.get(ctx.peerId) ?? 0) < 1000) return;
      lastResync.set(ctx.peerId, now);
      sendFull(ctx.peerId);
    }));
    unsubs.push(wantAction.onMessage((message, ctx) => {
      if (ctx.roles.includes('admin') || !isAssetWant(message)) return;
      stream(ctx.peerId, message.ids);
    }));
    unsubs.push(playerAssetAction.onMessage((packet, ctx) => {
      if (ctx.roles.includes('admin') || !packet || typeof packet.characterId !== 'string'
        || packet.characterId.length > 128 || !isAssetChunk(packet.chunk)
        || !callbacks.authorizePlayerAsset?.(ctx.peerId, packet.characterId)) return;
      if (packet.chunk.index === 0) {
        const now = Date.now();
        const recent = (uploadRate.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 4) {
          playerAssetResultAction.send({
            id: packet.chunk.id,
            characterId: packet.characterId,
            ok: false,
            message: 'Too many images were uploaded. Wait a few seconds and try again.',
          }, { target: ctx.peerId }).catch(() => {});
          return;
        }
        recent.push(now);
        uploadRate.set(ctx.peerId, recent);
      }
      const key = `${ctx.peerId}|${packet.characterId}|${packet.chunk.id}`;
      let uploadAssembler = uploadAssemblers.get(key);
      if (!uploadAssembler) {
        if (uploadAssemblers.size >= 24) {
          playerAssetResultAction.send({
            id: packet.chunk.id,
            characterId: packet.characterId,
            ok: false,
            message: 'The host is processing other uploads. Try again shortly.',
          }, { target: ctx.peerId }).catch(() => {});
          return;
        }
        uploadAssembler = new AssetAssembler();
        uploadAssemblers.set(key, uploadAssembler);
      }
      const result = uploadAssembler.accept(packet.chunk, id => {
        const length = assetLengthFromId(id);
          return length !== null && length <= MAX_SYNC_ASSET_CHARS;
      });
      if (result.status !== 'complete') {
        if (result.status === 'rejected') {
          uploadAssemblers.delete(key);
          playerAssetResultAction.send({
            id: packet.chunk.id,
            characterId: packet.characterId,
            ok: false,
            message: result.reason,
          }, { target: ctx.peerId }).catch(() => {});
        }
        return;
      }
      uploadAssemblers.delete(key);
      const validImage = isBoardImage(result.data);
      const validModel = result.data.length <= MAX_SYNC_ASSET_CHARS
        && (isBoardModel(result.data, 'glb') || isBoardModel(result.data, 'stl'));
      if (!validImage && !validModel) {
        playerAssetResultAction.send({
          id: result.id, characterId: packet.characterId, ok: false, message: 'The uploaded file is not a supported image or GLB/STL model.',
        }, { target: ctx.peerId }).catch(() => {});
        return;
      }
      callbacks.onPlayerAsset?.(ctx.peerId, packet.characterId, result.id, result.data);
      playerAssetResultAction.send({
        id: result.id, characterId: packet.characterId, ok: true, message: 'Image uploaded.',
      }, { target: ctx.peerId }).catch(() => {});
    }));
  } else {
    const applyFull = (message: unknown, peerId: string, roles: string[]) => {
      if (!roles.includes('admin') || !isRecord(message)
        || !Number.isSafeInteger(message.seq) || !isSyncBoardView(message.view)) return;
      hostPeerId = peerId;
      seq = message.seq as number;
      view = message.view;
      callbacks.onView(view);
      requestMissing();
    };
    const applyDelta = (delta: unknown, peerId: string, roles: string[]) => {
      if (!roles.includes('admin') || !isSyncDelta(delta)) return;
      hostPeerId = peerId;
      if (!view || delta.baseSeq !== seq || delta.seq !== seq + 1) { askResync(); return; }
      const next = applyValidatedDelta(view, delta);
      if (!next) { askResync(); return; }
      view = next;
      seq = delta.seq;
      callbacks.onView(view);
      requestMissing();
    };
    unsubs.push(fullAction.onMessage((message, ctx) => {
      applyFull(message, ctx.peerId, ctx.roles);
    }));
    unsubs.push(deltaAction.onMessage((delta, ctx) => {
      applyDelta(delta, ctx.peerId, ctx.roles);
    }));
    unsubs.push(eventAction.onMessage((batch, ctx) => {
      if (ctx.roles.includes('admin') && isSyncEventBatch(batch)) callbacks.onEvents(batch.events);
    }));
    unsubs.push(boardChunkAction.onMessage((chunk, ctx) => {
      if (!ctx.roles.includes('admin') || !isWireChunk(chunk)) return;
      const result = boardAssembler.accept(chunk);
      if (result.status !== 'complete') return;
      try {
        const message: unknown = JSON.parse(result.data);
        if (!isRecord(message)) return;
        if (message.kind === 'full') {
          applyFull({ seq: message.seq, view: message.view }, ctx.peerId, ctx.roles);
        } else if (message.kind === 'delta') {
          applyDelta(message.delta, ctx.peerId, ctx.roles);
        } else if (message.kind === 'events' && isSyncEventBatch({ events: message.events })) {
          callbacks.onEvents((message as { events: SyncEvent[] }).events);
        }
      } catch {
        askResync();
      }
    }));
    unsubs.push(chunkAction.onMessage((chunk, ctx) => {
      if (!ctx.roles.includes('admin') || !isAssetChunk(chunk) || !view) return;
      const live = new Set(collectAssetRefs(view));
      const result = assembler.accept(chunk, id => live.has(id) && wanted.has(id) && !assets.has(id));
      if (result.status === 'complete') {
        assets.set(result.id, result.data);
        cacheChars += result.data.length;
        wanted.delete(result.id);
        pruneCache();
        callbacks.onAssetsChanged();
      } else if (result.status === 'rejected') {
        wanted.delete(result.id);
      }
    }));
    unsubs.push(playerAssetResultAction.onMessage((result, ctx) => {
      if (!ctx.roles.includes('admin') || !result || typeof result.id !== 'string'
        || typeof result.characterId !== 'string' || typeof result.ok !== 'boolean') return;
      const pending = pendingUploads.get(result.id);
      if (!pending || pending.characterId !== result.characterId) return;
      clearTimeout(pending.timeout);
      pendingUploads.delete(result.id);
      if (result.ok) pending.resolve(result.id);
      else pending.reject(new Error(result.message || 'The host rejected this image upload.'));
    }));
    unsubs.push(room.onPeerJoin(() => requestMissing(), { replay: true }));
  }
  const retry = asHost ? null : setInterval(requestMissing, 6000);

  return {
    push(source, observation) {
      if (!asHost || disposed) return;
      const previousObservation = observed;
      observed = observation;
      if (!source) { current = null; hostAssets = new Map(); return; }
      const built = buildSyncBoardView(source);
      hostAssets = built.assets;
      if (!current) {
        seq = Math.max(1, seq + 1);
        current = built.view;
        sendFull();
      } else {
        const delta = diffBoardView(current, built.view, seq + 1);
        if (delta !== undefined) {
          seq += 1;
          current = built.view;
          if (delta === null) sendFull();
          else sendDelta(delta);
        }
      }
      const events = deriveSyncEvents(previousObservation, observation);
      if (events.length) {
        const batch = { events };
        if (jsonUtf8ByteLength(batch) <= MAX_DIRECT_MESSAGE_BYTES) eventAction.send(batch).catch(() => {});
        else sendChunkedBoardMessage({ kind: 'events', events });
      }
    },
    asset: id => assets.get(id),
    async uploadAsset(characterId, data) {
      if (asHost || disposed) throw new Error('Only a connected player can upload character artwork.');
      if (!hostPeerId) throw new Error('Wait for the GM board to connect before uploading artwork.');
      const validImage = isBoardImage(data) && data.length <= 2_500_000;
      const validModel = data.length <= MAX_SYNC_ASSET_CHARS
        && (isBoardModel(data, 'glb') || isBoardModel(data, 'stl'));
      if (characterId.length > 128 || (!validImage && !validModel)) {
        throw new Error('Choose a supported image under 2.5 MB or a GLB/STL model under 6 MB.');
      }
      const id = assetIdFor(data);
      return new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pendingUploads.delete(id);
          reject(new Error('The image upload did not receive confirmation from the GM.'));
        }, 30_000);
        pendingUploads.set(id, { characterId, resolve, reject, timeout });
        (async () => {
          try {
            for (const chunk of chunkAsset(id, data)) {
              if (disposed) throw new Error('The multiplayer session ended before the image upload completed.');
              await playerAssetAction.send({ characterId, chunk }, { target: hostPeerId! });
            }
          } catch (error) {
            clearTimeout(timeout);
            pendingUploads.delete(id);
            reject(error instanceof Error ? error : new Error('The image upload could not be sent.'));
          }
        })();
      });
    },
    progress() {
      const ids = view ? collectAssetRefs(view) : [];
      return { have: ids.filter(id => assets.has(id)).length, total: ids.length };
    },
    dispose() {
      disposed = true;
      if (retry) clearInterval(retry);
      unsubs.splice(0).forEach(unsubscribe => unsubscribe());
      assembler.clear();
      boardAssembler.clear();
      uploadAssemblers.forEach(item => item.clear());
      uploadAssemblers.clear();
      uploadRate.clear();
      pendingUploads.forEach(pending => {
        clearTimeout(pending.timeout);
        pending.reject(new Error('The multiplayer session ended before the image upload completed.'));
      });
      pendingUploads.clear();
    },
  };
}
