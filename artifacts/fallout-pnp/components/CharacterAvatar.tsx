import React from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useStaticArtworkUri } from './useStaticArtworkUri';

interface Props {
  portrait: string | null | undefined;
  name: string;
  size?: number;
  /** How the portrait image fits its frame. Default 'cover' (crops to fill). */
  fit?: 'cover' | 'contain';
  /** Crop focus when fit is 'cover': 0–1 in each axis (0.5 = centered). */
  offset?: { x: number; y: number };
  /** Keep animated sources moving when this avatar represents a vehicle. */
  animated?: boolean;
  /** Tint the portrait when this character has been defeated. */
  dead?: boolean;
}

export default function CharacterAvatar({ portrait, name, size = 48, fit = 'cover', offset, animated = false, dead = false }: Props) {
  const colors = useColors();
  const staticPortrait = useStaticArtworkUri(portrait, !animated);
  const displayPortrait = typeof staticPortrait === 'string' ? staticPortrait : null;
  const initials = name
    .split(' ')
    .map(w => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  const deathOverlay = dead ? (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.destructive, opacity: 0.3, borderRadius: size / 2 }]}
    />
  ) : null;

  if (portrait && displayPortrait) {
    if (animated) {
      return (
        <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, borderColor: colors.primary }]}>
          <ExpoImage
            source={{ uri: portrait }}
            autoplay
            contentFit={fit}
            contentPosition={{
              left: `${Math.round((offset?.x ?? 0.5) * 100)}%`,
              top: `${Math.round((offset?.y ?? 0.5) * 100)}%`,
            }}
            style={StyleSheet.absoluteFill}
          />
          {deathOverlay}
        </View>
      );
    }
    // When cropping (cover) and a focus offset is provided, position the crop.
    if (fit === 'cover' && offset) {
      const px = Math.round((offset.x ?? 0.5) * 100);
      const py = Math.round((offset.y ?? 0.5) * 100);
      if (Platform.OS === 'web') {
        return (
          <View
            style={[
              styles.avatar,
              { width: size, height: size, borderRadius: size / 2, borderColor: colors.primary },
            ]}
          >
              <Image
                source={{ uri: displayPortrait }}
              style={{ width: '100%', height: '100%' }}
              // @ts-ignore web-only style prop for crop focus
              resizeMode="cover"
            />
            {/* Overlay web objectPosition via absolute image on web */}
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <img
                  src={displayPortrait}
                style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${px}% ${py}%` } as any}
              />
            </View>
              {deathOverlay}
          </View>
        );
      }
      // Native: oversized image positioned by percentage inside the clipped frame.
      const scale = 2;
      const big = size * scale;
      const maxShift = big - size;
      return (
        <View
          style={[
            styles.avatar,
            { width: size, height: size, borderRadius: size / 2, borderColor: colors.primary },
          ]}
        >
          <Image
            source={{ uri: displayPortrait }}
            resizeMode="cover"
            style={{
              width: big,
              height: big,
              marginLeft: -(offset.x ?? 0.5) * maxShift,
              marginTop: -(offset.y ?? 0.5) * maxShift,
            }}
          />
          {deathOverlay}
        </View>
      );
    }
    return (
      <View
        style={[
          styles.avatar,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: colors.primary,
            backgroundColor: fit === 'contain' ? colors.secondary : undefined,
          },
        ]}
      >
        <Image source={{ uri: displayPortrait }} resizeMode={fit} style={StyleSheet.absoluteFill} />
        {deathOverlay}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.secondary,
          borderColor: colors.border,
        },
      ]}
    >
      <Text
        style={{
          color: colors.primary,
          fontSize: size * 0.35,
          fontFamily: 'Inter_700Bold',
        }}
      >
        {initials || '?'}
      </Text>
      {deathOverlay}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    position: 'relative',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
