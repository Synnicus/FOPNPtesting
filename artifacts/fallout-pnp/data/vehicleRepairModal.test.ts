import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import {
  applyVehicleSystemDamage,
  BUILT_IN_VEHICLES,
} from './vehicles.ts';
import type { VehicleProfile, VehicleRepairRecord } from '../context/types.ts';

const stubModules: Record<string, string> = {
  'test:vehicle-repair-localized': `
    const React = globalThis.__vehicleRepairTestReact;
    export const LocalizedText = ({ children, ...props }) => React.createElement('Text', props, children);
    export const LocalizedTextInput = props => React.createElement('TextInput', props);
    export const LocalizedTouchableOpacity = ({ children, ...props }) => React.createElement('TouchableOpacity', props, children);
  `,
  'test:vehicle-repair-colors': `
    export const useColors = () => ({
      primary: '#0f0', primaryForeground: '#000', mutedForeground: '#888',
      foreground: '#fff', background: '#111', border: '#555',
      secondary: '#222', card: '#222', destructive: '#f00',
    });
  `,
  'test:vehicle-repair-icons': `
    const React = globalThis.__vehicleRepairTestReact;
    export const Feather = props => React.createElement('Feather', props);
  `,
  'test:vehicle-repair-native': `
    const React = globalThis.__vehicleRepairTestReact;
    const Host = name => function HostComponent({ children, ...props }) {
      return React.createElement(name, props, children);
    };
    export const Modal = ({ visible, children, ...props }) =>
      React.createElement('Modal', { visible, ...props }, visible ? children : null);
    export const ScrollView = Host('ScrollView');
    export const View = Host('View');
  `,
};

let modalPromise: Promise<typeof import('../components/VehicleRepairModal.tsx')> | undefined;

async function loadModal() {
  if (!modalPromise) {
    (globalThis as typeof globalThis & { __vehicleRepairTestReact?: typeof React }).__vehicleRepairTestReact = React;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in stubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:vehicle-repair-native', shortCircuit: true };
        if (specifier === '@expo/vector-icons') return { url: 'test:vehicle-repair-icons', shortCircuit: true };
        if (specifier === '@/components/LocalizedText') return { url: 'test:vehicle-repair-localized', shortCircuit: true };
        if (specifier === '@/hooks/useColors') return { url: 'test:vehicle-repair-colors', shortCircuit: true };
        if (specifier.startsWith('@/')) {
          return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
        }
        if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
          return nextResolve(`${specifier}.ts`, context);
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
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
    try {
      modalPromise = import('../components/VehicleRepairModal.tsx');
      await modalPromise;
    } finally {
      hooks.deregister();
    }
  }
  return modalPromise;
}

function damagedVehicle(): VehicleProfile {
  return applyVehicleSystemDamage(
    applyVehicleSystemDamage(BUILT_IN_VEHICLES[0], 'engine', 20),
    'controls',
    20,
  );
}

async function renderRepairModal(vehicle = damagedVehicle()) {
  const { VehicleRepairModal } = await loadModal();
  const applications: Array<{ vehicle: VehicleProfile; record: VehicleRepairRecord }> = [];
  let renderer: ReactTestRenderer | undefined;
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let closed = false;

  await act(async () => {
    renderer = create(React.createElement(VehicleRepairModal, {
      visible: true,
      vehicle,
      mechanics: [{ id: 'mechanic-1', name: 'Mechanic', repairSkill: 75 }],
      customTools: [],
      onClose: () => {},
      onApply: (updatedVehicle: VehicleProfile, record: VehicleRepairRecord) => {
        applications.push({ vehicle: updatedVehicle, record });
      },
      onUseAutomaticSuccessTool: () => false,
    }));
  });

  return {
    applications,
    renderer: renderer!,
    async close() {
      if (closed) return;
      closed = true;
      await act(async () => renderer!.unmount());
      globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    },
  };
}

