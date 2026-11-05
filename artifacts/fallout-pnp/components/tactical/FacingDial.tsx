import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { tr } from './i18n';

function normalizeFacing(value: number) {
  return ((Math.round(value) % 360) + 360) % 360;
}

export default function FacingDial({
  value,
  onChange,
  onPreview,
  label,
  testID = 'token-facing-dial',
}: {
  value: number;
  onChange: (facing: number) => void;
  onPreview: (facing: number | null) => void;
  label?: string;
  testID?: string;
}) {
  const c = useColors();
  const dialLabel = label ?? tr('FACING');
  const size = 92;
  const center = size / 2;
  const [facing, setFacing] = useState(() => normalizeFacing(value));
  const facingRef = useRef(facing);
  const draggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onPreviewRef = useRef(onPreview);
  onChangeRef.current = onChange;
  onPreviewRef.current = onPreview;

  useEffect(() => {
    if (draggingRef.current) return;
    const next = normalizeFacing(value);
    facingRef.current = next;
    setFacing(next);
  }, [value]);

  const updateFromPoint = (x?: number, y?: number) => {
    if (x === undefined || y === undefined) return;
    const dx = x - center;
    const dy = y - center;
    if (Math.hypot(dx, dy) < 8) return;
    const next = normalizeFacing(Math.atan2(dx, -dy) * 180 / Math.PI);
    if (next === facingRef.current) return;
    facingRef.current = next;
    setFacing(next);
    onPreviewRef.current(next);
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      draggingRef.current = true;
      updateFromPoint(event.nativeEvent.locationX, event.nativeEvent.locationY);
    },
    onPanResponderMove: event => updateFromPoint(event.nativeEvent.locationX, event.nativeEvent.locationY),
    onPanResponderRelease: () => {
      draggingRef.current = false;
      onChangeRef.current(facingRef.current);
      onPreviewRef.current(null);
    },
    onPanResponderTerminate: () => {
      draggingRef.current = false;
      onChangeRef.current(facingRef.current);
      onPreviewRef.current(null);
    },
  })).current;

  useEffect(() => () => {
    if (draggingRef.current) onPreviewRef.current(null);
  }, []);

  const adjustAccessible = (change: number) => {
    const next = normalizeFacing(facingRef.current + change);
    facingRef.current = next;
    setFacing(next);
    onChangeRef.current(next);
  };

  return (
    <View style={{ alignItems: 'center', gap: 3 }}>
      <Text style={{ color: c.primary, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 }}>
        {dialLabel} · {facing}°
      </Text>
      <View
        testID={testID}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={dialLabel}
        accessibilityValue={{ min: 0, max: 359, now: facing, text: `${facing}°` }}
        accessibilityActions={[{ name: 'increment', label: dialLabel }, { name: 'decrement', label: dialLabel }]}
        onAccessibilityAction={event => adjustAccessible(event.nativeEvent.actionName === 'increment' ? 15 : -15)}
        {...responder.panHandlers}
        style={{
          width: size,
          height: size,
          borderRadius: center,
          borderWidth: 2,
          borderColor: c.border,
          backgroundColor: c.background,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 68, backgroundColor: c.border }} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 68, height: 1, backgroundColor: c.border }} />
        <Text pointerEvents="none" style={{ position: 'absolute', top: 3, color: c.primary, fontSize: 8, fontWeight: '900' }}>N</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', right: 4, color: c.mutedForeground, fontSize: 8 }}>E</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', bottom: 3, color: c.mutedForeground, fontSize: 8 }}>S</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', left: 4, color: c.mutedForeground, fontSize: 8 }}>W</Text>
        <Feather
          name="navigation"
          size={24}
          color={c.primary}
          style={{ transform: [{ rotate: `${facing}deg` }] }}
        />
      </View>
    </View>
  );
}
