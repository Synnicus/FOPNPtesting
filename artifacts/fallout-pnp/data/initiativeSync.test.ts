import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import type { Character, InitiativeEntry } from '../context/types.ts';
import { createVehicleInitiativeEntry, sortInitiativeEntries, syncVehicleInitiativeEntries } from './initiativeSync.ts';
import { clearPendingVehicleCollisionForStoredVehicle } from './tacticalBoard.ts';

const driverEntry = (id: string, initiative: number, sequence = 0): InitiativeEntry => ({
  id: `init-${id}`,
  characterId: id,
  name: id,
  initiative,
  sequence,
  currentAP: 8,
  maxAP: 8,
  currentHp: 20,
  maxHp: 20,
  armorClass: 10,
  tempAC: 0,
  position: 'standing',
  hasActed: false,
  isActive: false,
});

const vehicleCharacter = (
  id: string,
  pilotCharacterId?: string,
  initiative = 0,
): Character => ({
  id,
  name: id,
  currentHp: 70,
  maxHp: 70,
  armorClass: 12,
  position: 'standing',
  vehicle: { armorClass: 12 } as Character['vehicle'],
  ...(pilotCharacterId ? { vehicleCrew: { pilotCharacterId } } : {}),
} as unknown as Character);

test('vehicle turns always follow characters and sort by driver initiative', () => {
  const entries = [
    driverEntry('fast-character', 18, 8),
    { ...driverEntry('faster-vehicle', 99, 6), turnKind: 'vehicle' as const, driverInitiative: 14 },
    driverEntry('slow-character', 5, 2),
    { ...driverEntry('slower-vehicle', 99, 4), turnKind: 'vehicle' as const, driverInitiative: 7 },
    { ...driverEntry('unpiloted-vehicle', 99, 9), turnKind: 'vehicle' as const, driverInitiative: -1 },
  ];
  assert.deepEqual(sortInitiativeEntries(entries).map(entry => entry.id), [
    'init-fast-character',
    'init-slow-character',
    'init-faster-vehicle',
    'init-slower-vehicle',
    'init-unpiloted-vehicle',
  ]);
});

test('unassigned vehicles remain after piloted vehicles regardless of initiative', () => {
  const entries = [
    driverEntry('character', 10),
    {
      ...driverEntry('negative-driver-vehicle', 99),
      turnKind: 'vehicle' as const,
      driverInitiative: -5,
      hasAssignedDriver: true,
    },
    {
      ...driverEntry('unassigned-vehicle', 99),
      turnKind: 'vehicle' as const,
      driverInitiative: -1,
      hasAssignedDriver: false,
    },
  ];

  assert.deepEqual(sortInitiativeEntries(entries).map(entry => entry.id), [
    'init-character',
    'init-negative-driver-vehicle',
    'init-unassigned-vehicle',
  ]);
});

test('vehicle initiative entries use driver initiative and never receive AP', () => {
  const driver = driverEntry('driver', 17, 8);
  const vehicle = vehicleCharacter('truck', 'driver');
  const entry = createVehicleInitiativeEntry(vehicle, driver);
  assert.equal(entry.turnKind, 'vehicle');
  assert.equal(entry.driverInitiative, 17);
  assert.equal(entry.hasAssignedDriver, true);
  assert.equal(entry.initiative, 17);
  assert.equal(entry.maxAP, 0);
  assert.equal(entry.currentAP, 0);
});

