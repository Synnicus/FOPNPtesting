import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isRadioStationRecord } from './radioStations.ts';

const nativeFlowSource = readFileSync(
  new URL('../e2e/campaign-options-native.yaml', import.meta.url).pathname,
  'utf8',
);
const fixturePath = new URL('../e2e/create-legacy-campaign-fixture.mjs', import.meta.url).pathname;

test('native campaign-options restart flow restores a chosen station and radio volume', () => {
  const beforeRestart = nativeFlowSource.split('- stopApp')[0];
  const afterRestart = nativeFlowSource.split('- stopApp')[1] ?? '';

  assert.match(beforeRestart, /radio-station-play-restart-check-radio/);
  assert.match(beforeRestart, /point: "75%,50%"[\s\S]*assertVisible: "Radio volume: 75%"/);
  assert.match(afterRestart, /- launchApp[\s\S]*assertVisible: "Radio volume: 75%"/);
  assert.match(afterRestart, /radio-station-name-restart-check-radio/);
  assert.match(afterRestart, /radio-station-status-restart-check-radio[\s\S]*assertVisible: "Currently playing"/);
});

test('legacy campaign-options fixture includes a selectable non-default radio station', () => {
  const fixture = JSON.parse(execFileSync(
    process.execPath,
    [fixturePath, 'Radio station persistence'],
    { encoding: 'utf8' },
  )) as {
    radioStations: unknown[];
    activeRadioStationId: string;
  };

  assert.equal(fixture.activeRadioStationId, 'vault-radio');
  assert.equal(fixture.radioStations.length, 2);
  assert.ok(fixture.radioStations.every(isRadioStationRecord));
  assert.ok(fixture.radioStations.some(station =>
    isRadioStationRecord(station) && station.id === 'restart-check-radio' && station.songs.length > 0,
  ));
});
