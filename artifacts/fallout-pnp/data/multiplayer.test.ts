import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  buildAssignedCharacterSheet, buildSessionSnapshot, combatFxAttackerBelongsToCharacter, isSessionSnapshot, validatePlayerAppearanceUpdate,
  validatePlayerCampaignCopyStatusIntent, validatePlayerCharacterAssignmentIntent, validatePlayerCombatAction,
  validatePlayerDMMessage, validatePlayerDMResponse, validatePlayerTokenMove, visibleDMHistory,
} from './multiplayer.ts';
import { assetIdFor } from './multiplayerSync.ts';
import type { Character } from '../context/types.ts';

const multiplayerContext = readFileSync(new URL('../context/MultiplayerContext.tsx', import.meta.url), 'utf8');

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
  assert.equal(validatePlayerDMMessage({ id: 'm5', message: '🌵'.repeat(3000), createdAt: 1 }), false);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'confirmed', comment: 'Go ahead.' }), true);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'denied', comment: 'x'.repeat(1001) }), false);
  assert.equal(validatePlayerDMResponse({ messageId: 'm1', status: 'approved', comment: '' }), false);
});

test('self-assignment and campaign-copy status messages are narrowly validated', () => {
  assert.equal(validatePlayerCharacterAssignmentIntent({ id: 'assign-1', characterId: 'pc-1' }), true);
  assert.equal(validatePlayerCharacterAssignmentIntent({ id: 'assign-2', characterId: 'pc-1', userId: 'other' }), false);
  assert.equal(validatePlayerCampaignCopyStatusIntent({ status: 'received' }), true);
  assert.equal(validatePlayerCampaignCopyStatusIntent({ status: 'desynced', revision: 4 }), true);
  assert.equal(validatePlayerCampaignCopyStatusIntent({ status: 'desynced', revision: -1 }), false);
  assert.equal(validatePlayerCampaignCopyStatusIntent({ status: 'error', message: 'spoofed' }), false);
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
  assert.equal(validatePlayerTokenMove({ id: 'move-2', characterId: 'pc-1', cell: { q: 1.5, r: 2 } }), true);
  assert.equal(validatePlayerTokenMove({ id: 'move-3', characterId: 'pc-1', cell: { q: Number.NaN, r: 2 } }), false);
  assert.equal(validatePlayerCombatAction({
    id: 'action-1', characterId: 'pc-1', kind: 'attack', summary: 'Fire at raider', apCost: 2, targetCharacterId: 'npc-1',
  }), true);
  assert.equal(validatePlayerCombatAction({
    id: 'action-2', characterId: 'pc-1', kind: 'destroy-campaign', summary: 'x', apCost: 1,
  }), false);
  const imageId = assetIdFor('data:image/png;base64,AAAA');
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-1', characterId: 'pc-1', portraitAssetId: imageId,
    styleOverride: true,
    fo3Appearance: {
      raceKey: 'human', raceFormId: 24, modelGender: 'female', hairFormId: 42,
      hairColor: 0x3a2615, idle: 'meshes\\characters\\_male\\idle.kf',
    },
  }), true);
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-override-invalid', characterId: 'pc-1', styleOverride: 'true',
  }), false);
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-2', characterId: 'pc-1', fo3Appearance: { extraModels: ['meshes\\..\\private.nif'] },
  }), false);
  assert.equal(validatePlayerAppearanceUpdate({
    id: 'appearance-3', characterId: 'pc-1', boardImageAssetId: 'not-an-asset-id',
  }), false);
});

