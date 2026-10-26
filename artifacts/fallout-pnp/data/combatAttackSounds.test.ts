import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  getAvailableCombatAttackSoundPlayer,
  getCombatAttackSoundFamily,
  getCombatAttackSoundIntervalMs,
  getCombatAttackSoundShotCount,
} from './combatAttackSounds.ts';
import {
  COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
  COMBAT_WEAPON_SOUND_PROFILES,
  COMBAT_WEAPON_SOUND_TAIL_MS,
  getCombatWeaponSoundPlaybackIntervalMs,
  getCombatWeaponSoundProfile,
} from './combatSoundProfiles.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const equipmentScreen = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
const combatSoundAssets = readFileSync(new URL('./combatSoundAssets.ts', import.meta.url), 'utf8');

test('attack sounds map explosive attacks, thrown items, and existing weapon families', () => {
  assert.equal(getCombatAttackSoundFamily({
    category: 'smallGuns', damageType: 'normal', name: 'Pipe Rifle',
  }), 'firearm');
  assert.equal(getCombatAttackSoundFamily({
    category: 'energyWeapons', damageType: 'plasma', name: 'Plasma Rifle',
  }), 'laser');
  assert.equal(getCombatAttackSoundFamily({
    category: 'meleeWeapons', damageType: 'normal', name: 'Super Sledgehammer',
  }), 'blunt');
  assert.equal(getCombatAttackSoundFamily({
    category: 'meleeWeapons', damageType: 'normal', name: 'Combat Knife',
  }), 'blade');
  assert.equal(getCombatAttackSoundFamily(null, true), 'blunt');
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'explosion', name: 'Frag Mine',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'normal', name: 'Silent Alarm',
  }), null);
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'normal', name: 'Custom Explosive Trap',
  }, false, true), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'smallGuns', damageType: 'explosion', name: 'M-78 Grenade Launcher',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'explosion', name: 'Frag Grenade',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'normal', name: 'Throwing Knife',
  }), 'blade');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'normal', name: 'Rock',
  }), 'throw');
  assert.equal(getCombatAttackSoundFamily({
    category: 'natural', damageType: 'fire', name: 'Centaur Acid Spit',
  }), null);
});

test('burst and double-shot modes schedule one sound per projectile', () => {
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: false,
  }), 1);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: true,
  }), 2);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 6, doubleShotActive: false,
  }), 6);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 0, doubleShotActive: true,
  }), 1);
});

test('burst players stay reserved through each tail and queue instead of replacing an active cue', () => {
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([1200, 0, 1300], 900), {
    playerIndex: 1,
    delayMs: 0,
  });
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([1200, 1300, 1100], 900), {
    playerIndex: null,
    delayMs: 200,
  });
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([], 900), {
    playerIndex: null,
    delayMs: 0,
  });
});

test('sound spacing exceeds each short effect duration for clear sequential playback', () => {
  assert.ok(getCombatAttackSoundIntervalMs('firearm') > 230);
  assert.ok(getCombatAttackSoundIntervalMs('blade') > 360);
  assert.ok(getCombatAttackSoundIntervalMs('blunt') > 300);
  assert.ok(getCombatAttackSoundIntervalMs('laser') > 290);
  assert.ok(getCombatAttackSoundIntervalMs('blast') > 640);
  assert.ok(getCombatAttackSoundIntervalMs('throw') > 420);
});

test('burst timing preserves short and long clip tails without an unclear overlap', () => {
  for (const profileId of ['smg', 'sniperRifle', 'heavyEnergy', 'rocketLauncher'] as const) {
    const profile = getCombatWeaponSoundProfile(profileId);
    assert.ok(profile, `Expected weapon sound profile ${profileId}`);
    const tailMs = COMBAT_WEAPON_SOUND_TAIL_MS[profileId];
    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(profile, 20);
    assert.ok(intervalMs >= Math.ceil(tailMs / COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS));

    const shotStarts = Array.from({ length: 20 }, (_, index) => index * intervalMs);
    for (const shotStart of shotStarts) {
      const activeTails = shotStarts.filter(start => start <= shotStart && start + tailMs > shotStart);
      assert.ok(
        activeTails.length <= COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
        `${profileId} has ${activeTails.length} overlapping tails`,
      );
    }
    // A burst player is reused only after three shot intervals, beyond this clip's tail.
    assert.ok(
      intervalMs * COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS >= tailMs,
      `${profileId} tail would be replaced in the burst player pool`,
    );
  }
});

