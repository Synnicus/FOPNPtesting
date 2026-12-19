import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_CAMPAIGN_OPTIONS, normalizeCampaignOptions } from './campaignOptions.ts';
import { isRadioStationRecord } from './radioStations.ts';
import { parseCampaignFile, restoreCampaignPortraits } from './portableExports.ts';

const nativeFlowSource = readFileSync(
  new URL('../e2e/campaign-options-native.yaml', import.meta.url).pathname,
  'utf8',
);
const campaignOptionsSource = readFileSync(
  new URL('../components/CampaignOptionsModal.tsx', import.meta.url).pathname,
  'utf8',
);
const fixturePath = new URL('../e2e/create-legacy-campaign-fixture.mjs', import.meta.url).pathname;
const portableFixturePath = new URL('../e2e/create-portable-options-fixture.mjs', import.meta.url).pathname;

test('radio station management remains available while playback is off', () => {
  assert.match(
    campaignOptionsSource,
    /\{musicEnabled && \([\s\S]*?VaultRadioNowPlaying[\s\S]*?\)\}\s*<TouchableOpacity[\s\S]*?testID="radio-station-change"/,
  );
});

test('native campaign-options cold restart restores custom station, playlist order, labels, and volume', () => {
  const beforeRestart = nativeFlowSource.split('- stopApp')[0];
  const afterRestart = nativeFlowSource.split('- stopApp')[1] ?? '';

  assert.match(beforeRestart, /radio-station-play-restart-check-radio/);
  assert.match(beforeRestart, /point: "75%,50%"[\s\S]*assertVisible: "Radio volume: 75%"/);
  assert.match(beforeRestart, /radio-station-edit-restart-check-radio[\s\S]*radio-song-up-1/);
  assert.match(beforeRestart, /radio-song-title-0[\s\S]*eraseText: 40[\s\S]*inputText: "Restarted Playlist Song"/);
  assert.match(beforeRestart, /radio-song-artist-0[\s\S]*eraseText: 40[\s\S]*inputText: "Native Restart Artist"/);
  assert.match(beforeRestart, /radio-song-file-2[\s\S]*radio-audio-file-9684-Aint-misbehavin\.mp3/);
  assert.match(beforeRestart, /radio-song-title-2[\s\S]*text: "Campaign Relink Song"/);
  assert.match(beforeRestart, /radio-song-artist-2[\s\S]*text: "Campaign Relink Artist"/);
  assert.match(beforeRestart, /radio-station-save/);
  assert.match(afterRestart, /- launchApp[\s\S]*assertVisible: "Radio volume: 75%"/);
  assert.match(afterRestart, /radio-station-name-restart-check-radio/);
  assert.match(afterRestart, /radio-station-status-restart-check-radio[\s\S]*assertVisible: "Currently playing"/);

  const coldRestart = nativeFlowSource
    .split('# A full stop and relaunch must restore')[1]
    ?.split('# Re-importing the older campaign')[0] ?? '';
  assert.match(coldRestart, /- stopApp[\s\S]*- launchApp/);
  assert.match(coldRestart, /radio-song-title-0[\s\S]*text: "Restarted Playlist Song"/);
  assert.match(coldRestart, /radio-song-artist-0[\s\S]*text: "Native Restart Artist"/);
  assert.match(coldRestart, /radio-song-title-1[\s\S]*text: "Ain't Misbehavin'"/);
  assert.match(coldRestart, /radio-song-title-2[\s\S]*text: "Campaign Relink Song"/);
  assert.match(coldRestart, /radio-song-artist-2[\s\S]*text: "Campaign Relink Artist"/);
});

test('native campaign-options removal preserves the off state and selects Vault Radio across restart', () => {
  const removalFlow = nativeFlowSource
    .split('# Removing the selected custom station while the radio is off')[1]
    ?.split('# Re-importing the older campaign')[0] ?? '';

  assert.match(removalFlow, /radio-toggle[\s\S]*?checked: false[\s\S]*?radio-station-change/);
  assert.match(removalFlow, /radio-station-play-restart-check-radio[\s\S]*?selected: true/);
  assert.match(removalFlow, /radio-station-status-restart-check-radio[\s\S]*?text: "Paused"/);
  assert.match(removalFlow, /radio-station-edit-restart-check-radio[\s\S]*radio-station-remove/);
  assert.match(removalFlow, /tapOn: "Remove station"/);
  assert.match(removalFlow, /radio-station-name-vault-radio/);
  assert.match(removalFlow, /radio-station-status-vault-radio[\s\S]*text: "Paused"/);
  assert.match(removalFlow, /radio-station-play-vault-radio[\s\S]*?selected: true/);
  assert.match(removalFlow, /- stopApp[\s\S]*- launchApp/);
  assert.match(removalFlow, /radio-toggle[\s\S]*checked: false/);
  assert.match(removalFlow, /radio-station-status-vault-radio[\s\S]*text: "Paused"/);
  assert.match(removalFlow, /assertNotVisible:[\s\S]*radio-station-name-restart-check-radio/);
});