test('player attack stages validate host-side resource and damage payloads', () => {
  const combatFx = {
    id: 'shot-1',
    createdAt: 1_700_000_000_000,
    kind: 'attack',
    attackerTokenId: 'pc-1',
    targetTokenId: 'npc-1',
    outcome: 'hit',
    motion: {
      kind: 'ranged',
      from: { q: 1, r: 2 },
      to: { q: 4, r: 2 },
      projectileKind: 'ballistic',
      color: '#f4d23c',
      hits: [true],
      startedAt: 1_700_000_000_000,
      delayMs: 0,
      travelMs: 190,
    },
  };
  assert.equal(validatePlayerCombatAction({
    id: 'result-1', characterId: 'pc-1', kind: 'attack', stage: 'result',
    summary: 'Ranger hits raider', apCost: 0, targetCharacterId: 'npc-1', combatFx,
  }), true);
  assert.equal(validatePlayerCombatAction({
    id: 'result-2', characterId: 'pc-1', kind: 'attack', stage: 'result',
    summary: 'Ranger hits raider', apCost: 0, targetCharacterId: 'npc-1', combatFx: { ...combatFx, motion: { kind: 'ranged' } },
  }), false);
  assert.equal(validatePlayerCombatAction({
    id: 'spend-1', characterId: 'pc-1', kind: 'attack', stage: 'spend',
    summary: 'Confirmed attack', apCost: 4, targetCharacterId: 'npc-1',
    weaponId: 'rifle-1', ammoCharacterId: 'pc-1', ammoCost: 1,
  }), true);
  assert.equal(validatePlayerCombatAction({
    id: 'damage-1', characterId: 'pc-1', kind: 'attack', stage: 'damage',
    summary: 'Hit for 8 damage', apCost: 0, targetCharacterId: 'npc-1',
    damage: 8, damagingHits: 1, radiation: 2, weaponName: 'Rifle',
    poisonEffects: [{ targetCharacterId: 'npc-1', poisonType: 'A', effectText: 'A poison effect' }],
  }), true);
  assert.equal(validatePlayerCombatAction({
    id: 'bad-damage', characterId: 'pc-1', kind: 'attack', stage: 'damage',
    summary: 'Invalid damage', apCost: 0, targetCharacterId: 'npc-1',
    damage: -1, damagingHits: 1,
  }), false);
  assert.equal(validatePlayerCombatAction({
    id: 'bad-spend', characterId: 'pc-1', kind: 'attack', stage: 'spend',
    summary: 'Missing weapon state', apCost: 4,
  }), false);
  assert.match(multiplayerContext, /intent\.stage === 'result' && combatFx[\s\S]*?combatFxAction\.send\(normalizedCombatFx\)/);
  assert.match(multiplayerContext, /combatFxAttackerBelongsToCharacter\(/);
});

test('mounted-weapon effects belong to the assigned gunner even when shown on the vehicle token', () => {
  const vehicle = {
    id: 'vehicle-1',
    vehicle: { model: 'Test Vehicle' },
    vehicleCrew: { gunnerCharacterId: 'pc-1' },
  } as unknown as Character;
  assert.equal(combatFxAttackerBelongsToCharacter('pc-1', 'pc-1', [character]), true);
  assert.equal(combatFxAttackerBelongsToCharacter('vehicle-1', 'pc-1', [vehicle]), true);
  assert.equal(combatFxAttackerBelongsToCharacter('vehicle-1', 'pc-2', [vehicle]), false);
});

test('GM host applies player attack costs and damage stages', () => {
  assert.match(multiplayerContext, /const allowIntent = \([\s\S]*?requireBoardToken = true/);
  assert.match(multiplayerContext, /intent\.stage === undefined \|\| intent\.stage === 'action'/);
  assert.match(multiplayerContext, /if \(intent\.stage === 'spend'\)[\s\S]*?current\.spendAttackResources/);
  assert.match(multiplayerContext, /if \(intent\.stage === 'damage'\)[\s\S]*?current\.applyCombatDamage/);
  assert.match(multiplayerContext, /current\.adjustRadiation\(target!\.id, intent\.radiation\)/);
  assert.match(multiplayerContext, /makePoisonedEffect\(/);
  assert.match(multiplayerContext, /pendingCombatActionResultsRef\.current\.get\(result\.id\)/);
});

import { isHostSender, validatePlayerIntentResult } from './multiplayer.ts';
test('host-to-player results are accepted only from admin senders', () => {
  assert.equal(isHostSender(['admin']), true);
  assert.equal(isHostSender(['player']), false);
  assert.equal(validatePlayerIntentResult({ id: 'i', ok: true, message: 'ok' }), true);
});
