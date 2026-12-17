/**
 * Bridge between the multiplayer layer and the campaign store on a player device. The multiplayer
 * layer pushes host replica data in; the store pushes the player's local changes back out.
 */
import type { PlayerStatePatch } from './replicaState.ts';

export type ReplicaMessage =
  | { type: 'data'; data: Record<string, unknown>; board: ReplicaBoard | null }
  | { type: 'exit' };

export interface ReplicaBoard {
  mapId: string;
  mapName: string;
  board: unknown;
  library: unknown[];
}

const listeners = new Set<(message: ReplicaMessage) => void>();
let uploader: ((patch: PlayerStatePatch) => void) | null = null;

export function subscribeReplica(listener: (message: ReplicaMessage) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function publishReplica(message: ReplicaMessage): void {
  listeners.forEach(listener => listener(message));
}

export function setReplicaUploader(next: ((patch: PlayerStatePatch) => void) | null): void {
  uploader = next;
}

let endTurnUploader: (() => void) | null = null;
export function setReplicaEndTurn(next: (() => void) | null): void { endTurnUploader = next; }
export function requestReplicaEndTurn(): void { endTurnUploader?.(); }

export function uploadReplicaPatch(patch: PlayerStatePatch): void {
  uploader?.(patch);
}