test('active combat vehicle ordering follows driver assignment, removal, and initiative changes', () => {
  const fastDriver = driverEntry('fast-driver', 18, 8);
  const slowDriver = driverEntry('slow-driver', 4, 2);
  const vehicle = vehicleCharacter('truck');
  const otherVehicle = vehicleCharacter('scout');
  const truckEntry = createVehicleInitiativeEntry(vehicle);
  const scoutEntry = {
    ...createVehicleInitiativeEntry(otherVehicle),
    driverInitiative: -1,
    hasAssignedDriver: false,
  };

  // Assign a driver while combat is active.
  let characters = [
    { ...vehicle, vehicleCrew: { pilotCharacterId: 'slow-driver' } },
    otherVehicle,
  ];
  let entries = syncVehicleInitiativeEntries(
    [scoutEntry, truckEntry, fastDriver, slowDriver],
    characters,
  );
  assert.deepEqual(entries.map(entry => entry.id), [
    'init-fast-driver',
    'init-slow-driver',
    'init-truck',
    'init-scout',
  ]);
  assert.equal(entries.find(entry => entry.id === 'init-truck')?.hasAssignedDriver, true);

  // Changing the driver's initiative re-sorts the vehicle behind the faster driver.
  entries = syncVehicleInitiativeEntries(
    entries.map(entry => entry.id === 'init-slow-driver' ? { ...entry, initiative: 22 } : entry),
    characters,
  );
  assert.deepEqual(entries.map(entry => entry.id), [
    'init-slow-driver',
    'init-fast-driver',
    'init-truck',
    'init-scout',
  ]);
  assert.equal(entries.find(entry => entry.id === 'init-truck')?.driverInitiative, 22);

  // Clearing the driver assignment sends the vehicle to the unassigned tail.
  characters = [{ ...vehicle, vehicleCrew: undefined }, otherVehicle];
  entries = syncVehicleInitiativeEntries(entries, characters);
  assert.deepEqual(entries.map(entry => entry.id), [
    'init-slow-driver',
    'init-fast-driver',
    'init-scout',
    'init-truck',
  ]);
  assert.equal(entries.find(entry => entry.id === 'init-truck')?.hasAssignedDriver, false);
});

test('driver-turn movement suppresses only vehicles with a tracked active driver', () => {
  const pilot = driverEntry('pilot', 15, 6);
  const pilotedTruck = vehicleCharacter('truck', pilot.characterId);
  const unpilotedBuggy = vehicleCharacter('buggy');
  const entries = syncVehicleInitiativeEntries([
    pilot,
    createVehicleInitiativeEntry(pilotedTruck, pilot),
    createVehicleInitiativeEntry(unpilotedBuggy),
  ], [pilotedTruck, unpilotedBuggy], true);
  assert.deepEqual(entries.map(entry => entry.id), ['init-pilot', 'init-buggy']);
  assert.equal(entries.some(entry => entry.characterId === 'truck'), false);
  assert.equal(entries.find(entry => entry.characterId === 'buggy')?.hasAssignedDriver, false);

  const inactiveDriverVehicle = vehicleCharacter('inactive-driver-truck', 'removed-pilot');
  const inactiveDriverQueue = syncVehicleInitiativeEntries([
    createVehicleInitiativeEntry(inactiveDriverVehicle),
  ], [inactiveDriverVehicle], true);
  assert.deepEqual(inactiveDriverQueue.map(entry => entry.characterId), ['inactive-driver-truck']);

  const legacyQueue = syncVehicleInitiativeEntries([
    pilot,
    createVehicleInitiativeEntry(pilotedTruck, pilot),
    createVehicleInitiativeEntry(unpilotedBuggy),
  ], [pilotedTruck, unpilotedBuggy]);
  assert.equal(legacyQueue.some(entry => entry.characterId === 'truck'), true);
  assert.equal(legacyQueue.some(entry => entry.characterId === 'buggy'), true);
});

test('vehicle rows refresh from the current driver initiative and deployed vehicle record', () => {
  const driver = driverEntry('driver', 21, 10);
  const vehicle = vehicleCharacter('truck', 'driver');
  const staleEntry = {
    ...createVehicleInitiativeEntry(vehicle, driver),
    driverInitiative: 3,
    initiative: 3,
    currentHp: 20,
    maxAP: 8,
    currentAP: 6,
  };
  const [syncedDriver, syncedVehicle] = syncVehicleInitiativeEntries(
    [staleEntry, driver],
    [vehicle],
  );
  assert.equal(syncedVehicle.turnKind, 'vehicle');
  assert.equal(syncedVehicle.driverInitiative, 21);
  assert.equal(syncedVehicle.hasAssignedDriver, true);
  assert.equal(syncedVehicle.sequence, 10);
  assert.equal(syncedVehicle.currentHp, 70);
  assert.equal(syncedVehicle.maxAP, 0);
  assert.equal(syncedVehicle.currentAP, 0);
  assert.equal(syncedDriver.id, driver.id);
});

