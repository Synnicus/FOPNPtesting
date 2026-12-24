import assert from 'node:assert/strict';
import { computeReplicaDelta } from './replicaProtocol.ts';
import { buildReplica } from './replicaState.ts';
import { chunkReplicaData, ReplicaTransferAssembler, replicaJsonUtf8Size } from './replicaTransfer.ts';
import {
  WireChunkAssembler, assetMatchesId, collectExternalAssetIds, externalizeDataUris, internalizeAssets, splitIntoWireChunks, wireChunkBytes,
} from './wireChunks.ts';
import test from 'node:test';
import {
  AssetAssembler, SYNC_CHUNK_CHARS, applyValidatedDelta, assetIdFor, buildCharacterArtworkSnapshot, buildSyncBoardView, chunkAsset,
  collectAssetRefs, mergeLiveBoardCharacterState,
  isCharacterArtworkSnapshot, mergeCharacterArtworkSnapshot,
  deriveSyncEvents, diffBoardView, hydrateBoardView, isAssetWant, isSyncBoardView, isSyncDelta, isSyncEvent,
  type SyncObservation,
} from './multiplayerSync.ts';
import type { TacticalBoard } from './tacticalBoard.ts';
import type { Character } from '../context/types.ts';
import { jsonUtf8ByteLength } from './utf8Chunks.ts';

const IMAGE = (() => { const body = 'iVBORw0KGgo' + 'A'.repeat(25_000); return `data:image/png;base64,${body.slice(0, body.length - (body.length % 4))}`; })();
const OTHER = (() => { const body = 'iVBORw0KGgo' + 'B'.repeat(8_000); return `data:image/png;base64,${body.slice(0, body.length - (body.length % 4))}`; })();
const TRAP_IMAGE = (() => { const body = 'iVBORw0KGgo' + 'C'.repeat(4_000); return `data:image/png;base64,${body.slice(0, body.length - (body.length % 4))}`; })();

function board(extra: Partial<TacticalBoard> = {}): TacticalBoard {
  return {
    version: 1, grid: 'hex', metersPerCell: 1.5, columns: 20, rows: 20, backgroundScale: 1,
    backgroundTextureColumns: 10, backgroundTextureRows: 10, movementTerrain: 1,
    backgroundDataUri: IMAGE,
    tokens: [
      { characterId: 'pc', q: 1, r: 1, width: 1, length: 1, facing: 0, imageDataUri: OTHER },
      { characterId: 'stored', q: 2, r: 2, width: 1, length: 1, facing: 0 },
    ],
    obstacles: [{ id: 'o1', name: 'Wall', q: 3, r: 3, width: 1, length: 1, libraryItemId: 'lib1', modelDataUri: 'data:model/gltf-binary;base64,AAAA' } as never],
    ...extra,
  } as TacticalBoard;
}
const source = (b: TacticalBoard) => ({
  map: { id: 'm1', name: 'Vault', board: b },
  library: [{ id: 'lib1', name: 'Wall', imageDataUri: OTHER } as never, { id: 'unused', name: 'x' } as never],
  characters: [{ id: 'pc' }, { id: 'stored', inStorage: true }],
});

test('public view externalizes images, drops obstacle models and stored tokens', () => {
  const { view, assets } = buildSyncBoardView(source(board()));
  assert.equal(JSON.stringify(view).includes('data:'), false);
  assert.deepEqual(view.board.tokens.map(token => token.characterId), ['pc']);
  assert.deepEqual(view.library.map(item => item.id), ['lib1']);
  assert.equal('modelDataUri' in view.board.obstacles[0], false);
  assert.equal(assets.size, 2);
  assert.equal(collectAssetRefs(view).length, 2);
  assert.equal(isSyncBoardView(view), true);
  const full = hydrateBoardView(view, id => assets.get(id));
  assert.equal(full.board.backgroundDataUri, IMAGE);
  assert.equal(hydrateBoardView(view, () => undefined).board.backgroundDataUri, undefined);
});

