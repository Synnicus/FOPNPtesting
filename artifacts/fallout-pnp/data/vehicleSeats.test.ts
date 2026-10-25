import assert from 'node:assert/strict';
import test from 'node:test';
import { vehiclePassengerSeatCount } from './vehicleSeats.ts';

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
