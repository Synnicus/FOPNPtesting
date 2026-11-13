import React from 'react';
import { Text } from 'react-native';
import { translateText, type AppLocale } from '@/data/localization';
import type { Injury } from '@/context/types';

type MarkerColors = {
  success: string;
};

export default function HealedInjuryMarker({
  injury,
  locale,
  colors,
}: {
  injury: Pick<Injury, 'isActive'>;
  locale: AppLocale;
  colors: MarkerColors;
}) {
  if (injury.isActive) return null;

  return (
    <Text
      testID="character-healed-injury-marker"
      style={{
        fontSize: 10,
        fontFamily: 'Inter_700Bold',
        color: colors.success,
        backgroundColor: `${colors.success}18`,
        borderRadius: 4,
        paddingHorizontal: 5,
        paddingVertical: 2,
      }}
    >
      {translateText('Healed', locale)}
    </Text>
  );
}
