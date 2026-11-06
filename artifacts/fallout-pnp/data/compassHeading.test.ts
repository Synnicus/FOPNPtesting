import assert from 'node:assert/strict';
import test from 'node:test';
import { getCompassHeading, stepCompassHeading } from '../components/tactical/compassHeading.ts';

test('compass headings display direction names with the degree symbol', () => {
  assert.equal(getCompassHeading(0).text, 'N 0°');
  assert.equal(getCompassHeading(22.5).text, 'NNE 22.5°');
  assert.equal(getCompassHeading(265).text, 'W 265°');
  assert.equal(getCompassHeading(-22.5).text, 'NNW 337.5°');
});

test('compass step controls cycle through all 16 headings in both directions', () => {
  assert.equal(stepCompassHeading(0, 1), 22.5);
  assert.equal(stepCompassHeading(22.5, 1), 45);
  assert.equal(stepCompassHeading(0, -1), 337.5);
  assert.equal(stepCompassHeading(337.5, 1), 0);
  assert.equal(stepCompassHeading(265, 1), 292.5);
});
