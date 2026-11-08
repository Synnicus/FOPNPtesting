import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  createCombatImpactPlayback,
  hasAreaCombatDamage,
  hasDirectCombatDamage,
  requestCombatImpact,
  type CombatImpactPlayer,
} from './combatImpact.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const campaignOptionsModal = readFileSync(
  new URL('../components/CampaignOptionsModal.tsx', import.meta.url),
  'utf8',
);
const vaultRadioContext = readFileSync(
  new URL('../context/VaultRadioContext.tsx', import.meta.url),
  'utf8',
);

function createPlayer(seekTo: () => Promise<void> = () => Promise.resolve()) {
  const calls = { seekTo: 0, play: 0, pause: 0 };
  const player: CombatImpactPlayer = {
    volume: 1,
    seekTo: async seconds => {
      assert.equal(seconds, 0);
      calls.seekTo += 1;
      await seekTo();
    },
    play: () => { calls.play += 1; },
    pause: () => { calls.pause += 1; },
  };
  return { player, calls };
}

const flushPromises = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

test('direct and area impacts require positive HP damage', () => {
  assert.equal(hasDirectCombatDamage(4), true);
  assert.equal(hasDirectCombatDamage(0), false);
  assert.equal(hasDirectCombatDamage(-1), false);

  assert.equal(hasAreaCombatDamage([]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0 }]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0, radiationExposure: 8 }]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0 }, { damage: 3 }]), true);
});

test('disabled Combat Sounds skips audio work; enabled Combat Sounds plays one impact', async () => {
  const muted = createPlayer();
  requestCombatImpact(muted.player, () => false);
  await flushPromises();
  assert.deepEqual(muted.calls, { seekTo: 0, play: 0, pause: 0 });

  const enabled = createPlayer();
  requestCombatImpact(enabled.player, () => true);
  await flushPromises();
  assert.equal(enabled.player.volume, 0.55);
  assert.deepEqual(enabled.calls, { seekTo: 1, play: 1, pause: 0 });
});

test('combat volume scales impacts from silent to full volume', async () => {
  for (const volume of [0, 0.4, 1]) {
    const { player, calls } = createPlayer();
    requestCombatImpact(player, () => true, () => volume);
    await flushPromises();
    assert.equal(player.volume, 0.55 * volume);
    assert.equal(calls.play, 1);
  }
});

test('impact playback uses the latest combat volume after its seek completes', async () => {
  let resolveSeek!: () => void;
  let volume = 0.2;
  const { player } = createPlayer(() => new Promise<void>(resolve => { resolveSeek = resolve; }));
  requestCombatImpact(player, () => true, () => volume);
  volume = 0.7;
  resolveSeek();
  await flushPromises();
  assert.equal(player.volume, 0.55 * 0.7);
});

test('turning Combat Sounds off while the player seeks suppresses the pending impact', async () => {
  let resolveSeek!: () => void;
  let enabled = true;
  const { player, calls } = createPlayer(() => new Promise<void>(resolve => { resolveSeek = resolve; }));
  requestCombatImpact(player, () => enabled);

  enabled = false;
  resolveSeek();
  await flushPromises();

  assert.deepEqual(calls, { seekTo: 1, play: 0, pause: 0 });
});

test('an interrupted seek is discarded and the next enabled impact plays once', async () => {
  let resolveFirstSeek!: () => void;
  let seekCount = 0;
  const { player, calls } = createPlayer(() => {
    seekCount += 1;
    return seekCount === 1
      ? new Promise<void>(resolve => { resolveFirstSeek = resolve; })
      : Promise.resolve();
  });
  const playback = createCombatImpactPlayback(player, () => true);

  playback.request();
  playback.interrupt();
  resolveFirstSeek();
  await flushPromises();
  assert.deepEqual(calls, { seekTo: 1, play: 0, pause: 1 });

  playback.request();
  await flushPromises();
  assert.deepEqual(calls, { seekTo: 2, play: 1, pause: 1 });
});

