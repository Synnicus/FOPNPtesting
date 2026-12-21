import React from 'react';
import { type ImageSourcePropType, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useColors } from '@/hooks/useColors';
import type { RaceCardPortraitFraming } from '@/data/raceStandees';

interface Props {
  uri?: string | null;
  source: ImageSourcePropType;
  framing: RaceCardPortraitFraming;
  testID: string;
}

/** A fitted portrait tile inside Character and Bestiary cards. */
export function RacePortraitCardArt({ uri, source, framing, testID }: Props) {
  const colors = useColors();
  const cropX = Math.round(framing.offset.x * 100);
  const cropY = Math.round(framing.offset.y * 100);

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: framing.width,
        height: framing.height,
        flexShrink: 0,
        overflow: 'hidden',
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.secondary,
      }}
    >
      <Image
        source={uri ? { uri } : source}
        contentFit={framing.fit}
        contentPosition={{ left: `${cropX}%`, top: `${cropY}%` }}
        style={StyleSheet.absoluteFillObject}
      />
    </View>
  );
}
