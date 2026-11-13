import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from './vehicles.ts';
import { makeBoardToken, planDriving } from './tacticalBoard.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';

const stubModules: Record<string, string> = {
  'test:vehicle-crash-localized': `
    const React = globalThis.__vehicleCrashTestReact;
    export const LocalizedText = ({ children, ...props }) => React.createElement('Text', props, children);
    export const LocalizedTextInput = props => React.createElement('TextInput', props);
    export const LocalizedTouchableOpacity = ({ children, ...props }) => React.createElement('TouchableOpacity', props, children);
  `,
  'test:vehicle-crash-colors': `
    export const useColors = () => ({
      primary: '#0f0', primaryForeground: '#000', mutedForeground: '#888',
      foreground: '#fff', background: '#111', border: '#555',
      secondary: '#222', card: '#222', destructive: '#f00', radius: 8,
    });
  `,
  'test:vehicle-crash-icons': `
    const React = globalThis.__vehicleCrashTestReact;
    export const Feather = props => React.createElement('Feather', props);
  `,
  'test:vehicle-crash-native': `
    const React = globalThis.__vehicleCrashTestReact;
    const Host = name => function HostComponent({ children, ...props }) {
      return React.createElement(name, props, children);
    };
    export const Platform = { OS: 'web' };
    export const Modal = ({ visible, children, ...props }) =>
      React.createElement('Modal', { visible, ...props }, visible ? children : null);
    export const ScrollView = Host('ScrollView');
    export const View = Host('View');
  `,
  'test:vehicle-crash-safe-area': `
    export const useSafeAreaInsets = () => ({ top: 0, right: 0, bottom: 0, left: 0 });
  `,
};

function textContent(instance: ReactTestInstance): string {
  return instance.children.map(child => typeof child === 'string' ? child : textContent(child)).join('');
}

