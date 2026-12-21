import React from 'react';
import { Switch, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';

export default function StyleOverrideSwitch({
  value,
  onValueChange,
}: {
  value: boolean;
  onValueChange: (enabled: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View
      testID="character-style-override-row"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: colors.radius,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800' }}>
          Style Override (Keep 2D Custom Sprite in 3D FO3/FNV Mode)
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
          Keep this character&apos;s custom standee visible when local 3D game assets are active.
        </Text>
      </View>
      <Switch
        testID="character-style-override-switch"
        accessibilityLabel="Style Override (Keep 2D Custom Sprite in 3D FO3/FNV Mode)"
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={value ? colors.primaryForeground : colors.mutedForeground}
      />
    </View>
  );
}
