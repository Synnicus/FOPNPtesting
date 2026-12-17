import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';

interface SliderEvent {
  nativeEvent?: {
    button?: number;
    pointerId?: number;
    clientX?: number;
    locationX?: number;
  };
  button?: number;
  pointerId?: number;
  clientX?: number;
  currentTarget?: {
    setPointerCapture?: (pointerId: number) => void;
    releasePointerCapture?: (pointerId: number) => void;
    getBoundingClientRect?: () => { left: number };
  };
  preventDefault?: () => void;
}

export default function MapSizeSlider({
  label,
  value,
  min,
  max,
  step = 0.1,
  onChange,
  foreground,
  muted,
  trackColor,
  testID,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  foreground: string;
  muted: string;
  trackColor: string;
  testID: string;
}) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const draggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const setFromX = (x: number) => {
    if (widthRef.current <= 0 || !Number.isFinite(x)) return;
    const raw = min + Math.max(0, Math.min(1, x / widthRef.current)) * (max - min);
    const rounded = min + Math.round((raw - min) / step) * step;
    onChangeRef.current(Number(Math.max(min, Math.min(max, rounded)).toFixed(2)));
  };
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => setFromX(event.nativeEvent.locationX ?? 0),
    onPanResponderMove: event => setFromX(event.nativeEvent.locationX ?? 0),
  }), []);
  const pointer = Platform.OS === 'web' ? {
    onPointerDown: (event: SliderEvent) => {
      const native = event.nativeEvent ?? event;
      if (native.button !== undefined && native.button !== 0 && native.button !== -1) return;
      draggingRef.current = true;
      const pointerId = native.pointerId;
      if (pointerId !== undefined) event.currentTarget?.setPointerCapture?.(pointerId);
      const rect = event.currentTarget?.getBoundingClientRect?.();
      if (rect && native.clientX !== undefined) setFromX(native.clientX - rect.left);
      event.preventDefault?.();
    },
    onPointerMove: (event: SliderEvent) => {
      const native = event.nativeEvent ?? event;
      if (!draggingRef.current) return;
      if (native.clientX === undefined || (native.button !== undefined && native.button !== 0 && native.button !== -1)) return;
      const rect = event.currentTarget?.getBoundingClientRect?.();
      if (rect) setFromX(native.clientX - rect.left);
      event.preventDefault?.();
    },
    onPointerUp: (event: SliderEvent) => {
      const native = event.nativeEvent ?? event;
      if (native.pointerId !== undefined) event.currentTarget?.releasePointerCapture?.(native.pointerId);
      draggingRef.current = false;
    },
    onPointerCancel: () => { draggingRef.current = false; },
  } : {};
  const percent = Math.max(0, Math.min(1, (value - min) / (max - min))) * 100;

  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: foreground, fontSize: 10 }}>{label}</Text>
        <Text style={{ color: muted, fontSize: 9 }}>{Math.round(value * 100)}%</Text>
      </View>
      <View
        testID={testID}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: `${Math.round(value * 100)}%` }}
        accessibilityActions={[{ name: 'increment', label: 'Increase size' }, { name: 'decrement', label: 'Decrease size' }]}
        onAccessibilityAction={event => {
          const delta = event.nativeEvent.actionName === 'increment' ? step : -step;
          onChange(Number(Math.max(min, Math.min(max, value + delta)).toFixed(2)));
        }}
        onLayout={event => {
          const next = event.nativeEvent.layout.width;
          widthRef.current = next;
          if (next !== width) setWidth(next);
        }}
        {...(Platform.OS === 'web' ? pointer as object : responder.panHandlers)}
        style={{ height: 24, justifyContent: 'center', cursor: Platform.OS === 'web' ? 'pointer' : undefined } as object}
      >
        <View style={{ position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: trackColor }} />
        <View style={{ position: 'absolute', left: 0, width: `${percent}%`, height: 4, borderRadius: 2, backgroundColor: foreground }} />
        <View style={{
          position: 'absolute', left: `${percent}%`, width: 14, height: 14, marginLeft: -7,
          borderRadius: 7, borderWidth: 2, borderColor: foreground, backgroundColor: trackColor,
        }} />
      </View>
    </View>
  );
}
