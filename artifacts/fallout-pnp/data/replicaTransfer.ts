import {
  MAX_MULTIPLAYER_PACKET_BYTES, jsonUtf8ByteLength, splitJsonStringToPackets, utf8ByteLength,
} from './utf8Chunks.ts';

export const REPLICA_TRANSFER_CHUNK_CHARS = 11_000;
export const MAX_REPLICA_TRANSFER_BYTES = 16_000_000;
/** @deprecated This limit is measured in UTF-8 bytes, not JavaScript characters. */
export const MAX_REPLICA_TRANSFER_CHARS = MAX_REPLICA_TRANSFER_BYTES;
const MAX_REPLICA_TRANSFER_CHUNKS = Math.ceil(MAX_REPLICA_TRANSFER_BYTES / 1_000);

export interface ReplicaTransferChunk {
  transferId: string;
  index: number;
  count: number;
  data: string;
}

export function replicaJsonUtf8Size(value: unknown): number {
  return jsonUtf8ByteLength(value);
}

export type ReplicaTransferResult =
  | { status: 'partial'; received: number; count: number }
  | { status: 'complete'; data: string }
  | { status: 'rejected'; reason: string };

export function isReplicaTransferChunk(value: unknown): value is ReplicaTransferChunk {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const chunk = value as Partial<ReplicaTransferChunk>;
  return typeof chunk.transferId === 'string' && chunk.transferId.length > 0 && chunk.transferId.length <= 128
    && Number.isSafeInteger(chunk.index) && Number.isSafeInteger(chunk.count)
    && (chunk.count as number) >= 1 && (chunk.count as number) <= MAX_REPLICA_TRANSFER_CHUNKS
    && (chunk.index as number) >= 0 && (chunk.index as number) < (chunk.count as number)
    && typeof chunk.data === 'string' && chunk.data.length >= 1 && chunk.data.length <= REPLICA_TRANSFER_CHUNK_CHARS
    && jsonUtf8ByteLength(value) <= MAX_MULTIPLAYER_PACKET_BYTES;
}

export function chunkReplicaData(transferId: string, data: string): ReplicaTransferChunk[] {
  if (!transferId || transferId.length > 128) throw new Error('Invalid campaign-copy transfer ID.');
  if (!data || utf8ByteLength(data) > MAX_REPLICA_TRANSFER_BYTES) {
    throw new Error('The campaign copy exceeds the multiplayer transfer limit.');
  }
  return splitJsonStringToPackets(
    data,
    (index, count, slice) => ({ transferId, index, count, data: slice }),
    MAX_MULTIPLAYER_PACKET_BYTES,
  );
}

/** Reassembles the host's explicitly requested campaign copy from bounded-size packets. */
export class ReplicaTransferAssembler {
  private partial = new Map<string, {
    count: number;
    received: number;
    bytes: number;
    chunks: (string | undefined)[];
  }>();

  accept(chunk: ReplicaTransferChunk): ReplicaTransferResult {
    const reject = (reason: string): ReplicaTransferResult => {
      if (typeof chunk?.transferId === 'string') this.partial.delete(chunk.transferId);
      return { status: 'rejected', reason };
    };
    if (!isReplicaTransferChunk(chunk)) {
      return reject('Invalid campaign-copy chunk.');
    }
    let entry = this.partial.get(chunk.transferId);
    if (!entry) {
      if (this.partial.size >= 8) this.partial.delete(this.partial.keys().next().value as string);
      entry = { count: chunk.count, received: 0, bytes: 0, chunks: new Array(chunk.count) };
      this.partial.set(chunk.transferId, entry);
    } else if (entry.count !== chunk.count) {
      return reject('Campaign-copy chunk count changed during transfer.');
    }
    const previous = entry.chunks[chunk.index];
    if (previous !== undefined && previous !== chunk.data) return reject('Conflicting campaign-copy chunk.');
    if (previous === undefined) {
      entry.chunks[chunk.index] = chunk.data;
      entry.received += 1;
      entry.bytes += utf8ByteLength(chunk.data);
      if (entry.bytes > MAX_REPLICA_TRANSFER_BYTES) return reject('Campaign copy exceeds the transfer limit.');
    }
    if (entry.received < entry.count) {
      return { status: 'partial', received: entry.received, count: entry.count };
    }
    const data = entry.chunks.join('');
    this.partial.delete(chunk.transferId);
    return { status: 'complete', data };
  }

  clear() {
    this.partial.clear();
  }
}
