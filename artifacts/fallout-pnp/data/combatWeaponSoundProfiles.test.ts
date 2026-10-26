import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomCombatWeaponSoundProfile } from '../context/types.ts';
import { getCombatWeaponSoundProfile, getCombatWeaponSoundProfileId } from './combatSoundProfiles.ts';
import {
  getCustomCombatWeaponSoundAudio,
  isCustomCombatWeaponSoundProfileCollection,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES,
} from './combatWeaponSoundProfiles.ts';

const customProfile: CustomCombatWeaponSoundProfile = {
  id: 'weapon_sound_pulse',
  label: 'Pulse carbine',
  audioDataUri: 'data:audio/mpeg;base64,AQID',
};

test('campaign weapon sound profiles accept bounded audio data and reject remote or malformed media', () => {
  assert.equal(isCustomCombatWeaponSoundProfileCollection([customProfile]), true);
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
