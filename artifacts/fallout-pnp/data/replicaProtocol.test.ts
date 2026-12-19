import assert from 'node:assert/strict';
import test from 'node:test';
import { applyReplicaDelta, computeReplicaDelta } from './replicaProtocol.ts';

test('replica deltas only include changed collection records and scalar fields', () => {
  const previous = {
    campaignName: 'Before',
    characters: [{ id: 'a', currentHp: 10 }, { id: 'b', currentHp: 8 }],
    customWeapons: [{ id: 'w1', name: 'Rifle' }],
  };
  const next = {
    campaignName: 'After',
    characters: [{ id: 'a', currentHp: 10 }, { id: 'b', currentHp: 2 }, { id: 'c', currentHp: 6 }],
    customWeapons: [{ id: 'w1', name: 'Rifle' }],
  };
  const delta = computeReplicaDelta(previous, next, 4);
  assert.deepEqual(delta?.fields, { campaignName: 'After' });
  assert.deepEqual(delta?.collections?.characters, {
    upsert: [{ id: 'b', currentHp: 2 }, { id: 'c', currentHp: 6 }],
    remove: [],
  });
  assert.equal(delta?.collections?.customWeapons, undefined);
});

test('campaign rule, library, map, and radio changes are included in the delta stream', () => {
  const previous = {
    characters: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    campaignMaps: [{ id: 'map-1', name: 'Old name' }],
    customCombatVoiceProfiles: [{ id: 'voice-1', name: 'Old voice' }],
    aimingSpendsAP: true,
    ammoWeightEnabled: false,
  };
  const next = {
    ...previous,
    campaignMaps: [{ id: 'map-1', name: 'New name' }],
    customCombatVoiceProfiles: [{ id: 'voice-1', name: 'New voice' }],
    aimingSpendsAP: false,
    ammoWeightEnabled: true,
  };
  const delta = computeReplicaDelta(previous, next, 6);
  assert.deepEqual(delta?.collections?.campaignMaps?.upsert, [{ id: 'map-1', name: 'New name' }]);
  assert.deepEqual(delta?.collections?.customCombatVoiceProfiles?.upsert, [{ id: 'voice-1', name: 'New voice' }]);
  assert.equal(delta?.fields?.aimingSpendsAP, false);
  assert.equal(delta?.fields?.ammoWeightEnabled, true);
});

test('replica delta application preserves unchanged data and removes deleted records', () => {
  const original = {
    revision: 2,
    data: {
      campaignName: 'Vault',
      characters: [{ id: 'a', currentHp: 10 }, { id: 'b', currentHp: 8 }],
      initiativeEntries: [],
    },
  };
  const delta = computeReplicaDelta(original.data, {
    campaignName: 'Vault',
    characters: [{ id: 'a', currentHp: 7 }],
    initiativeEntries: [],
  }, original.revision);
  assert.ok(delta);
  const result = applyReplicaDelta(original, delta!);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.envelope.revision, 3);
  assert.deepEqual(result.envelope.data.characters, [{ id: 'a', currentHp: 7 }]);
});

test('keyed campaign asset and rule maps send only changed entries', () => {
  const previous = {
    characters: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    ammoWeightProfiles: { '5mm': { weightPerRound: 0.01 }, '12ga': { weightPerRound: 0.02 } },
  };
  const next = {
    ...previous,
    ammoWeightProfiles: { '5mm': { weightPerRound: 0.03 } },
  };
  const delta = computeReplicaDelta(previous, next, 2);
  assert.deepEqual(delta?.records?.ammoWeightProfiles, {
    upsert: { '5mm': { weightPerRound: 0.03 } },
    remove: ['12ga'],
  });
  const applied = applyReplicaDelta({ revision: 2, data: previous }, delta!);
  assert.equal(applied.ok, true);
  if (applied.ok) assert.deepEqual(applied.envelope.data.ammoWeightProfiles, next.ammoWeightProfiles);
});

test('replica gaps request recovery and duplicate older deltas are ignored', () => {
  const envelope = { revision: 3, data: { characters: [], initiativeEntries: [], currentRound: 1, combatActive: false } };
  const future = { baseRevision: 4, revision: 5, fields: { campaignName: 'future' } };
  const old = { baseRevision: 1, revision: 2, fields: { campaignName: 'old' } };
  assert.deepEqual(applyReplicaDelta(envelope, future), { ok: false, reason: 'gap' });
  assert.deepEqual(applyReplicaDelta(envelope, old), { ok: false, reason: 'stale' });
});