test('custom trap token art is externalized into peer assets and restored from the shared view', () => {
  const { view, assets } = buildSyncBoardView(source(board({
    trapArtworkOverrides: {
      t13_antipersonnel_mine: {
        iconId: 't13_antipersonnel_mine',
        imageDataUri: TRAP_IMAGE,
        scale: 1.3,
      },
    },
  })));
  const artwork = view.board.trapArtworkOverrides?.t13_antipersonnel_mine;
  assert.ok(artwork?.imageDataUri?.startsWith('asset:'));
  assert.equal(assets.get(artwork!.imageDataUri!.slice('asset:'.length)), TRAP_IMAGE);
  assert.equal(JSON.stringify(view).includes('data:'), false);

  const hydrated = hydrateBoardView(view, id => assets.get(id));
  assert.equal(hydrated.board.trapArtworkOverrides?.t13_antipersonnel_mine.imageDataUri, TRAP_IMAGE);
  assert.equal(hydrated.board.trapArtworkOverrides?.t13_antipersonnel_mine.scale, 1.3);
});

test('public views carry only renderable character fields and sanitize character images', () => {
  const { view, assets } = buildSyncBoardView({
    ...source(board()),
    characters: [{
      id: 'pc', name: 'Player', type: 'pc', race: 'human', currentHp: 12, maxHp: 20,
      currentAP: 4, maxAP: 8, isKnockedOut: false, position: 'standing',
      portrait: IMAGE,
      fo3Appearance: { raceKey: 'human', hairFormId: 42 },
    } as never],
  });
  assert.equal(view.characters[0]?.name, 'Player');
  assert.equal(view.characters[0]?.fo3Appearance?.hairFormId, 42);
  assert.equal(typeof view.characters[0]?.portrait, 'string');
  assert.equal(view.characters[0]?.portrait?.startsWith('asset:'), true);
  assert.equal(JSON.stringify(view).includes('data:'), false);
  assert.equal(assets.size, 2);
  const hydrated = hydrateBoardView(view, id => assets.get(id));
  assert.equal(hydrated.characters[0]?.portrait, IMAGE);
});

test('all character portraits, sprites, and custom models stream as hashed chunks and hydrate onto every peer', () => {
  const customModel = 'data:model/gltf-binary;base64,QUJD';
  const snapshot = buildCharacterArtworkSnapshot([
    {
      id: 'assigned-player', portrait: IMAGE, portraitFit: 'contain', portraitOffset: { x: 0.2, y: 0.7 },
      boardAppearance: {
        imageDataUri: OTHER, modelDataUri: customModel, modelFormat: 'glb', modelName: 'Player model',
        styleOverride: true,
      },
    } as Character,
    { id: 'off-board-character', portrait: OTHER } as Character,
  ]);
  assert.equal(isCharacterArtworkSnapshot(snapshot), true);
  const { value: lean, assets } = externalizeDataUris(snapshot);
  assert.equal(assets.size, 3, 'portrait, board sprite, and custom model are all content-addressed');
  assert.ok(lean[0]?.portrait?.startsWith('asset://'));
  assert.ok(lean[0]?.boardAppearance?.imageDataUri?.startsWith('asset://'));
  assert.ok(lean[0]?.boardAppearance?.modelDataUri?.startsWith('asset://'));

  const received = new Map<string, string>();
  const assembler = new WireChunkAssembler();
  for (const [id, uri] of assets) {
    for (const chunk of splitIntoWireChunks(id, uri)) {
      assert.ok(wireChunkBytes(chunk) <= 12_000);
      const result = assembler.accept(chunk);
      if (result.status === 'complete') {
        assert.ok(assetMatchesId(result.id, result.data));
        received.set(result.id, result.data);
      }
    }
  }
  const hydrated = internalizeAssets(lean, id => received.get(id));
  assert.equal(isCharacterArtworkSnapshot(hydrated), true);
  for (const peerCharacters of [
    [{ id: 'assigned-player' }, { id: 'off-board-character' }],
    [{ id: 'assigned-player' }, { id: 'off-board-character' }],
    [{ id: 'assigned-player' }, { id: 'off-board-character' }],
  ] as Character[][]) {
    const merged = mergeCharacterArtworkSnapshot(peerCharacters as Character[], hydrated);
    assert.equal(merged[0]?.portrait, IMAGE);
    assert.equal(merged[0]?.boardAppearance?.imageDataUri, OTHER);
    assert.equal(merged[0]?.boardAppearance?.modelDataUri, customModel);
    assert.equal(merged[0]?.boardAppearance?.styleOverride, true);
    assert.equal(merged[1]?.portrait, OTHER, 'off-board character artwork is included');
  }
});

