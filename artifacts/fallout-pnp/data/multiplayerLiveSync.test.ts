import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_LIVE_COMBAT,
  buildSessionSnapshot,
  isLiveCombatState,
  isSessionSnapshot,
} from './multiplayer.ts';
import { hydrateSyncCharacter } from './multiplayerSync.ts';
import { DEFAULT_SKILLS, type Character } from '../context/types.ts';

const character = {
  id: 'c1', name: 'Rex', type: 'pc', race: 'human', level: 4, xp: 0,
  special: { strength: 6, perception: 6, endurance: 6, charisma: 5, intelligence: 7, agility: 6, luck: 5 },
  maxHp: 40, currentHp: 31, armorClass: 12, tempAC: 2, maxAP: 9, currentAP: 7, position: 'standing',
  sequence: 12, skills: { ...DEFAULT_SKILLS }, taggedSkills: [], unspentSkillPoints: 0, perks: [],
  radiationResistance: 0, gasResistance: 0, electricityResistance: 0, weaponAmmoStates: [],
  injuries: [{ id: 'i', location: 'leftArm', severity: 'crippled', description: '', toHitPenalty: 0, skillPenalty: {}, movementPenalty: 0, isActive: true }],
  isKnockedOut: false, knockOutRoundsLeft: 0, conditions: ['Poisoned'],
  effects: [{ id: 'e', kind: 'other', name: 'Buffout' }],
  accumulatedRadiation: 15, biography: 'GM-only secret', equippedWeaponId: 'w1', equippedBodyArmorId: 'a1',
  naturalProtection: { dtNormal: 1, dtLaser: 0, dtFire: 0, dtPlasma: 0, dtExplosion: 0, drNormal: 5, drLaser: 0, drFire: 0, drPlasma: 0, drExplosion: 0 },
} as unknown as Character;

const source = {
  campaignName: 'Test', currentRound: 1, combatActive: true, activeEntryId: null, initiativeEntries: [],
  characters: [character], tacticalMaps: [], activeTacticalMapId: '', combatLogEntries: [],
  allWeapons: [{ id: 'w1', name: 'Hunting Rifle' }],
  allArmor: [{ id: 'a1', name: 'Leather Armor', dtNormal: 2, drNormal: 10 }],
};

test('session snapshot carries public combat fields and never GM-only notes', () => {
  const snapshot = buildSessionSnapshot(source, null, 1);
  const entry = snapshot.characters[0];
  assert.equal(entry.level, 4);
  assert.equal(entry.armorClass, 12);
  assert.deepEqual(entry.conditions, ['Poisoned']);
  assert.deepEqual(entry.effects, ['Buffout']);
  assert.equal(entry.equippedWeapon, 'Hunting Rifle');
  assert.deepEqual(entry.equippedArmor, ['Leather Armor']);
  assert.deepEqual(entry.dt, [3, 0, 0, 0, 0]);
  assert.deepEqual(entry.dr, [15, 0, 0, 0, 0]);
  assert.equal(isSessionSnapshot(snapshot), true);
  assert.equal(JSON.stringify(snapshot).includes('GM-only secret'), false);
});

test('snapshots from older hosts without the new public fields still validate', () => {
  const snapshot = buildSessionSnapshot(source, null, 1);
  const legacy = { ...snapshot, characters: snapshot.characters.map(({ id, name, type, race, currentHp, maxHp, currentAP, maxAP, accumulatedRadiation, isKnockedOut, injuries }) => ({
    id, name, type, race, currentHp, maxHp, currentAP, maxAP, accumulatedRadiation, isKnockedOut, injuries,
  })) };
  assert.equal(isSessionSnapshot(legacy), true);
});

test('partial synced characters hydrate into complete characters without throwing', () => {
  const bare = hydrateSyncCharacter({ id: 'x' });
  assert.equal(bare.name, 'Unknown');
  assert.equal(bare.maxHp >= 1, true);
  assert.deepEqual(bare.injuries, []);
  assert.deepEqual(bare.conditions, []);
  assert.deepEqual(bare.perks, []);
  assert.equal(typeof bare.special.agility, 'number');

  const merged = hydrateSyncCharacter({ id: 'c1', name: 'Rex', currentHp: 5 }, buildSessionSnapshot(source, null, 1).characters[0]);
  assert.equal(merged.currentHp, 5);
  assert.equal(merged.level, 4);
  assert.equal(merged.armorClass, 12);
  assert.deepEqual(merged.conditions, ['Poisoned']);

  const garbage = hydrateSyncCharacter({ id: 'y', currentHp: Number.NaN, maxHp: 'bad' as unknown as number });
  assert.equal(Number.isFinite(garbage.currentHp), true);
});

test('live combat state validates and rejects malformed or oversized payloads', () => {
  const state = {
    ...EMPTY_LIVE_COMBAT, seq: 3, sentAt: 10, attackerId: 'a', defenderId: 'b', weaponName: 'Rifle', fireMode: 'burst' as const,
    modifiers: [{ label: 'Range', value: -6 }], chanceToHit: 55, roll: 40, outcome: 'hit',
    damage: [{ shot: 0, dmg: 12, dt: 2, dr: 10, final: 9, crit: 1 }],
  };
  assert.equal(isLiveCombatState(state), true);
  assert.equal(isLiveCombatState({ ...state, fireMode: 'laser' }), false);
  assert.equal(isLiveCombatState({ ...state, modifiers: Array.from({ length: 30 }, () => ({ label: 'x', value: 1 })) }), false);
  assert.equal(isLiveCombatState({ ...state, chanceToHit: Number.NaN }), false);
  assert.equal(isLiveCombatState(null), false);
});
