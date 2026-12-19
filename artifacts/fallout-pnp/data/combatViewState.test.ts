import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { DEFAULT_SKILLS, type Character, type InitiativeEntry } from '../context/types.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from './vehicles.ts';
import { createVehicleInitiativeEntry } from './initiativeSync.ts';
import { getInventoryItemQuantity } from './inventory.ts';
import {
  boardTokenFor, createTacticalBoard, makeBoardToken, planDriving, resolveDrivingVehicleTurn,
} from './tacticalBoard.ts';
import {
  createCampaignBundle, parseCampaignFile, portraitAsset, portraitDataUri, restoreCampaignPortraits,
} from './portableExports.ts';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const appSource = readFileSync(fileURLToPath(new URL('../app/(tabs)/index.tsx', import.meta.url)), 'utf8');
const visualizerSource = readFileSync(fileURLToPath(new URL('../components/CombatVisualizerModal.tsx', import.meta.url)), 'utf8');

function combatant(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return {
    id, name, type: 'pc', race: 'human', level: 1, xp: 0,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    maxHp: 30, currentHp: 30, armorClass: 5, tempAC: 0, maxAP: 7, currentAP: 7,
    position: 'standing', sequence: 10, skills: { ...DEFAULT_SKILLS, pilot: 75, bigGuns: 75 },
    taggedSkills: [], unspentSkillPoints: 0, perks: [], radiationResistance: 0,
    gasResistance: 0, electricityResistance: 0, weaponAmmoStates: [], injuries: [],
    isKnockedOut: false, knockOutRoundsLeft: 0, conditions: [],
    ...overrides,
  };
}

function initiativeEntry(character: Character, initiative: number): InitiativeEntry {
  return {
    id: `entry-${character.id}`, characterId: character.id, name: character.name,
    initiative, sequence: character.sequence, currentAP: character.currentAP, maxAP: character.maxAP,
    currentHp: character.currentHp, maxHp: character.maxHp, armorClass: character.armorClass,
    tempAC: 0, position: character.position, hasActed: false, isActive: false,
  };
}

