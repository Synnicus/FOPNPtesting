import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  getAvailableCombatAttackSoundPlayer,
  getCombatAttackSoundFamily,
  getCombatAttackSoundIntervalMs,
  getCombatAttackSoundShotCount,
} from './combatAttackSounds.ts';
import {
  COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
  COMBAT_WEAPON_SOUND_PROFILES,
  COMBAT_WEAPON_SOUND_TAIL_MS,
  getCombatWeaponSoundPlaybackIntervalMs,
  getCombatWeaponSoundProfile,
} from './combatSoundProfiles.ts';
import { createCombatAttackSoundPlayback } from './combatSoundPlayback.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const equipmentScreen = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
const combatSoundAssets = readFileSync(new URL('./combatSoundAssets.ts', import.meta.url), 'utf8');
const combatSoundPlayback = readFileSync(new URL('./combatSoundPlayback.ts', import.meta.url), 'utf8');

function getEncodedMp3DurationMs(assetPath: string): number {
  const bytes = readFileSync(new URL(`../assets/combat-generated/${assetPath}`, import.meta.url));
  let offset = 0;
  if (bytes.toString('ascii', 0, 3) === 'ID3') {
    const tagSize = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
    offset = 10 + tagSize + ((bytes[5] & 0x10) !== 0 ? 10 : 0);
  }

  const mpeg1Layer3Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const mpeg2Layer3Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const sampleRates: Record<number, readonly number[]> = {
    0: [11025, 12000, 8000],
    2: [22050, 24000, 16000],
    3: [44100, 48000, 32000],
  };
  let frameCount = 0;
  let declaredFrameCount: number | undefined;
  let declaredSampleRate: number | undefined;
  let declaredSamplesPerFrame: number | undefined;

  while (offset + 4 <= bytes.length) {
    const header = bytes.readUInt32BE(offset);
    const version = (header >>> 19) & 0b11;
    const layer = (header >>> 17) & 0b11;
    const bitrateIndex = (header >>> 12) & 0b1111;
    const sampleRateIndex = (header >>> 10) & 0b11;
    const padding = (header >>> 9) & 0b1;

    if ((header >>> 21) !== 0b11111111111
      || version === 0b01
      || layer !== 0b01
      || bitrateIndex === 0
      || bitrateIndex === 0b1111
      || sampleRateIndex === 0b11) {
      offset += 1;
      continue;
    }

    const mpegVersion = version === 0b11 ? 3 : version;
    const sampleRate = sampleRates[mpegVersion][sampleRateIndex];
    const bitrateTable = mpegVersion === 3 ? mpeg1Layer3Bitrates : mpeg2Layer3Bitrates;
    const bitrate = bitrateTable[bitrateIndex] * 1000;
    const samplesPerFrame = mpegVersion === 3 ? 1152 : 576;
    const frameLength = Math.floor((mpegVersion === 3 ? 144 : 72) * bitrate / sampleRate) + padding;
    if (offset + frameLength > bytes.length) break;

    if (frameCount === 0) {
      const channelMode = (header >>> 6) & 0b11;
      const crcLength = ((header >>> 16) & 0b1) === 0 ? 2 : 0;
      const sideInformationLength = mpegVersion === 3
        ? channelMode === 0b11 ? 17 : 32
        : channelMode === 0b11 ? 9 : 17;
      const xingOffset = offset + 4 + crcLength + sideInformationLength;
      const xingMarker = bytes.toString('ascii', xingOffset, xingOffset + 4);
      if (xingMarker === 'Xing' || xingMarker === 'Info') {
        const flags = bytes.readUInt32BE(xingOffset + 4);
        if ((flags & 0b1) !== 0) {
          declaredFrameCount = bytes.readUInt32BE(xingOffset + 8);
          declaredSampleRate = sampleRate;
          declaredSamplesPerFrame = samplesPerFrame;
        }
      }
    }

    frameCount += 1;
    offset += frameLength;
  }

  assert.ok(frameCount > 0, `${assetPath} has no readable MPEG Layer III audio frames`);
  assert.ok(
    declaredFrameCount && declaredSampleRate && declaredSamplesPerFrame,
    `${assetPath} has no Xing/Info frame count for its encoded duration`,
  );
  return declaredFrameCount * declaredSamplesPerFrame * 1000 / declaredSampleRate;
}