test('native campaign-options removal preserves another playing custom station across restart', () => {
  const removalFlow = nativeFlowSource
    .split('# Removing a different custom station must not interrupt the playing station.')[1]
    ?.split('# Removing the selected custom station must select Vault Radio immediately.')[0] ?? '';

  assert.match(removalFlow, /radio-station-edit-removable-check-radio[\s\S]*radio-station-remove/);
  assert.match(removalFlow, /radio-station-status-restart-check-radio[\s\S]*text: "Currently playing"/);
  assert.match(removalFlow, /radio-station-name-removable-check-radio/);
  assert.match(removalFlow, /- stopApp[\s\S]*- launchApp/);
  assert.match(removalFlow, /radio-toggle[\s\S]*checked: true/);
  assert.match(removalFlow, /radio-station-name-restart-check-radio[\s\S]*Currently playing/);
  assert.match(removalFlow, /assertNotVisible:[\s\S]*radio-station-name-removable-check-radio/);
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
  assert.equal(fixture.radioStations.length, 3);
  assert.ok(fixture.radioStations.every(isRadioStationRecord));
  assert.ok(fixture.radioStations.some(station =>
    isRadioStationRecord(station) && station.id === 'restart-check-radio' && station.songs.length >= 2,
  ));
  assert.ok(fixture.radioStations.some(station =>
    isRadioStationRecord(station) && station.id === 'removable-check-radio' && station.songs.length >= 2,
  ));
});

test('portable campaign-options native flow imports a vehicle portrait and reapplies saved preferences after restart', async () => {
  const [beforeRestart = '', afterFirstRestart = ''] = nativeFlowSource
    .split('# The imported preferences must remain selected');
  const afterRestart = afterFirstRestart
    .split('# Import a partial portable campaign and ensure omitted audio preferences keep')[0] ?? '';
  assert.match(beforeRestart, /PORTABLE_CAMPAIGN_JSON/);
  assert.match(beforeRestart, /Campaign loaded successfully\. Restored 1 portrait\./);
  assert.match(beforeRestart, /Restored 1 portrait/);
  assert.match(beforeRestart, /theme-option-eastern[\s\S]*?checked: true/);
  assert.match(beforeRestart, /system-sounds-toggle[\s\S]*?checked: false/);
  assert.match(beforeRestart, /combat-sounds-toggle[\s\S]*?checked: false/);
  assert.match(beforeRestart, /combat-sounds-toggle[\s\S]*?checked: false[\s\S]*?assertNotVisible:[\s\S]*?combat-voice-volume[\s\S]*?assertNotVisible:[\s\S]*?combat-effects-volume/);
  assert.match(beforeRestart, /combat-sounds-toggle[\s\S]*?checked: true[\s\S]*?combat-effects-volume[\s\S]*?assertVisible: "35%"/);
  assert.match(beforeRestart, /combat-voice-volume[\s\S]*?assertVisible/);
  assert.match(afterRestart, /- stopApp[\s\S]*?- launchApp:[\s\S]*?clearState: false/);
  assert.match(afterRestart, /theme-option-eastern[\s\S]*?checked: true/);
  assert.match(afterRestart, /system-sounds-toggle[\s\S]*?checked: false/);
  assert.match(afterRestart, /combat-sounds-toggle[\s\S]*?checked: false/);
  assert.match(afterRestart, /combat-sounds-toggle[\s\S]*?checked: false[\s\S]*?assertNotVisible:[\s\S]*?combat-voice-volume[\s\S]*?assertNotVisible:[\s\S]*?combat-effects-volume/);
  assert.match(afterRestart, /combat-sounds-toggle[\s\S]*?checked: true[\s\S]*?combat-effects-volume[\s\S]*?assertVisible: "35%"/);
  assert.match(afterRestart, /combat-voice-volume[\s\S]*?assertVisible/);

  const fixtureJson = execFileSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--experimental-strip-types',
      portableFixturePath,
      'portrait-options-test',
      'Portable options test',
    ],
    { encoding: 'utf8' },
  );
  const parsed = parseCampaignFile(fixtureJson);
  assert.ok(parsed.ok && parsed.source === 'portable');
  if (!parsed.ok || parsed.source !== 'portable') return;
  assert.equal(parsed.bundle.assets.length, 1);
  const [asset] = parsed.bundle.assets;
  assert.ok(asset?.kind === 'vehicle-portrait');
  assert.equal(asset.vehicleId, parsed.bundle.state.customVehicles?.[0].id);
  assert.equal(parsed.bundle.state.customVehicles?.[0].id, 'native-vehicle-portrait-options-portrait-options-test');
  const restored = await restoreCampaignPortraits(parsed.bundle, async asset => `restored://${asset.kind}`);
  assert.equal(restored.restored, 1);
  assert.equal(restored.failed, 0);
  assert.equal(restored.state.customVehicles?.[0].portrait, 'restored://vehicle-portrait');
  assert.equal(parsed.bundle.state.visualTheme, 'eastern');
  assert.equal(parsed.bundle.state.systemSoundsEnabled, false);
  assert.equal(parsed.bundle.state.combatSoundsEnabled, false);
  assert.equal(parsed.bundle.state.combatSoundsVolume, 0.35);
});

