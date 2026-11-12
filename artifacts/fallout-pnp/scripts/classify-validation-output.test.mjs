import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  classifyDependencyInstallOutput,
  classifyValidationOutput,
} from './classify-validation-output.mjs';

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('labels Expo DNS and service access diagnostics as network failures', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-network.txt')).category,
    'Network or Expo service access failure',
  );
});

test('labels Expo expected-version diagnostics as SDK compatibility findings', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-compatibility.txt')).category,
    'Expo SDK compatibility finding',
  );
});

test('does not treat unrelated validation diagnostics as Expo compatibility findings', () => {
  assert.equal(
    classifyValidationOutput(fixture('validation-unrelated.txt')).category,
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

test('labels package registry and network errors during installation as service outages', () => {
  const log = [
    ' ERR_PNPM_FETCH_503  GET https://registry.npmjs.org/some-package',
    ' WARN  GET https://registry.npmjs.org/another-package error (ETIMEDOUT)',
  ].join('\n');

  const classification = classifyDependencyInstallOutput(log);
  assert.equal(classification.category, 'Package registry or network service outage');
  assert.equal(classification.retryable, true);
});

test('keeps frozen-lockfile and package-resolution errors distinct from service outages', () => {
  const lockfileError =
    'ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date';
  const resolutionError =
    'ERR_PNPM_NO_MATCHING_VERSION  No matching version found for missing-package';

  const lockfileClassification = classifyDependencyInstallOutput(lockfileError);
  const resolutionClassification = classifyDependencyInstallOutput(resolutionError);
  assert.equal(lockfileClassification.category, 'Dependency resolution or lockfile failure');
  assert.equal(lockfileClassification.retryable, false);
  assert.equal(resolutionClassification.category, 'Dependency resolution or lockfile failure');
  assert.equal(resolutionClassification.retryable, false);
});

test('does not mislabel unrelated dependency installation errors as registry outages', () => {
  const classification = classifyDependencyInstallOutput(
    'EACCES: permission denied while linking package',
  );
  assert.equal(classification.category, 'Dependency installation failure');
  assert.equal(classification.retryable, false);
});
