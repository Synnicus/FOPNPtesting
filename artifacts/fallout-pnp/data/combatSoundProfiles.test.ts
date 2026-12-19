import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, CombatVoiceProfileId } from '../context/types.ts';
import { BUILT_IN_BESTIARY, spawnBestiaryTemplate } from './bestiary.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import {
  COMBAT_VOICE_PROFILES,
  COMBAT_WEAPON_SOUND_PROFILES,
  getBestiaryCombatSoundProfileId,
  getCombatCharacterSoundProfileId,
  getCombatWeaponSoundProfile,
  getCombatWeaponSoundProfileId,
} from './combatSoundProfiles.ts';

test('every built-in ranged weapon resolves to an available sound profile', () => {
  const rangedWeapons = BUILT_IN_WEAPONS.filter(weapon =>
    ['smallGuns', 'bigGuns', 'energyWeapons'].includes(weapon.category));
  assert.equal(rangedWeapons.length, 113);

  const unresolved = rangedWeapons.filter(weapon => {
    const id = getCombatWeaponSoundProfileId(weapon);
    return !id || !getCombatWeaponSoundProfile(id);
  });
  assert.deepEqual(unresolved.map(weapon => weapon.name), []);
});

test('AK-pattern rifles have a distinct sound from other assault rifles', () => {
  const akIds = ['assault_rifle', 'ak_74', 'ak_112_assault_rifle'];
  for (const id of akIds) {
    const weapon = BUILT_IN_WEAPONS.find(candidate => candidate.id === id);
    assert.ok(weapon, `Expected built-in weapon ${id}`);
    assert.equal(getCombatWeaponSoundProfileId(weapon), 'akRifle');
  }
  const otherAssaultRifle = BUILT_IN_WEAPONS.find(weapon => weapon.id === 'm16a2');
  assert.ok(otherAssaultRifle);
  assert.equal(getCombatWeaponSoundProfileId(otherAssaultRifle), 'assaultRifle');
});

test('specialized ranged profiles cover energy, launchers, shotguns, and primitive weapons', () => {
  const expected: Record<string, string> = {
    hk_caws: 'automaticShotgun',
    shotgun: 'pumpShotgun',
    rocket_launcher: 'rocketLauncher',
    m2_60mm_portable_mortar: 'mortar',
    m_78_grenade_launcher: 'grenadeLauncher',
    plasma_rifle: 'plasmaRifle',
    laser_pistol: 'laserPistol',
    m72_gauss_rifle: 'gaussEnergy',
    wooden_bow: 'primitiveProjectile',
    bb_gun: 'airGun',
  };
  for (const [weaponId, profileId] of Object.entries(expected)) {
    const weapon = BUILT_IN_WEAPONS.find(candidate => candidate.id === weaponId);
    assert.ok(weapon, `Expected built-in weapon ${weaponId}`);
    assert.equal(getCombatWeaponSoundProfileId(weapon), profileId);
  }
});

test('unarmed and natural attacks have separate built-in sound profiles', () => {
  const base = {
    damageType: 'normal' as const,
    tags: [] as string[],
    areaAttackProfileId: undefined,
    hasBlastRadius: false,
  };
  assert.equal(getCombatWeaponSoundProfileId({
    ...base, id: 'custom-hands', name: 'Bare Hands', category: 'unarmed',
  }), 'unarmed');
  assert.equal(getCombatWeaponSoundProfileId({
    ...base, id: 'custom-bite', name: 'Bite', category: 'natural',
  }), 'natural');
  assert.ok(getCombatWeaponSoundProfile('unarmed'));
  assert.ok(getCombatWeaponSoundProfile('natural'));
});

test('Bestiary templates resolve to their race sound profile, including special creature types', () => {
  const byId = new Map(BUILT_IN_BESTIARY.map(template => [template.id, template]));
  const profileFor = (id: string) => {
    const template = byId.get(id);
    assert.ok(template, `Expected Bestiary template ${id}`);
    return getBestiaryCombatSoundProfileId(template);
  };
  assert.equal(profileFor('feral_ghoul'), 'feralGhoul');
  assert.equal(profileFor('ghoul_roamer'), 'ghoulMale');
  assert.equal(profileFor('super_mutant_grunt'), 'superMutant');
  assert.equal(profileFor('deathclaw'), 'deathclaw');
  assert.equal(profileFor('dog'), 'dog');
  assert.equal(profileFor('brahmin'), 'brahmin');
  assert.equal(profileFor('sentry_bot'), 'largeRobot');
  assert.equal(profileFor('protectron'), 'smallRobot');
  for (const id of ['giant_rat', 'rad_rat', 'lesser_molerat', 'lesser_pigrat']) {
    assert.equal(profileFor(id), 'genericBeastSmall');
    const template = byId.get(id)!;
    const spawned = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, `Custom ${template.name}`, `spawned-${id}`);
    assert.equal(spawned.combatSoundProfileId, 'genericBeastSmall');
    assert.equal(getCombatCharacterSoundProfileId(spawned), 'genericBeastSmall');
  }
  assert.equal(profileFor('greater_molerat'), 'genericBeast');
  assert.equal(profileFor('greater_pigrat'), 'genericBeast');
  assert.equal(profileFor('grey_wolf'), 'genericBeast');
  const insectoidSerpentineIds = [
    'giant_cockroaches',
    'giant_ants',
    'mantis',
    'lesser_radscorpion',
    'greater_radscorpion',
    'spitting_plant',
    'gecko',
    'fire_gecko',
    'golden_gecko',
  ];
  for (const id of insectoidSerpentineIds) {
    assert.equal(profileFor(id), 'insectoidSerpentine');
    const template = byId.get(id)!;
    const spawned = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, `Custom ${template.name}`, `spawned-${id}`);
    assert.equal(spawned.combatSoundProfileId, 'insectoidSerpentine');
    assert.equal(getCombatCharacterSoundProfileId(spawned), 'insectoidSerpentine');
  }
});

