import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, TextInput, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { tr } from './i18n';

type Hsv = { h: number; s: number; v: number };
type LocalPoint = { x: number; y: number };

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const normalizeHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '#ffffff';

function hsvToRgb({ h, s, v }: Hsv): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const chroma = v * s;
  const part = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const offset = v - chroma;
  const channels = hue < 60 ? [chroma, part, 0]
    : hue < 120 ? [part, chroma, 0]
      : hue < 180 ? [0, chroma, part]
        : hue < 240 ? [0, part, chroma]
          : hue < 300 ? [part, 0, chroma]
            : [chroma, 0, part];
  return channels.map(channel => Math.round((channel + offset) * 255)) as [number, number, number];
}

function hsvToHex(hsv: Hsv) {
  return `#${hsvToRgb(hsv).map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
}

function hexToHsv(hex: string): Hsv {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return { h: 0, s: 0, v: 1 };
  const value = match[1];
  const [r, g, b] = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const h = delta === 0 ? 0
    : max === r ? 60 * (((g - b) / delta) % 6)
      : max === g ? 60 * ((b - r) / delta + 2)
        : 60 * ((r - g) / delta + 4);
  return { h: (h + 360) % 360, s: max === 0 ? 0 : delta / max, v: max };
}

function readPoint(input: unknown): LocalPoint | null {
  const wrapper = input as {
    nativeEvent?: {
      locationX?: number;
      locationY?: number;
      offsetX?: number;
      offsetY?: number;
      clientX?: number;
      clientY?: number;
      touches?: Array<{ locationX?: number; locationY?: number; offsetX?: number; offsetY?: number; clientX?: number; clientY?: number }>;
      changedTouches?: Array<{ locationX?: number; locationY?: number; offsetX?: number; offsetY?: number; clientX?: number; clientY?: number }>;
    };
    currentTarget?: { getBoundingClientRect?: () => { left: number; top: number } };
  };
  const event = wrapper.nativeEvent ?? input as NonNullable<typeof wrapper.nativeEvent>;
  const point = event.touches?.[0] ?? event.changedTouches?.[0] ?? event;
  let x = point.locationX ?? event.locationX ?? point.offsetX ?? event.offsetX;
  let y = point.locationY ?? event.locationY ?? point.offsetY ?? event.offsetY;
  if ((x === undefined || y === undefined) && point.clientX !== undefined && point.clientY !== undefined) {
    const rect = wrapper.currentTarget?.getBoundingClientRect?.();
    if (rect) {
      x = point.clientX - rect.left;
      y = point.clientY - rect.top;
    }
  }
  return x !== undefined && y !== undefined ? { x, y } : null;
}

function ColorWheel({ title, value, onChange, testID }: {
  title: string;
  value: string;
  onChange: (hex: string) => void;
  testID: string;
}) {
  const { width, height } = useWindowDimensions();
  const hsvRef = useRef(hexToHsv(value));
  const [hsv, setHsv] = useState(hsvRef.current);
  const activeAreaRef = useRef<'hue' | 'sv' | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const id = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const size = Math.min(280, Math.max(180, width - 52), Math.max(180, height - 300));
  const center = size / 2;
  const outerRadius = center - 6;
  const innerRadius = outerRadius * 0.72;
  const squareSize = innerRadius * 1.25;
  const squareStart = (size - squareSize) / 2;
  const hueColor = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const rgb = hsvToRgb(hsv);

  useEffect(() => {
    const next = hexToHsv(value);
    hsvRef.current = next;
    setHsv(next);
  }, [value]);

  const wheelSegments = useMemo(() => {
    const point = (radius: number, angle: number) => {
      const radians = angle * Math.PI / 180;
      return { x: center + Math.sin(radians) * radius, y: center - Math.cos(radians) * radius };
    };
    return Array.from({ length: 180 }, (_, index) => {
      const startAngle = index * 2;
      const endAngle = startAngle + 2;
      const outerStart = point(outerRadius, startAngle);
      const outerEnd = point(outerRadius, endAngle);
      const innerEnd = point(innerRadius, endAngle);
      const innerStart = point(innerRadius, startAngle);
      return {
        key: index,
        color: hsvToHex({ h: startAngle + 1, s: 1, v: 1 }),
        path: `M ${outerStart.x} ${outerStart.y} A ${outerRadius} ${outerRadius} 0 0 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${innerRadius} ${innerRadius} 0 0 0 ${innerStart.x} ${innerStart.y} Z`,
      };
    });
  }, [center, innerRadius, outerRadius]);

  const commitHsv = (next: Hsv) => {
    hsvRef.current = next;
    setHsv(next);
    onChange(hsvToHex(next));
  };
  const updateFromPoint = (point: LocalPoint) => {
    const area = activeAreaRef.current;
    if (area === 'hue') {
      const dx = point.x - center;
      const dy = center - point.y;
      if (Math.hypot(dx, dy) < 8) return;
      const hue = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
      commitHsv({ ...hsvRef.current, h: hue });
    } else if (area === 'sv') {
      commitHsv({
        ...hsvRef.current,
        s: clamp01((point.x - squareStart) / squareSize),
        v: 1 - clamp01((point.y - squareStart) / squareSize),
      });
    }
  };
  const beginAtPoint = (point: LocalPoint) => {
    const radius = Math.hypot(point.x - center, point.y - center);
    const inSquare = point.x >= squareStart && point.x <= squareStart + squareSize
      && point.y >= squareStart && point.y <= squareStart + squareSize;
    activeAreaRef.current = inSquare ? 'sv'
      : radius >= innerRadius - 2 && radius <= outerRadius + 4 ? 'hue' : null;
    if (activeAreaRef.current) updateFromPoint(point);
  };
  const handlePointerDown = (input: unknown) => {
    const wrapper = input as {
      nativeEvent?: { pointerType?: string; pointerId?: number; button?: number };
      currentTarget?: { setPointerCapture?: (pointerId: number) => void };
    };
    const event = wrapper.nativeEvent ?? {};
    if (event.pointerType !== 'mouse' || (event.button !== undefined && event.button !== 0)) return;
    const point = readPoint(input);
    if (!point) return;
    pointerIdRef.current = event.pointerId ?? 1;
    beginAtPoint(point);
    if (event.pointerId !== undefined) wrapper.currentTarget?.setPointerCapture?.(event.pointerId);
  };
  const handlePointerMove = (input: unknown) => {
    const event = (input as { nativeEvent?: { pointerType?: string; pointerId?: number } }).nativeEvent ?? {};
    if (event.pointerType !== 'mouse' || pointerIdRef.current === null) return;
    if ((event.pointerId ?? 1) !== pointerIdRef.current) return;
    const point = readPoint(input);
    if (point) updateFromPoint(point);
  };
  const handlePointerFinish = (input: unknown) => {
    const wrapper = input as {
      nativeEvent?: { pointerId?: number };
      currentTarget?: { releasePointerCapture?: (pointerId: number) => void };
    };
    if (pointerIdRef.current === null) return;
    const event = wrapper.nativeEvent ?? {};
    if (event.pointerId !== undefined && event.pointerId !== pointerIdRef.current) return;
    const pointerId = pointerIdRef.current;
    pointerIdRef.current = null;
    activeAreaRef.current = null;
    try {
      wrapper.currentTarget?.releasePointerCapture?.(pointerId);
    } catch {
      // The pointer may already have been released by the browser.
    }
  };
  const handleTouchStart = (input: unknown) => {
    const point = readPoint(input);
    if (point) beginAtPoint(point);
  };
  const handleTouchMove = (input: unknown) => {
    const point = readPoint(input);
    if (point) updateFromPoint(point);
  };
  const handleTouchEnd = () => { activeAreaRef.current = null; };

  return (
    <View
      testID={testID}
      style={{ width: size, height: size, alignSelf: 'center' }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} pointerEvents="none">
        <Defs>
          <LinearGradient id={`${id}-sv`} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#ffffff" />
            <Stop offset="100%" stopColor={hueColor} />
          </LinearGradient>
          <LinearGradient id={`${id}-shade`} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#000000" stopOpacity={0} />
            <Stop offset="100%" stopColor="#000000" stopOpacity={1} />
          </LinearGradient>
        </Defs>
        {wheelSegments.map(segment => (
          <Path key={segment.key} d={segment.path} fill={segment.color} />
        ))}
        <Rect x={squareStart} y={squareStart} width={squareSize} height={squareSize} fill={`url(#${id}-sv)`} />
        <Rect x={squareStart} y={squareStart} width={squareSize} height={squareSize} fill={`url(#${id}-shade)`} />
        <Rect x={squareStart} y={squareStart} width={squareSize} height={squareSize} fill="none" stroke="#000000" strokeOpacity={0.35} strokeWidth={1} />
        <Circle
          cx={center + Math.sin(hsv.h * Math.PI / 180) * ((outerRadius + innerRadius) / 2)}
          cy={center - Math.cos(hsv.h * Math.PI / 180) * ((outerRadius + innerRadius) / 2)}
          r={7}
          fill={hueColor}
          stroke="#ffffff"
          strokeWidth={3}
        />
        <Circle
          cx={squareStart + hsv.s * squareSize}
          cy={squareStart + (1 - hsv.v) * squareSize}
          r={7}
          fill={hsvToHex(hsv)}
          stroke="#ffffff"
          strokeWidth={2}
        />
      </Svg>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Color option {0}: {1}', title, normalizeHex(value))}
        accessibilityValue={{ min: 0, max: 255, now: rgb[0], text: `R ${rgb[0]} G ${rgb[1]} B ${rgb[2]}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => {
          const next = { ...hsvRef.current, h: (hsvRef.current.h + (event.nativeEvent.actionName === 'increment' ? 1 : -1) + 360) % 360 };
          commitHsv(next);
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onPointerDown={handlePointerDown as never}
        onPointerMove={handlePointerMove as never}
        onPointerUp={handlePointerFinish as never}
        onPointerCancel={handlePointerFinish as never}
        style={[
          { position: 'absolute', left: 0, top: 0, width: size, height: size },
          Platform.OS === 'web' ? { touchAction: 'none' } as ViewStyle : null,
        ]}
      />
    </View>
  );
}

export function ColorControl({
  title,
  value,
  testID,
  onChange,
  hideTitle = false,
}: {
  title: string;
  value: string;
  testID: string;
  onChange: (color: string) => void;
  hideTitle?: boolean;
}) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [selected, setSelected] = useState(value);
  useEffect(() => setSelected(value), [value]);
  return (
    <>
      <View style={{ gap: hideTitle ? 0 : 7 }}>
        {!hideTitle ? <Text style={{ color: colors.foreground, fontSize: 9, fontWeight: '800' }}>{title}</Text> : null}
        <TouchableOpacity
          testID={`${testID}-open`}
          accessibilityRole="button"
          accessibilityLabel={tr('Color option {0}: {1}', title, normalizeHex(value))}
          onPress={() => {
            setSelected(value);
            setVisible(true);
          }}
          style={{
            minHeight: 40,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 8,
            backgroundColor: colors.background,
            alignSelf: 'flex-start',
          }}
        >
          <View style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: normalizeHex(value),
            borderWidth: 1,
            borderColor: colors.border,
          }} />
          <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
            {normalizeHex(value).toUpperCase()}
          </Text>
          <Feather name="droplet" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
          backgroundColor: 'rgba(0,0,0,0.72)',
        }}>
          <View
            testID={`${testID}-picker`}
            style={{
              width: '100%',
              maxWidth: 380,
              maxHeight: '96%',
              overflow: 'hidden',
              gap: 12,
              padding: 14,
              borderRadius: colors.radius,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.background,
              alignItems: 'center',
            }}
          >
            <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ flex: 1, color: colors.primary, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 }}>
                {title}
              </Text>
              <TouchableOpacity
                testID={`${testID}-close`}
                accessibilityRole="button"
                accessibilityLabel={tr('CANCEL')}
                onPress={() => setVisible(false)}
                style={{ padding: 4 }}
              >
                <Feather name="x" size={19} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ColorWheel title={title} value={selected} onChange={setSelected} testID={`${testID}-wheel`} />
            <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{
                width: 34,
                height: 34,
                borderRadius: 7,
                backgroundColor: normalizeHex(selected),
                borderWidth: 1,
                borderColor: colors.border,
              }} />
              <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
                R {hsvToRgb(hexToHsv(selected))[0]}  G {hsvToRgb(hexToHsv(selected))[1]}  B {hsvToRgb(hexToHsv(selected))[2]}
              </Text>
              <TextInput
                testID={`${testID}-hex-input`}
                accessibilityLabel={tr('{0} custom hex color', title)}
                value={selected}
                onChangeText={next => {
                  setSelected(next);
                }}
                onEndEditing={() => {
                  if (/^#[0-9a-f]{6}$/i.test(selected)) setSelected(normalizeHex(selected));
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={7}
                placeholder="#RRGGBB"
                placeholderTextColor={colors.mutedForeground}
                style={{
                  width: 96,
                  color: colors.text,
                  borderWidth: 1,
                  borderColor: /^#[0-9a-f]{6}$/i.test(selected) ? colors.border : colors.destructive,
                  borderRadius: 7,
                  paddingHorizontal: 7,
                  paddingVertical: 6,
                  backgroundColor: colors.card,
                  fontSize: 11,
                  fontVariant: ['tabular-nums'],
                }}
              />
            </View>
            <View style={{ width: '100%', flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              <TouchableOpacity
                testID={`${testID}-cancel`}
                accessibilityRole="button"
                onPress={() => setVisible(false)}
                style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 7, borderWidth: 1, borderColor: colors.border }}
              >
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontWeight: '900' }}>{tr('CANCEL')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID={`${testID}-apply`}
                accessibilityRole="button"
                disabled={!/^#[0-9a-f]{6}$/i.test(selected)}
                onPress={() => {
                  onChange(normalizeHex(selected));
                  setVisible(false);
                }}
                style={{
                  minHeight: 36,
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  borderRadius: 7,
                  borderWidth: 1,
                  borderColor: colors.primary,
                  backgroundColor: colors.primary,
                  opacity: /^#[0-9a-f]{6}$/i.test(selected) ? 1 : 0.45,
                }}
              >
                <Text style={{ color: colors.background, fontSize: 10, fontWeight: '900' }}>{tr('APPLY')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
