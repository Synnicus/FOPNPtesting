import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from './vehicles.ts';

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
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__vehicleCrashTestReact = React;
  globals.__vehicleCrashTestStorage = {
    async getItem() { return null; },
    async setItem() {},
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
    const current = () => app as ReturnType<typeof useApp>;
    function CrashHarness() {
      app = useApp();
      const event = app.pendingVehicleTreadCrashes[0] ?? null;
      if (!event?.resolution?.crashRolls) return null;
      return React.createElement(VehicleCrashResolutionModal, {
        exitMode: 'automatic',
        event,
        characters: app.characters,
        weapons: [],
        armor: [],
        supplyNames: {},
        applyDamage: app.applyDamage,
        updateCharacter: app.updateCharacter,
        addInjury: app.addInjury,
        setKnockedOut: app.setKnockedOut,
        updateTacticalBoard: app.updateTacticalBoard,
        onComplete: app.completePendingVehicleCrash,
        onDismiss: app.dismissPendingVehicleTreadCrash,
        updateResolution: app.updatePendingVehicleTreadCrash,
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
        restrainedIds: [pilot.id],
        crashRolls: {
          [pilot.id]: {
            damageDice: [4], limbCheck: 5, headWound: true,
            brokenLimb: true, brokenLimbRoll: 1, brokenLimbChance: 10,
          },
          [passenger.id]: {
            damageDice: [6], limbCheck: 50, headWound: false,
            brokenLimb: false, brokenLimbRoll: 50, brokenLimbChance: 10,
          },
        },
        frameRolls: [7],
        limbLocations: { [pilot.id]: 'leftArm' },
      });
    });

    const submit = renderer!.root.findByProps({ testID: 'tread-crash-apply-results' });
    assert.equal(submit.props.disabled, false, 'the completed roll can be applied');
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
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    hooks.deregister();
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    delete globals.__vehicleCrashTestReact;
    delete globals.__vehicleCrashTestStorage;
  }
});
