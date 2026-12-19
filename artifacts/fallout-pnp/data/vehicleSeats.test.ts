import assert from 'node:assert/strict';
import test from 'node:test';
import {
  vehicleAvailablePassengerSeatCount,
  vehicleMountedWeaponSeatCount,
  vehiclePassengerSeatCount,
} from './vehicleSeats.ts';

test('passenger seat count sums separately listed seating areas', () => {
  assert.equal(vehiclePassengerSeatCount('2 cab, 5 bed'), 7);
});

test('passenger seat count uses the printed maximum for ranges', () => {
  assert.equal(vehiclePassengerSeatCount('4–20'), 20);
  assert.equal(vehiclePassengerSeatCount('2-3'), 3);
});

test('empty or nonnumeric passenger descriptions do not invent passenger seats', () => {
  assert.equal(vehiclePassengerSeatCount(''), 0);
  assert.equal(vehiclePassengerSeatCount('varies by model'), 0);
});

test('each configured weapon mount reserves one passenger seat, without going below zero', () => {
  assert.equal(vehicleAvailablePassengerSeatCount('2 cab, 5 bed', 2), 5);
  assert.equal(vehicleAvailablePassengerSeatCount('1', 3), 0);
});

test('every configured mount seat consumes one passenger seat, even before a weapon is assigned', () => {
  const slots = [
    { weaponId: 'machine-gun', quantity: 2 },
    { name: 'empty mount' },
    { weaponId: 'cannon' },
  ];
  assert.equal(vehicleMountedWeaponSeatCount(slots), 3);
});
