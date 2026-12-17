export const REPLICA_TRANSFER_CHUNK_CHARS = 8_000;
export const MAX_REPLICA_TRANSFER_CHARS = 16_000_000;
const MAX_REPLICA_TRANSFER_CHUNKS = Math.ceil(MAX_REPLICA_TRANSFER_CHARS / REPLICA_TRANSFER_CHUNK_CHARS);

export interface ReplicaTransferChunk {
  transferId: string;
  index: number;
  count: number;
  data: string;
}

export function replicaJsonUtf8Size(value: unknown): number {
  const json = JSON.stringify(value);
  let bytes = 0;
  for (let index = 0; index < json.length; index += 1) {
    const code = json.charCodeAt(index);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff
      && index + 1 < json.length
      && json.charCodeAt(index + 1) >= 0xdc00
      && json.charCodeAt(index + 1) <= 0xdfff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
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
    && typeof chunk.data === 'string';
}

export function chunkReplicaData(transferId: string, data: string): ReplicaTransferChunk[] {
  if (!transferId || transferId.length > 128) throw new Error('Invalid campaign-copy transfer ID.');
  if (!data || data.length > MAX_REPLICA_TRANSFER_CHARS) {
    throw new Error('The campaign copy exceeds the multiplayer transfer limit.');
  }
  const count = Math.ceil(data.length / REPLICA_TRANSFER_CHUNK_CHARS);
  return Array.from({ length: count }, (_, index) => ({
    transferId,
    index,
    count,
    data: data.slice(index * REPLICA_TRANSFER_CHUNK_CHARS, (index + 1) * REPLICA_TRANSFER_CHUNK_CHARS),
  }));
}

/** Reassembles the host's explicitly requested campaign copy from bounded-size packets. */
export class ReplicaTransferAssembler {
  private transferId: string | null = null;
  private count = 0;
  private received = 0;
  private chars = 0;
  private chunks: (string | undefined)[] = [];

  accept(chunk: ReplicaTransferChunk): ReplicaTransferResult {
    const reject = (reason: string): ReplicaTransferResult => {
      this.clear();
      return { status: 'rejected', reason };
    };
    if (!isReplicaTransferChunk(chunk) || chunk.count < 1 || chunk.count > MAX_REPLICA_TRANSFER_CHUNKS
      || chunk.index < 0 || chunk.index >= chunk.count || chunk.data.length < 1
      || chunk.data.length > REPLICA_TRANSFER_CHUNK_CHARS
      || (chunk.index < chunk.count - 1 && chunk.data.length !== REPLICA_TRANSFER_CHUNK_CHARS)) {
      return reject('Invalid campaign-copy chunk.');
    }
    if (this.transferId !== chunk.transferId) {
      this.transferId = chunk.transferId;
      this.count = chunk.count;
      this.received = 0;
      this.chars = 0;
      this.chunks = new Array(chunk.count);
    } else if (this.count !== chunk.count) {
      return reject('Campaign-copy chunk count changed during transfer.');
    }
    const previous = this.chunks[chunk.index];
    if (previous !== undefined && previous !== chunk.data) return reject('Conflicting campaign-copy chunk.');
    if (previous === undefined) {
      this.chunks[chunk.index] = chunk.data;
      this.received += 1;
      this.chars += chunk.data.length;
      if (this.chars > MAX_REPLICA_TRANSFER_CHARS) return reject('Campaign copy exceeds the transfer limit.');
    }
    if (this.received < this.count) return { status: 'partial', received: this.received, count: this.count };
    const data = this.chunks.join('');
    this.clear();
    return { status: 'complete', data };
  }

  clear() {
    this.transferId = null;
    this.count = 0;
    this.received = 0;
    this.chars = 0;
    this.chunks = [];
  }
}