test('board/calculator combat actions preserve AP, ammo, crew, queued drives, and portable artwork', async () => {
  const id = `combat-view-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const runner = combatant(`${id}-runner`, `${id} Runner`, {
    portrait: png, equippedWeaponId: 'minigun', rightHandWeaponId: 'minigun',
    inventoryWeaponIds: ['minigun'],
    weaponAmmoStates: [{ weaponId: 'minigun', currentAmmo: 120, conditionBoxes: 0, ammoTypeId: '5mm' }],
  });
  const shortDoubleShot = combatant(`${id}-short-double-shot`, `${id} Short Double Shot`, {
    weaponAmmoStates: [{ weaponId: 'winchester_sawed_off_shotgun', currentAmmo: 1, conditionBoxes: 0, ammoTypeId: '12ga_buckshot' }],
    inventoryItems: [{ category: 'ammo', itemId: '12ga_buckshot', quantity: 5 }],
  });
  const loadedDoubleShot = combatant(`${id}-loaded-double-shot`, `${id} Loaded Double Shot`, {
    weaponAmmoStates: [{ weaponId: 'winchester_sawed_off_shotgun', currentAmmo: 2, conditionBoxes: 0, ammoTypeId: '12ga_buckshot' }],
    inventoryItems: [{ category: 'ammo', itemId: '12ga_buckshot', quantity: 5 }],
  });
  const pilotOne = combatant(`${id}-pilot-one`, `${id} Pilot One`, { currentAP: 1 });
  const pilotTwo = combatant(`${id}-pilot-two`, `${id} Pilot Two`, { currentAP: 2 });
  const gunner = combatant(`${id}-gunner`, `${id} Gunner`, { currentAP: 3 });
  const target = combatant(`${id}-target`, `${id} Target`, { currentAP: 4 });
  const corvega = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(corvega);
  const vehicleOne = {
    ...spawnVehicleCharacter(corvega, `${id}-vehicle-one`),
    name: `${id} Vehicle One`,
    vehicleCrew: { pilotCharacterId: pilotOne.id, gunnerCharacterId: gunner.id },
  };
  const vehicleTwo = {
    ...spawnVehicleCharacter(corvega, `${id}-vehicle-two`),
    name: `${id} Vehicle Two`,
    vehicleCrew: { pilotCharacterId: pilotTwo.id },
  };

  const storage = new Map<string, string>();
  const storageUrl = `test:${id}-storage`;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') return { url: storageUrl, shortCircuit: true };
      if (specifier === 'react-native' || specifier === 'expo-file-system') return { url: `test:${specifier}`, shortCircuit: true };
      if (specifier.startsWith('@/')) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) return { format: 'module', shortCircuit: true, source: `export default globalThis.__${id.replaceAll('-', '_')}Storage;` };
      if (url === 'test:react-native') return { format: 'module', shortCircuit: true, source: "export const Platform = { OS: 'web' };" };
      if (url === 'test:expo-file-system') return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module', shortCircuit: true,
          source: ts.transpileModule(readFileSync(fileURLToPath(new URL(url)), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });

  const globalKey = `__${id.replaceAll('-', '_')}Storage` as keyof typeof globalThis;
  const globals = globalThis as typeof globalThis & Record<string, unknown> & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals[globalKey as string] = {
    async getItem(key: string) { return storage.get(key) ?? null; },
    async setItem(key: string, value: string) { storage.set(key, value); },
  };

  let renderer: ReactTestRenderer | undefined;
  let app: ReturnType<typeof import('../context/AppContext.tsx').useApp> | undefined;
  const current = () => app!;
  const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const change = async (operation: () => unknown) => {
    await act(async () => { await operation(); await flush(); });
    await act(async () => { await flush(); });
  };
  const mount = async () => {
    const { AppProvider, useApp } = await import('../context/AppContext.tsx');
    function Consumer() { app = useApp(); return null; }
    await act(async () => { renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer))); await flush(); });
    for (let attempt = 0; attempt < 10 && !current().loaded; attempt++) await act(async () => { await flush(); });
    assert.equal(current().loaded, true, 'provider must finish loading before isolated fixtures are added');
  };

  try {
    await mount();
    await change(() => [runner, shortDoubleShot, loadedDoubleShot, pilotOne, pilotTwo, gunner, target, vehicleOne, vehicleTwo].forEach(character => current().addCharacter(character)));
    await change(() => current().updateTacticalBoard(board => ({
      ...board,
      backgroundDataUri: png,
      tokens: [
        makeBoardToken(runner.id, { q: 0, r: 0 }),
        makeBoardToken(target.id, { q: 6, r: 0 }),
        { ...makeBoardToken(vehicleOne.id, { q: 18, r: 0 }, true), imageDataUri: gif },
        makeBoardToken(vehicleTwo.id, { q: 45, r: 0 }, true),
      ],
    })));

    const characters = [runner, pilotOne, pilotTwo, gunner, target];
    const characterEntries = characters.map((character, index) => initiativeEntry(character, 50 - index * 10));
    // Initiative is set through the same context entry point used by the calculator.
    const vehicleEntries = [
      createVehicleInitiativeEntry(vehicleOne, characterEntries[1]),
      createVehicleInitiativeEntry(vehicleTwo, characterEntries[2]),
    ];
    await change(() => current().startCombat([...characterEntries, ...vehicleEntries]));
    assert.equal(current().activeEntryId, `entry-${runner.id}`);
    assert.equal(current().initiativeEntries.at(-2)?.turnKind, 'vehicle');
    assert.equal(current().initiativeEntries.at(-1)?.turnKind, 'vehicle');

    // Rules movement spends AP once; repeating the same selected cell is a zero-distance update.
    await change(() => current().moveTacticalToken(runner.id, { q: 1, r: 0 }, false));
    assert.equal(current().characters.find(character => character.id === runner.id)?.currentAP, 6);
    assert.equal(current().tacticalBoard.tokens.find(item => item.characterId === runner.id)?.facing, 90,
      'movement turns the token toward its destination');
    await change(() => current().moveTacticalToken(runner.id, { q: 1, r: 0 }, false));
    assert.equal(current().characters.find(character => character.id === runner.id)?.currentAP, 6);
    const targetAp = current().characters.find(character => character.id === target.id)?.currentAP;
    await change(() => current().moveTacticalToken(target.id, { q: 8, r: 0 }, true));
    assert.equal(current().characters.find(character => character.id === target.id)?.currentAP, targetAp, 'explicit GM placement is free and does not require the target turn');

    let pairedAttackCostSpent = false;
    await change(() => {
      pairedAttackCostSpent = current().spendAttackResources(runner.id, runner.id, 'minigun', 2, 10);
    });
    assert.equal(pairedAttackCostSpent, true, 'attack AP and loaded rounds are committed together');
    assert.equal(current().characters.find(character => character.id === runner.id)?.currentAP, 4);
    assert.equal(current().characters.find(character => character.id === runner.id)?.weaponAmmoStates.find(state => state.weaponId === 'minigun')?.currentAmmo, 110);
    assert.equal(current().initiativeEntries.find(entry => entry.characterId === runner.id)?.currentAP, 4);

    let rejectedDoubleShot = true;
    await change(() => {
      rejectedDoubleShot = current().spendAttackResources(
        shortDoubleShot.id,
        shortDoubleShot.id,
        'winchester_sawed_off_shotgun',
        1,
        2,
      );
    });
    assert.equal(rejectedDoubleShot, false, 'an attack cannot spend AP when its full ammo cost is unavailable');
    assert.equal(current().characters.find(character => character.id === shortDoubleShot.id)?.currentAP, 7);
    assert.equal(current().characters.find(character => character.id === shortDoubleShot.id)?.weaponAmmoStates.find(state => state.weaponId === 'winchester_sawed_off_shotgun')?.currentAmmo, 1);

    let shortDoubleShotSpent = true;
    await change(() => { shortDoubleShotSpent = current().spendAmmo(shortDoubleShot.id, 'winchester_sawed_off_shotgun', 2); });
    assert.equal(shortDoubleShotSpent, false, 'a double-shot is rejected when only one shell is loaded');
    const shortDoubleShotAfter = current().characters.find(character => character.id === shortDoubleShot.id)!;
    assert.equal(shortDoubleShotAfter.weaponAmmoStates.find(state => state.weaponId === 'winchester_sawed_off_shotgun')?.currentAmmo, 1);
    assert.equal(getInventoryItemQuantity(shortDoubleShotAfter.inventoryItems, 'ammo', '12ga_buckshot'), 5);

    let loadedDoubleShotSpent = false;
    await change(() => { loadedDoubleShotSpent = current().spendAmmo(loadedDoubleShot.id, 'winchester_sawed_off_shotgun', 2); });
    assert.equal(loadedDoubleShotSpent, true);
    const loadedDoubleShotAfter = current().characters.find(character => character.id === loadedDoubleShot.id)!;
    assert.equal(loadedDoubleShotAfter.weaponAmmoStates.find(state => state.weaponId === 'winchester_sawed_off_shotgun')?.currentAmmo, 0);
    assert.equal(getInventoryItemQuantity(loadedDoubleShotAfter.inventoryItems, 'ammo', '12ga_buckshot'), 5);

    // Both cars queue before their turns. A pending Pilot check blocks only the active vehicle.
    const driveInput = { speedKph: 10, maneuver: 'straight' as const, pilotSkill: 75, terrainModifier: 0, weatherModifier: 0, night: false, driverAttacked: false, round: 1 };
    await change(() => current().updateTacticalBoard(board => ({
      ...board,
      tokens: board.tokens.map(token => {
        const profile = token.characterId === vehicleOne.id ? vehicleOne.vehicle
          : token.characterId === vehicleTwo.id ? vehicleTwo.vehicle : undefined;
        if (!profile) return token;
        return { ...token, path: planDriving(token, profile!, driveInput, board) };
      }),
    })));

    // The runner ends their turn; AP is reset only when the next character's turn begins.
    await change(() => current().nextTurn());
    assert.equal(current().characters.find(character => character.id === runner.id)?.currentAP, 0);
    assert.equal(current().characters.find(character => character.id === pilotOne.id)?.currentAP, pilotOne.maxAP);
    assert.equal(current().characters.find(character => character.id === pilotTwo.id)?.currentAP, 2);
    await change(() => current().nextTurn());
    await change(() => current().nextTurn());
    await change(() => current().nextTurn());
    await change(() => current().nextTurn());

    const vehicleOneEntry = current().initiativeEntries.find(entry => entry.characterId === vehicleOne.id)!;
    const vehicleTwoEntry = current().initiativeEntries.find(entry => entry.characterId === vehicleTwo.id)!;
    assert.equal(current().activeEntryId, vehicleOneEntry.id);
    const firstPosition = current().tacticalBoard.tokens.find(token => token.characterId === vehicleOne.id)!;
    await change(() => current().nextTurn());
    assert.equal(current().activeEntryId, vehicleOneEntry.id, 'the active vehicle cannot end its turn before its queued Pilot check');
    assert.deepEqual(current().tacticalBoard.tokens.find(token => token.characterId === vehicleOne.id), firstPosition);
    await change(() => current().updateTacticalBoard(board => ({
      ...board,
      tokens: board.tokens.map(token => token.characterId === vehicleOne.id && token.path
        ? { ...token, path: { ...token.path, check: 'success' } }
        : token),
    })));
    await change(() => current().nextTurn());
    const movedOne = current().tacticalBoard.tokens.find(token => token.characterId === vehicleOne.id)!;
    assert.notEqual(movedOne.q, firstPosition.q, 'the first vehicle resolves on its own initiative turn');
    assert.equal(current().activeEntryId, vehicleTwoEntry.id);
    assert.equal(current().tacticalBoard.tokens.find(token => token.characterId === vehicleTwo.id)?.q, 45, 'the second queued vehicle has not moved early');
    await change(() => current().updateTacticalBoard(board => ({
      ...board,
      tokens: board.tokens.map(token => token.characterId === vehicleTwo.id && token.path
        ? { ...token, path: { ...token.path, check: 'failure' } }
        : token),
    })));
    await change(() => current().nextTurn());
    assert.equal(current().tacticalBoard.tokens.find(token => token.characterId === vehicleTwo.id)?.q, 45, 'a failed Pilot check leaves the vehicle in place');
    assert.equal(current().currentRound, 1, 'the vehicle turn cannot end before crash outcomes are applied');
    await change(() => current().updateTacticalBoard(board => ({
      ...board,
      tokens: board.tokens.map(token => token.characterId === vehicleTwo.id && token.path
        ? { ...token, path: { ...token.path, crashResolved: true } }
        : token),
    })));
    await change(() => current().nextTurn());
    assert.equal(current().currentRound, 2);
    assert.equal(current().characters.find(character => character.id === runner.id)?.currentAP, runner.maxAP, 'AP refreshes when the runner begins their own next-round turn');
    assert.deepEqual(boardTokenFor(gunner.id, current().tacticalBoard, current().characters), movedOne, 'the assigned gunner follows the vehicle position');
    assert.deepEqual(boardTokenFor(pilotOne.id, current().tacticalBoard, current().characters), movedOne, 'the pilot follows the vehicle position');
    assert.deepEqual(resolveDrivingVehicleTurn(current().tacticalBoard, vehicleOne.id, 1, current().characters), current().tacticalBoard,
      're-resolving a vehicle that already moved cannot apply its path twice');

    // The board and calculator are two views over this same context, and both export the same live snapshot.
    assert.match(visualizerSource, /const app = useApp\(\)/);
    assert.match(visualizerSource, /const board: TacticalBoard = app\.tacticalBoard/);
    assert.match(visualizerSource, /const chars = useMemo\([\s\S]*?mergeLiveBoardCharacterState\(app\.characters, liveBoardCharacters\)/);
    assert.match(appSource, /const app = useApp\(\)/);
    assert.match(appSource, /const effectiveAPCost = calculateAttackApCost\(\{/);
    assert.match(appSource, /burstFollowup: !!burstFollowup/);
    assert.match(appSource, /const attackAmmoCostAtConfirmation = !burstFollowup && weapon && weapon\.magazineSize > 0 \? attackAmmoCost : 0/,
      'burst missed-round follow-ups do not charge AP or ammunition a second time');
    const standardAttackHandler = appSource.slice(
      appSource.indexOf('const rollDice = useCallback'),
      appSource.indexOf('const resolveDivineFavorChoice'),
    );
    const streamlinedBurstHandler = appSource.slice(
      appSource.indexOf('const rollStreamlined = useCallback'),
      appSource.indexOf('const calculateDamage'),
    );
    assert.doesNotMatch(standardAttackHandler, /spendAmmo\(/, 'standard attack rolls must not charge ammo after confirmation');
    assert.doesNotMatch(streamlinedBurstHandler, /spendAmmo\(/, 'burst rolls must not charge ammo after confirmation');
    assert.equal((appSource.match(/if \(burstFollowup && followupUsedRef\.current\)/g) ?? []).length, 2,
      'both burst roll paths reject a repeated follow-up before resolving another round');

    const snapshot = JSON.parse(current().exportCampaign());
    const asset = portraitAsset(runner.id, 'image/png', png.split(',')[1]);
    assert.ok(asset);
    const portable = createCampaignBundle(snapshot, [asset]);
    const parsed = parseCampaignFile(JSON.stringify(portable));
    assert.equal(parsed.ok, true, 'live tactical state must be exportable as a portable campaign');
    if (!parsed.ok || parsed.source !== 'portable') assert.fail('expected portable campaign export');
    const restored = await restoreCampaignPortraits(parsed.bundle, async entry => portraitDataUri(entry));
    assert.equal(restored.restored, 1);
    let importSucceeded = false;
    await change(async () => { importSucceeded = (await current().importCampaign(JSON.stringify(restored.state))).ok; });
    assert.equal(importSucceeded, true);

    await act(async () => { renderer!.unmount(); await flush(); });
    renderer = undefined;
    app = undefined;
    await mount();
    const reloadedRunner = current().characters.find(character => character.id === runner.id)!;
    assert.equal(reloadedRunner.currentAP, runner.maxAP);
    assert.equal(reloadedRunner.weaponAmmoStates.find(state => state.weaponId === 'minigun')?.currentAmmo, 110);
    assert.equal(reloadedRunner.portrait, png, 'embedded character artwork survives export, import, and reload');
    assert.equal(current().tacticalBoard.backgroundDataUri, png);
    assert.equal(current().tacticalBoard.tokens.find(token => token.characterId === vehicleOne.id)?.imageDataUri, gif);
    assert.deepEqual(
      current().characters.find(character => character.id === vehicleOne.id)?.vehicleCrew,
      { pilotCharacterId: pilotOne.id, gunnerCharacterId: gunner.id },
    );
    assert.equal(current().tacticalBoard.tokens.find(token => token.characterId === vehicleOne.id)?.q, movedOne.q);
    assert.equal(current().currentRound, 2);
    assert.equal(current().combatActive, true);
  } finally {
    if (renderer) await act(async () => { renderer!.unmount(); });
    hooks.deregister();
    delete globals[globalKey as string];
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