async function enterManualRoll(
  ui: Awaited<ReturnType<typeof renderRepairModal>>,
  checkRoll: string,
  dice: [string, string, string],
) {
  await act(async () => {
    ui.renderer.root.findByProps({ testID: 'vehicle-repair-mode-manual' }).props.onPress();
  });
  assert.equal(
    ui.renderer.root.findByProps({ testID: 'vehicle-repair-mode-manual' }).props.accessibilityState.selected,
    true,
  );
  return act(async () => {
    ui.renderer.root.findByProps({ testID: 'vehicle-repair-manual-check-roll' }).props.onChangeText(checkRoll);
    dice.forEach((value, index) => {
      ui.renderer.root.findByProps({ testID: `vehicle-repair-manual-d10-${index + 1}` }).props.onChangeText(value);
    });
  });
}

function assertSubmitDisabled(ui: Awaited<ReturnType<typeof renderRepairModal>>) {
  const submit = ui.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
  assert.equal(submit.props.disabled, true);
}

test('vehicle repair modal submits the entered d100 and d10 faces and repairs the selected section', async () => {
  const vehicleBefore = damagedVehicle();
  const engineHpBefore = vehicleBefore.systems.find(system => system.id === 'engine')!.currentHp;
  const controlsHpBefore = vehicleBefore.systems.find(system => system.id === 'controls')!.currentHp;
  const ui = await renderRepairModal(vehicleBefore);
  try {
    await enterManualRoll(ui, '42', ['2', '8', '10']);
    await act(async () => {
      ui.renderer.root.findByProps({ testID: 'vehicle-repair-system-controls' }).props.onPress();
    });
    assert.equal(
      ui.renderer.root.findByProps({ testID: 'vehicle-repair-system-controls' }).props.accessibilityState.selected,
      true,
    );
    const submit = ui.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
    assert.equal(submit.props.disabled, false);

    await act(async () => submit.props.onPress());

    assert.equal(ui.applications.length, 1);
    const { vehicle, record } = ui.applications[0];
    assert.equal(record.systemId, 'controls');
    assert.equal(record.checkRoll, 42);
    assert.deepEqual(record.repairDice, [2, 8, 10]);
    assert.equal(record.succeeded, true);
    assert.equal(record.restoredHp, 20);
    assert.equal(
      vehicle.systems.find(system => system.id === 'controls')?.currentHp,
      controlsHpBefore + 20,
    );
    assert.equal(vehicle.systems.find(system => system.id === 'engine')?.currentHp, engineHpBefore);
    assert.equal(vehicle.repairHistory?.[0]?.checkRoll, 42);
    assert.deepEqual(vehicle.repairHistory?.[0]?.repairDice, [2, 8, 10]);
    assert.ok(ui.renderer.root.findByProps({ testID: 'vehicle-repair-result' }));
  } finally {
    await ui.close();
  }
});

test('vehicle repair modal records a failed manual check without restoring section HP', async () => {
  const vehicle = damagedVehicle();
  const hpBefore = vehicle.systems.find(system => system.id === 'engine')!.currentHp;
  const ui = await renderRepairModal(vehicle);
  try {
    await enterManualRoll(ui, '76', ['3', '4', '5']);
    const submit = ui.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
    assert.equal(submit.props.disabled, false);
    await act(async () => submit.props.onPress());

    assert.equal(ui.applications.length, 1);
    const { vehicle: updated, record } = ui.applications[0];
    assert.equal(record.checkRoll, 76);
    assert.equal(record.succeeded, false);
    assert.equal(record.restoredHp, 0);
    assert.equal(updated.systems.find(system => system.id === 'engine')?.currentHp, hpBefore);
    assert.equal(updated.repairHistory?.length, 1);
    assert.equal(updated.repairHistory?.[0]?.checkRoll, 76);
    assert.ok(ui.renderer.root.findByProps({ testID: 'vehicle-repair-result' }));
  } finally {
    await ui.close();
  }
});

