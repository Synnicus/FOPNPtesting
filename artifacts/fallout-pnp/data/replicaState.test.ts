// eslint-disable-next-line

import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPlayerPatch, buildReplica, computePlayerPatch, stripDataUris } from './replicaState.ts';

const ch = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: 'pc', currentHp: 10, currentAP: 8, ...extra }) as never;
const slice = (characters: any[]) => ({ characters, initiativeEntries: [], combatLogEntries: [], tokens: [] });

test('replica copies strip embedded images', () => {
  assert.deepEqual(stripDataUris({ a: 'data:image/png;base64,xx', b: 'ok' }), { b: 'ok' });
  const replica = buildReplica({ characters: [ch('a', { portrait: 'data:image/png;base64,xx' })], combatActive: true });
  assert.equal((replica.characters as Record<string, unknown>[])[0].portrait, undefined);
});

test('replica bootstraps include campaign libraries, rules, maps, and radio state', () => {
  const replica = buildReplica({
    characters: [], initiativeEntries: [], currentRound: 1, combatActive: false,
    campaignMaps: [{ id: 'map', name: 'GM map' }],
    customCombatVoiceProfiles: [{ id: 'voice', name: 'Custom voice' }],
    automaticInventoryTrackingEnabled: true,
    vehicleCrashExitMode: 'prompt',
    vehicleMovesOnDriverTurn: true,
    activeRadioStationId: 'station',
  });
  assert.deepEqual(replica.campaignMaps, [{ id: 'map', name: 'GM map' }]);
  assert.deepEqual(replica.customCombatVoiceProfiles, [{ id: 'voice', name: 'Custom voice' }]);
  assert.equal(replica.automaticInventoryTrackingEnabled, true);
  assert.equal(replica.vehicleCrashExitMode, 'prompt');
  assert.equal(replica.vehicleMovesOnDriverTurn, true);
  assert.equal(replica.activeRadioStationId, 'station');
});

test('campaign clock is included in host replica snapshots', () => {
  const replica = buildReplica({
    characters: [], initiativeEntries: [], currentRound: 1, combatActive: false,
    campaignElapsedMinutes: 1_440,
  });
  assert.equal(replica.campaignElapsedMinutes, 1_440);
});

test('replica broadcasts GM radio power and station metadata but keeps audio payloads on demand', () => {
  const replica = buildReplica({
    characters: [], initiativeEntries: [], currentRound: 1, combatActive: false,
    musicEnabled: true,
    activeRadioStationId: 'custom-station',
    radioStations: [{
      id: 'custom-station',
      name: 'Wasteland FM',
      description: 'Local broadcast',
      songs: [{
        id: 'song-a',
        file: null,
        audioSource: 'data:audio/mpeg;base64,QUJD',
        title: 'Local track',
        artist: 'GM',
      }],
    }],
  });
  assert.equal(replica.musicEnabled, true);
  assert.equal(replica.activeRadioStationId, 'custom-station');
  assert.equal((replica.radioStations as Array<{ songs: Array<Record<string, unknown>> }>)[0].songs[0].title, 'Local track');
  assert.equal('audioSource' in (replica.radioStations as Array<{ songs: Array<Record<string, unknown>> }>)[0].songs[0], false);
});

test('patch contains only changed characters', () => {
  const a = ch('a'); const b = ch('b');
  const base = slice([a, b]);
  const patch = computePlayerPatch(base, slice([a, { ...(b as object), currentAP: 3 }]), 'p1');
  assert.deepEqual(patch?.characters?.map(item => item.id), ['b']);
  assert.equal(computePlayerPatch(base, base, 'p2'), null);
});

test('restricted players change their own sheet and combat results on others only', () => {
  const host = slice([ch('me'), ch('foe', { name: 'Foe' })]);
  const result = applyPlayerPatch(host, {
    id: 'x',
    characters: [ch('me', { currentAP: 2 }), ch('foe', { currentHp: 4, name: 'Renamed', maxHp: 99 })],
  }, 'me', true);
  assert.ok(result.ok);
  if (!result.ok) return;
  const [me, foe] = result.slice.characters as unknown as Record<string, unknown>[];
  assert.equal(me.currentAP, 2);
  assert.equal(foe.currentHp, 4);
  assert.equal(foe.name, 'Foe');
  assert.equal(foe.maxHp, undefined);
});

test('restricted players cannot add characters but can place devices', () => {
  const host = slice([ch('me')]);
  assert.equal(applyPlayerPatch(host, { id: 'x', characters: [ch('npc')] }, 'me', true).ok, false);
  assert.ok(applyPlayerPatch(host, { id: 'y', characters: [ch('mine', { combatDevice: {} })] }, 'me', true).ok);
  assert.equal(applyPlayerPatch(host, { id: 'z' }, null, true).ok, false);
});

test('restricted pilots can move only vehicles assigned to their character', () => {
  const truckToken = { characterId: 'truck', q: 0, r: 0, facing: 0, speedKph: 0, width: 2, length: 3 };
  const host = {
    ...slice([
      ch('pilot'),
      ch('truck', { vehicle: {}, vehicleCrew: { pilotCharacterId: 'pilot' } }),
      ch('other-truck', { vehicle: {}, vehicleCrew: { pilotCharacterId: 'other-pilot' } }),
    ]),
    tokens: [truckToken, { ...truckToken, characterId: 'other-truck', q: 5 }],
  };
  const result = applyPlayerPatch(host, {
    id: 'driver-move',
    tokens: [
      { ...truckToken, q: 2 },
      { ...truckToken, characterId: 'other-truck', q: 8 },
    ],
  }, 'pilot', true);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.slice.tokens.find(token => token.characterId === 'truck')?.q, 2);
  assert.equal(result.slice.tokens.find(token => token.characterId === 'other-truck')?.q, 5);
});
