import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVaultRadioTrackMetadata,
  createVaultRadioTrack,
  getAdjacentVaultRadioIndex,
  getVaultRadioSeekOffset,
  isVaultRadioBroadcastState,
  normalizeVaultRadioTrackMetadata,
  VAULT_RADIO_TRACKS,
} from './vaultRadio.ts';
import {
  assetMatchesId,
  externalizeDataUris,
  internalizeAssets,
  splitIntoWireChunks,
  WireChunkAssembler,
  wireChunkBytes,
} from './wireChunks.ts';

test('Vault Radio knows the title and performer for each supplied track', () => {
  assert.equal(VAULT_RADIO_TRACKS.length, 7);
  assert.ok(VAULT_RADIO_TRACKS.every(track => track.bundled));
  assert.deepEqual(
    VAULT_RADIO_TRACKS.map(({ title, artist }) => [title, artist]),
    [
      ["Ain't Misbehavin'", 'Fats Waller'],
      ['It Had to Be You', 'Isham Jones & His Orchestra'],
      ['Rhapsody in Blue', 'George Gershwin'],
      ['Alabamy Bound', 'Blossom Seeley'],
      ['Angry', 'Art Gillham'],
      ['The Prisoner’s Song', 'Vernon Dalhart'],
      ['The Titanic', 'Ernest V. Stoneman'],
    ],
  );
});

test('uploaded tracks without curated metadata get a readable filename and unknown artist', () => {
  assert.deepEqual(createVaultRadioTrack('New_song-demo.mp3'), {
    id: 'New_song-demo.mp3',
    file: 'New_song-demo.mp3',
    title: 'New song demo',
    artist: null,
  });
});

test('uploaded track metadata is normalized and applied without changing curated tracks', () => {
  const metadata: ReturnType<typeof normalizeVaultRadioTrackMetadata> = normalizeVaultRadioTrackMetadata({
    'New_song-demo.mp3': { title: '  Demo Song  ', artist: '  A Player  ' },
    'missing-title.mp3': { artist: 'No title' },
    [VAULT_RADIO_TRACKS[0].file]: { title: 'Changed', artist: 'Changed' },
    'invalid-artist.mp3': { title: 'Valid title', artist: 42 },
  });
  const uploadedTrack = createVaultRadioTrack('New_song-demo.mp3');
  const uploadedMetadata = metadata[uploadedTrack.file];

  assert.deepEqual(metadata, {
    'New_song-demo.mp3': { title: 'Demo Song', artist: 'A Player' },
  });
  assert.deepEqual(applyVaultRadioTrackMetadata(uploadedTrack, uploadedMetadata), {
    ...uploadedTrack,
    title: 'Demo Song',
    artist: 'A Player',
  });
  assert.deepEqual(
    applyVaultRadioTrackMetadata(VAULT_RADIO_TRACKS[0], { title: 'Changed', artist: 'Changed' }),
    VAULT_RADIO_TRACKS[0],
  );
});

test('previous and next controls wrap around the ordered playlist', () => {
  assert.equal(getAdjacentVaultRadioIndex(0, -1, 7), 6);
  assert.equal(getAdjacentVaultRadioIndex(6, 1, 7), 0);
  assert.equal(getAdjacentVaultRadioIndex(3, 1, 7), 4);
  assert.equal(getAdjacentVaultRadioIndex(3, -1, 7), 2);
  assert.equal(getAdjacentVaultRadioIndex(null, 1, 7), 0);
  assert.equal(getAdjacentVaultRadioIndex(null, -1, 7), 6);
  assert.equal(getAdjacentVaultRadioIndex(0, 1, 0), null);
});

test('radio broadcast state validates host station and track and derives synchronized seek offset', () => {
  const state = {
    sentAt: 10_000,
    isPlaying: true,
    activeStationId: 'vault-radio',
    activeTrackId: VAULT_RADIO_TRACKS[0].id,
    track: VAULT_RADIO_TRACKS[0],
    trackStartedAtTimestamp: 8_000,
    elapsedOffsetSeconds: 2,
  };
  assert.equal(isVaultRadioBroadcastState(state), true);
  assert.equal(getVaultRadioSeekOffset(state, 12_500, 10_000), 4.5);
  assert.equal(getVaultRadioSeekOffset({ ...state, isPlaying: false }, 12_500), 0);
  assert.equal(isVaultRadioBroadcastState({ ...state, activeTrackId: 'wrong' }), false);
  assert.equal(isVaultRadioBroadcastState({ ...state, audioDataUri: 'data:text/plain;base64,abc' }), false);
});

test('custom radio audio is externalized, chunked under 12 KB, integrity checked, and restored', () => {
  const audioDataUri = `data:audio/mpeg;base64,${'QUJD'.repeat(12_000)}`;
  const broadcast = {
    sentAt: 123,
    isPlaying: true,
    activeStationId: 'station-custom',
    activeTrackId: 'song-custom',
    track: { id: 'song-custom', file: 'custom.mp3', title: 'Custom song', artist: null },
    trackStartedAtTimestamp: 100,
    elapsedOffsetSeconds: 23,
    audioDataUri,
  };
  const externalized = externalizeDataUris(broadcast);
  assert.equal(externalized.assets.size, 1);
  const [id] = [...externalized.assets.keys()];
  assert.equal((externalized.value as typeof broadcast).audioDataUri, `asset://${id}`);
  const chunks = splitIntoWireChunks(id, audioDataUri);
  assert.ok(chunks.every(chunk => wireChunkBytes(chunk) <= 12_000));
  const assembler = new WireChunkAssembler();
  let assembled = '';
  for (const chunk of chunks) {
    const result = assembler.accept(chunk);
    if (result.status === 'complete') assembled = result.data;
  }
  assert.equal(assetMatchesId(id, assembled), true);
  const restored = internalizeAssets(externalized.value, assetId => assetId === id ? assembled : undefined);
  assert.equal((restored as typeof broadcast).audioDataUri, audioDataUri);
  assert.equal(isVaultRadioBroadcastState(restored), true);
});
