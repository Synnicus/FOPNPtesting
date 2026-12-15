import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomCombatWeaponSoundProfile } from '../context/types.ts';
import {
  getCombatWeaponSoundProfile,
  getCombatWeaponSoundProfileId,
  getWeaponsUsingCombatWeaponSoundProfile,
} from './combatSoundProfiles.ts';
import {
  getCustomCombatWeaponSoundAudio,
  isCustomCombatWeaponSoundProfileCollection,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_TOTAL_BYTES,
  updateCustomCombatWeaponSoundProfile,
} from './combatWeaponSoundProfiles.ts';

const customProfile: CustomCombatWeaponSoundProfile = {
  id: 'weapon_sound_pulse',
  label: 'Pulse carbine',
  audioDataUri: 'data:audio/mpeg;base64,AQID',
};

test('campaign weapon sound profiles accept bounded audio data and reject remote or malformed media', () => {
  assert.equal(isCustomCombatWeaponSoundProfileCollection([customProfile]), true);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{ ...customProfile, durationMs: 450 }]), true);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{ ...customProfile, durationMs: 2400 }]), true);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{ ...customProfile, durationMs: 0 }]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{ ...customProfile, durationMs: 1.5 }]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([customProfile, customProfile]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{ ...customProfile, id: 'lightPistol' }]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{
    ...customProfile,
    audioDataUri: 'https://example.invalid/weapon.mp3',
  }]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{
    ...customProfile,
    audioDataUri: 'data:audio/mpeg;base64,not-base64!',
  }]), false);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([{
    ...customProfile,
    audioDataUri: `data:audio/mpeg;base64,${'A'.repeat(Math.ceil(MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES * 4 / 3) + 4)}`,
  }]), false);
});

test('custom weapon sound assignment resolves to campaign audio and missing profiles fall back to inferred sounds', () => {
  const weapon = {
    id: 'custom-pulse-rifle',
    name: 'Pulse Rifle',
    category: 'energyWeapons' as const,
    damageType: 'laser' as const,
    tags: [],
    areaAttackProfileId: undefined,
    hasBlastRadius: false,
    combatSoundProfileId: customProfile.id,
  };
  assert.equal(getCombatWeaponSoundProfileId(weapon, [customProfile]), customProfile.id);
  assert.equal(getCustomCombatWeaponSoundAudio(customProfile.id, [customProfile]), customProfile.audioDataUri);
  assert.equal(getCombatWeaponSoundProfile(customProfile.id, [customProfile])?.label, customProfile.label);
  assert.equal(getCombatWeaponSoundProfileId(weapon, []), 'pulseEnergy');
  const prototypeNamedProfile = { ...customProfile, id: 'constructor' };
  assert.equal(getCustomCombatWeaponSoundAudio('constructor', [prototypeNamedProfile]), customProfile.audioDataUri);
});

test('campaign sound profile usage follows weapon assignments and excludes unassigned weapons', () => {
  const assignedWeapon = {
    id: 'custom-pulse-rifle',
    name: 'Pulse Rifle',
    category: 'energyWeapons' as const,
    damageType: 'laser' as const,
    tags: [],
    areaAttackProfileId: undefined,
    hasBlastRadius: false,
    combatSoundProfileId: customProfile.id,
  };
  const otherWeapon = {
    ...assignedWeapon,
    id: 'other-pulse-rifle',
    name: 'Other Pulse Rifle',
    combatSoundProfileId: undefined,
  };
  assert.deepEqual(
    getWeaponsUsingCombatWeaponSoundProfile(customProfile.id, [assignedWeapon, otherWeapon], [customProfile])
      .map(weapon => weapon.name),
    ['Pulse Rifle'],
  );
  assert.deepEqual(
    getWeaponsUsingCombatWeaponSoundProfile(customProfile.id, [
      { ...assignedWeapon, combatSoundProfileId: undefined },
      otherWeapon,
    ], [customProfile]),
    [],
  );
});

test('editing a campaign weapon sound preserves its ID and rejects invalid profile collections', () => {
  const updatedProfile = {
    label: 'Renamed pulse carbine',
    audioDataUri: 'data:audio/wav;base64,BAUG',
    durationMs: 2400,
  };
  const updated = updateCustomCombatWeaponSoundProfile([customProfile], customProfile.id, updatedProfile);
  assert.deepEqual(updated, [{ ...customProfile, ...updatedProfile }]);
  assert.equal(updated?.[0].id, customProfile.id);
  assert.equal(getCustomCombatWeaponSoundAudio(customProfile.id, updated ?? []), updatedProfile.audioDataUri);
  assert.equal(updateCustomCombatWeaponSoundProfile([customProfile], 'missing', updatedProfile), null);
  assert.equal(updateCustomCombatWeaponSoundProfile([customProfile], customProfile.id, {
    ...updatedProfile,
    label: ' ',
  }), null);
});

test('editing a campaign weapon sound still enforces the campaign audio limit', () => {
  const audioWithBytes = (byteCount: number) => {
    const completeTriplets = Math.floor(byteCount / 3);
    const remainder = byteCount % 3;
    const base64 = 'AAAA'.repeat(completeTriplets) + (remainder === 1 ? 'AA==' : remainder === 2 ? 'AAA=' : '');
    return `data:audio/mpeg;base64,${base64}`;
  };
  const perProfileBytes = MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_TOTAL_BYTES / 4;
  const profiles = Array.from({ length: 4 }, (_, index) => ({
    id: `weapon_sound_${index}`,
    label: `Sound ${index + 1}`,
    audioDataUri: audioWithBytes(perProfileBytes),
  }));
  assert.equal(isCustomCombatWeaponSoundProfileCollection(profiles), true);
  assert.equal(updateCustomCombatWeaponSoundProfile(profiles, profiles[0].id, {
    label: profiles[0].label,
    audioDataUri: audioWithBytes(MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES),
  }), null);
});
