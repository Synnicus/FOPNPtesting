import React, { useEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';
import { createCombatAttackSoundPlayback } from '@/data/combatSoundPlayback';
import { COMBAT_WEAPON_SOUND_ASSETS } from '@/data/combatSoundAssets';
import {
  COMBAT_WEAPON_SOUND_BASE_VOLUME,
  COMBAT_WEAPON_SOUND_TAIL_MS,
  getCombatWeaponSoundPlaybackIntervalMs,
  getCombatWeaponSoundProfile,
} from '@/data/combatSoundProfiles';

type PlayerState = {
  playing: boolean;
  paused: boolean;
  currentTime: number;
  duration: number;
  ended: boolean;
};

type PlaybackEvent = {
  shotIndex: number;
  playerIndex: number;
  atMs: number;
  previous: PlayerState;
};

type TestWindow = Window & {
  __combatBurstAudioEvents?: PlaybackEvent[];
  __combatBurstAudioMetadata?: { tailDurationMs: number; intervalMs: number; shotCount: number };
};

const BURST_SHOT_COUNT = 4;
const PROFILE_ID = 'rocketLauncher';

export default function CombatBurstAudioTestScreen() {
  const player0 = useAudioPlayer(null, { updateInterval: 50 });
  const player1 = useAudioPlayer(null, { updateInterval: 50 });
  const player2 = useAudioPlayer(null, { updateInterval: 50 });
  const players = useMemo(() => [player0, player1, player2], [player0, player1, player2]);
  const playbackPlayers = useMemo(
    () => players.map(player => ({
      pause: () => player.pause(),
      isPlaying: () => !player.paused,
    })),
    [players],
  );
  const playback = useMemo(
    () => createCombatAttackSoundPlayback(playbackPlayers),
    [playbackPlayers],
  );
  const events = useRef<PlaybackEvent[]>([]);

  useEffect(() => {
    if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const testWindow = window as TestWindow;
    const profile = getCombatWeaponSoundProfile(PROFILE_ID);
    if (!profile) throw new Error(`Missing built-in combat sound profile: ${PROFILE_ID}`);
    testWindow.__combatBurstAudioEvents = events.current;
    testWindow.__combatBurstAudioMetadata = {
      tailDurationMs: COMBAT_WEAPON_SOUND_TAIL_MS.rocketLauncher,
      intervalMs: getCombatWeaponSoundPlaybackIntervalMs(profile, BURST_SHOT_COUNT),
      shotCount: BURST_SHOT_COUNT,
    };
    return () => {
      delete testWindow.__combatBurstAudioEvents;
      delete testWindow.__combatBurstAudioMetadata;
      playback.interrupt();
    };
  }, [playback]);

  const startBurst = () => {
    const profile = getCombatWeaponSoundProfile(PROFILE_ID);
    if (!profile) throw new Error(`Missing built-in combat sound profile: ${PROFILE_ID}`);
    const tailDurationMs = COMBAT_WEAPON_SOUND_TAIL_MS.rocketLauncher;
    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(profile, BURST_SHOT_COUNT);
    const source = COMBAT_WEAPON_SOUND_ASSETS.rocketLauncher;
    events.current.length = 0;
    playback.play({
      shotCount: BURST_SHOT_COUNT,
      intervalMs,
      tailDurationMs,
      isEnabled: () => true,
      playShot: (shotIndex, playerIndex) => {
        const player = players[playerIndex];
        events.current.push({
          shotIndex,
          playerIndex,
          atMs: performance.now(),
          previous: {
            playing: player.playing,
            paused: player.paused,
            currentTime: player.currentTime,
            duration: player.duration,
            ended: player.currentStatus.didJustFinish,
          },
        });
        player.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME;
        player.replace(source);
        player.play();
      },
    });
  };

  if (!__DEV__ || Platform.OS !== 'web') return null;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#101418' }}>
      <Text testID="combat-burst-audio-test-ready" style={{ display: 'none' }}>ready</Text>
      <Text style={{ color: '#fff', fontSize: 18 }}>Weapon burst audio browser check</Text>
      <Pressable
        testID="combat-burst-audio-test-start"
        accessibilityRole="button"
        onPress={startBurst}
        style={{ paddingHorizontal: 20, paddingVertical: 12, backgroundColor: '#357a52', borderRadius: 6 }}
      >
        <Text style={{ color: '#fff', fontWeight: '700' }}>Play long weapon burst</Text>
      </Pressable>
    </View>
  );
}