function getWeaponSoundAssetFiles(): Map<string, string> {
  const mapStart = combatSoundAssets.indexOf('export const COMBAT_WEAPON_SOUND_ASSETS');
  const mapEnd = combatSoundAssets.indexOf('\n};', mapStart);
  assert.ok(mapStart >= 0 && mapEnd >= 0, 'Expected the built-in weapon sound asset map');
  const mapSource = combatSoundAssets.slice(mapStart, mapEnd);
  return new Map([...mapSource.matchAll(/^\s*(\w+): require\('\.\.\/assets\/combat-generated\/([^']+\.mp3)'\),?$/gm)]
    .map(([, profileId, assetPath]) => [profileId, assetPath]));
}

function getLegacyAttackSoundAssetFiles(): Map<string, string> {
  const mapStart = combatSoundAssets.indexOf('export const COMBAT_LEGACY_ATTACK_SOUND_ASSETS');
  const mapEnd = combatSoundAssets.indexOf('\n};', mapStart);
  assert.ok(mapStart >= 0 && mapEnd >= 0, 'Expected the legacy attack sound asset map');
  const mapSource = combatSoundAssets.slice(mapStart, mapEnd);
  return new Map([...mapSource.matchAll(/^\s*(\w+): require\('\.\.\/assets\/([^']+\.(?:wav|mp3))'\),?$/gm)]
    .map(([, family, assetPath]) => [family, assetPath]));
}

test('attack sounds map explosive attacks, thrown items, and existing weapon families', () => {
  assert.equal(getCombatAttackSoundFamily({
    category: 'smallGuns', damageType: 'normal', name: 'Pipe Rifle',
  }), 'firearm');
  assert.equal(getCombatAttackSoundFamily({
    category: 'energyWeapons', damageType: 'plasma', name: 'Plasma Rifle',
  }), 'laser');
  assert.equal(getCombatAttackSoundFamily({
    category: 'meleeWeapons', damageType: 'normal', name: 'Super Sledgehammer',
  }), 'blunt');
  assert.equal(getCombatAttackSoundFamily({
    category: 'meleeWeapons', damageType: 'normal', name: 'Combat Knife',
  }), 'blade');
  assert.equal(getCombatAttackSoundFamily(null, true), 'blunt');
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'explosion', name: 'Frag Mine',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'normal', name: 'Silent Alarm',
  }), null);
  assert.equal(getCombatAttackSoundFamily({
    category: 'minesTraps', damageType: 'normal', name: 'Custom Explosive Trap',
  }, false, true), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'smallGuns', damageType: 'explosion', name: 'M-78 Grenade Launcher',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'explosion', name: 'Frag Grenade',
  }), 'blast');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'normal', name: 'Throwing Knife',
  }), 'blade');
  assert.equal(getCombatAttackSoundFamily({
    category: 'throwing', damageType: 'normal', name: 'Rock',
  }), 'throw');
  assert.equal(getCombatAttackSoundFamily({
    category: 'natural', damageType: 'fire', name: 'Centaur Acid Spit',
  }), null);
});

test('burst and double-shot modes schedule one sound per projectile', () => {
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: false,
  }), 1);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: true,
  }), 2);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 6, doubleShotActive: false,
  }), 6);
  assert.equal(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 0, doubleShotActive: true,
  }), 1);
});