test('loaded combat entries are synchronized and sorted from saved driver assignments', () => {
  const driver = driverEntry('driver', 15, 6);
  const vehicle = vehicleCharacter('truck', 'driver');
  const unassigned = vehicleCharacter('unassigned');
  const staleVehicle = {
    ...createVehicleInitiativeEntry(vehicle),
    driverInitiative: -1,
    hasAssignedDriver: false,
  };
  const staleUnassigned = {
    ...createVehicleInitiativeEntry(unassigned),
    driverInitiative: 30,
    hasAssignedDriver: true,
  };

  const loadedEntries = syncVehicleInitiativeEntries(
    [staleUnassigned, staleVehicle, driver],
    [vehicle, unassigned],
  );
  assert.deepEqual(loadedEntries.map(entry => entry.id), [
    'init-driver',
    'init-truck',
    'init-unassigned',
  ]);
  assert.equal(loadedEntries[1].driverInitiative, 15);
  assert.equal(loadedEntries[1].hasAssignedDriver, true);
  assert.equal(loadedEntries[2].hasAssignedDriver, false);
});

test('stored vehicles leave turn order and redeploy at their current driver initiative', () => {
  const activeCharacter = driverEntry('active-character', 19, 7);
  const pilot = driverEntry('pilot', 12, 4);
  const otherCharacter = driverEntry('other-character', 8, 2);
  const deployedVehicle = vehicleCharacter('truck', 'pilot');
  const activeVehicleEntry = createVehicleInitiativeEntry(deployedVehicle, pilot);
  const entries = [activeCharacter, otherCharacter, pilot, activeVehicleEntry];

  const storedEntries = syncVehicleInitiativeEntries(
    entries,
    [{ ...deployedVehicle, inStorage: true }],
  );
  assert.deepEqual(storedEntries, [activeCharacter, pilot, otherCharacter],
    'storing a vehicle leaves every character turn and its active state intact');

  const currentPilot = { ...pilot, initiative: 24, sequence: 9 };
  const redeployed = { ...deployedVehicle, inStorage: false };
  const restoredEntries = syncVehicleInitiativeEntries([
    ...storedEntries.map(entry => entry.id === pilot.id ? currentPilot : entry),
    createVehicleInitiativeEntry(redeployed, currentPilot),
  ], [redeployed]);
  const restoredVehicleEntry = restoredEntries.find(entry => entry.turnKind === 'vehicle');
  assert.equal(restoredVehicleEntry?.driverInitiative, 24);
  assert.equal(restoredVehicleEntry?.sequence, 9);
  assert.deepEqual(restoredEntries.map(entry => entry.id), [
    pilot.id,
    activeCharacter.id,
    otherCharacter.id,
    activeVehicleEntry.id,
  ]);
});

test('storing the colliding vehicle clears only its pending collision', () => {
  const collision = {
    id: 'collision-truck',
    vehicleCharacterId: 'truck',
    targetCharacterId: 'pedestrian',
    impactCell: { q: 3, r: 4 },
    speedKph: 30,
    targetSpeedKph: 0,
    round: 2,
    sourcePilotFailed: false,
  };
  const truck = vehicleCharacter('truck');
  const storedTruck = { ...truck, inStorage: true };

  assert.equal(
    clearPendingVehicleCollisionForStoredVehicle(collision, truck, storedTruck),
    null,
    'storing the source vehicle clears the prompt that blocks turn advancement',
  );
  assert.equal(
    clearPendingVehicleCollisionForStoredVehicle(
      collision,
      vehicleCharacter('other-truck'),
      { ...vehicleCharacter('other-truck'), inStorage: true },
    ),
    collision,
    'storing an unrelated vehicle leaves the pending collision unchanged',
  );
  assert.equal(
    clearPendingVehicleCollisionForStoredVehicle(
      collision,
      storedTruck,
      { ...storedTruck, inStorage: true },
    ),
    collision,
    'a vehicle that was already stored does not clear the collision',
  );
});

