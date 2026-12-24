import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useOptionalMultiplayer, type PlayerNameplate as PlayerNameplateData } from '@/context/MultiplayerContext';

/** Looks up the player assigned to a character/NPC; null when offline or unassigned. */
export function usePlayerForCharacter(characterId: string | null | undefined): PlayerNameplateData | null {
  return useOptionalMultiplayer()?.playerForCharacter(characterId) ?? null;
}

/** Animated terminal-style volume bars shown while the assigned player is speaking in Discord. */
export function SpeakingIndicator({ size = 12, color }: { size?: number; color?: string }) {
  const c = useColors();
  const tint = color ?? c.primary;
  const bars = useRef([0, 1, 2].map(() => new Animated.Value(0.25))).current;
  useEffect(() => {
    const loops = bars.map((bar, index) => Animated.loop(Animated.sequence([
      Animated.timing(bar, { toValue: 1, duration: 260 + index * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      Animated.timing(bar, { toValue: 0.25, duration: 260 + index * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
    ])));
    loops.forEach(loop => loop.start());
    return () => loops.forEach(loop => loop.stop());
  }, [bars]);
  return (
    <View
      testID="speaking-indicator"
      accessibilityLabel="Speaking in Discord"
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: size, width: size + 2 }}
    >
      {bars.map((bar, index) => (
        <Animated.View
          key={index}
          style={{ width: Math.max(2, size / 5), height: bar.interpolate({ inputRange: [0, 1], outputRange: [size * 0.25, size] }), backgroundColor: tint, borderRadius: 1 }}
        />
      ))}
    </View>
  );
}

/** "Played by <Discord name>" line that sits under a character or NPC name. */
export default function PlayerNameplate({ characterId, compact = false, align = 'flex-start', testID }: {
  characterId: string | null | undefined;
  compact?: boolean;
  align?: 'flex-start' | 'center' | 'flex-end';
  testID?: string;
}) {
  const c = useColors();
  const player = usePlayerForCharacter(characterId);
  if (!player) return null;
  return (
    <View testID={testID ?? 'player-nameplate'} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: align, marginTop: 1 }}>
      {player.avatarUrl
        ? <Image source={{ uri: player.avatarUrl }} style={{ width: compact ? 11 : 14, height: compact ? 11 : 14, borderRadius: 8 }} />
        : <Feather name="user" size={compact ? 9 : 11} color={c.primary} />}
      <Text numberOfLines={1} style={{ color: c.primary, fontFamily: 'Inter_600SemiBold', fontSize: compact ? 8 : 10, letterSpacing: 0.5 }}>
        {player.displayName}
      </Text>
      {player.speaking ? <SpeakingIndicator size={compact ? 9 : 12} /> : null}
    </View>
  );
}