test('double-shot playback emits both mapped shotgun reports without changing burst spacing', () => {
  const profile = getCombatWeaponSoundProfile('pumpShotgun');
  assert.ok(profile, 'Expected the mapped pump-shotgun sound profile');

  const playSequence = (shotCount: number) => {
    const played: Array<{ shotIndex: number; atMs: number }> = [];
    let nowMs = 0;
    let nextTimerId = 0;
    const timers = new Map<number, { callback: () => void; dueAtMs: number }>();
    const scheduler = {
      now: () => nowMs,
      setTimeout: (callback: () => void, delayMs: number) => {
        const timerId = ++nextTimerId;
        timers.set(timerId, { callback, dueAtMs: nowMs + delayMs });
        return timerId;
      },
      clearTimeout: (timer: unknown) => { timers.delete(timer as number); },
    };
    const playback = createCombatAttackSoundPlayback(
      [{ pause: () => {} }, { pause: () => {} }, { pause: () => {} }],
      scheduler,
    );
    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(profile, shotCount);
    playback.play({
      shotCount,
      intervalMs,
      tailDurationMs: COMBAT_WEAPON_SOUND_TAIL_MS.pumpShotgun,
      isEnabled: () => true,
      playShot: shotIndex => played.push({ shotIndex, atMs: nowMs }),
    });

    while (timers.size > 0) {
      const [timerId, timer] = [...timers.entries()]
        .sort(([, left], [, right]) => left.dueAtMs - right.dueAtMs)[0];
      nowMs = timer.dueAtMs;
      timers.delete(timerId);
      timer.callback();
    }

    return { played, intervalMs };
  };

  const singleShot = playSequence(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: false,
  }));
  assert.deepEqual(singleShot.played, [{ shotIndex: 0, atMs: 0 }]);

  const doubleShot = playSequence(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: true,
  }));
  assert.deepEqual(doubleShot.played, [
    { shotIndex: 0, atMs: 0 },
    { shotIndex: 1, atMs: doubleShot.intervalMs },
  ], 'a double-shot requests one mapped report for each barrel');
  assert.equal(doubleShot.intervalMs, 520, 'shotgun reports retain their mapped spacing');

  const burst = playSequence(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 6, doubleShotActive: false,
  }));
  assert.deepEqual(burst.played.map(shot => shot.shotIndex), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(
    burst.played.map(shot => shot.atMs),
    Array.from({ length: 6 }, (_, index) => index * burst.intervalMs),
    'burst report count and timing stay unchanged',
  );
  assert.equal(burst.intervalMs, doubleShot.intervalMs);
});

test('double-shot fallback plays two legacy firearm reports while single and burst counts stay unchanged', () => {
  const missingProfile = getCombatWeaponSoundProfile(undefined);
  assert.equal(missingProfile, undefined, 'The fallback path has no mapped weapon profile');

  const legacyAssetFiles = getLegacyAttackSoundAssetFiles();
  const firearmAssetPath = legacyAssetFiles.get('firearm');
  assert.equal(firearmAssetPath, 'combat-firearm-shot.wav');
  assert.ok(existsSync(new URL(`../assets/${firearmAssetPath}`, import.meta.url)), 'The legacy firearm cue exists');

  const played: Array<{ shotIndex: number; source: string; atMs: number }> = [];
  let nowMs = 0;
  let nextTimerId = 0;
  const timers = new Map<number, { callback: () => void; dueAtMs: number }>();
  const scheduler = {
    now: () => nowMs,
    setTimeout: (callback: () => void, delayMs: number) => {
      const timerId = ++nextTimerId;
      timers.set(timerId, { callback, dueAtMs: nowMs + delayMs });
      return timerId;
    },
    clearTimeout: (timer: unknown) => { timers.delete(timer as number); },
  };
  const playback = createCombatAttackSoundPlayback(
    [{ pause: () => {} }, { pause: () => {} }, { pause: () => {} }],
    scheduler,
  );
  const legacySource = firearmAssetPath;
  const playFallbackSequence = (shotCount: number) => {
    played.length = 0;
    nowMs = 0;
    timers.clear();
    playback.play({
      shotCount,
      intervalMs: getCombatAttackSoundIntervalMs('firearm'),
      tailDurationMs: 1000,
      isEnabled: () => true,
      playShot: shotIndex => played.push({ shotIndex, source: legacySource, atMs: nowMs }),
    });

    while (timers.size > 0) {
      const [timerId, timer] = [...timers.entries()]
        .sort(([, left], [, right]) => left.dueAtMs - right.dueAtMs)[0];
      nowMs = timer.dueAtMs;
      timers.delete(timerId);
      timer.callback();
    }
    return [...played];
  };

  const singleShot = playFallbackSequence(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: false,
  }));
  assert.deepEqual(singleShot.map(shot => shot.source), [firearmAssetPath]);

  const doubleShot = playFallbackSequence(getCombatAttackSoundShotCount({
    isBurst: false, burstShots: 6, doubleShotActive: true,
  }));
  assert.deepEqual(doubleShot, [
    { shotIndex: 0, source: firearmAssetPath, atMs: 0 },
    { shotIndex: 1, source: firearmAssetPath, atMs: getCombatAttackSoundIntervalMs('firearm') },
  ], 'a double-shot plays the legacy firearm cue once for each barrel');

  const burst = playFallbackSequence(getCombatAttackSoundShotCount({
    isBurst: true, burstShots: 6, doubleShotActive: false,
  }));
  assert.deepEqual(burst.map(shot => shot.source), Array(6).fill(firearmAssetPath));
  assert.deepEqual(burst.map(shot => shot.shotIndex), [0, 1, 2, 3, 4, 5]);

  assert.match(combatScreen, /const source = profile\s*\?\s*getCombatWeaponSoundAsset\(profile\.id,\s*customCombatWeaponSoundProfiles\)\s*:\s*fallbackSource;/);
  assert.match(combatScreen, /playShot: \(_shotIndex, playerIndex\) => playCombatSfx\(\s*source,/);
});

