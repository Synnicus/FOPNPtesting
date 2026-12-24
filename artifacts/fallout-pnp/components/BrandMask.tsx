import React from 'react';
import { Asset } from 'expo-asset';
import { Image, Platform } from 'react-native';

type BrandMaskProps = {
  source: number;
  size: number;
  color: string;
};

export default function BrandMask({ source, size, color }: BrandMaskProps) {
  if (Platform.OS === 'web') {
    const mask = `url("${Asset.fromModule(source).uri}") center / contain no-repeat`;
    return React.createElement('div', {
      'aria-hidden': true,
      style: {
        width: size,
        height: size,
        backgroundColor: color,
        WebkitMask: mask,
        mask,
        filter: `drop-shadow(0 0 2px ${color}) drop-shadow(0 0 6px ${color}99)`,
      },
    });
  }

  return (
    <Image
      source={source}
      resizeMode="contain"
      tintColor={color}
      style={{
        width: size,
        height: size,
        shadowColor: color,
        shadowOpacity: 0.78,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 0 },
      }}
    />
  );
}