test('web crash resolution applies crew and frame damage once and records escape timing', async () => {
  const storageUrl = 'test:vehicle-crash-storage';
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __vehicleCrashTestReact?: typeof React;
    __vehicleCrashTestStorage?: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    };
  };
  const savedCampaigns = new Map<string, string>();
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__vehicleCrashTestReact = React;
  globals.__vehicleCrashTestStorage = {
    async getItem(key) { return savedCampaigns.get(key) ?? null; },
    async setItem(key, value) { savedCampaigns.set(key, value); },
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') {
        return { url: storageUrl, shortCircuit: true };
      }
      if (specifier === 'react-native' || specifier === 'expo-file-system') {
        return { url: `test:${specifier}`, shortCircuit: true };
      }
      if (specifier === '@expo/vector-icons') return { url: 'test:vehicle-crash-icons', shortCircuit: true };
      if (specifier === 'react-native-safe-area-context') return { url: 'test:vehicle-crash-safe-area', shortCircuit: true };
      if (specifier === '@/components/LocalizedText') return { url: 'test:vehicle-crash-localized', shortCircuit: true };
      if (specifier === '@/hooks/useColors') return { url: 'test:vehicle-crash-colors', shortCircuit: true };
      if (specifier in stubModules) return { url: specifier, shortCircuit: true };
      if (specifier.startsWith('@/')) {
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) {
        return { format: 'module', shortCircuit: true, source: 'export default globalThis.__vehicleCrashTestStorage;' };
      }
      if (url === 'test:react-native') {
        return { format: 'module', shortCircuit: true, source: stubModules['test:vehicle-crash-native'] };
      }
      if (url === 'test:expo-file-system') {
        return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      }
      if (url in stubModules) {
        return { format: 'module', shortCircuit: true, source: stubModules[url] };
      }
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module',
          shortCircuit: true,
          source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
              jsx: ts.JsxEmit.React,
            },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });

  let renderer: ReactTestRenderer | undefined;
  try {
    const [{ AppProvider, useApp }, { default: VehicleCrashResolutionModal }] = await Promise.all([
      import('../context/AppContext.tsx'),
      import('../components/tactical/VehicleCrashResolutionModal.tsx'),
    ]);
    let app: ReturnType<typeof useApp> | undefined;
    let capturedCapsizeSummary: { crewNames: string[]; sunkGearLabels: string[] } | undefined;
    const current = () => app as ReturnType<typeof useApp>;
    function CrashHarness() {
      app = useApp();
      const event = app.pendingVehicleTreadCrashes.find(item => !item.dismissed) ?? null;
      if (!event || (event.category !== 'boat' && !event.resolution?.crashRolls)) return null;
      return React.createElement(VehicleCrashResolutionModal, {
        exitMode: 'automatic',
        event,
        characters: app.characters,
        weapons: BUILT_IN_WEAPONS,
        armor: [],
        supplyNames: {},
        applyDamage: app.applyDamage,
        updateCharacter: app.updateCharacter,
        addInjury: app.addInjury,
        setKnockedOut: app.setKnockedOut,
        updateTacticalBoard: app.updateTacticalBoard,
        onComplete: app.completePendingVehicleCrash,
        onDismiss: app.dismissPendingVehicleTreadCrash,
        updateResolution: (eventId, resolution) => {
          if (resolution.capsizeSummary) capturedCapsizeSummary = resolution.capsizeSummary;
          app!.updatePendingVehicleTreadCrash(eventId, resolution);
        },
      });
    }

    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(CrashHarness)));
    });

    const premade = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
    assert.ok(premade, 'the test uses a known human character template');
    const pilot = {
      ...createCharacterFromPremade(premade, 'crash-pilot'),
      name: 'Crash Pilot',
      maxHp: 80,
      currentHp: 80,
      special: { ...premade.special, endurance: 4 },
    };
    const passenger = {
      ...createCharacterFromPremade(premade, 'crash-passenger'),
      name: 'Crash Passenger',
      maxHp: 80,
      currentHp: 80,
    };
    const vehicle = {
      ...spawnVehicleCharacter(BUILT_IN_VEHICLES.find(item => item.id === 'humvee')!, 'crash-vehicle'),
      vehicleCrew: {
        pilotCharacterId: pilot.id,
        passengerCharacterIds: { '1': passenger.id },
        restrainedCharacterIds: [pilot.id],
      },
    };

    await act(async () => {
      current().addCharacter(pilot);
      current().addCharacter(passenger);
      current().addCharacter(vehicle);
      current().queueVehiclePilotCrash(vehicle.id, 10);
    });
    const crash = current().pendingVehicleTreadCrashes[0];
    assert.ok(crash, 'failed Pilot check creates a pending crash to resolve');
    await act(async () => {
      current().updatePendingVehicleTreadCrash(crash.id, {
        speedText: '10',
        occupantIds: [pilot.id, passenger.id],
        restrainedIds: [pilot.id, passenger.id],
        crashRolls: {
          [pilot.id]: {
            damageDice: [4], limbCheck: 5, headWound: true,
            brokenLimb: true, brokenLimbRoll: 5, brokenLimbChance: 10,
          },
          [passenger.id]: {
            damageDice: [6], limbCheck: 50, headWound: false,
            brokenLimb: false, brokenLimbRoll: 50, brokenLimbChance: 5,
          },
        },
        frameRolls: [7],
        limbLocations: { [pilot.id]: 'leftArm' },
      });
    });

    let submit = renderer!.root.findByProps({ testID: 'tread-crash-apply-results' });
    assert.equal(submit.props.disabled, false, 'the completed roll can be applied');
    const headWoundDetails = renderer!.root.findByProps({ testID: `tread-crash-result-details-${pilot.id}` });
    assert.match(textContent(headWoundDetails), /Head-wound roll 5: head wound/);
    assert.match(textContent(headWoundDetails), /Broken-limb roll 5: broken limb · chance 10%/);
    assert.doesNotMatch(textContent(headWoundDetails), /chance 10% restrained/,
      'the head-wound follow-up is identified as unrestrained');
    const ordinaryDetails = renderer!.root.findByProps({ testID: `tread-crash-result-details-${passenger.id}` });
    assert.match(textContent(ordinaryDetails), /Broken-limb roll 50: no break · chance 5% restrained/,
      'ordinary limb checks retain the restraint modifier');

    await act(async () => {
      (renderer!.root.findByProps({ testID: 'tread-crash-close' }).props.onPress as () => void)();
    });
    assert.equal(current().pendingVehicleTreadCrashes.find(event => event.id === crash.id)?.dismissed, true,
      'closing the rolled crash hides the sheet without completing it');
    assert.equal(renderer!.root.findAllByProps({ testID: 'tread-crash-apply-results' }).length, 0,
      'a dismissed crash cannot be applied from the combat screen');
    await act(async () => current().reopenPendingVehicleTreadCrash(crash.id));
    submit = renderer!.root.findByProps({ testID: 'tread-crash-apply-results' });
    assert.equal(submit.props.disabled, false, 'reopening restores the saved, applicable roll');
    assert.equal(renderer!.root.findByProps({ testID: `tread-crash-result-${pilot.id}` }) !== undefined, true,
      'the pilot roll is preserved after reopening');
    assert.equal(renderer!.root.findByProps({ testID: 'tread-crash-frame-rolls' }) !== undefined, true,
      'the frame roll is preserved after reopening');

    const apply = submit.props.onPress as () => void;
    await act(async () => {
      apply();
      apply();
      apply();
    });

    const updatedPilot = current().characters.find(character => character.id === pilot.id)!;
    const updatedPassenger = current().characters.find(character => character.id === passenger.id)!;
    const updatedVehicle = current().characters.find(character => character.id === vehicle.id)!;
    const structureBefore = vehicle.vehicle!.systems.find(system => system.kind === 'structure')!;
    const structureAfter = updatedVehicle.vehicle!.systems.find(system => system.kind === 'structure')!;

    assert.equal(updatedPilot.currentHp, 10, 'head wound caps HP after the crash damage is applied');
    assert.equal(updatedPilot.isKnockedOut, true, 'head wound knocks the pilot out');
    assert.equal(updatedPilot.knockOutRoundsLeft, 11, 'knockout duration is 15 minus Endurance');
    assert.equal(updatedPilot.injuries.filter(injury => injury.isActive && injury.location === 'leftArm').length, 1,
      'the selected broken limb is recorded once');
    assert.deepEqual(updatedPilot.wreckageEscape, {
      vehicleCharacterId: vehicle.id,
      roundsRemaining: 3,
      brokenLimb: true,
    }, 'a broken-limb survivor needs three rounds to escape');
    assert.equal(updatedPassenger.currentHp, 74, 'the passenger takes only the rolled crash damage');
    assert.deepEqual(updatedPassenger.wreckageEscape, {
      vehicleCharacterId: vehicle.id,
      roundsRemaining: 1,
      brokenLimb: false,
    }, 'an uninjured survivor needs one round to escape');
    assert.equal(structureAfter.currentHp, structureBefore.currentHp - 7,
      'the vehicle frame takes the frame roll once');
    assert.equal(updatedVehicle.vehicle!.inMotion, false, 'the crashed vehicle is stopped');
    assert.equal(current().pendingVehicleTreadCrashes.some(event => event.id === crash.id), false,
      'successful application completes and removes the pending crash');
    assert.equal(updatedPilot.injuries.length, 1, 'repeat presses do not duplicate injuries');

    await act(async () => {
      assert.equal(await current().retryCampaignSave(), true, 'the applied crash result is saved before reload');
      await renderer!.unmount();
      renderer = undefined;
      app = undefined;
      renderer = create(React.createElement(AppProvider, null, React.createElement(CrashHarness)));
    });
    assert.equal(current().pendingVehicleTreadCrashes.some(event => event.id === crash.id), false,
      'an applied crash does not return when combat is revisited after reload');
    const reloadedPilot = current().characters.find(character => character.id === pilot.id)!;
    const reloadedPassenger = current().characters.find(character => character.id === passenger.id)!;
    const reloadedVehicle = current().characters.find(character => character.id === vehicle.id)!;
    assert.equal(reloadedPilot.currentHp, 10, 'the pilot damage and head-wound cap are not applied again');
    assert.equal(reloadedPilot.injuries.filter(injury => injury.isActive && injury.location === 'leftArm').length, 1,
      'the broken-limb injury remains recorded exactly once after reload');
    assert.deepEqual(reloadedPilot.wreckageEscape, updatedPilot.wreckageEscape);
    assert.equal(reloadedPassenger.currentHp, 74, 'the passenger damage remains applied exactly once after reload');
    assert.deepEqual(reloadedPassenger.wreckageEscape, updatedPassenger.wreckageEscape);
    assert.equal(
      reloadedVehicle.vehicle!.systems.find(system => system.kind === 'structure')!.currentHp,
      structureBefore.currentHp - 7,
      'frame damage remains applied exactly once after reload',
    );
    assert.equal(renderer!.root.findAllByProps({ testID: 'tread-crash-apply-results' }).length, 0,
      'revisiting combat cannot reopen an already-applied crash');

    const canoe = spawnVehicleCharacter(BUILT_IN_VEHICLES.find(item => item.id === 'canoe')!, 'capsize-vehicle');
    const secondCanoe = spawnVehicleCharacter(BUILT_IN_VEHICLES.find(item => item.id === 'canoe')!, 'capsize-vehicle-two');
    const firearm = BUILT_IN_WEAPONS.find(weapon => weapon.category === 'smallGuns')!;
    const sailor = {
      ...createCharacterFromPremade(premade, 'capsize-sailor'),
      name: 'Capsize Sailor',
      inventoryWeaponIds: [firearm.id],
      inventoryWeaponCounts: { [firearm.id]: 1 },
    };
    const secondSailor = {
      ...createCharacterFromPremade(premade, 'capsize-sailor-two'),
      name: 'Second Capsize Sailor',
      inventoryWeaponIds: [firearm.id],
      inventoryWeaponCounts: { [firearm.id]: 1 },
    };
    const crewedCanoe = {
      ...canoe,
      vehicleCrew: { pilotCharacterId: sailor.id },
    };
    const secondCrewedCanoe = {
      ...secondCanoe,
      vehicleCrew: { pilotCharacterId: secondSailor.id },
    };
    await act(async () => {
      current().addCharacter(sailor);
      current().addCharacter(secondSailor);
      current().addCharacter(crewedCanoe);
      current().addCharacter(secondCrewedCanoe);
      current().updateTacticalBoard(board => ({
        ...board,
        tokens: [
          ...board.tokens,
          makeBoardToken(crewedCanoe.id, { q: 4, r: 4 }, true),
          makeBoardToken(secondCrewedCanoe.id, { q: 8, r: 8 }, true),
        ],
      }));
      current().queueVehiclePilotCrash(crewedCanoe.id, 10);
      current().queueVehiclePilotCrash(secondCrewedCanoe.id, 10);
    });
    const boatCrash = current().pendingVehicleTreadCrashes.find(event => event.vehicleCharacterId === canoe.id);
    assert.ok(boatCrash, 'a sea-vehicle crash opens the capsize resolution');
    const secondBoatCrash = current().pendingVehicleTreadCrashes.find(event => event.vehicleCharacterId === secondCanoe.id);
    assert.ok(secondBoatCrash, 'a second boat can have a pending capsize at the same time');
    const firearmChoiceId = `capsize-gear-${sailor.id}:firearm:${firearm.id}`;
    const sunkFirearm = renderer!.root.findByProps({
      testID: firearmChoiceId,
    });
    assert.equal(sunkFirearm.props.accessibilityState.checked, true,
      'the unsecured firearm is selected as sunk by default');
    await act(async () => {
      current().updatePendingVehicleTreadCrash(boatCrash.id, { sinkingGearIds: [] });
      current().updatePendingVehicleTreadCrash(secondBoatCrash.id, {
        occupantIds: [secondSailor.id],
        sinkingGearIds: [`${secondSailor.id}:firearm:${firearm.id}`],
      });
    });
    assert.deepEqual(
      current().pendingVehicleTreadCrashes.find(event => event.id === boatCrash.id)!.resolution?.sinkingGearIds,
      [],
      'the checked firearm can be marked as saved',
    );
    assert.deepEqual(
      current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id)!.resolution?.sinkingGearIds,
      [`${secondSailor.id}:firearm:${firearm.id}`],
      'the second boat keeps its independent firearm choice',
    );
    await act(async () => {
      assert.equal(await current().retryCampaignSave(), true, 'boat crew and gear choices are saved before reload');
    });
    const savedBoatResolution = current().pendingVehicleTreadCrashes.find(event => event.id === boatCrash.id)!.resolution!;
    assert.deepEqual(savedBoatResolution.occupantIds, [sailor.id]);
    assert.deepEqual(savedBoatResolution.sinkingGearIds, [],
      'the deliberately unchecked firearm choice is saved');
    const savedSecondBoatResolution = current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id)!.resolution!;
    assert.deepEqual(savedSecondBoatResolution.occupantIds, [secondSailor.id]);
    assert.deepEqual(savedSecondBoatResolution.sinkingGearIds, [`${secondSailor.id}:firearm:${firearm.id}`]);

    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(CrashHarness)));
    });
    const restoredBoatCrash = current().pendingVehicleTreadCrashes.find(event => event.id === boatCrash.id);
    assert.ok(restoredBoatCrash, 'the unfinished boat capsize restores after provider reload');
    const restoredSecondBoatCrash = current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id);
    assert.ok(restoredSecondBoatCrash, 'the second unfinished capsize also restores after provider reload');
    assert.deepEqual(restoredBoatCrash.resolution?.occupantIds, [sailor.id],
      'the selected crew member restores');
    assert.deepEqual(restoredBoatCrash.resolution?.sinkingGearIds, [],
      'the saved sinking-gear choice restores');
    assert.equal(renderer!.root.findByProps({ testID: firearmChoiceId }).props.accessibilityState.checked, false,
      'the restored prompt displays the saved unchecked gear choice');
    assert.ok(renderer!.root.findByProps({ children: sailor.name }),
      'the restored prompt still lists the saved crew member');
    assert.deepEqual(restoredSecondBoatCrash.resolution?.occupantIds, [secondSailor.id],
      'the second boat restores its own crew selection');
    assert.deepEqual(restoredSecondBoatCrash.resolution?.sinkingGearIds, [`${secondSailor.id}:firearm:${firearm.id}`],
      'the second boat restores its own sinking-gear choice');
    await act(async () => {
      (renderer!.root.findByProps({ testID: 'tread-crash-close' }).props.onPress as () => void)();
    });
    const secondFirearmChoiceId = `capsize-gear-${secondSailor.id}:firearm:${firearm.id}`;
    assert.equal(renderer!.root.findByProps({ testID: secondFirearmChoiceId }).props.accessibilityState.checked, true,
      'switching to the second boat shows its saved checked gear choice');
    assert.ok(renderer!.root.findByProps({ children: secondSailor.name }),
      'switching to the second boat shows its own crew');
    await act(async () => current().reopenPendingVehicleTreadCrash(boatCrash.id));
    assert.equal(renderer!.root.findByProps({ testID: firearmChoiceId }).props.accessibilityState.checked, false,
      'returning to the first boat restores its separate unchecked gear choice');
    await act(async () => {
      (renderer!.root.findByProps({ testID: firearmChoiceId }).props.onPress as () => void)();
    });
    const selectedResolution = current().pendingVehicleTreadCrashes.find(event => event.id === boatCrash.id)!.resolution!;
    assert.deepEqual(selectedResolution.sinkingGearIds, [ `${sailor.id}:firearm:${firearm.id}` ]);
    await act(async () => {
      (renderer!.root.findByProps({ testID: 'tread-crash-capsize' }).props.onPress as () => void)();
    });
    const capsizedCanoe = current().characters.find(character => character.id === canoe.id)!;
    const swimmingSailor = current().characters.find(character => character.id === sailor.id)!;
    assert.equal(capsizedCanoe.vehicle?.capsized, true);
    assert.equal(swimmingSailor.isSwimming, true);
    assert.equal(current().characters.find(character => character.id === secondCanoe.id)?.vehicle?.capsized ?? false, false,
      'resolving the first boat leaves the second boat afloat');
    assert.equal(current().characters.find(character => character.id === secondSailor.id)?.isSwimming ?? false, false,
      'resolving the first boat leaves the second crew aboard');
    assert.deepEqual(
      current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id)?.resolution,
      savedSecondBoatResolution,
      'resolving the first boat leaves the second event and choices unchanged',
    );
    assert.equal(swimmingSailor.inventoryWeaponIds?.includes(firearm.id), false,
      'the selected firearm is removed from the sailor immediately');
    assert.deepEqual(capturedCapsizeSummary, {
      crewNames: ['Capsize Sailor'],
      sunkGearLabels: [`Capsize Sailor · ${firearm.name}`],
    }, 'the pending capsize snapshots the affected crew and selected gear names');
    assert.ok(current().combatLogEntries.at(-1)?.text.includes(`${sailor.name} · ${firearm.name}`),
      'completing the capsize records its crew and sunken gear in combat history');
    assert.equal(current().combatLogEntries.filter(entry => entry.defenderId === canoe.id).length, 1,
      'one completed capsize creates one combat-history entry');

    await act(async () => {
      current().updateTacticalBoard(board => ({
        ...board,
        tokens: board.tokens.map(token => token.characterId === sailor.id
          ? { ...token, q: 7, r: 7 }
          : token),
      }));
      assert.equal(await current().retryCampaignSave(), true, 'the first capsize result is persisted');
    });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const saved = savedCampaigns.get('@fallout_pnp_v4');
      if (saved && JSON.parse(saved).characters.some((character: { id: string; vehicle?: { capsized?: boolean } }) =>
        character.id === canoe.id && character.vehicle?.capsized === true)) break;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const persisted = savedCampaigns.get('@fallout_pnp_v4');
    assert.ok(persisted, 'the capsize result is autosaved');
    const persistedState = JSON.parse(persisted);
    const persistedCanoe = persistedState.characters.find((character: { id: string }) => character.id === canoe.id);
    const persistedSailor = persistedState.characters.find((character: { id: string }) => character.id === sailor.id);
    assert.equal(persistedCanoe.vehicle.capsized, true);
    assert.equal(persistedSailor.isSwimming, true);
    assert.equal(persistedSailor.inventoryWeaponIds?.includes(firearm.id), false);
    const persistedCapsizeLog = persistedState.combatLogEntries.at(-1);
    assert.ok(persistedCapsizeLog.text.includes(`${sailor.name} · ${firearm.name}`),
      'the capsize summary is saved with the campaign');
    persistedState.combatLogEntries = persistedState.combatLogEntries.filter(
      (entry: { defenderId?: string }) => entry.defenderId !== canoe.id,
    );

    // Model a process interruption after the capsize effects were saved but before
    // the pending prompt was removed from the same campaign snapshot.
    persistedState.pendingVehicleTreadCrashes = [
      {
        ...boatCrash,
        dismissed: false,
        resolution: { ...selectedResolution, capsizeSummary: capturedCapsizeSummary },
      },
      ...persistedState.pendingVehicleTreadCrashes.filter((event: { id: string }) => event.id !== boatCrash.id),
    ];
    savedCampaigns.set('@fallout_pnp_v4', JSON.stringify(persistedState));
    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(CrashHarness)));
    });
    const reloadedCanoe = current().characters.find(character => character.id === canoe.id)!;
    const reloadedSailor = current().characters.find(character => character.id === sailor.id)!;
    assert.equal(reloadedCanoe.vehicle?.capsized, true,
      'the saved canoe remains overturned after campaign reload');
    assert.equal(reloadedCanoe.vehicle?.inMotion, false);
    assert.equal(reloadedSailor.isSwimming, true,
      'the crew member remains marked as swimming after campaign reload');
    assert.equal(reloadedSailor.inventoryWeaponIds?.includes(firearm.id), false,
      'sunken gear does not return to the crew member after campaign reload');
    assert.equal(reloadedSailor.inventoryWeaponCounts?.[firearm.id], undefined);
    const restoredAfterCapsize = current().pendingVehicleTreadCrashes.find(event => event.id === boatCrash.id);
    assert.ok(restoredAfterCapsize, 'an interrupted capsize can restore its still-pending prompt');
    const secondAfterFirstCapsize = current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id);
    assert.ok(secondAfterFirstCapsize, 'the second boat event survives the first boat capsize');
    assert.deepEqual(secondAfterFirstCapsize.resolution, savedSecondBoatResolution,
      'the second boat choices survive reload after the first boat capsizes');
    assert.deepEqual(restoredAfterCapsize.resolution?.occupantIds, [sailor.id]);
    assert.deepEqual(restoredAfterCapsize.resolution?.sinkingGearIds, [`${sailor.id}:firearm:${firearm.id}`]);
    assert.deepEqual(restoredAfterCapsize.resolution?.capsizeSummary, capturedCapsizeSummary,
      'the crew and gear name snapshot survives an interrupted capsize and reload');
    const savedSailorToken = current().tacticalBoard.tokens.find(token => token.characterId === sailor.id);
    assert.deepEqual({ q: savedSailorToken?.q, r: savedSailorToken?.r }, { q: 7, r: 7 },
      'the sailor has moved since the original capsize and must not be repositioned');
    const inventoryBeforeDismiss = [
      ...(current().characters.find(character => character.id === sailor.id)!.inventoryWeaponIds ?? []),
    ];
    await act(async () => {
      (renderer!.root.findByProps({ testID: 'tread-crash-close' }).props.onPress as () => void)();
    });
    assert.deepEqual(current().characters.find(character => character.id === sailor.id)!.inventoryWeaponIds ?? [],
      inventoryBeforeDismiss,
      'dismissing a restored prompt does not apply sinking gear again');
    assert.deepEqual(
      current().tacticalBoard.tokens.find(token => token.characterId === sailor.id),
      savedSailorToken,
      'dismissing a restored prompt does not move the crew again',
    );
    await act(async () => {
      current().reopenPendingVehicleTreadCrash(boatCrash.id);
    });
    const recoveredButton = renderer!.root.findByProps({ testID: 'tread-crash-capsize' });
    assert.equal(recoveredButton.props.children.props.children, 'COMPLETE CAPSIZE RESOLUTION',
      'a previously capsized boat offers completion instead of repeating the capsize');
    await act(async () => {
      (recoveredButton.props.onPress as () => void)();
    });
    assert.equal(current().pendingVehicleTreadCrashes.some(event => event.id === boatCrash.id), false,
      'completing a restored capsize removes the pending prompt');
    assert.equal(current().combatLogEntries.filter(entry => entry.defenderId === canoe.id).length, 1,
      'recovered capsize completion records its own event without reapplying effects');
    assert.ok(current().combatLogEntries.at(-1)?.text.includes(`${sailor.name} · ${firearm.name}`),
      'recovered completion retains the original crew and gear names');
    assert.deepEqual(
      current().pendingVehicleTreadCrashes.find(event => event.id === secondBoatCrash.id)?.resolution,
      savedSecondBoatResolution,
      'completing the first prompt leaves the second prompt and its choices intact',
    );
    assert.deepEqual(
      current().tacticalBoard.tokens.find(token => token.characterId === sailor.id),
      savedSailorToken,
      'completing a restored prompt does not reposition the crew a second time',
    );
    const canoeToken = makeBoardToken(canoe.id, { q: 0, r: 0 }, true);
    assert.throws(() => planDriving(canoeToken, reloadedCanoe.vehicle!, {
      speedKph: 0,
      maneuver: 'straight',
      pilotSkill: 50,
      terrainModifier: 0,
      weatherModifier: 0,
      night: false,
      driverAttacked: false,
      round: 1,
    }, current().tacticalBoard), /capsized vessel cannot maneuver/,
    'the reloaded capsized canoe remains unusable for driving');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    hooks.deregister();
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    delete globals.__vehicleCrashTestReact;
    delete globals.__vehicleCrashTestStorage;
  }
});
