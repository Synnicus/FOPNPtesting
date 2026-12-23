import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  EMPTY_LIVE_COMBAT,
  buildSessionSnapshot,
  isLiveCombatState,
  isSessionSnapshot,
} from './multiplayer.ts';
import { hydrateSyncCharacter } from './multiplayerSync.ts';
import { DEFAULT_SKILLS, type Character } from '../context/types.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const contextSource = readFileSync(resolve(testDirectory, '../context/MultiplayerContext.tsx'), 'utf8');
const mirrorSource = readFileSync(resolve(testDirectory, '../components/LiveCombatMirror.tsx'), 'utf8');
const screenSource = readFileSync(resolve(testDirectory, '../app/(tabs)/index.tsx'), 'utf8');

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

test('session snapshots include the GM vehicle movement phase choice', () => {
  const snapshot = buildSessionSnapshot({ ...source, vehicleMovesOnDriverTurn: true }, null, 1);
  assert.equal(snapshot.vehicleMovesOnDriverTurn, true);
  assert.equal(isSessionSnapshot(snapshot), true);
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

test('player live combat updates pass through the host assignment and turn checks', () => {
  const handlerStart = contextSource.indexOf('liveCombatAction.onMessage');
  const handlerEnd = contextSource.indexOf('playerMoveAction.onMessage', handlerStart);
  const handler = contextSource.slice(handlerStart, handlerEnd);

  assert.match(contextSource, /makeBoundedAction<LiveCombatState>\('player-live-combat'\)/);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart);
  assert.match(handler, /!isHostRef\.current[\s\S]*!isLiveCombatState\(incoming\)/);
  assert.match(handler, /incoming\.attackerId !== assignedId/);
  assert.match(handler, /incoming\.defenderId && !target/);
  assert.match(handler, /restrictPlayersRef\.current && current\.combatActive/);
  assert.match(handler, /const sessions = \{ \.\.\.liveCombatSessionsRef\.current, \[assignedId\]: nextState \}/);
  assert.match(handler, /liveCombatStateRef\.current\?\.set\(sessions\)/);
  assert.match(contextSource, /payload\.attackerId !== assignedId[\s\S]*liveCombatActionRef\.current\?\.send\(payload\)/);
});

test('calculator aim selections reach and relay through the host for visualizer facing', () => {
  const publishStart = contextSource.indexOf('const publishAim = useCallback');
  const publishEnd = contextSource.indexOf('const remoteAims = useMemo', publishStart);
  const publishAim = contextSource.slice(publishStart, publishEnd);

  assert.ok(publishStart >= 0 && publishEnd > publishStart);
  assert.match(publishAim, /if \(!isHostRef\.current\) \{\s*aimActionRef\.current\?\.send\(aim\)/);
  assert.match(publishAim, /setRelayedAims\(current => \(\{ \.\.\.current, \[aim\.attackerId\]: aim \}\)\)/);
  assert.match(publishAim, /for \(const \[peerId, peer\] of Object\.entries\(room\.getPeers\(\)\)\)[\s\S]*send\(aim, \{ target: peerId \}\)/);
  assert.match(contextSource, /aim\.attackerId !== selfId/);
  assert.match(contextSource, /const \[relayedAims, setRelayedAims\] = useState<Record<string, AimLine>>/);
  assert.match(screenSource, /multiplayer\?\.role === 'host' \|\| multiplayer\?\.role === 'player'[\s\S]*multiplayer\.publishAim/);
});

test('calculator compact multiplayer monitor omits attack and log cards while full mirror retains them', () => {
  assert.match(screenSource, /!aimPopup && \([\s\S]*?multiplayer\?\.role === 'player' && multiplayer\.replicaStatus\.campaignCopy[\s\S]*?<LiveCombatMirror compact/);
  assert.match(mirrorSource, /testID="live-combat-monitor"/);
  const compactBranch = mirrorSource.split('if (compact) {')[1]?.split('\n  return (')[0] ?? '';
  assert.ok(compactBranch.length > 0, 'compact multiplayer monitor branch should exist');
  assert.doesNotMatch(compactBranch, /live-combat-selection|live-combat-monitor-log|CURRENT ATTACK|COMBAT LOG · LIVE/);
  assert.match(mirrorSource, /testID="live-combat-selection"/);
  assert.match(mirrorSource, /live\.outcome/);
  assert.match(mirrorSource, /live\.damageApplied/);
  assert.match(mirrorSource, /testID="live-combat-monitor-log"/);
});

test('campaign replica updates use revisioned changed-record deltas with full-copy recovery', () => {
  assert.match(contextSource, /makeBoundedAction<ReplicaDelta>\('replica-delta', \{ roles: 'admin' \}\)/);
  assert.match(contextSource, /computeReplicaDelta\(previous, currentReplica, hostReplicaRevisionRef\.current\)/);
  assert.match(contextSource, /applyReplicaDelta\(current, delta as ReplicaDelta\)/);
  assert.match(contextSource, /replica-delta-transfer/);
  assert.match(contextSource, /player-state-patch-chunk/);
  assert.match(contextSource, /splitIntoWireChunks\(transferId, serialized\)/);
  assert.match(contextSource, /makeBoundedAction/);
  assert.match(contextSource, /player-character-edit-chunk/);
  assert.match(contextSource, /assigned-sheet-chunk/);
  assert.match(contextSource, /jsonUtf8ByteLength\(data\) > MAX_MULTIPLAYER_PACKET_BYTES/);
  assert.match(contextSource, /replicaStatusAction\.send\(\{ status: 'desynced'/);
  assert.match(contextSource, /replicaStatusAction\.send\(\{ status: 'received', revision:/);
});

test('live calculator updates remain separated by actor and appear in the GM monitor', () => {
  assert.match(contextSource, /liveCombatSessionsRef\.current, \[assignedId\]: nextState/);
  assert.match(contextSource, /liveCombatSessions: Object\.values\(liveCombatSessions\)/);
  assert.match(screenSource, /multiplayer\?\.role === 'host' && multiplayer\.liveCombatSessions\.length > 0/);
  assert.match(mirrorSource, /const sessionSummaries = otherSessions\.map/);
});

test('routine HP/AP changes update 3D status bars without a scene rebuild', () => {
  const canvasSource = readFileSync(resolve(testDirectory, '../components/tactical/Board3DCanvas.tsx'), 'utf8');
  assert.match(canvasSource, /tokenVitals: Map<string, \{ health: THREE\.Mesh; apDots: THREE\.Mesh/);
  assert.match(canvasSource, /syncCharacterVitals\(runtime, props\.characters\)/);
  assert.match(canvasSource, /\[props\.board, characterSceneKey, reduceMotion/);
  assert.doesNotMatch(canvasSource, /\[props\.board, props\.characters, reduceMotion/);
});
