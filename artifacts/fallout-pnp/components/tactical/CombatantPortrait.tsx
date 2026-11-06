import React from 'react';
import { Image, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import type { Character } from '@/context/types';
import { useColors } from '@/hooks/useColors';
import { defaultRacePortrait, defaultRacePortraitFocusY } from '@/data/raceStandees';
import { getCharacterRaceTagIds } from '@/data/races';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import { raceIconPath } from './raceIcons';

export default function CombatantPortrait({ character, size = 28, active = false, imageUri, vehicle, race, variant = 'round', showFallbackCharacterArtwork = false, animated = false, frameWidth }: {
  character?: Character | null;
  size?: number;
  active?: boolean;
  imageUri?: string;
  vehicle?: boolean;
  race?: string;
  variant?: 'round' | 'portrait';
  showFallbackCharacterArtwork?: boolean;
  animated?: boolean;
  frameWidth?: number;
}) {
  const c = useColors();
  const portrait = character?.portrait ?? imageUri;
  const staticPortrait = useStaticArtworkUri(portrait, !animated);
  const displayPortrait = typeof staticPortrait === 'string' ? staticPortrait : null;
  const portraitFrame = variant === 'portrait';
  const width = portraitFrame ? frameWidth ?? size * 0.72 : size;
  const radius = portraitFrame ? Math.max(4, size * 0.11) : size / 2;
  const isVehicle = Boolean(character?.vehicle ?? vehicle);
  const icon = isVehicle ? 'truck' : undefined;
  const fallbackArtwork = showFallbackCharacterArtwork && character && !isVehicle
    ? defaultRacePortrait(character.race, getCharacterRaceTagIds(character))
    : undefined;
  const fallbackFocusY = showFallbackCharacterArtwork && character && !isVehicle
    ? defaultRacePortraitFocusY(character.race, getCharacterRaceTagIds(character))
    : 0.5;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width, height: size, borderRadius: radius, overflow: 'hidden', position: 'relative',
        borderWidth: active ? 2 : 1, borderColor: active ? c.primary : c.border,
        alignItems: 'center', justifyContent: 'center', backgroundColor: c.card, flexShrink: 0,
      }}
    >
      {portrait && animated ? (
        <ExpoImage source={{ uri: portrait }} autoplay contentFit="cover" style={{ width: '100%', height: '100%' }} />
      ) : displayPortrait ? (
        <Image source={{ uri: displayPortrait }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      ) : fallbackArtwork ? (
        <ExpoImage
          source={fallbackArtwork}
          contentFit="cover"
          contentPosition={{ left: '50%', top: `${Math.round(fallbackFocusY * 100)}%` }}
          style={{ width: '100%', height: '100%' }}
        />
      ) : icon ? (
        <Feather name={icon} size={size * 0.58} color={c.text} />
      ) : (
        <Svg width={size * 0.76} height={size * 0.76} viewBox="0 0 24 24">
          <Path d={raceIconPath(character?.race ?? race)} fill="none" stroke={c.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      )}
      {character && !character.vehicle && character.currentHp <= 0 ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.destructive, opacity: 0.3, borderRadius: radius }}
        />
      ) : null}
    </View>
  );
}
