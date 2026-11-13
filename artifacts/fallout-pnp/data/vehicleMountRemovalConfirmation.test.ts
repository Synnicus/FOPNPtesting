import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requestVehicleWeaponSlotRemovalConfirmation,
  type VehicleMountRemovalButton,
} from './vehicleMountRemovalConfirmation.ts';

type Slot = { id: string; name: string; weaponId?: string; quantity: number };

function harness(slots: Slot[]) {
  let confirmationCalls = 0;
  const alertCalls: { title: string; message: string; buttons: VehicleMountRemovalButton[] }[] = [];
  const request = (platform: 'web' | 'native', webResult = false, slotId = 'mount-1') => {
    const slot = slots.find(candidate => candidate.id === slotId);
    assert.ok(slot, `expected mount ${slotId} to exist`);
    requestVehicleWeaponSlotRemovalConfirmation({
      platform,
      slot,
      weaponName: slot.weaponId === 'm2hb' ? 'M2HB' : undefined,
      confirmWeb: (title, message) => {
        confirmationCalls += 1;
        assert.equal(title, 'Remove weapon mount?');
        assert.match(message, /Roof mount/);
        return webResult;
      },
      showNativeAlert: (title, message, buttons) => alertCalls.push({ title, message, buttons }),
      onConfirm: () => {
        slots = slots.filter(candidate => candidate.id !== slot.id);
      },
    });
  };
  return {
    request,
    get slots() { return slots; },
    get confirmationCalls() { return confirmationCalls; },
    alertCalls,
  };
}

test('unassigned single mounts are removed without prompting', () => {
  const ui = harness([
    { id: 'mount-1', name: 'Roof mount', quantity: 1 },
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ]);

  ui.request('web');

  assert.deepEqual(ui.slots, [
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ]);
  assert.equal(ui.confirmationCalls, 0);
  assert.equal(ui.alertCalls.length, 0);
});

test('declining a browser confirmation preserves the selected mount and other mounts', () => {
  const initial: Slot[] = [
    { id: 'mount-1', name: 'Roof mount', weaponId: 'm2hb', quantity: 3 },
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ];
  const ui = harness(initial);

  ui.request('web');

  assert.deepEqual(ui.slots, initial);
  assert.equal(ui.confirmationCalls, 1);
});

test('accepting a browser confirmation removes only the selected configured mount', () => {
  const ui = harness([
    { id: 'mount-1', name: 'Roof mount', weaponId: 'm2hb', quantity: 3 },
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ]);

  ui.request('web', true);

  assert.deepEqual(ui.slots, [
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ]);
  assert.equal(ui.confirmationCalls, 1);
});

test('native cancellation preserves assignment, quantity, and label; confirmation removes only that mount', () => {
  const initial: Slot[] = [
    { id: 'mount-1', name: 'Roof mount', weaponId: 'm2hb', quantity: 2 },
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ];
  const ui = harness(initial);

  ui.request('native');
  assert.equal(ui.alertCalls.length, 1);
  assert.equal(ui.alertCalls[0].buttons[0].style, 'cancel');
  assert.equal(ui.alertCalls[0].buttons[0].onPress, undefined);
  assert.deepEqual(ui.slots, initial);

  ui.alertCalls[0].buttons[1].onPress?.();
  assert.deepEqual(ui.slots, [
    { id: 'mount-2', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
  ]);
});
