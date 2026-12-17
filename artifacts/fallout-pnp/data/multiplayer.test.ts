import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAssignedCharacterSheet, buildSessionSnapshot, isSessionSnapshot, validatePlayerAppearanceUpdate,
  validatePlayerCombatAction, validatePlayerDMMessage, validatePlayerDMResponse, validatePlayerTokenMove, visibleDMHistory,
} from './multiplayer.ts';
import { assetIdFor } from './multiplayerSync.ts';
import type { Character } from '../context/types.ts';

const character = {
  id: 'pc-1', name: 'Ranger', type: 'pc', race: 'human', level: 3,
  special: { strength: 5 }, skills: { smallGuns: 50 }, taggedSkills: ['smallGuns'], traits: ['night_person'],
  perks: [{ perkId: 'toughness', rank: 1 }], injuries: [{
    id: 'i1', description: 'Bruised', location: 'torso', severity: 'minor',
    toHitPenalty: 0, skillPenalty: {}, movementPenalty: 0, isActive: true,
  }],
  effects: [], currentHp: 20, maxHp: 30, currentAP: 6, maxAP: 8, isKnockedOut: false,
  accumulatedRadiation: 3, rightHandWeaponId: 'rifle', equippedBodyArmorId: 'armor',
  portrait: 'data:image/png;base64,secret',
} as unknown as Character;

test('session snapshots include live combat state but exclude portrait and model assets', () => {
  const snapshot = buildSessionSnapshot({
    campaignName: 'Wasteland', currentRound: 2, combatActive: true, activeEntryId: 'turn-1',
    initiativeEntries: [{ id: 'turn-1', characterId: 'pc-1', name: 'Ranger', initiative: 10, sequence: 10, currentAP: 6, maxAP: 8, currentHp: 20, maxHp: 30, armorClass: 12, tempAC: 0, position: 'standing', hasActed: false, isActive: true }],
    characters: [character], tacticalMaps: [{ id: 'map-1', name: 'Vault', board: { tokens: [{ characterId: 'pc-1', q: 4, r: 5, facing: 90, imageDataUri: 'do-not-share' } as never] } }],
    activeTacticalMapId: 'map-1', combatLogEntries: [{ id: 'log-1', createdAt: 1, kind: 'attack', text: 'Ranger fired', attackerId: 'pc-1' }],
    allWeapons: [{ id: 'rifle', name: 'Rifle' }], allArmor: [{ id: 'armor', name: 'Leather Armor' }],
  }, { title: 'The Wanderer', artist: 'DJ', file: 'song.mp3' }, 123);
  assert.equal(snapshot.sentAt, 123);
  assert.deepEqual(snapshot.tokens, [{ characterId: 'pc-1', q: 4, r: 5, facing: 90 }]);
  assert.deepEqual(snapshot.characters[0].injuries, [{ location: 'torso', severity: 'minor', isActive: true }]);
  assert.equal(JSON.stringify(snapshot).includes('secret'), false);
  assert.equal(JSON.stringify(snapshot).includes('do-not-share'), false);
  assert.equal(isSessionSnapshot(snapshot), true);
});

test('assigned character sheet contains game stats, traits, injuries, and equipment without portrait data', () => {
  const sheet = buildAssignedCharacterSheet(character, {
    allWeapons: [{ id: 'rifle', name: 'Rifle' }], allArmor: [{ id: 'armor', name: 'Leather Armor' }],
  });
  assert.equal(sheet.equippedWeapon, 'Rifle');
  assert.deepEqual(sheet.equippedArmor, ['Leather Armor']);
  assert.equal(sheet.currentHp, 20);
  assert.deepEqual(sheet.taggedSkills, ['smallGuns']);
  assert.equal(sheet.injuries[0].severity, 'minor');
  assert.equal(JSON.stringify(sheet).includes('data:image'), false);
});

test('private player-to-DM messages accept bounded text only', () => {
  assert.equal(validatePlayerDMMessage({ id: 'm1', message: 'Can I search this room?', createdAt: 1 }), true);
  assert.equal(validatePlayerDMMessage({ id: 'm2', message: ' '.repeat(5), createdAt: 1 }), false);
  assert.equal(validatePlayerDMMessage({ id: 'm3', message: 'x'.repeat(3001), createdAt: 1 }), false);
  assert.equal(validatePlayerDMMessage({ id: 'm4', message: 'Please move me', createdAt: 1, characterId: 'other-player' }), false);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'confirmed', comment: 'Go ahead.' }), true);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'denied', comment: 'x'.repeat(1001) }), false);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'approved', comment: '' }), false);
});

test('DM message history is scoped to the sender for player clients', () => {
  const messages = [
    { id: 'm1', message: 'Player one', createdAt: 1, status: 'pending', fromPeerId: 'user-one' },
    { id: 'm2', message: 'Player two', createdAt: 2, status: 'pending', fromPeerId: 'user-two' },
  ] as const;
  assert.deepEqual(visibleDMHistory([...messages], 'player', 'user-one').map(message => message.id), ['m1']);
  assert.equal(visibleDMHistory([...messages], 'host', null).length, 2);
  assert.equal(visibleDMHistory([...messages], null, null).length, 0);
});

test('player intents validate moves, AP declarations, appearance recipes, and image references', () => {
  assert.equal(validatePlayerTokenMove({ id: 'move-1', characterId: 'pc-1', cell: { q: -4, r: 2 } }), true);
  assert.equal(validatePlayerTokenMove({ id: 'move-2', characterId: 'pc-1', cell: { q: 1.5, r: 2 } }), false);
  assert.equal(validatePlayerCombatAction({
    id: 'action-1', characterId: 'pc-1', kind: 'attack', summary: 'Fire at raider', apCost: 2, targetCharacterId: 'npc-1',
  }), true);
  assert.equal(validatePlayerCombatAction({
    id: 'action-2', characterId: 'pc-1', kind: 'destroy-campaign', summary: 'x', apCost: 1,
  }), false);
  const imageId = assetIdFor('data:image/png;base64,AAAA');
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-1', characterId: 'pc-1', portraitAssetId: imageId,
    fo3Appearance: {
      raceKey: 'human', raceFormId: 24, modelGender: 'female', hairFormId: 42,
      hairColor: 0x3a2615, idle: 'meshes\\characters\\_male\\idle.kf',
    },
  }), true);
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-2', characterId: 'pc-1', fo3Appearance: { extraModels: ['meshes\\..\\private.nif'] },
  }), false);
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-3', characterId: 'pc-1', boardImageAssetId: 'not-an-asset-id',
  }), false);
});

import { isHostSender, validatePlayerIntentResult } from './multiplayer.ts';
test('host-to-player results are accepted only from admin senders', () => {
  assert.equal(isHostSender(['admin']), true);
  assert.equal(isHostSender(['player']), false);
  assert.equal(validatePlayerIntentResult({ id: 'i', ok: true, message: 'ok' }), true);
});
