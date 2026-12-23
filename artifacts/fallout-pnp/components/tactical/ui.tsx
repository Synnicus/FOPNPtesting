import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as Touch,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import CombatantPortrait from './CombatantPortrait';

export type FeatherName = React.ComponentProps<typeof Feather>['name'];
type TacticalIconName = FeatherName | 'calculator' | 'car';
type TacticalHeaderIconName = 'clock' | 'settings' | 'image' | 'calculator' | 'external-link' | 'box' | 'package';

export function TacticalHeaderContainer({
  children, compact, stacked, testID,
}: {
  children: React.ReactNode;
  compact?: boolean;
  stacked?: boolean;
  testID: string;
}) {
  const c = useColors();
  return (
    <View
      testID={testID}
      style={{
        height: stacked ? undefined : compact ? 35 : 43,
        gap: stacked ? 7 : compact ? 2 : 6,
        paddingHorizontal: compact ? 7 : 10,
        paddingTop: stacked ? 10 : 0,
        paddingBottom: stacked ? 9 : compact ? 4 : 6,
        borderBottomWidth: 1,
        borderBottomColor: c.border,
      }}
    >
      {children}
    </View>
  );
}

export function TacticalHeaderIconButton({
  icon, onPress, a11y, testID, compact, active, expanded,
}: {
  icon: TacticalHeaderIconName;
  onPress: () => void;
  a11y: string;
  testID: string;
  compact?: boolean;
  active?: boolean;
  expanded?: boolean;
}) {
  const c = useColors();
  const size = compact ? 30 : 36;
  const tint = active ? c.primaryForeground : c.primary;
  return (
    <Touch
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderRadius: c.radius,
        borderColor: active ? c.primary : c.border,
        backgroundColor: active ? c.primary : c.card,
      }}
    >
      {icon === 'calculator'
        ? <MaterialCommunityIcons name="calculator" size={20} color={tint} />
        : <Feather name={icon} size={20} color={tint} />}
    </Touch>
  );
}

export function Btn({ label, onPress, icon, iconSize, active, danger, disabled, compact, square, testID, a11y, portrait, portraitImageUri, portraitVehicle }: {
  label?: string; onPress: () => void; icon?: TacticalIconName; iconSize?: number; active?: boolean; danger?: boolean;
  disabled?: boolean; compact?: boolean; square?: boolean; testID?: string; a11y?: string;
  portrait?: Character | null;
  portraitImageUri?: string;
  portraitVehicle?: boolean;
}) {
  const c = useColors();
  const tint = danger ? c.destructive : active ? c.primaryForeground : c.primary;
  return (
    <Touch
      testID={testID}
      accessibilityLabel={a11y || label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
        paddingHorizontal: compact ? 8 : 11, paddingVertical: compact ? 6 : 9, minHeight: compact ? 32 : 38,
        ...(square ? { width: compact ? 32 : 38, height: compact ? 32 : 38, paddingHorizontal: 0, paddingVertical: 0 } : {}),
        borderRadius: 8, borderWidth: 1, opacity: disabled ? 0.4 : 1,
        borderColor: danger ? c.destructive : active ? c.primary : c.border,
        backgroundColor: active ? c.primary : c.card,
      }}
    >
      {portrait || portraitImageUri || portraitVehicle ? <CombatantPortrait character={portrait} imageUri={portraitImageUri} vehicle={portraitVehicle} size={compact ? 22 : 26} active={active} /> : null}
      {icon === 'calculator'
        ? <MaterialCommunityIcons name="calculator" size={iconSize ?? 16} color={tint} />
        : icon === 'car'
          ? <MaterialCommunityIcons name="car" size={iconSize ?? 16} color={tint} />
        : icon ? <Feather name={icon} size={iconSize ?? 14} color={tint} /> : null}
      {label ? <Text numberOfLines={1} style={{ color: tint, fontSize: 10, fontWeight: '800', letterSpacing: 0.6, flexShrink: 1, minWidth: 0 }}>{label}</Text> : null}
    </Touch>
  );
}

export function Label({ children, centered = false }: { children: string; centered?: boolean }) {
  const c = useColors();
  return <Text style={{ color: c.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 1.1, textAlign: centered ? 'center' : undefined }}>{children}</Text>;
}

export function Note({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warn' | 'error' }) {
  const c = useColors();
  const col = tone === 'error' ? c.destructive : tone === 'warn' ? c.primary : c.mutedForeground;
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: col, paddingLeft: 8, paddingVertical: 2 }}>
      <Text style={{ color: tone === 'info' ? c.mutedForeground : c.text, fontSize: 11, lineHeight: 16 }}>{children}</Text>
    </View>
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 7, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
      {action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }}>{title}</Text>
          {action}
        </View>
      ) : (
        <Text style={{ color: c.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }}>{title}</Text>
      )}
      {children}
    </View>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>{children}</View>;
}

export function NumInput({ label, value, onChange, width = 70 }: {
  label: string; value: number; onChange: (n: number) => void; width?: number;
}) {
  const c = useColors();
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ gap: 3 }}>
      <Label>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        value={text}
        keyboardType="numeric"
        onChangeText={t => { setText(t); const n = Number(t); if (t.trim() !== '' && Number.isFinite(n)) onChange(n); }}
        style={{ width, color: c.text, borderWidth: 1, borderColor: c.border, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: c.background }}
      />
    </View>
  );
}

export function Stepper({ label, value, onChange, min, max, step = 1, fmt, testIDPrefix, disabled }: {
  label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; fmt?: (n: number) => string;
  testIDPrefix?: string; disabled?: boolean;
}) {
  const c = useColors();
  const set = (n: number) => {
    if (!disabled) onChange(Math.min(max, Math.max(min, Math.round(n * 1000) / 1000)));
  };
  return (
    <View style={{ gap: 3, opacity: disabled ? 0.42 : 1 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Btn compact square icon="minus" onPress={() => set(value - step)} disabled={disabled || value <= min} label=""
          testID={testIDPrefix ? `${testIDPrefix}-minus` : undefined} />
        <Text style={{ color: disabled ? c.mutedForeground : c.text, minWidth: 40, textAlign: 'center', fontWeight: '700' }}>{fmt ? fmt(value) : String(value)}</Text>
        <Btn compact square icon="plus" onPress={() => set(value + step)} disabled={disabled || value >= max} label=""
          testID={testIDPrefix ? `${testIDPrefix}-plus` : undefined} />
      </View>
    </View>
  );
}
