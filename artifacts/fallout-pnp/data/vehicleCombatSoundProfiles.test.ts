import assert from 'node:assert/strict';
import test from 'node:test';
import type { VehicleCategory } from '../context/types.ts';
import {
  getVehicleCombatSoundProfileId,
  getVehicleMovementSoundIds,
  isVehicleCombatPlaybackAllowed,
  isVehicleIdlePlaybackAllowed,
  VEHICLE_COMBAT_SOUND_PROFILES,
} from './vehicleCombatSoundProfiles.ts';

const categories: VehicleCategory[] = [
  'car', 'truck', 'motorcycle', 'boat', 'aircraft', 'apc', 'tank', 'trailer', 'artillery',
];

test('every vehicle category has a unique default combat sound profile', () => {
  assert.deepEqual(VEHICLE_COMBAT_SOUND_PROFILES.map(profile => profile.id), categories);
  assert.equal(new Set(VEHICLE_COMBAT_SOUND_PROFILES.map(profile => profile.id)).size, categories.length);
  for (const category of categories) {
    assert.equal(getVehicleCombatSoundProfileId({ category }), category);
  }
});

test('vehicle sound profiles honor an explicit override and fall back to category', () => {
  assert.equal(getVehicleCombatSoundProfileId({ category: 'car', combatSoundProfileId: 'tank' }), 'tank');
  assert.equal(getVehicleCombatSoundProfileId({ category: 'car' }), 'car');
});

test('vehicle movement cues only include vehicle tokens whose board hex changed', () => {
  const previous = new Map([
    ['car', { q: 1, r: 2 }],
    ['person', { q: 4, r: 2 }],
    ['tank', { q: 3, r: 5 }],
  ]);
  const moved = getVehicleMovementSoundIds(previous, [
    { characterId: 'car', q: 2, r: 2 },
    { characterId: 'person', q: 5, r: 2 },
    { characterId: 'tank', q: 3, r: 5 },
  ], new Set(['car', 'tank']));
  assert.deepEqual(moved, ['car']);
  assert.deepEqual(getVehicleMovementSoundIds(null, [], new Set(['car'])), []);
});

test('vehicle combat sounds require active combat, the setting, and the focused active app', () => {
  const enabled = { combatActive: true, combatSoundsEnabled: true, screenFocused: true, appActive: true };
  assert.equal(isVehicleCombatPlaybackAllowed(enabled), true);
  assert.equal(isVehicleIdlePlaybackAllowed(enabled, true), true);
  assert.equal(isVehicleIdlePlaybackAllowed(enabled, false), false);
  assert.equal(isVehicleCombatPlaybackAllowed({ ...enabled, combatSoundsEnabled: false }), false);
  assert.equal(isVehicleCombatPlaybackAllowed({ ...enabled, screenFocused: false }), false);
});
