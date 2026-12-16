import type { MessageAction, Room } from 'trystero';
import {
  AssetAssembler, applyValidatedDelta, buildSyncBoardView, chunkAsset, collectAssetRefs, deriveSyncEvents,
  diffBoardView, isAssetChunk, isAssetWant, isSyncBoardView, isSyncDelta, isSyncEventBatch,
  type AssetChunk, type SyncBoardView, type SyncDelta, type SyncEvent, type SyncObservation,
} from '../data/multiplayerSync.ts';

export type BoardSyncSource = Parameters<typeof buildSyncBoardView>[0];

export interface BoardSyncCallbacks {
  onView: (view: SyncBoardView | null) => void;
  onEvents: (events: SyncEvent[]) => void;
  onAssetsChanged: () => void;
}

export interface BoardSyncController {
  /** Host only: publish the latest board and what changed since the last call. */
  push: (source: BoardSyncSource | null, observation: SyncObservation) => void;
  asset: (id: string) => string | undefined;
  progress: () => { have: number; total: number };
  dispose: () => void;
}

const WANT_RETRY_MS = 8000;
const RESYNC_MIN_MS = 2000;
const MAX_CACHE_CHARS = 64_000_000;

/**
 * Host: sends the full board to each joining peer, then deltas, events and requested image chunks.
 * Player: validates everything from the GM, requests missing images and asks for a fresh full
 * view whenever a delta does not follow the sequence it last applied.
 */
export function attachBoardSync(room: Room, asHost: boolean, callbacks: BoardSyncCallbacks): BoardSyncController {
  // Payloads are plain JSON and are validated on receipt, so the transport types stay loose.
  const action = <T>(name: string, admin: boolean) =>
    room.makeAction(name, admin ? { roles: 'admin' } : undefined) as unknown as MessageAction<T>;
  const fullAction = action<{ seq: number; view: SyncBoardView }>('board-full', true);
  const deltaAction = action<SyncDelta>('board-delta', true);
  const eventAction = action<{ events: SyncEvent[] }>('sync-events', true);
  const chunkAction = action<AssetChunk>('asset-chunk', true);
  const wantAction = action<{ ids: string[] }>('asset-want', false);
  const resyncAction = action<{ need: true }>('board-resync', false);
  const unsubs: (() => void)[] = [];
  let disposed = false;

  // ── host state ──
  let seq = 0;
  let current: SyncBoardView | null = null;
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
  let cacheChars = 0;

  const sendFull = (target?: string) => {
    if (!current) return;
    fullAction.send({ seq, view: current }, target ? { target } : undefined).catch(() => {});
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
  } else {
    unsubs.push(fullAction.onMessage((message, ctx) => {
      if (!ctx.roles.includes('admin')) return;
      if (!message || !Number.isSafeInteger(message.seq) || !isSyncBoardView(message.view)) return;
      hostPeerId = ctx.peerId;
      seq = message.seq;
      view = message.view;
      callbacks.onView(view);
      requestMissing();
    }));
    unsubs.push(deltaAction.onMessage((delta, ctx) => {
      if (!ctx.roles.includes('admin') || !isSyncDelta(delta)) return;
      hostPeerId = ctx.peerId;
      if (!view || delta.baseSeq !== seq || delta.seq !== seq + 1) { askResync(); return; }
      const next = applyValidatedDelta(view, delta);
      if (!next) { askResync(); return; }
      view = next;
      seq = delta.seq;
      callbacks.onView(view);
      requestMissing();
    }));
    unsubs.push(eventAction.onMessage((batch, ctx) => {
      if (ctx.roles.includes('admin') && isSyncEventBatch(batch)) callbacks.onEvents(batch.events);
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
          else deltaAction.send(delta).catch(() => {});
        }
      }
      const events = deriveSyncEvents(previousObservation, observation);
      if (events.length) eventAction.send({ events }).catch(() => {});
    },
    asset: id => assets.get(id),
    progress() {
      const ids = view ? collectAssetRefs(view) : [];
      return { have: ids.filter(id => assets.has(id)).length, total: ids.length };
    },
    dispose() {
      disposed = true;
      if (retry) clearInterval(retry);
      unsubs.splice(0).forEach(unsubscribe => unsubscribe());
      assembler.clear();
    },
  };
}