test('every weapon sound profile has measured tail timing and burst playback uses it', () => {
  for (const profile of COMBAT_WEAPON_SOUND_PROFILES) {
    assert.ok(COMBAT_WEAPON_SOUND_TAIL_MS[profile.id] > 0, `${profile.id} needs measured tail timing`);
  }
  assert.match(combatScreen, /getCombatWeaponSoundPlaybackIntervalMs\(profile,\s*safeShotCount\)/);
  assert.match(combatScreen, /getAvailableCombatAttackSoundPlayer\(\s*attackSoundPlayerBusyUntilRef\.current,\s*Date\.now\(\)/);
  assert.match(combatScreen, /attackSoundPlayerBusyUntilRef\.current\[playerChoice\.playerIndex\]\s*=\s*Date\.now\(\)\s*\+\s*tailDurationMs/);
  assert.match(combatScreen, /playerChoice\.playerIndex === null[\s\S]*?setTimeout\(\(\) => playShot\(shotIndex\), playerChoice\.delayMs\)/);
  assert.match(combatScreen, /const combatAttackSfxPlayers = \[\s*combatAttackSfxPlayer0,\s*combatAttackSfxPlayer1,\s*combatAttackSfxPlayer2/);
  assert.match(combatScreen, /attackPlayerIndex === undefined[\s\S]*?combatAttackSfxPlayers\[attackPlayerIndex % combatAttackSfxPlayers\.length\]/);
});

test('grenade launcher, mortar, and rocket launcher profiles use previewable clips with the existing blast appended', () => {
  const launcherClips = [
    ['weapon-grenade-launcher-with-impact.mp3', 'grenadeLauncher'],
    ['weapon-mortar-with-impact.mp3', 'mortar'],
    ['weapon-rocket-launcher-with-impact.mp3', 'rocketLauncher'],
  ] as const;
  for (const [filename, profileId] of launcherClips) {
    assert.ok(existsSync(new URL(`../assets/combat-generated/${filename}`, import.meta.url)), `${filename} exists`);
    assert.match(combatSoundAssets, new RegExp(`${profileId}: require\\('../assets/combat-generated/${filename.replaceAll('.', '\\.')}'\\)`));
  }
  assert.match(combatSoundAssets, /minigun: require\('\.\.\/assets\/combat-generated\/weapon-minigun\.mp3'\)/);
  assert.match(equipmentScreen, /preview\(COMBAT_WEAPON_SOUND_ASSETS\[profile\.id\]\)/);
  assert.match(combatScreen, /getCombatWeaponSoundAsset\(profile\.id,\s*customCombatWeaponSoundProfiles\)/);
});

test('weapon previews use the combat volume and stop when replaced or closed', () => {
  assert.match(equipmentScreen, /previewPlayer\.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME \* combatSoundsVolume/);
  assert.match(combatScreen, /playCombatSfx\(\s*source,\s*COMBAT_WEAPON_SOUND_BASE_VOLUME,\s*playerChoice\.playerIndex/);
  assert.match(equipmentScreen, /const stopPreview = useCallback\(\(\) => \{\s*previewPlayer\.pause\(\);/);
  assert.match(equipmentScreen, /stopPreview\(\);\s*previewPlayer\.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME/);
  assert.match(equipmentScreen, /visible=\{visible && showCombatSoundPicker\}/);
  assert.match(equipmentScreen, /onRequestClose=\{handleClose\}/);
  assert.match(equipmentScreen, /subscription\.remove\(\);\s*stopPreview\(\);/);
});

test('new generated weapon clips are present and assigned to their profiles', () => {
  const clips = [
    ['weapon-blunt-v2.mp3', 'blunt'],
    ['weapon-air-gun-v2.mp3', 'airGun'],
    ['weapon-water-jet-v2-balanced.mp3', 'waterJet'],
  ] as const;
  for (const [filename, profileId] of clips) {
    assert.ok(existsSync(new URL(`../assets/combat-generated/${filename}`, import.meta.url)), `${filename} exists`);
    assert.match(combatSoundAssets, new RegExp(`${profileId}: require\\('../assets/combat-generated/${filename.replaceAll('.', '\\.')}'\\)`));
  }
});

test('new attack cues are connected to audio players and still follow Combat Sounds', () => {
  assert.match(combatScreen, /useAudioPlayer\(null\)/);
  assert.match(combatScreen, /COMBAT_LEGACY_ATTACK_SOUND_ASSETS\[family\]/);
  assert.match(combatScreen, /getCombatWeaponSoundAsset\(profile\.id,\s*customCombatWeaponSoundProfiles\)/);
  assert.match(combatScreen, /if \(!combatSoundsEnabledRef\.current\) return/);
  assert.match(combatScreen, /player\.volume = volume \* combatSoundsVolumeRef\.current/);
  assert.match(combatScreen, /player\.replace\(source\)/);
  assert.match(combatScreen, /sequenceId !== attackSoundSequenceIdRef\.current/);
});

test('triggered mines and traps play their weapon cue through area resolution', () => {
  const areaApplyHandler = combatScreen.slice(
    combatScreen.indexOf('const handleAreaAttackApply'),
    combatScreen.indexOf('const selectAttackWeapon'),
  );
  assert.match(areaApplyHandler, /weapon\?\.category === 'minesTraps'/);
  assert.match(areaApplyHandler, /attack\.kind === 'explosion'[\s\S]*?attack\.kind === 'fragmentation'[\s\S]*?attack\.kind === 'concussion'/);
  assert.match(areaApplyHandler, /getCombatAttackSoundFamily\(\s*weapon,\s*isMeleeOrUnarmed,\s*isExplosiveAreaAttack/);
  assert.match(areaApplyHandler, /playCombatAttackSounds\(soundFamily, 1, weapon\)/);
});