test('burst players stay reserved through each tail and queue instead of replacing an active cue', () => {
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([1200, 0, 1300], 900), {
    playerIndex: 1,
    delayMs: 0,
  });
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([1200, 1300, 1100], 900), {
    playerIndex: null,
    delayMs: 200,
  });
  assert.deepEqual(getAvailableCombatAttackSoundPlayer([], 900), {
    playerIndex: null,
    delayMs: 0,
  });
});

test('burst waits for an active browser player after its measured tail deadline', () => {
  const activePlayers = [false, false, false];
  const played: Array<{ shotIndex: number; playerIndex: number; atMs: number }> = [];
  let nowMs = 0;
  let nextTimerId = 0;
  const timers = new Map<number, { callback: () => void; dueAtMs: number }>();
  const scheduler = {
    now: () => nowMs,
    setTimeout: (callback: () => void, delayMs: number) => {
      const timerId = ++nextTimerId;
      timers.set(timerId, { callback, dueAtMs: nowMs + delayMs });
      return timerId;
    },
    clearTimeout: (timer: unknown) => { timers.delete(timer as number); },
  };
  const advanceBy = (durationMs: number) => {
    const endAtMs = nowMs + durationMs;
    while (true) {
      const nextTimer = [...timers.entries()]
        .filter(([, timer]) => timer.dueAtMs <= endAtMs)
        .sort(([, left], [, right]) => left.dueAtMs - right.dueAtMs)[0];
      if (!nextTimer) break;
      const [timerId, timer] = nextTimer;
      nowMs = timer.dueAtMs;
      timers.delete(timerId);
      timer.callback();
    }
    nowMs = endAtMs;
  };
  const playback = createCombatAttackSoundPlayback(
    activePlayers.map((_, playerIndex) => ({
      pause: () => { activePlayers[playerIndex] = false; },
      isPlaying: () => activePlayers[playerIndex],
    })),
    scheduler,
  );

  playback.play({
    shotCount: 4,
    intervalMs: 100,
    tailDurationMs: 250,
    isEnabled: () => true,
    playShot: (shotIndex, playerIndex) => {
      activePlayers[playerIndex] = true;
      played.push({ shotIndex, playerIndex, atMs: nowMs });
    },
  });
  advanceBy(300);
  assert.deepEqual(played.map(shot => shot.playerIndex), [0, 1, 2]);
  assert.equal(timers.size, 1, 'the fourth shot waits while all browser players are still active');

  activePlayers[0] = false;
  advanceBy(50);
  assert.deepEqual(played.at(-1), { shotIndex: 3, playerIndex: 0, atMs: 350 });
});