test('partial portable audio preferences retain legacy volume for both channels after relaunch', () => {
  const importFlow = nativeFlowSource
    .split('# Import a partial portable campaign with a custom combat volume but no')[1]
    ?.split('# Partial audio preferences must remain selected after a cold app restart')[0] ?? '';
  const restartFlow = nativeFlowSource
    .split('# Partial audio preferences must remain selected after a cold app restart')[1] ?? '';

  assert.match(importFlow, /PARTIAL_PORTABLE_CAMPAIGN_JSON/);
  assert.match(importFlow, /theme-option-eastern[\s\S]*?checked: true/);
  assert.match(importFlow, /system-sounds-toggle[\s\S]*?checked: false/);
  assert.match(importFlow, /combat-sounds-toggle[\s\S]*?checked: true/);
  assert.match(importFlow, /combat-effects-volume[\s\S]*?assertVisible: "35%"/);
  assert.match(importFlow, /combat-voice-volume[\s\S]*?assertVisible/);
  assert.match(importFlow, /radio-toggle[\s\S]*?checked: false/);
  assert.match(restartFlow, /- stopApp[\s\S]*?- launchApp:[\s\S]*?clearState: false/);
  assert.match(restartFlow, /theme-option-eastern[\s\S]*?checked: true/);
  assert.match(restartFlow, /system-sounds-toggle[\s\S]*?checked: false/);
  assert.match(restartFlow, /combat-sounds-toggle[\s\S]*?checked: true/);
  assert.match(restartFlow, /combat-effects-volume[\s\S]*?assertVisible: "35%"/);
  assert.match(restartFlow, /combat-voice-volume[\s\S]*?assertVisible/);
  assert.match(restartFlow, /radio-toggle[\s\S]*?checked: false/);

  const fixtureJson = execFileSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--experimental-strip-types',
      portableFixturePath,
      'partial-audio-test',
      'Partial audio options test',
      'partial-audio',
    ],
    { encoding: 'utf8' },
  );
  const parsed = parseCampaignFile(fixtureJson);
  assert.ok(parsed.ok && parsed.source === 'portable');
  if (!parsed.ok || parsed.source !== 'portable') return;

  const { state } = parsed.bundle;
  assert.equal(state.visualTheme, 'eastern');
  assert.equal(state.systemSoundsEnabled, false);
  assert.equal(state.combatSoundsEnabled, undefined);
  assert.equal(state.combatSoundsVolume, 0.35);
  assert.equal(state.musicEnabled, undefined);
  assert.equal(state.musicVolume, undefined);
  assert.deepEqual(normalizeCampaignOptions(state), {
    ...DEFAULT_CAMPAIGN_OPTIONS,
    visualTheme: 'eastern',
    systemSoundsEnabled: false,
    combatVoiceVolume: 0.35,
    combatEffectsVolume: 0.35,
  });
});

test('portable radio import disables legacy enabled state when saved volume is missing', () => {
  const importFlow = nativeFlowSource
    .split('# A portable campaign with radio enabled but no saved volume')[1] ?? '';
  assert.match(importFlow, /RADIO_NO_VOLUME_CAMPAIGN_JSON/);
  assert.match(importFlow, /campaign-options-button[\s\S]*?radio-toggle[\s\S]*?checked: false/);
  assert.match(importFlow, /- stopApp[\s\S]*?- launchApp:[\s\S]*?clearState: false[\s\S]*?radio-toggle[\s\S]*?checked: false/);

  const fixtureJson = execFileSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--experimental-strip-types',
      portableFixturePath,
      'radio-no-volume-test',
      'Radio without saved volume',
      'radio-without-volume',
    ],
    { encoding: 'utf8' },
  );
  const parsed = parseCampaignFile(fixtureJson);
  assert.ok(parsed.ok && parsed.source === 'portable');
  if (!parsed.ok || parsed.source !== 'portable') return;

  assert.equal(parsed.bundle.state.musicEnabled, true);
  assert.equal(parsed.bundle.state.musicVolume, undefined);
  assert.equal(normalizeCampaignOptions(parsed.bundle.state).musicEnabled, false);
});