test('an interrupted impact is stopped on return and disabled sounds stay muted', async () => {
  let enabled = true;
  const { player, calls } = createPlayer();
  const playback = createCombatImpactPlayback(player, () => enabled);

  playback.request();
  await flushPromises();
  assert.equal(calls.play, 1);

  playback.interrupt();
  playback.interrupt();
  enabled = false;
  playback.request();
  await flushPromises();

  assert.deepEqual(calls, { seekTo: 1, play: 1, pause: 2 });
});

test('combat impacts use only the saved Combat Sounds preference', async () => {
  for (const systemSoundsEnabled of [false, true]) {
    for (const musicEnabled of [false, true]) {
      for (const combatSoundsEnabled of [false, true]) {
        const { player, calls } = createPlayer();
        const preferences = { systemSoundsEnabled, musicEnabled, combatSoundsEnabled };
        requestCombatImpact(player, () => preferences.combatSoundsEnabled);
        await flushPromises();
        assert.equal(
          calls.play,
          combatSoundsEnabled ? 1 : 0,
          `system=${systemSoundsEnabled}, radio=${musicEnabled}, combat=${combatSoundsEnabled}`,
        );
      }
    }
  }
});

test('direct and area combat handlers request at most one impact for HP damage only', () => {
  assert.match(combatScreen, /if \(hasDirectCombatDamage\(totalDamage\)\) playCombatImpact\(\)/);
  assert.match(combatScreen, /if \(hasAreaCombatDamage\(areaAttackReceipt\.results\)\) playCombatImpact\(\)/);
  assert.match(combatScreen, /lastAreaImpactRequestId\.current === areaAttackReceipt\.requestId/);
  assert.match(combatScreen, /attackApplied\.current \|\|/);
  assert.match(combatScreen, /createCombatImpactPlayback\([\s\S]*?\(\) => combatSoundsEnabledRef\.current,[\s\S]*?\(\) => combatSoundsVolumeRef\.current/);
  assert.match(combatScreen, /AppState\.addEventListener\('change', state =>/);
  assert.match(combatScreen, /if \(wasInterrupted\) \{[\s\S]*?combatImpactPlayback\.interrupt\(\)/);
  assert.match(combatScreen, /useAudioPlayer\(require\('\.\.\/\.\.\/assets\/combat-impact\.wav'\)\)/);
  assert.doesNotMatch(combatScreen, /systemSoundsEnabled|musicEnabled|musicVolume/);
});

test('audio options keep sound toggles independent and separate radio playback from station selection', () => {
  assert.match(campaignOptionsModal, /label="System sounds"[\s\S]*?value=\{systemSoundsEnabled\}[\s\S]*?onValueChange=\{setSystemSoundsEnabled\}/);
  assert.match(campaignOptionsModal, /label="Combat Sounds"[\s\S]*?value=\{combatSoundsEnabled\}[\s\S]*?onValueChange=\{setCombatSoundsEnabled\}/);
  assert.match(campaignOptionsModal, /\{combatSoundsEnabled && \([\s\S]*?<PreferenceSliderRow[\s\S]*?label="Combat sound volume"[\s\S]*?value=\{combatSoundsVolume\}[\s\S]*?onValueChange=\{setCombatSoundsVolume\}[\s\S]*?testID="combat-sounds-volume"/);
  assert.match(campaignOptionsModal, /<PreferenceSwitchRow[\s\S]*?label="Enable Radio"[\s\S]*?value=\{musicEnabled\}[\s\S]*?onValueChange=\{setMusicEnabled\}/);
  assert.match(campaignOptionsModal, /description="Pauses in the background and resumes on return\. Calls or other interruptions resume only if the device restores audio focus\."/);
  assert.match(vaultRadioContext, /player\.addListener\('playbackStatusUpdate', status => \{\s*setIsRadioPlaying\(status\.playing\)/);
  assert.match(campaignOptionsModal, /testID="radio-station-change"[\s\S]*?onPress=\{\(\) => setShowRadioStations\(true\)\}/);
  assert.match(campaignOptionsModal, /<RadioStationsModal[\s\S]*?visible=\{showRadioStations\}/);
  assert.doesNotMatch(campaignOptionsModal, /label="Enable Vault Radio"|vault-radio-toggle/);
});
