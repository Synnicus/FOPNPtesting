import React from 'react';
import { View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import { getGhoulRadiationHealingProgress, type GhoulRadiationHealingOption } from '@/data/radiation';
import { useColors } from '@/hooks/useColors';

export default function GhoulRadiationHealingProgress({
  character,
  mutantGhoulRadiationRules,
  ghoulRadiationHealingOption,
  compact = false,
}: {
  character: Pick<Character, 'race' | 'ghoulRadiationHealingRemainder'>;
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: GhoulRadiationHealingOption;
  compact?: boolean;
}) {
  const colors = useColors();
  const progress = getGhoulRadiationHealingProgress(
    character.race,
    character.ghoulRadiationHealingRemainder,
    { mutantGhoulRadiationRules, ghoulRadiationHealingOption },
  );
  if (!progress) return null;

  return (
    <View
      testID="ghoul-radiation-healing-progress"
      accessibilityLabel={`Ghoul healing progress: ${progress.progress} of ${progress.threshold} radiation points toward one hit point`}
      style={{
        flexDirection: compact ? 'row' : 'column',
        justifyContent: compact ? 'space-between' : undefined,
        gap: 3,
        paddingTop: compact ? 0 : 5,
      }}
    >
      {!compact ? (
        <Text style={{ color: colors.mutedForeground, fontSize: 10, fontWeight: '800' }}>
          GHOUL HEALING PROGRESS
        </Text>
      ) : null}
      <Text style={{ color: colors.primary, fontSize: compact ? 11 : 10, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
        {progress.progress}/{progress.threshold} absorbed rads toward next +1 HP
      </Text>
    </View>
  );
}
