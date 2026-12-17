import assert from 'node:assert/strict';
import test from 'node:test';
import { attachBoardSync } from '../context/boardSyncTransport.ts';
import type { SyncEvent, SyncObservation } from './multiplayerSync.ts';
import type { TacticalBoard } from './tacticalBoard.ts';

type Handler = (data: any, ctx: { peerId: string; roles: string[] }) => void;
class FakeRoom {
  handlers = new Map<string, Handler[]>();
  joinHandlers: ((peer: { peerId: string }) => void)[] = [];
  peers = new Map<string, FakeRoom>();
  id: string;
  roles: string[];
  constructor(id: string, roles: string[]) { this.id = id; this.roles = roles; }
  connect(other: FakeRoom) {
    this.peers.set(other.id, other); other.peers.set(this.id, this);
    this.joinHandlers.forEach(h => h({ peerId: other.id })); other.joinHandlers.forEach(h => h({ peerId: this.id }));
  }
  onPeerJoin(h: (peer: { peerId: string }) => void, opts?: { replay?: boolean }) {
    this.joinHandlers.push(h);
    if (opts?.replay) for (const id of this.peers.keys()) h({ peerId: id });
    return () => {};
  }
  makeAction(name: string) {
    return {
      send: async (data: unknown, opts?: { target?: string }) => {
        const json = JSON.parse(JSON.stringify(data));
        for (const [id, peer] of this.peers) {
          if (opts?.target && opts.target !== id) continue;
          await Promise.resolve();
          (peer.handlers.get(name) ?? []).forEach(h => h(json, { peerId: this.id, roles: this.roles }));
        }
      },
      onMessage: (h: Handler) => { this.handlers.set(name, [...(this.handlers.get(name) ?? []), h]); return () => {}; },
    };
  }
}

const IMAGE = (() => { const body = 'iVBORw0KGgo' + 'A'.repeat(30_000); return `data:image/png;base64,${body.slice(0, body.length - (body.length % 4))}`; })();
const board = (q: number): TacticalBoard => ({
  version: 1, grid: 'hex', metersPerCell: 1.5, columns: 10, rows: 10, backgroundScale: 1, movementTerrain: 1,
  backgroundDataUri: IMAGE, tokens: [{ characterId: 'pc', q, r: 0, width: 1, length: 1, facing: 0 }], obstacles: [],
} as unknown as TacticalBoard);
const obs = (q: number): SyncObservation => ({ characters: [{ id: 'pc', type: 'pc', hp: 10, maxHp: 10 }], tokens: [{ characterId: 'pc', q, r: 0 }], log: [] });
const source = (q: number) => ({ map: { id: 'm', name: 'Vault', board: board(q) }, library: [], characters: [{ id: 'pc' }] });
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

test('late joiner gets the full board, streams images, then follows deltas and events', async () => {
  const gm = new FakeRoom('gm', ['admin']);
  const player = new FakeRoom('p1', []);
  const hostViews: unknown[] = [];
  const host = attachBoardSync(gm as never, true, { onView: v => hostViews.push(v), onEvents: () => {}, onAssetsChanged: () => {} });
  host.push(source(1), obs(1));

  let view: any = null; let assetsChanged = 0; const events: SyncEvent[] = [];
  const guest = attachBoardSync(player as never, false, { onView: v => { view = v; }, onEvents: e => events.push(...e), onAssetsChanged: () => { assetsChanged++; } });
  gm.connect(player);
  await wait(100);
  assert.equal(view.board.tokens[0].q, 1);
  assert.equal(assetsChanged, 1);
  assert.deepEqual(guest.progress(), { have: 1, total: 1 });
  const id = /asset:(a1:[^"]+)/.exec(JSON.stringify(view))![1];
  assert.equal(guest.asset(id), IMAGE);

  host.push(source(4), obs(4));
  await wait();
  assert.equal(view.board.tokens[0].q, 4);
  assert.deepEqual(events.map(e => e.kind), ['move']);
  assert.equal(assetsChanged, 1, 'unchanged images are not re-sent');

  host.dispose(); guest.dispose();
});

test('a player that misses a delta asks for a fresh full view', async () => {
  const gm = new FakeRoom('gm', ['admin']);
  const player = new FakeRoom('p1', []);
  const host = attachBoardSync(gm as never, true, { onView: () => {}, onEvents: () => {}, onAssetsChanged: () => {} });
  host.push(source(1), obs(1));
  let view: any = null;
  const guest = attachBoardSync(player as never, false, { onView: v => { view = v; }, onEvents: () => {}, onAssetsChanged: () => {} });
  gm.connect(player);
  await wait(60);
  // The player's link drops for one update.
  gm.peers.delete('p1');
  host.push(source(2), obs(2));
  gm.peers.set('p1', player);
  host.push(source(3), obs(3));
  await wait(60);
  assert.equal(view.board.tokens[0].q, 3);
  host.dispose(); guest.dispose();
});

test('players ignore board data that is not from the GM', async () => {
  const fake = new FakeRoom('p1', []);
  const imposter = new FakeRoom('p2', []);
  let view: unknown = null;
  const guest = attachBoardSync(fake as never, false, { onView: v => { view = v; }, onEvents: () => {}, onAssetsChanged: () => {} });
  fake.connect(imposter);
  await imposter.makeAction('board-full').send({ seq: 1, view: { version: 1 } });
  await wait();
  assert.equal(view, null);
  guest.dispose();
});

test('assigned players can upload an image that the host validates before accepting', async () => {
  const gm = new FakeRoom('gm', ['admin']);
  const player = new FakeRoom('p1', []);
  let received: { peerId: string; characterId: string; id: string; data: string } | null = null;
  const host = attachBoardSync(gm as never, true, {
    onView: () => {}, onEvents: () => {}, onAssetsChanged: () => {},
    authorizePlayerAsset: (peerId, characterId) => peerId === 'p1' && characterId === 'pc',
    onPlayerAsset: (peerId, characterId, id, data) => { received = { peerId, characterId, id, data }; },
  });
  host.push(source(1), obs(1));
  const guest = attachBoardSync(player as never, false, { onView: () => {}, onEvents: () => {}, onAssetsChanged: () => {} });
  gm.connect(player);
  await wait(80);
  const id = await guest.uploadAsset('pc', IMAGE);
  const result = received as { peerId: string; characterId: string; id: string; data: string } | null;
  assert.equal(result?.peerId, 'p1');
  assert.equal(result?.characterId, 'pc');
  assert.equal(result?.id, id);
  assert.equal(result?.data, IMAGE);
  host.dispose(); guest.dispose();
});