test('vehicle repair history remains visible after closing and reopening without duplicating attempts', async () => {
  const initialVehicle = damagedVehicle();
  const hpBeforeFailure = initialVehicle.systems.find(system => system.id === 'controls')!.currentHp;
  const firstModal = await renderRepairModal(initialVehicle);
  let secondModal: Awaited<ReturnType<typeof renderRepairModal>> | undefined;
  let thirdModal: Awaited<ReturnType<typeof renderRepairModal>> | undefined;
  try {
    await enterManualRoll(firstModal, '42', ['2', '8', '10']);
    const successSubmit = firstModal.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
    await act(async () => successSubmit.props.onPress());
    const successfulVehicle = firstModal.applications[0].vehicle;
    const successRecord = firstModal.applications[0].record;
    assert.equal(successRecord.succeeded, true);
    await firstModal.close();

    secondModal = await renderRepairModal(successfulVehicle);
    assert.ok(secondModal.renderer.root.findByProps({ testID: `vehicle-repair-history-${successRecord.id}` }));
    assert.equal(
      successfulVehicle.repairHistory?.filter(record => record.id === successRecord.id).length,
      1,
      'the successful attempt is restored in history exactly once after reopening',
    );
    await enterManualRoll(secondModal, '76', ['3', '4', '5']);
    await act(async () => {
      secondModal!.renderer.root.findByProps({ testID: 'vehicle-repair-system-controls' }).props.onPress();
    });
    const failureSubmit = secondModal.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
    await act(async () => failureSubmit.props.onPress());
    const failedVehicle = secondModal.applications[0].vehicle;
    const failureRecord = secondModal.applications[0].record;
    assert.equal(failureRecord.succeeded, false);
    assert.equal(failureRecord.restoredHp, 0);
    assert.equal(
      failedVehicle.systems.find(system => system.id === 'controls')?.currentHp,
      hpBeforeFailure,
      'a failed attempt does not restore HP',
    );
    await secondModal.close();

    thirdModal = await renderRepairModal(failedVehicle);
    assert.equal(failedVehicle.repairHistory?.length, 2);
    for (const record of [successRecord, failureRecord]) {
      assert.ok(thirdModal.renderer.root.findByProps({ testID: `vehicle-repair-history-${record.id}` }));
      assert.equal(
        failedVehicle.repairHistory?.filter(historyRecord => historyRecord.id === record.id).length,
        1,
        `${record.succeeded ? 'successful' : 'failed'} attempt appears once after reopening`,
      );
    }
    const failedHistory = thirdModal.renderer.root.findByProps({ testID: `vehicle-repair-history-${failureRecord.id}` });
    assert.ok(failedHistory.findAllByProps({ children: 'No HP restored.' }).length > 0);
    assert.equal(thirdModal.applications.length, 0, 'reopening history does not submit another repair');
  } finally {
    await firstModal.close();
    if (secondModal) await secondModal.close();
    if (thirdModal) await thirdModal.close();
  }
});

test('vehicle repair modal blocks missing, fractional, and out-of-range manual die faces', async () => {
  const ui = await renderRepairModal();
  try {
    await enterManualRoll(ui, '42', ['2', '8', '10']);
    const invalidRolls: Array<[string, [string, string, string]]> = [
      ['', ['2', '8', '10']],
      ['42', ['', '8', '10']],
      ['42.5', ['2', '8', '10']],
      ['0', ['2', '8', '10']],
      ['101', ['2', '8', '10']],
      ['42', ['2.5', '8', '10']],
      ['42', ['0', '8', '10']],
      ['42', ['11', '8', '10']],
    ];

    for (const [checkRoll, dice] of invalidRolls) {
      await enterManualRoll(ui, checkRoll, dice);
      assertSubmitDisabled(ui);
      const submit = ui.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
      await act(async () => submit.props.onPress());
      assert.equal(ui.applications.length, 0, `invalid roll ${JSON.stringify([checkRoll, dice])} must not be applied`);
    }
  } finally {
    await ui.close();
  }
});

test('vehicle repair modal keeps automatic rolls available', async () => {
  const ui = await renderRepairModal();
  const originalRandom = Math.random;
  const faces = [0.41, 0.3, 0.4, 0.5];
  Math.random = () => faces.shift() ?? 0;
  try {
    const automaticMode = ui.renderer.root.findByProps({ testID: 'vehicle-repair-mode-automatic' });
    assert.equal(automaticMode.props.accessibilityState.selected, true);
    const submit = ui.renderer.root.findByProps({ testID: 'vehicle-repair-roll' });
    assert.equal(submit.props.disabled, false);
    await act(async () => submit.props.onPress());

    assert.equal(ui.applications.length, 1);
    assert.equal(ui.applications[0].record.checkRoll, 42);
    assert.deepEqual(ui.applications[0].record.repairDice, [4, 5, 6]);
    assert.equal(ui.applications[0].record.succeeded, true);
  } finally {
    Math.random = originalRandom;
    await ui.close();
  }
});