test('human and ghoul voice variants are selectable and explicit character overrides win', () => {
  const profileIds = new Set(COMBAT_VOICE_PROFILES.map(profile => profile.id));
  const choices: CombatVoiceProfileId[] = ['humanMale', 'humanFemale', 'ghoulMale', 'ghoulFemale'];
  for (const id of choices) assert.ok(profileIds.has(id));
  assert.equal(COMBAT_VOICE_PROFILES.find(profile => profile.id === 'genericBeast')?.label, 'Generic Beast');
  assert.equal(COMBAT_VOICE_PROFILES.find(profile => profile.id === 'genericBeastSmall')?.label, 'Generic Beast - Small');
  assert.equal(COMBAT_VOICE_PROFILES.find(profile => profile.id === 'insectoidSerpentine')?.label, 'Insectoid / Serpentine');
  assert.equal(COMBAT_VOICE_PROFILES.find(profile => profile.id === 'brahmin')?.label, 'Brahmin');
  assert.ok(profileIds.has('genericBeastSmall'));
  assert.ok(profileIds.has('insectoidSerpentine'));
  assert.ok(profileIds.has('brahmin'));
  assert.equal(COMBAT_WEAPON_SOUND_PROFILES.length, 35);
  const character = {
    name: 'Mara',
    race: 'human',
    combatSoundProfileId: 'humanFemale',
  } as Character;
  assert.equal(getCombatCharacterSoundProfileId(character), 'humanFemale');
});

test('existing spawned small rats keep the small-beast default unless explicitly overridden', () => {
  const existingSpawn = {
    name: 'Renamed cave critter',
    race: 'customRace',
    bestiaryTemplateId: 'lesser_molerat',
  } as Character;
  assert.equal(getCombatCharacterSoundProfileId(existingSpawn), 'genericBeastSmall');
  assert.equal(getCombatCharacterSoundProfileId({
    ...existingSpawn,
    combatSoundProfileId: 'genericBeast',
  }), 'genericBeast');
});

test('existing insectoid and serpentine bestiary spawns use the new default without overriding saved choices', () => {
  for (const id of ['giant_cockroaches', 'giant_ants', 'mantis', 'lesser_radscorpion',
    'greater_radscorpion', 'spitting_plant', 'gecko', 'fire_gecko', 'golden_gecko']) {
    assert.equal(getCombatCharacterSoundProfileId({
      name: 'Renamed creature',
      race: 'customRace',
      bestiaryTemplateId: id,
    } as Character), 'insectoidSerpentine');
  }
  assert.equal(getCombatCharacterSoundProfileId({
    name: 'Renamed creature',
    race: 'customRace',
    bestiaryTemplateId: 'gecko',
    combatSoundProfileId: 'genericBeast',
  } as Character), 'genericBeast');
});

test('Brahmin alone gets the cow-like profile by default and keeps deliberate overrides', () => {
  const template = BUILT_IN_BESTIARY.find(entry => entry.id === 'brahmin');
  assert.ok(template);
  const spawned = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, 'Brahmin', 'spawned-brahmin');
  assert.equal(spawned.combatSoundProfileId, 'brahmin');
  assert.equal(getCombatCharacterSoundProfileId(spawned), 'brahmin');
  assert.equal(getCombatCharacterSoundProfileId({
    name: 'Renamed Brahmin',
    race: 'brahmin',
  } as Character), 'brahmin');
  assert.equal(getCombatCharacterSoundProfileId({
    name: 'Brahmin',
    race: 'customRace',
    combatSoundProfileId: 'genericBeast',
  } as Character), 'genericBeast');
  assert.equal(getCombatCharacterSoundProfileId({
    name: 'Grey Wolf',
    race: 'customRace',
  } as Character), 'genericBeast');
});
