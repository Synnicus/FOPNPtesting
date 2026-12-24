import React from 'react';
import { Text as NativeText, TouchableOpacity, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import type { BoardMovementMode } from '@/data/tacticalBoard';
import { tr } from './i18n';

const OPTIONS: Array<{ value: BoardMovementMode; label: string }> = [
  { value: 'grid-snap', label: 'GRID SNAP' },
  { value: 'free', label: 'FREE MOVEMENT' },
];

export default function MovementModeToggle({
  value,
  onChange,
  disabled = false,
  testID = 'movement-mode',
}: {
  value: BoardMovementMode;
  onChange: (mode: BoardMovementMode) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const colors = useColors();
  return (
    <View
      testID={`${testID}-toggle`}
      accessibilityRole="radiogroup"
      accessibilityLabel={tr('MOVEMENT MODE')}
      style={{ gap: 7 }}
    >
      <NativeText style={{
        color: colors.primary,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1.2,
      }}>
        {tr('MOVEMENT MODE')}
      </NativeText>
      <View style={{ flexDirection: 'row', gap: 7 }}>
        {OPTIONS.map(option => {
          const selected = value === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              testID={`${testID}-${option.value}`}
              accessibilityRole="radio"
              accessibilityLabel={tr(option.label)}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 42,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 8,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                borderRadius: 6,
                backgroundColor: selected ? colors.primary : colors.background,
                opacity: disabled ? 0.6 : 1,
              }}
            >
              <NativeText numberOfLines={1} style={{
                color: selected ? colors.primaryForeground : colors.mutedForeground,
                fontSize: 10,
                fontWeight: '900',
                letterSpacing: 0.35,
              }}>
                {tr(option.label)}
              </NativeText>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