test('interrupting a queued burst pauses its player pool and a new attack can play', () => {
  const pauses = [0, 0, 0];
  const played: Array<{ shotIndex: number; playerIndex: number }> = [];
  let nowMs = 0;
  let nextTimerId = 0;
  let soundsEnabled = true;
  const timers = new Map<number, { callback: () => void; dueAtMs: number }>();
  const scheduler = {
    now: () => nowMs,
    setTimeout: (callback: () => void, delayMs: number) => {
      const timerId = ++nextTimerId;
      timers.set(timerId, { callback, dueAtMs: nowMs + delayMs });
      return timerId;
    },
    clearTimeout: (timer: unknown) => { timers.delete(timer as number); },
  };
  const advanceBy = (durationMs: number) => {
    const endAtMs = nowMs + durationMs;
    while (true) {
      const nextTimer = [...timers.entries()]
        .filter(([, timer]) => timer.dueAtMs <= endAtMs)
        .sort(([, left], [, right]) => left.dueAtMs - right.dueAtMs)[0];
      if (!nextTimer) break;
      const [timerId, timer] = nextTimer;
      nowMs = timer.dueAtMs;
      timers.delete(timerId);
      timer.callback();
    }
    nowMs = endAtMs;
  };
  const playback = createCombatAttackSoundPlayback(
    pauses.map((_, playerIndex) => ({
      pause: () => { pauses[playerIndex] += 1; },
    })),
    scheduler,
  );
  const sequence = {
    shotCount: 8,
    intervalMs: 20,
    tailDurationMs: 500,
    isEnabled: () => soundsEnabled,
    playShot: (shotIndex: number, playerIndex: number) => played.push({ shotIndex, playerIndex }),
  };

  playback.play(sequence);
  advanceBy(60);
  assert.deepEqual([...new Set(played.map(shot => shot.playerIndex))], [0, 1, 2]);
  assert.equal(timers.size, 1, 'the next queued shot waits for a player tail to finish');

  const pausesBeforeInterrupt = [...pauses];
  playback.interrupt();
  const playedAtInterruption = played.length;
  assert.equal(timers.size, 0, 'interruption clears the queued shot timer');
  advanceBy(1000);
  assert.equal(played.length, playedAtInterruption, 'queued shots must not return after focus resumes');
  assert.deepEqual(
    pauses,
    pausesBeforeInterrupt.map(count => count + 1),
    'interruption pauses each dedicated attack player',
  );

  playback.play({ ...sequence, shotCount: 1 });
  assert.deepEqual(played.at(-1), { shotIndex: 0, playerIndex: 0 });

  playback.play({ ...sequence, shotCount: 2 });
  const playedBeforeMute = played.length;
  soundsEnabled = false;
  advanceBy(20);
  assert.equal(played.length, playedBeforeMute, 'a muted preference also suppresses queued follow-up shots');
});

