import {
  WIRE_CHUNK_BYTES,
  WireChunkAssembler,
  assetMatchesId,
  collectExternalAssetIds,
  externalizeDataUris,
  internalizeAssets,
  isWireChunk,
  splitIntoWireChunks,
  type WireChunk,
} from '@/data/wireChunks';

interface Sender<T> {
  send: (data: T, options?: { target?: string | string[] }) => Promise<unknown>;
  onMessage: (handler: (data: T, ctx: { peerId: string; roles: string[] }) => void) => () => void;
}
/** The slice of a Trystero room this transport needs. */
export interface ChunkedRoom {
  makeAction: <T>(name: string, options?: { roles?: string | string[] }) => Sender<T>;
  onPeerJoin: (handler: (peer: { peerId: string }) => void, options?: { replay?: boolean }) => () => void;
}

export interface ChunkedState<T> {
  get: () => T;
  set: (value: T) => Promise<void>;
  onChange: (handler: (value: T, ctx: { roles: string[]; peerId: string }) => void, options?: { replay?: boolean }) => () => void;
  dispose: () => void;
}

interface Envelope { seq: number; json: string }

/**
 * Admin-authored state delivered as <=12 KB chunks with inline media moved into
 * content-addressed assets that peers request once and cache for the session.
 */
export function makeChunkedState<T>(
  room: ChunkedRoom,
  name: string,
  initial: T,
  options: { isHost: boolean; validate: (value: unknown) => boolean },
): ChunkedState<T> {
  const stateAction = room.makeAction<WireChunk>(`${name}-chunk`, { roles: 'admin' });
  const wantAction = room.makeAction<{ ids: string[] }>(`${name}-want`);
  const assetAction = room.makeAction<WireChunk>(`${name}-asset`, { roles: 'admin' });

  let current = initial;
  let seq = 0;
  let appliedSeq = -1;
  let latestChunks: WireChunk[] = [];
  const hostAssets = new Map<string, string>();
  const assetCache = new Map<string, string>();
  const requested = new Set<string>();
  const listeners = new Set<(value: T, ctx: { roles: string[]; peerId: string }) => void>();
  const stateAssembler = new WireChunkAssembler();
  const assetAssemblers = new Map<string, WireChunkAssembler>();
  let hostPeerId = '';
  let pending: { envelope: Envelope; parsed: unknown; peerId: string } | null = null;

  const emit = (value: T, peerId: string) => {
    current = value;
    for (const listener of listeners) listener(value, { roles: ['admin'], peerId });
  };

  const tryApply = () => {
    if (!pending) return;
    const { envelope, parsed, peerId } = pending;
    if (collectExternalAssetIds(parsed).some(id => !assetCache.has(id))) return;
    pending = null;
    if (envelope.seq <= appliedSeq) return;
    const value = internalizeAssets(parsed, id => assetCache.get(id));
    if (!options.validate(value)) return;
    appliedSeq = envelope.seq;
    emit(value as T, peerId);
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(stateAction.onMessage((chunk, ctx) => {
    if (options.isHost || !ctx.roles.includes('admin') || !isWireChunk(chunk)) return;
    const result = stateAssembler.accept(chunk);
    if (result.status !== 'complete') return;
    let envelope: Envelope;
    let parsed: unknown;
    try {
      envelope = JSON.parse(result.data) as Envelope;
      if (!Number.isSafeInteger(envelope?.seq) || typeof envelope.json !== 'string') return;
      parsed = JSON.parse(envelope.json);
    } catch { return; }
    if (envelope.seq <= appliedSeq) return;
    hostPeerId = ctx.peerId;
    pending = { envelope, parsed, peerId: ctx.peerId };
    const missing = collectExternalAssetIds(parsed).filter(id => !assetCache.has(id) && !requested.has(id));
    for (let index = 0; index < missing.length; index += 32) {
      const ids = missing.slice(index, index + 32);
      ids.forEach(id => requested.add(id));
      wantAction.send({ ids }, { target: ctx.peerId }).catch(() => ids.forEach(id => requested.delete(id)));
    }
    tryApply();
  }));

  unsubs.push(assetAction.onMessage((chunk, ctx) => {
    if (options.isHost || !ctx.roles.includes('admin') || !isWireChunk(chunk)) return;
    let assembler = assetAssemblers.get(ctx.peerId);
    if (!assembler) { assembler = new WireChunkAssembler(4); assetAssemblers.set(ctx.peerId, assembler); }
    const result = assembler.accept(chunk);
    if (result.status !== 'complete') return;
    // Transfer IDs are the content hash, so a tampered or unrequested asset is dropped.
    if (!requested.has(result.id) || !assetMatchesId(result.id, result.data)) return;
    assetCache.set(result.id, result.data);
    requested.delete(result.id);
    tryApply();
  }));

  if (options.isHost) {
    unsubs.push(wantAction.onMessage((request, ctx) => {
      if (!request || !Array.isArray(request.ids) || request.ids.length > 32) return;
      void (async () => {
        for (const id of request.ids) {
          const data = typeof id === 'string' ? hostAssets.get(id) : undefined;
          if (!data) continue;
          for (const chunk of splitIntoWireChunks(id, data)) {
            await assetAction.send(chunk, { target: ctx.peerId }).catch(() => {});
          }
        }
      })();
    }));
    unsubs.push(room.onPeerJoin(peer => {
      const chunks = latestChunks;
      void (async () => {
        for (const chunk of chunks) await stateAction.send(chunk, { target: peer.peerId }).catch(() => {});
      })();
    }, { replay: false }));
  } else {
    // A joining player asks nothing; the host replays its latest state on peer join.
    void hostPeerId;
  }

  return {
    get: () => current,
    async set(value) {
      current = value;
      if (!options.isHost) return;
      const { value: lean, assets } = externalizeDataUris(value);
      for (const [id, data] of assets) hostAssets.set(id, data);
      seq += 1;
      const envelope: Envelope = { seq, json: JSON.stringify(lean) };
      const chunks = splitIntoWireChunks(`${seq}`, JSON.stringify(envelope));
      latestChunks = chunks;
      for (const chunk of chunks) await stateAction.send(chunk);
    },
    onChange(handler, opts) {
      listeners.add(handler);
      if (opts?.replay && current !== initial) handler(current, { roles: ['admin'], peerId: hostPeerId });
      return () => { listeners.delete(handler); };
    },
    dispose() { unsubs.forEach(off => { try { off(); } catch { /* closed */ } }); listeners.clear(); stateAssembler.clear(); },
  };
}

export { WIRE_CHUNK_BYTES };
