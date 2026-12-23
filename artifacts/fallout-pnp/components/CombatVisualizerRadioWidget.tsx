import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { useVaultRadioStatus } from '@/context/VaultRadioContext';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  clampRadioWidgetPosition,
  RADIO_WIDGET_MARGIN,
  RADIO_WIDGET_SIZE,
  type RadioWidgetBounds,
  type RadioWidgetPosition,
} from '@/data/radioWidget';
import { tr } from './tactical/i18n';

function RadioMarquee({ text, color }: { text: string; color: string }) {
  const offset = useRef(new Animated.Value(0)).current;
  const [textWidth, setTextWidth] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);

  useEffect(() => {
    offset.setValue(0);
    const overflow = Math.max(0, textWidth - viewportWidth);
    if (overflow < 2 || viewportWidth < 1) return;
    const duration = Math.max(2800, Math.min(14000, Math.round(overflow * 24)));
    const animation = Animated.loop(Animated.sequence([
      Animated.delay(700),
      Animated.timing(offset, { toValue: -overflow, duration, useNativeDriver: true }),
      Animated.delay(650),
      Animated.timing(offset, { toValue: 0, duration: Math.round(duration * 0.72), useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [offset, text, textWidth, viewportWidth]);

  return (
    <View
      testID="combat-visualizer-radio-marquee"
      onLayout={event => setViewportWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}
    >
      <Animated.View style={{ alignSelf: 'flex-start', transform: [{ translateX: offset }] }}>
        <Text
          numberOfLines={1}
          onLayout={event => setTextWidth(event.nativeEvent.layout.width)}
          style={{ color, fontSize: 10, fontWeight: '800', flexShrink: 0 }}
        >
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

export default function CombatVisualizerRadioWidget({ topOffset }: { topOffset: number }) {
  const colors = useColors();
  const app = useApp();
  const radio = useVaultRadioStatus();
  const multiplayer = useOptionalMultiplayer();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const safeTop = Math.max(RADIO_WIDGET_MARGIN, topOffset, insets.top + 4);
  const [bounds, setBounds] = useState<RadioWidgetBounds>({
    width: windowWidth,
    height: windowHeight,
    minTop: safeTop,
  });
  const [position, setPosition] = useState<RadioWidgetPosition>(() =>
    clampRadioWidgetPosition({
      x: windowWidth - RADIO_WIDGET_SIZE - RADIO_WIDGET_MARGIN,
      y: safeTop,
    }, { width: windowWidth, height: windowHeight, minTop: safeTop }),
  );
  const [expanded, setExpanded] = useState(true);
  const positionRef = useRef(position);
  const boundsRef = useRef(bounds);
  const nativeDragStart = useRef<RadioWidgetPosition | null>(null);
  const nativeMoved = useRef(false);
  const pointerDrag = useRef<{ id: number; x: number; y: number; origin: RadioWidgetPosition; moved: boolean } | null>(null);
  const sliderWidth = useRef(1);
  const syncedWithGm = multiplayer?.role === 'player';
  const canSkip = radio.canSkip && !syncedWithGm;
  const trackLabel = radio.currentTrack
    ? `${radio.currentTrack.title} — ${radio.currentTrack.artist || 'Unknown artist'}`
    : radio.hasPlaybackError ? 'No track playing' : 'Loading track…';
  const marqueeLabel = tr('Now Playing: {0}', trackLabel);
  const volumePercent = Math.round(app.musicVolume * 100);
  const barWidth = Math.min(640, Math.max(0, bounds.width - RADIO_WIDGET_MARGIN * 2));
  const barLeft = Math.max(RADIO_WIDGET_MARGIN, Math.round((bounds.width - barWidth) / 2));

  positionRef.current = position;
  boundsRef.current = bounds;

  useEffect(() => {
    setPosition(current => clampRadioWidgetPosition(current, {
      width: windowWidth,
      height: windowHeight,
      minTop: safeTop,
    }));
    setBounds(current => current.width === windowWidth && current.height === windowHeight && current.minTop === safeTop
      ? current
      : { width: windowWidth, height: windowHeight, minTop: safeTop });
  }, [safeTop, windowHeight, windowWidth]);

  const setClampedPosition = useCallback((next: RadioWidgetPosition) => {
    const clamped = clampRadioWidgetPosition(next, boundsRef.current);
    positionRef.current = clamped;
    setPosition(clamped);
  }, []);

  const updateVolumeFromPosition = (x: number) => {
    const next = Math.max(0, Math.min(1, x / sliderWidth.current));
    app.setMusicVolume(Math.round(next * 100) / 100);
  };

  const endPointerDrag = useCallback((event?: PointerEvent) => {
    const drag = pointerDrag.current;
    if (!drag || (event && event.pointerId !== drag.id)) return;
    pointerDrag.current = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', movePointer, true);
      window.removeEventListener('pointerup', endPointerDrag, true);
      window.removeEventListener('pointercancel', endPointerDrag, true);
      window.removeEventListener('lostpointercapture', endPointerDrag, true);
    }
    if (!drag.moved) setExpanded(true);
  // These callbacks are assigned before pointerdown can register them.
  }, []);

  const movePointer = useCallback((event: PointerEvent) => {
    const drag = pointerDrag.current;
    if (!drag || event.pointerId !== drag.id) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      endPointerDrag();
      return;
    }
    event.preventDefault();
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    setClampedPosition({ x: drag.origin.x + dx, y: drag.origin.y + dy });
  }, [endPointerDrag, setClampedPosition]);

  const beginPointerDrag = (event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.stopPropagation?.();
    event.preventDefault?.();
    endPointerDrag();
    pointerDrag.current = {
      id: event.pointerId ?? 1,
      x: event.clientX,
      y: event.clientY,
      origin: positionRef.current,
      moved: false,
    };
    window.addEventListener('pointermove', movePointer, { capture: true, passive: false });
    window.addEventListener('pointerup', endPointerDrag, true);
    window.addEventListener('pointercancel', endPointerDrag, true);
    window.addEventListener('lostpointercapture', endPointerDrag, true);
  };

  useEffect(() => () => endPointerDrag(), [endPointerDrag]);

  const nativePanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      nativeDragStart.current = positionRef.current;
      nativeMoved.current = false;
    },
    onPanResponderMove: (_event, gesture) => {
      if (Math.hypot(gesture.dx, gesture.dy) > 5) nativeMoved.current = true;
      const start = nativeDragStart.current ?? positionRef.current;
      setClampedPosition({ x: start.x + gesture.dx, y: start.y + gesture.dy });
    },
    onPanResponderRelease: (_event, gesture) => {
      if (!nativeMoved.current && Math.hypot(gesture.dx, gesture.dy) < 8) setExpanded(true);
      nativeDragStart.current = null;
    },
    onPanResponderTerminate: () => { nativeDragStart.current = null; },
  }), [setClampedPosition]);

  if (!app.musicEnabled || !app.combatVisualizerRadioControlsEnabled) return null;

  const stopMapEvent = (event: any) => event.stopPropagation?.();
  const pointerIsolation = {
    onPointerDown: stopMapEvent,
    onPointerMove: stopMapEvent,
    onPointerUp: stopMapEvent,
    onTouchStart: stopMapEvent,
    onTouchMove: stopMapEvent,
    onWheel: stopMapEvent,
  } as Record<string, unknown>;

  return (
    <View
      testID="combat-visualizer-radio-widget-layer"
      pointerEvents="box-none"
      onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        const next = { width, height, minTop: safeTop };
        boundsRef.current = next;
        setBounds(current => current.width === width && current.height === height && current.minTop === safeTop ? current : next);
        setPosition(current => clampRadioWidgetPosition(current, next));
      }}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 48, elevation: 38 }}
    >
      {expanded ? (
        <View
          testID="combat-visualizer-radio-bar"
          {...(pointerIsolation as object)}
          style={{
            position: 'absolute',
            left: barLeft,
            top: safeTop,
            width: barWidth,
            paddingHorizontal: 9,
            paddingVertical: 7,
            borderWidth: 1,
            borderColor: colors.primary,
            borderRadius: colors.radius,
            backgroundColor: colors.background,
            shadowColor: '#000',
            shadowOpacity: 0.45,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 3 },
            gap: 5,
          } as never}
        >
          <View style={{ minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Feather name="radio" size={14} color={colors.primary} />
            <RadioMarquee text={marqueeLabel} color={colors.primary} />
            <TouchableOpacity
              testID="combat-visualizer-radio-minimize"
              accessibilityRole="button"
              accessibilityLabel="Minimize radio controls"
              onPress={() => setExpanded(false)}
              style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}
            >
              <Feather name="minus" size={17} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <View style={{ minHeight: 31, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              testID="combat-visualizer-radio-previous"
              accessibilityRole="button"
              accessibilityLabel="Previous track"
              disabled={!canSkip}
              onPress={radio.skipPrevious}
              style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', opacity: canSkip ? 1 : 0.45 }}
            >
              <Feather name="skip-back" size={16} color={canSkip ? colors.primary : colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              testID="combat-visualizer-radio-next"
              accessibilityRole="button"
              accessibilityLabel="Next track"
              disabled={!canSkip}
              onPress={radio.skipNext}
              style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', opacity: canSkip ? 1 : 0.45 }}
            >
              <Feather name="skip-forward" size={16} color={canSkip ? colors.primary : colors.mutedForeground} />
            </TouchableOpacity>
            <Feather name="volume-2" size={13} color={colors.primary} />
            <View
              testID="combat-visualizer-radio-volume"
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel="Radio volume"
              accessibilityHint="Swipe or tap to change volume on this device."
              accessibilityValue={{ min: 0, max: 100, now: volumePercent, text: `${volumePercent}%` }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={event => {
                const delta = event.nativeEvent.actionName === 'increment' ? 0.05 : -0.05;
                app.setMusicVolume(Math.max(0, Math.min(1, Math.round((app.musicVolume + delta) * 100) / 100)));
              }}
              onLayout={event => { sliderWidth.current = Math.max(1, event.nativeEvent.layout.width); }}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderGrant={event => updateVolumeFromPosition(event.nativeEvent.locationX)}
              onResponderMove={event => updateVolumeFromPosition(event.nativeEvent.locationX)}
              style={{ height: 28, flex: 1, minWidth: 60, justifyContent: 'center', marginHorizontal: 2 }}
            >
              <View pointerEvents="none" style={{ height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
                <View style={{ width: `${volumePercent}%`, height: '100%', backgroundColor: colors.primary }} />
              </View>
              <View pointerEvents="none" style={{
                position: 'absolute',
                left: `${volumePercent}%`,
                marginLeft: -7,
                width: 14,
                height: 14,
                borderRadius: 7,
                backgroundColor: colors.primary,
                borderWidth: 2,
                borderColor: colors.card,
              }} />
            </View>
            <Text
              testID="combat-visualizer-radio-volume-value"
              style={{ minWidth: 30, textAlign: 'right', color: colors.primary, fontSize: 9, fontWeight: '800' }}
            >
              {volumePercent}%
            </Text>
            {syncedWithGm ? (
              <Text testID="combat-visualizer-radio-synced" numberOfLines={1}
                style={{ color: colors.mutedForeground, fontSize: 8, fontWeight: '800', maxWidth: 90 }}>
                SYNCED WITH GM RADIO
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <View
          testID="combat-visualizer-radio-minimized"
          accessibilityRole="button"
          accessibilityLabel="Expand Vault Radio controls"
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={() => setExpanded(true)}
          onPointerDown={Platform.OS === 'web' ? beginPointerDrag as never : undefined}
          {...(Platform.OS === 'web' ? {} : nativePanResponder.panHandlers)}
          {...(pointerIsolation as object)}
          style={{
            position: 'absolute',
            left: position.x,
            top: position.y,
            width: RADIO_WIDGET_SIZE,
            height: RADIO_WIDGET_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: colors.primary,
            borderRadius: 9,
            backgroundColor: colors.background,
            shadowColor: '#000',
            shadowOpacity: 0.42,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 2 },
            cursor: Platform.OS === 'web' ? 'grab' : undefined,
            touchAction: Platform.OS === 'web' ? 'none' : undefined,
          } as never}
        >
          <Feather name="radio" size={18} color={colors.primary} />
        </View>
      )}
    </View>
  );
}