test('a new attack replaces a queued burst and starts immediately without stale shots', () => {
  const activePlayers = [false, false, false];
  const played: Array<{ sequence: string; shotIndex: number; playerIndex: number; atMs: number }> = [];
  let nowMs = 0;
  let nextTimerId = 0;
  const timers = new Map<number, { callback: () => void; dueAtMs: number }>();
  const scheduler = {
    now: () => nowMs,
    setTimeout: (callback: () => void, delayMs: number) => {
      const timerId = ++nextTimerId;
      timers.set(timerId, { callback, dueAtMs: nowMs + delayMs });
      return timerId;
    },
    clearTimeout: (timer: unknown) => { timers.delete(timer as number); },
  };
  const advanceBy = (durationMs: number) => {
    const endAtMs = nowMs + durationMs;
    while (true) {
      const nextTimer = [...timers.entries()]
        .filter(([, timer]) => timer.dueAtMs <= endAtMs)
        .sort(([, left], [, right]) => left.dueAtMs - right.dueAtMs)[0];
      if (!nextTimer) break;
      const [timerId, timer] = nextTimer;
      nowMs = timer.dueAtMs;
      timers.delete(timerId);
      timer.callback();
    }
    nowMs = endAtMs;
  };
  const playback = createCombatAttackSoundPlayback(
    activePlayers.map((_, playerIndex) => ({
      pause: () => { activePlayers[playerIndex] = false; },
      isPlaying: () => activePlayers[playerIndex],
    })),
    scheduler,
  );
  const playSequence = (name: string, shotCount: number) => playback.play({
    shotCount,
    intervalMs: 20,
    tailDurationMs: 500,
    isEnabled: () => true,
    playShot: (shotIndex, playerIndex) => {
      activePlayers[playerIndex] = true;
      played.push({ sequence: name, shotIndex, playerIndex, atMs: nowMs });
    },
  });

  playSequence('first attack', 8);
  advanceBy(60);
  assert.deepEqual(played.map(shot => shot.sequence), [
    'first attack', 'first attack', 'first attack',
  ]);
  assert.equal(timers.size, 1, 'the first attack has a queued shot waiting for a player tail');

  playSequence('new attack', 2);
  assert.deepEqual(played.at(-1), {
    sequence: 'new attack',
    shotIndex: 0,
    playerIndex: 0,
    atMs: 60,
  }, 'the new attack starts immediately even when every prior player was active');
  assert.equal(timers.size, 1, 'only the new attack follow-up remains queued');

  advanceBy(1000);
  assert.deepEqual(played.filter(shot => shot.sequence === 'new attack'), [
    { sequence: 'new attack', shotIndex: 0, playerIndex: 0, atMs: 60 },
    { sequence: 'new attack', shotIndex: 1, playerIndex: 1, atMs: 80 },
  ]);
  assert.equal(
    played.filter(shot => shot.sequence === 'first attack').length,
    3,
    'no queued shots from the replaced attack play afterward',
  );
  assert.equal(timers.size, 0);
});

test('sound spacing exceeds each short effect duration for clear sequential playback', () => {
  assert.ok(getCombatAttackSoundIntervalMs('firearm') > 230);
  assert.ok(getCombatAttackSoundIntervalMs('blade') > 360);
  assert.ok(getCombatAttackSoundIntervalMs('blunt') > 300);
  assert.ok(getCombatAttackSoundIntervalMs('laser') > 290);
  assert.ok(getCombatAttackSoundIntervalMs('blast') > 640);
  assert.ok(getCombatAttackSoundIntervalMs('throw') > 420);
});

test('burst timing preserves short and long clip tails without an unclear overlap', () => {
  for (const profileId of ['smg', 'sniperRifle', 'heavyEnergy', 'rocketLauncher'] as const) {
    const profile = getCombatWeaponSoundProfile(profileId);
    assert.ok(profile, `Expected weapon sound profile ${profileId}`);
    const tailMs = COMBAT_WEAPON_SOUND_TAIL_MS[profileId];
    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(profile, 20);
    assert.ok(intervalMs >= Math.ceil(tailMs / COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS));

    const shotStarts = Array.from({ length: 20 }, (_, index) => index * intervalMs);
    for (const shotStart of shotStarts) {
      const activeTails = shotStarts.filter(start => start <= shotStart && start + tailMs > shotStart);
      assert.ok(
        activeTails.length <= COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
        `${profileId} has ${activeTails.length} overlapping tails`,
      );
    }
    // A burst player is reused only after three shot intervals, beyond this clip's tail.
    assert.ok(
      intervalMs * COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS >= tailMs,
      `${profileId} tail would be replaced in the burst player pool`,
    );
  }
});

test('custom weapon clips use their measured duration for burst spacing and player reservation', () => {
  const customProfiles = [
    { id: 'custom-short', label: 'Short clip', audioDataUri: 'data:audio/mpeg;base64,AQID', durationMs: 420 },
    { id: 'custom-long', label: 'Long clip', audioDataUri: 'data:audio/mpeg;base64,AQID', durationMs: 2400 },
  ];

  for (const custom of customProfiles) {
    const profile = getCombatWeaponSoundProfile(custom.id, [custom]);
    assert.ok(profile, `Expected custom sound profile ${custom.id}`);
    assert.equal(profile.tailMs, custom.durationMs);

    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(profile, 6);
    assert.equal(intervalMs, Math.max(profile.intervalMs, Math.ceil(custom.durationMs / 3)));
    assert.ok(
      intervalMs * COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS >= custom.durationMs,
      `${custom.id} spacing must keep a player reserved through the measured clip`,
    );
    assert.deepEqual(
      getAvailableCombatAttackSoundPlayer(
        [custom.durationMs, custom.durationMs, custom.durationMs],
        custom.durationMs - 1,
      ),
      { playerIndex: null, delayMs: 1 },
      `${custom.id} players stay reserved until the measured tail completes`,
    );
  }
});