test('active board views externalize and hydrate character GLB/STL models', () => {
  const model = 'data:model/gltf-binary;base64,QUJD';
  const { view, assets } = buildSyncBoardView({
    ...source(board()),
    characters: [{
      id: 'pc', name: 'Player', type: 'pc', race: 'human', currentHp: 12, maxHp: 20,
      currentAP: 4, maxAP: 8, isKnockedOut: false, position: 'standing',
      boardAppearance: { modelDataUri: model, modelFormat: 'glb', styleOverride: true },
    } as Character],
  });
  const modelRef = view.characters[0]?.boardAppearance?.modelDataUri;
  assert.equal(typeof modelRef, 'string');
  assert.equal(modelRef?.startsWith('asset:'), true);
  assert.ok(assets.has(modelRef!.slice('asset:'.length)));
  assert.equal(hydrateBoardView(view, id => assets.get(id)).characters[0]?.boardAppearance?.modelDataUri, model);
});

test('live host board vitals refresh player characters without replacing private sheet data', () => {
  const local = {
    id: 'pc',
    name: 'Local full character',
    currentHp: 18,
    maxHp: 20,
    currentAP: 7,
    maxAP: 8,
    isKnockedOut: false,
    position: 'standing',
    special: { strength: 8, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
  } as unknown as Character;
  const offBoard = { ...local, id: 'off-board', name: 'Not on current map' };
  const live = {
    id: 'pc',
    name: 'Host character',
    type: 'pc',
    race: 'human',
    currentHp: 9,
    maxHp: 24,
    currentAP: 3,
    maxAP: 10,
    isKnockedOut: false,
    position: 'prone',
    inStorage: false,
  } as never;

  const merged = mergeLiveBoardCharacterState([local, offBoard], [live]);
  assert.equal(merged[0]?.name, 'Local full character');
  assert.equal(merged[0]?.currentHp, 9);
  assert.equal(merged[0]?.maxHp, 24);
  assert.equal(merged[0]?.currentAP, 3);
  assert.equal(merged[0]?.maxAP, 10);
  assert.equal(merged[0]?.position, 'prone');
  assert.equal(merged[0]?.special.strength, 8);
  assert.strictEqual(merged[1], offBoard);
});

test('views with inline data or bad shapes are rejected', () => {
  const { view } = buildSyncBoardView(source(board()));
  assert.equal(isSyncBoardView({ ...view, board: { ...view.board, backgroundDataUri: IMAGE } }), false);
  assert.equal(isSyncBoardView({ ...view, board: { ...view.board, grid: 'tri' } }), false);
  assert.equal(isSyncBoardView(null), false);
});

test('deltas carry only changed tokens/obstacles/library and round-trip', () => {
  const a = buildSyncBoardView(source(board())).view;
  const moved = board();
  moved.tokens = [{ ...moved.tokens[0], q: 5 }, moved.tokens[1]];
  moved.obstacles = [];
  moved.roofsHidden = true;
  const b = buildSyncBoardView(source(moved)).view;
  const delta = diffBoardView(a, b, 2);
  assert.ok(delta && delta.seq === 2 && delta.baseSeq === 1);
  assert.equal(delta.tokens?.set.length, 1);
  assert.deepEqual(delta.obstacles, { set: [], remove: ['o1'] });
  assert.deepEqual(delta.board, { roofsHidden: true });
  assert.equal(isSyncDelta(delta), true);
  assert.deepEqual(applyValidatedDelta(a, delta), { ...b, library: b.library });
  assert.equal(diffBoardView(a, a, 2), undefined);
  assert.equal(diffBoardView(a, { ...a, mapId: 'm2' }, 2), null);
  assert.equal(isSyncDelta({ ...delta, board: { tokens: [] } }), false);
  assert.equal(isSyncDelta({ ...delta, board: { backgroundDataUri: IMAGE } }), false);
});

test('live health and AP changes publish as character deltas', () => {
  const character = (currentHp: number, currentAP: number) => ({
    id: 'pc', name: 'Player', type: 'pc', race: 'human',
    currentHp, maxHp: 20, currentAP, maxAP: 8,
    isKnockedOut: false, position: 'standing', inStorage: false,
  });
  const initial = buildSyncBoardView({ ...source(board()), characters: [character(20, 8)] as never }).view;
  const updated = buildSyncBoardView({ ...source(board()), characters: [character(11, 5)] as never }).view;
  const delta = diffBoardView(initial, updated, 2);

  assert.deepEqual(delta?.characters?.set[0], updated.characters[0]);
  const applied = applyValidatedDelta(initial, delta!);
  assert.equal(applied?.characters[0]?.currentHp, 11);
  assert.equal(applied?.characters[0]?.currentAP, 5);
});

test('background stretch and tile dimensions are retained in full views and deltas', () => {
  const initial = buildSyncBoardView(source(board())).view;
  assert.equal(initial.board.backgroundScale, 1);
  assert.equal(initial.board.backgroundTextureColumns, 10);
  assert.equal(initial.board.backgroundTextureRows, 10);
  const changedBoard = board({ backgroundScale: 1.75, backgroundTextureColumns: 16, backgroundTextureRows: 12 });
  const next = buildSyncBoardView(source(changedBoard)).view;
  const delta = diffBoardView(initial, next, 2);
  assert.deepEqual(delta?.board, {
    backgroundScale: 1.75,
    backgroundTextureColumns: 16,
    backgroundTextureRows: 12,
  });
  assert.deepEqual(applyValidatedDelta(initial, delta!), next);
});

test('vehicle speed and queued route arrive in multiplayer deltas for remote motion playback', () => {
  const queued = board({
    tokens: [{
      characterId: 'pc', q: 1, r: 1, width: 2, length: 3, facing: 0, speedKph: 0,
      path: {
        round: 1, speedKph: 40, maneuver: 'straight',
        cells: [{ q: 2, r: 1 }, { q: 3, r: 1 }, { q: 4, r: 1 }],
        facing: 0, check: 'success', target: 50,
      },
    }],
  });
  const moved = board({
    tokens: [{ characterId: 'pc', q: 4, r: 1, width: 2, length: 3, facing: 0, speedKph: 40 }],
  });
  const initial = buildSyncBoardView(source(queued)).view;
  const next = buildSyncBoardView(source(moved)).view;
  assert.equal(initial.board.tokens[0]?.path?.speedKph, 40);
  assert.equal(initial.board.tokens[0]?.speedKph, 0);
  const delta = diffBoardView(initial, next, 2);
  const applied = applyValidatedDelta(initial, delta!);
  assert.deepEqual(applied, next);
  assert.deepEqual(
    { q: applied?.board.tokens[0]?.q, r: applied?.board.tokens[0]?.r, speedKph: applied?.board.tokens[0]?.speedKph },
    { q: 4, r: 1, speedKph: 40 },
  );
});

test('asset chunks reassemble, verify the hash and refuse tampering', () => {
  const id = assetIdFor(IMAGE);
  const chunks = chunkAsset(id, IMAGE);
  assert.equal(chunks.length, Math.ceil(IMAGE.length / SYNC_CHUNK_CHARS));
  assert.ok(chunks.every(chunk => jsonUtf8ByteLength({ characterId: 'p'.repeat(128), chunk }) <= 12_000));
  const assembler = new AssetAssembler();
  const results = [...chunks].reverse().map(chunk => assembler.accept(chunk, () => true));
  const done = results[results.length - 1];
  assert.equal(done.status, 'complete');
  assert.equal(done.status === 'complete' && done.data, IMAGE);

  const tampered = chunkAsset(id, IMAGE);
  tampered[1] = { ...tampered[1], data: 'B'.repeat(tampered[1].data.length) };
  const bad = new AssetAssembler();
  const last = tampered.map(chunk => bad.accept(chunk, () => true)).pop()!;
  assert.deepEqual(last, { status: 'rejected', id, reason: 'hash mismatch' });
  assert.equal(new AssetAssembler().accept(chunks[0], () => false).status, 'rejected');
  assert.equal(new AssetAssembler().accept({ ...chunks[0], data: 'short' }, () => true).status, 'rejected');
  assert.equal(new AssetAssembler().accept({ ...chunks[0], id: 'nope' }, () => true).status, 'rejected');
  assert.equal(isAssetWant({ ids: [id] }), true);
  assert.equal(isAssetWant({ ids: ['x'] }), false);
});

test('animation events come from state changes only after a baseline exists', () => {
  const base: SyncObservation = {
    characters: [{ id: 'pc', type: 'pc', hp: 20, maxHp: 20 }, { id: 'npc', type: 'npc', hp: 10, maxHp: 10 }],
    tokens: [{ characterId: 'pc', q: 0, r: 0 }],
    log: [{ id: 'old', kind: 'attack', attackerId: 'pc' }],
  };
  assert.deepEqual(deriveSyncEvents(null, base), []);
  const next: SyncObservation = {
    characters: [{ id: 'pc', type: 'pc', hp: 20, maxHp: 20, position: 'crouching' }, { id: 'npc', type: 'npc', hp: 0, maxHp: 10 }],
    tokens: [{ characterId: 'pc', q: 2, r: 0 }],
    log: [...base.log, { id: 'new', kind: 'attack', attackerId: 'pc', defenderId: 'npc' }],
  };
  const events = deriveSyncEvents(base, next);
  assert.deepEqual(events.map(event => event.kind).sort(), ['attack', 'damage', 'move', 'stance', 'stance']);
  assert.ok(events.every(isSyncEvent));
  assert.equal(isSyncEvent({ kind: 'move', characterId: 'a', from: { q: 0, r: 0 }, to: { q: 'x', r: 0 } }), false);
  assert.equal(isSyncEvent({ kind: 'move', characterId: 'a', from: { q: 0, r: 0 }, to: { q: 0.25, r: 1.5 } }), true);
  assert.equal(isSyncEvent({ kind: 'bogus' }), false);
});

test('buildSyncBoardView strips private character fields', () => {
  const src = source(board());
  src.characters = [{
    id: 'pc', name: 'Ann', type: 'PC', race: 'Human', currentHp: 5, maxHp: 10, currentAP: 3, maxAP: 6,
    isKnockedOut: false, position: 'standing', notes: 'GM secret', inventory: [{ id: 'x' }], stats: { STR: 9 },
  } as never];
  const { view } = buildSyncBoardView(src);
  const json = JSON.stringify(view);
  assert.equal(view.characters.length, 1);
  assert.ok(!json.includes('GM secret'));
  assert.ok(!('inventory' in view.characters[0]) && !('stats' in view.characters[0]) && !('notes' in view.characters[0]));
});

test('a multi-megabyte campaign payload externalizes media, splits into <=12 KB chunks, and reassembles identically', () => {
  const blob = (mime: string, bytes: number, seed: number) =>
    `data:${mime};base64,${Buffer.from(Uint8Array.from({ length: bytes }, (_, index) => (index * 31 + seed) % 251)).toString('base64')}`;
  const campaign = {
    version: 1,
    characters: Array.from({ length: 40 }, (_, index) => ({
      id: `c${index}`, notes: 'Scavenged parts. '.repeat(120), name: `Wastelander ${index} “é”\n`, portrait: blob('image/png', 60_000, index),
      boardAppearance: { imageDataUri: blob('image/webp', 30_000, index + 100), modelDataUri: blob('model/gltf-binary', 50_000, index + 200) },
    })),
    maps: [{ id: 'm1', backgroundDataUri: blob('image/jpeg', 900_000, 7), texture: blob('image/png', 400_000, 8) }],
    // A repeated portrait must deduplicate to a single asset.
    duplicate: blob('image/png', 60_000, 0),
  };
  const originalJson = JSON.stringify(campaign);
  assert.ok(originalJson.length > 5_000_000, 'payload is several megabytes');

  const { value: lean, assets } = externalizeDataUris(campaign);
  const leanJson = JSON.stringify(lean);
  assert.ok(!leanJson.includes('data:'), 'no inline data URIs remain');
  assert.ok(leanJson.includes('asset://a1:'));
  assert.equal(assets.size, 40 * 3 + 2, 'identical media is deduplicated by content hash');
  assert.ok(leanJson.length < 400_000, 'the control payload stays lightweight');
  assert.deepEqual(collectExternalAssetIds(lean).sort(), [...assets.keys()].sort());

  const control = splitIntoWireChunks('1', leanJson);
  assert.ok(control.length > 1, 'control payload exceeds one chunk');
  const assembler = new WireChunkAssembler();
  let restored = '';
  for (const chunk of [...control].reverse()) {
    assert.ok(wireChunkBytes(chunk) <= 12_000 && wireChunkBytes(chunk) < 16_384);
    const result = assembler.accept(chunk);
    if (result.status === 'complete') restored = result.data;
  }
  assert.equal(restored, leanJson);

  let rebuilt = '';
  for (const [id, data] of assets) {
    const chunks = splitIntoWireChunks(id, data);
    const assetAssembler = new WireChunkAssembler();
    let out = '';
    for (const chunk of chunks) {
      assert.ok(wireChunkBytes(chunk) <= 12_000);
      const result = assetAssembler.accept(chunk);
      if (result.status === 'complete') out = result.data;
    }
    assert.equal(out, data);
    assert.ok(assetMatchesId(id, out));
    rebuilt = out;
  }
  assert.ok(rebuilt.length > 0);
  assert.equal(JSON.stringify(internalizeAssets(JSON.parse(leanJson), id => assets.get(id))), originalJson);

  // Even the unexternalized multi-megabyte JSON splits and rejoins within the limit.
  const raw = splitIntoWireChunks('2', originalJson);
  assert.ok(raw.every(chunk => wireChunkBytes(chunk) <= 12_000));
  assert.equal(raw.map(chunk => chunk.d).join(''), originalJson);
  assert.equal(assetMatchesId(assetIdFor('data:text/plain,a'), 'data:text/plain,b'), false);
});

test('multiplayer full and delta payloads stay within 12,000 UTF-8 bytes with localized board and encounter data', () => {
  const localized = '外🌵é日本語مكتبة';
  const characters = Array.from({ length: 180 }, (_, index) => ({
    id: `pc-${index}`,
    name: `${localized.repeat(8)}-${index}`,
    type: 'pc' as const,
    race: 'human',
    currentHp: 20,
    maxHp: 20,
    currentAP: 6,
    maxAP: 6,
    isKnockedOut: false,
    position: 'standing',
    inStorage: false,
  }));
  const largeBoard = board({
    tokens: characters.map((character, index) => ({
      characterId: character.id, q: index % 20, r: Math.floor(index / 20), width: 1, length: 1, facing: 0, speedKph: 0,
    })),
    obstacles: Array.from({ length: 100 }, (_, index) => ({
      id: `ob-${index}`, name: `${localized.repeat(10)} ${index}`,
      q: index % 20, r: Math.floor(index / 20), width: 1, length: 1, facing: 0,
    })) as never,
  });
  const view = buildSyncBoardView({
    map: { id: 'm1', name: '荒地🌵', board: largeBoard },
    library: [],
    characters: characters as unknown as Character[],
  }).view;
  assert.equal(isSyncBoardView(view), true);

  const boardFullJson = JSON.stringify({ kind: 'full', seq: 12, view });
  const boardFullChunks = splitIntoWireChunks('board-full-unicode', boardFullJson);
  const boardAssembler = new WireChunkAssembler();
  let restoredBoard = '';
  for (const chunk of [...boardFullChunks].reverse()) {
    assert.ok(wireChunkBytes(chunk) <= 12_000);
    const result = boardAssembler.accept(chunk);
    if (result.status === 'complete') restoredBoard = result.data;
  }
  assert.equal(restoredBoard, boardFullJson);

  const baseView = buildSyncBoardView(source(board())).view;
  const boardDelta = diffBoardView(baseView, view, 2);
  assert.ok(boardDelta && isSyncDelta(boardDelta));
  const boardDeltaJson = JSON.stringify({ kind: 'delta', delta: boardDelta });
  const boardDeltaChunks = splitIntoWireChunks('board-delta-unicode', boardDeltaJson);
  let restoredDelta = '';
  const deltaAssembler = new WireChunkAssembler();
  for (const chunk of boardDeltaChunks) {
    assert.ok(wireChunkBytes(chunk) <= 12_000);
    const result = deltaAssembler.accept(chunk);
    if (result.status === 'complete') restoredDelta = result.data;
  }
  assert.equal(restoredDelta, boardDeltaJson);

  const encounterPresets = Array.from({ length: 32 }, (_, index) => ({
    id: `encounter-${index}`,
    name: `${localized.repeat(12)} ${index}`,
    map: {
      id: `encounter-map-${index}`,
      name: `${localized.repeat(8)} ${index}`,
      board: {
        tokens: characters.slice(0, 12).map(character => ({ ...character })),
        obstacles: largeBoard.obstacles.slice(0, 30).map(obstacle => ({ ...obstacle })),
      },
    },
    characters: characters.slice(0, 8).map(character => ({ ...character, notes: localized.repeat(24) })),
  }));
  const replica = buildReplica({
    characters: [],
    initiativeEntries: [],
    combatLogEntries: [],
    currentRound: 1,
    combatActive: false,
    encounterPresets,
  });
  assert.equal((replica.encounterPresets as unknown[]).length, encounterPresets.length);
  const replicaJson = JSON.stringify({ revision: 7, data: replica });
  const replicaChunks = chunkReplicaData('localized-campaign', replicaJson);
  const replicaAssembler = new ReplicaTransferAssembler();
  let restoredReplica = '';
  for (const chunk of [...replicaChunks].reverse()) {
    assert.ok(replicaJsonUtf8Size(chunk) <= 12_000);
    const result = replicaAssembler.accept(chunk);
    if (result.status === 'complete') restoredReplica = result.data;
  }
  assert.equal(restoredReplica, replicaJson);

  const replicaDelta = computeReplicaDelta({ ...replica, encounterPresets: [] }, replica, 7);
  assert.ok(replicaDelta?.collections?.encounterPresets);
  const replicaDeltaChunks = chunkReplicaData('localized-encounter-delta', JSON.stringify(replicaDelta));
  const replicaDeltaAssembler = new ReplicaTransferAssembler();
  let restoredReplicaDelta = '';
  for (const chunk of replicaDeltaChunks) {
    assert.ok(replicaJsonUtf8Size(chunk) <= 12_000);
    const result = replicaDeltaAssembler.accept(chunk);
    if (result.status === 'complete') restoredReplicaDelta = result.data;
  }
  assert.equal(restoredReplicaDelta, JSON.stringify(replicaDelta));
});
