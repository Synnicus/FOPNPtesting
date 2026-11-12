import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyDependencyInstallOutput,
  classifyValidationOutput,
} from './classify-validation-output.mjs';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const workflow = readFileSync(
  new URL('../../../.github/workflows/fallout-pnp-validation.yml', import.meta.url),
  'utf8',
);
const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function installStepScript() {
  const lines = workflow.split(/\r?\n/);
  const stepStart = lines.findIndex(
    (line) => line === '      - name: Install workspace dependencies',
  );
  assert.notEqual(stepStart, -1, 'workflow must contain the dependency installation step');

  const runStart = lines.findIndex(
    (line, index) => index > stepStart && line === '        run: |',
  );
  assert.notEqual(runStart, -1, 'dependency installation step must have a shell script');
  const stepEnd = lines.findIndex(
    (line, index) => index > runStart && line.startsWith('      - name:'),
  );
  const scriptLines = lines.slice(runStart + 1, stepEnd < 0 ? undefined : stepEnd);
  return scriptLines.map((line) => line.replace(/^          /, '')).join('\n');
}

function runInstallStep(t, { output, exitCode }) {
  const tempDir = mkdtempSync(join(tmpdir(), 'fallout-pnp-install-workflow-'));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  const binDir = join(tempDir, 'bin');
  const runnerTemp = join(tempDir, 'runner-temp');
  const summaryPath = join(tempDir, 'step-summary.md');
  const callsPath = join(tempDir, 'pnpm-calls.txt');
  mkdirSync(binDir);
  mkdirSync(runnerTemp);
  writeFileSync(
    join(binDir, 'pnpm'),
    '#!/bin/sh\nprintf "%s\\n" "$TEST_PNPM_OUTPUT" >&2\nprintf "attempt\\n" >> "$TEST_PNPM_CALLS"\nexit "$TEST_PNPM_EXIT_CODE"\n',
    { mode: 0o755 },
  );
  writeFileSync(join(binDir, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const result = spawnSync('bash', ['-e', '-c', installStepScript()], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH}`,
      RUNNER_TEMP: runnerTemp,
      GITHUB_STEP_SUMMARY: summaryPath,
      TEST_PNPM_OUTPUT: output,
      TEST_PNPM_EXIT_CODE: String(exitCode),
      TEST_PNPM_CALLS: callsPath,
    },
  });

  return {
    ...result,
    summary: readFileSync(summaryPath, 'utf8'),
    attempts: readFileSync(callsPath, 'utf8').trim().split('\n').length,
  };
}

function assertWorkflowReport(result, { category, guidance }) {
  assert.equal(
    result.stdout.includes(`::error title=${category}::${guidance}`),
    true,
    'workflow should write the classified GitHub error annotation',
  );
  assert.equal(
    result.summary,
    `## ${category}\n\n${guidance}\n\nThe complete dependency installation output is in the failed step log.\n`,
  );
}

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

test('workflow annotates and summarizes registry outages after retrying', (t) => {
  const classification = classifyDependencyInstallOutput(
    'ERR_PNPM_FETCH_503 GET https://registry.npmjs.org/some-package',
  );
  const exitCode = 17;
  const result = runInstallStep(t, {
    output: 'ERR_PNPM_FETCH_503 GET https://registry.npmjs.org/some-package',
    exitCode,
  });

  assert.equal(result.status, exitCode, 'workflow should preserve pnpm’s exit status');
  assert.equal(result.attempts, 3, 'workflow should retry transient registry outages');
  assertWorkflowReport(result, classification);
});

for (const [failure, output] of [
  [
    'lockfile',
    'ERR_PNPM_OUTDATED_LOCKFILE Cannot install with frozen-lockfile because the lockfile is stale',
  ],
  [
    'package resolution',
    'ERR_PNPM_NO_MATCHING_VERSION No matching version found for missing-package',
  ],
]) {
  test(`workflow summarizes ${failure} failures as dependency resolution issues`, (t) => {
    const classification = classifyDependencyInstallOutput(output);
    const exitCode = 23;
    const result = runInstallStep(t, { output, exitCode });

    assert.equal(result.status, exitCode, 'workflow should preserve pnpm’s exit status');
    assert.equal(result.attempts, 1, 'non-transient dependency errors should not be retried');
    assertWorkflowReport(result, classification);
    assert.notEqual(
      classification.category,
      'Package registry or network service outage',
      'lockfile and package-resolution failures should not be reported as outages',
    );
  });
}

test('workflow preserves pnpm exit status for other installation failures', (t) => {
  const exitCode = 37;
  const output = 'EACCES: permission denied while linking package';
  const classification = classifyDependencyInstallOutput(output);
  const result = runInstallStep(t, { output, exitCode });

  assert.equal(result.status, exitCode, 'workflow should return the original pnpm exit status');
  assert.equal(result.attempts, 1);
  assertWorkflowReport(result, classification);
});