test('every weapon sound profile has measured tail timing and burst playback uses it', () => {
  for (const profile of COMBAT_WEAPON_SOUND_PROFILES) {
    assert.ok(COMBAT_WEAPON_SOUND_TAIL_MS[profile.id] > 0, `${profile.id} needs measured tail timing`);
  }
  assert.match(combatScreen, /getCombatWeaponSoundPlaybackIntervalMs\(profile,\s*safeShotCount\)/);
  assert.match(combatScreen, /COMBAT_WEAPON_SOUND_TAIL_MS\[profile\.id as keyof typeof COMBAT_WEAPON_SOUND_TAIL_MS\]\s*\?\?\s*profile\.tailMs\s*\?\?\s*1000/);
  assert.match(combatSoundPlayback, /getAvailableCombatAttackSoundPlayer\(effectiveBusyUntil,\s*nowMs\)/);
  assert.match(combatSoundPlayback, /playerBusyUntil\[playerChoice\.playerIndex\]\s*=\s*scheduler\.now\(\)\s*\+\s*sequence\.tailDurationMs/);
  assert.match(combatSoundPlayback, /playerChoice\.playerIndex === null[\s\S]*?schedule\(\(\) => playShot\(shotIndex\), playerChoice\.delayMs\)/);
  assert.match(combatScreen, /const combatAttackSfxPlayers = \[\s*combatAttackSfxPlayer0,\s*combatAttackSfxPlayer1,\s*combatAttackSfxPlayer2/);
  assert.match(combatScreen, /attackPlayerIndex === undefined[\s\S]*?combatAttackSfxPlayers\[attackPlayerIndex % combatAttackSfxPlayers\.length\]/);
  assert.match(combatScreen, /combatAttackSoundPlayback\.play\(\{[\s\S]*?tailDurationMs,[\s\S]*?playShot:/);
  assert.match(combatScreen, /isEnabled: \(\) => combatSoundsEnabledRef\.current/);
  assert.match(combatScreen, /combatAttackSoundPlayback\.interrupt\(\)/);
});

test('every mapped weapon clip duration matches its recorded tail timing', () => {
  const assetFiles = getWeaponSoundAssetFiles();
  assert.deepEqual(
    [...assetFiles.keys()].sort(),
    Object.keys(COMBAT_WEAPON_SOUND_TAIL_MS).sort(),
    'Every built-in weapon sound profile must map to exactly one clip with recorded tail timing',
  );

  for (const [profileId, assetPath] of assetFiles) {
    const encodedDurationMs = Math.ceil(getEncodedMp3DurationMs(assetPath));
    const recordedTailMs = COMBAT_WEAPON_SOUND_TAIL_MS[profileId as keyof typeof COMBAT_WEAPON_SOUND_TAIL_MS];
    assert.equal(
      recordedTailMs,
      encodedDurationMs,
      `${profileId} asset ${assetPath} encodes ${encodedDurationMs}ms but records a ${recordedTailMs}ms tail; update the tail timing when replacing the clip`,
    );
  }
});

test('grenade launcher, mortar, and rocket launcher profiles use previewable clips with the existing blast appended', () => {
  const launcherClips = [
    ['weapon-grenade-launcher-with-impact.mp3', 'grenadeLauncher'],
    ['weapon-mortar-with-impact.mp3', 'mortar'],
    ['weapon-rocket-launcher-with-impact.mp3', 'rocketLauncher'],
  ] as const;
  for (const [filename, profileId] of launcherClips) {
    assert.ok(existsSync(new URL(`../assets/combat-generated/${filename}`, import.meta.url)), `${filename} exists`);
    assert.match(combatSoundAssets, new RegExp(`${profileId}: require\\('../assets/combat-generated/${filename.replaceAll('.', '\\.')}'\\)`));
  }
  assert.match(combatSoundAssets, /minigun: require\('\.\.\/assets\/combat-generated\/weapon-minigun\.mp3'\)/);
  assert.match(equipmentScreen, /preview\(COMBAT_WEAPON_SOUND_ASSETS\[profile\.id\]\)/);
  assert.match(combatScreen, /getCombatWeaponSoundAsset\(profile\.id,\s*customCombatWeaponSoundProfiles\)/);
});

test('weapon previews use the combat volume and stop when replaced or closed', () => {
  assert.match(equipmentScreen, /previewPlayer\.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME \* combatEffectsVolume/);
  assert.match(combatScreen, /playCombatSfx\(\s*source,\s*COMBAT_WEAPON_SOUND_BASE_VOLUME,\s*playerIndex/);
  assert.match(equipmentScreen, /const stopPreview = useCallback\(\(\) => \{\s*previewPlayer\.pause\(\);/);
  assert.match(equipmentScreen, /stopPreview\(\);\s*previewPlayer\.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME/);
  assert.match(equipmentScreen, /visible=\{visible && showCombatSoundPicker\}/);
  assert.match(equipmentScreen, /onRequestClose=\{handleClose\}/);
  assert.match(equipmentScreen, /subscription\.remove\(\);\s*stopPreview\(\);/);
});

test('new generated weapon clips are present and assigned to their profiles', () => {
  const clips = [
    ['weapon-blunt-v2.mp3', 'blunt'],
    ['weapon-air-gun-v2.mp3', 'airGun'],
    ['weapon-water-jet-v2-balanced.mp3', 'waterJet'],
  ] as const;
  for (const [filename, profileId] of clips) {
    assert.ok(existsSync(new URL(`../assets/combat-generated/${filename}`, import.meta.url)), `${filename} exists`);
    assert.match(combatSoundAssets, new RegExp(`${profileId}: require\\('../assets/combat-generated/${filename.replaceAll('.', '\\.')}'\\)`));
  }
});

test('new attack cues are connected to audio players and still follow Combat Sounds', () => {
  assert.match(combatScreen, /useAudioPlayer\(null\)/);
  assert.match(combatScreen, /COMBAT_LEGACY_ATTACK_SOUND_ASSETS\[family\]/);
  assert.match(combatScreen, /getCombatWeaponSoundAsset\(profile\.id,\s*customCombatWeaponSoundProfiles\)/);
  assert.match(combatScreen, /const combatSoundsEnabledRef = useRef\(app\.combatSoundsEnabled\);\s*combatSoundsEnabledRef\.current = app\.combatSoundsEnabled;/);
  assert.match(combatScreen, /if \(!combatSoundsEnabledRef\.current\) return/);
  assert.match(combatScreen, /player\.volume = volume \* \(isVoiceCue \? combatVoiceVolumeRef\.current : combatEffectsVolumeRef\.current\)/);
  assert.match(combatScreen, /player\.replace\(source\)/);
  assert.match(combatSoundPlayback, /currentSequenceId !== sequenceId/);
});

test('triggered mines and traps play their weapon cue through area resolution', () => {
  const areaApplyHandler = combatScreen.slice(
    combatScreen.indexOf('const handleAreaAttackApply'),
    combatScreen.indexOf('const selectAttackWeapon'),
  );
  assert.match(areaApplyHandler, /soundWeapon\?\.category === 'minesTraps'/);
  assert.match(areaApplyHandler, /attack\.kind === 'explosion'[\s\S]*?attack\.kind === 'fragmentation'[\s\S]*?attack\.kind === 'concussion'/);
  assert.match(areaApplyHandler, /getCombatAttackSoundFamily\(\s*soundWeapon,\s*isMeleeOrUnarmed,\s*isExplosiveAreaAttack/);
  assert.match(areaApplyHandler, /playCombatAttackSounds\(soundFamily, 1, soundWeapon\)/);
});