test('redeploying preserves a vehicle turn spent this round but not in later rounds', () => {
  const pilot = driverEntry('pilot', 12, 4);
  const vehicle = vehicleCharacter('truck', 'pilot');

  const unactedEntry = createVehicleInitiativeEntry(vehicle, pilot, undefined, 3);
  assert.equal(unactedEntry.hasActed, false, 'an unacted vehicle remains eligible');

  const actedVehicle = { ...vehicle, vehicleTurnSpentRound: 3 };
  const spentEntry = createVehicleInitiativeEntry(actedVehicle, pilot, undefined, 3);
  const storedEntries = syncVehicleInitiativeEntries(
    [pilot, spentEntry],
    [{ ...actedVehicle, inStorage: true }],
  );
  const redeployedEntry = createVehicleInitiativeEntry(actedVehicle, pilot, undefined, 3);
  const restoredEntries = syncVehicleInitiativeEntries(
    [...storedEntries, redeployedEntry],
    [actedVehicle],
  );
  assert.equal(
    restoredEntries.find(entry => entry.turnKind === 'vehicle')?.hasActed,
    true,
    'redeployment in the spent round restores its acted state',
  );

  const nextRoundEntry = createVehicleInitiativeEntry(actedVehicle, pilot, undefined, 4);
  assert.equal(nextRoundEntry.hasActed, false, 'the next round restores eligibility');
});

test('initiative setup includes vehicles and each vehicle turn resolves on its own turn', () => {
  const appSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const contextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
  const initiativeSyncSource = readFileSync(new URL('./initiativeSync.ts', import.meta.url), 'utf8');
  const visualizerSource = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  assert.match(contextSource, /pendingVehicleCollision: clearPendingVehicleCollisionForStoredVehicle\(\s*s\.pendingVehicleCollision,\s*previousCharacter,\s*characterAfterRaceChange,/);
  assert.match(contextSource, /if \(s\.pendingVehicleCollision\) return s;/);
  assert.match(appSource, /const initiativeSetupVehicles = activeCharacters\.filter\(c => c\.vehicle/);
  assert.match(appSource, /createVehicleInitiativeEntry\(vehicle, driverEntry\)/);
  assert.match(appSource, /END VEHICLE TURN/);
  assert.match(contextSource, /currentActive\?\.turnKind === 'vehicle'/);
  assert.match(contextSource, /vehicleTurnSpentRound: s\.currentRound/);
  assert.match(initiativeSyncSource, /vehicleTurnSpentRound === currentRound/);
  assert.match(contextSource, /characters: s\.characters\.map\(character => character\.vehicle/);
  assert.match(contextSource, /resolveDrivingVehicleTurn\(/);
  assert.match(contextSource, /End each vehicle turn in driver-initiative order/);
  assert.match(contextSource, /initiativeEntries = syncVehicleInitiativeEntries\(\s*initiativeEntries,\s*characters,\s*parsed\.vehicleMovesOnDriverTurn === true/);
  assert.match(contextSource, /let updatedInitiativeEntries = syncVehicleInitiativeEntries\(/);
  assert.match(contextSource, /const activeEntryId = updatedInitiativeEntries\.some\(entry => entry\.id === s\.activeEntryId\)\s*\?\s*s\.activeEntryId/);
  assert.match(contextSource, /initiativeEntries: syncVehicleInitiativeEntries\(/);
  assert.match(visualizerSource, /app\.initiativeEntries\.map\(e =>/,
    'the initiative display renders the synchronized order without sorting it independently');
  assert.match(visualizerSource, /getInitiativeRoleStates\(characterId \?\? ''/);
  assert.match(visualizerSource, /selectInitiativeCombatant\(characterId\)/);
  assert.match(visualizerSource, /initiativeManualScrollRef\.current = true/);
  assert.match(visualizerSource, /ref=\{initiativeScrollRef\}/);
  assert.equal(
    (visualizerSource.match(/selectedId=\{selectedId\} attackerId=\{p\.attackerId\} defenderId=\{p\.defenderId\}/g) ?? []).length,
    2,
    '2D and 3D boards use the same focused, attacker, and target IDs',
  );
});
