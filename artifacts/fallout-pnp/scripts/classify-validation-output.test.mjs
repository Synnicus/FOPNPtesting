import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { classifyValidationOutput } from './classify-validation-output.mjs';

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('labels Expo DNS and service access diagnostics as network failures', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-network.log')).category,
    'Network or Expo service access failure',
  );
});

test('labels Expo expected-version diagnostics as SDK compatibility findings', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-compatibility.log')).category,
    'Expo SDK compatibility finding',
  );
});

test('does not treat unrelated validation diagnostics as Expo compatibility findings', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-unrelated.log')).category,
    'Fallout PnP validation failure',
  );
});

test('only classifies diagnostics emitted during the Expo compatibility step', () => {
  const log = [
    'Type version mismatch in an earlier typecheck step',
    '> @workspace/fallout-pnp@0.0.0 check:expo-compat',
    'Expo Doctor completed without compatibility findings.',
  ].join('\n');

  assert.equal(classifyValidationOutput(log).category, 'Fallout PnP validation failure');
});
