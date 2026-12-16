import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  clampRect,
  defaultFloatingRect,
  dragFloatingRect,
  maximizedFloatingRect,
  minimizedFloatingRect,
  resizeFloatingRect,
  type ResizeEdge,
  type WindowBounds,
  type WindowRect,
} from '@/data/floatingWindow';

const HANDLE = 8;
const CORNER = 16;

const EDGES: { edge: ResizeEdge; style: Record<string, unknown>; cursor: string }[] = [
  { edge: 'n', style: { top: -HANDLE / 2, left: CORNER, right: CORNER, height: HANDLE }, cursor: 'ns-resize' },
  { edge: 's', style: { bottom: -HANDLE / 2, left: CORNER, right: CORNER, height: HANDLE }, cursor: 'ns-resize' },
  { edge: 'w', style: { left: -HANDLE / 2, top: CORNER, bottom: CORNER, width: HANDLE }, cursor: 'ew-resize' },
  { edge: 'e', style: { right: -HANDLE / 2, top: CORNER, bottom: CORNER, width: HANDLE }, cursor: 'ew-resize' },
  { edge: 'nw', style: { top: -HANDLE / 2, left: -HANDLE / 2, width: CORNER, height: CORNER }, cursor: 'nwse-resize' },
  { edge: 'ne', style: { top: -HANDLE / 2, right: -HANDLE / 2, width: CORNER, height: CORNER }, cursor: 'nesw-resize' },
  { edge: 'sw', style: { bottom: -HANDLE / 2, left: -HANDLE / 2, width: CORNER, height: CORNER }, cursor: 'nesw-resize' },
  { edge: 'se', style: { bottom: -HANDLE / 2, right: -HANDLE / 2, width: CORNER, height: CORNER }, cursor: 'nwse-resize' },
];

type GestureStart =
  | { kind: 'drag'; startX: number; startY: number; rect: WindowRect }
  | { kind: 'resize'; edge: ResizeEdge; startX: number; startY: number; rect: WindowRect };
type Gesture = GestureStart & { pointerId: number };

/**
 * Desktop-only floating Pip-Boy window. The caller is responsible for gating on
 * `useFloatingCalculatorEligible()`; this component never renders on native.
 * Children are rendered once and stay mounted while minimized so the live
 * calculator state (scroll, drafts, pickers) is preserved.
 */
export default function FloatingCalculatorWindow({ bounds, subtitle, onClose, children }: {
  bounds: WindowBounds;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const c = useColors();
  const [rect, setRect] = useState<WindowRect>(() => defaultFloatingRect(bounds));
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const restoreRect = useRef<WindowRect>(rect);
  const lastNormal = useRef<WindowRect>(rect);
  const gesture = useRef<Gesture | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const minimizedRef = useRef(minimized);
  minimizedRef.current = minimized;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  // Keep the window on screen when the viewport changes.
  useEffect(() => {
    setRect(current => {
      if (minimized) return minimizedFloatingRect(current, bounds);
      if (maximized) return maximizedFloatingRect(bounds);
      return clampRect(current, bounds);
    });
  }, [bounds.width, bounds.height, bounds.top, bounds.bottom, minimized, maximized]);

  const onMove = useCallback((event: PointerEvent) => {
    const g = gesture.current;
    if (!g || event.pointerId !== g.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      stopRef.current();
      return;
    }
    event.preventDefault();
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    const next = g.kind === 'drag'
      ? dragFloatingRect(g.rect, dx, dy, boundsRef.current)
      : resizeFloatingRect(g.rect, g.edge, dx, dy, boundsRef.current);
    if (g.kind === 'drag' && g.rect.height <= 0) return;
    setRect(next);
    if (!minimizedRef.current) lastNormal.current = next;
  }, []);

  const onPointerEnd = useCallback((event: PointerEvent) => {
    if (gesture.current?.pointerId === event.pointerId) stopRef.current();
  }, []);
  const onMouseUp = useCallback(() => stopRef.current(), []);
  const onWindowBlur = useCallback(() => stopRef.current(), []);
  const onVisibilityChange = useCallback(() => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') {
      stopRef.current();
    }
  }, []);

  const stop = useCallback(() => {
    gesture.current = null;
    if (typeof window === 'undefined') return;
    // Capture listeners receive releases before the popup's bubbling handlers
    // can stop propagation.
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onPointerEnd, true);
    window.removeEventListener('pointercancel', onPointerEnd, true);
    window.removeEventListener('lostpointercapture', onPointerEnd, true);
    window.removeEventListener('mouseup', onMouseUp, true);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('pagehide', onWindowBlur);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  }, [onMove, onPointerEnd, onMouseUp, onWindowBlur, onVisibilityChange]);
  stopRef.current = stop;

  useEffect(() => () => stop(), [stop]);

  const begin = (next: GestureStart, event: {
    clientX: number;
    clientY: number;
    pointerId?: number;
    stopPropagation?: () => void;
    preventDefault?: () => void;
  }) => {
    event.stopPropagation?.();
    event.preventDefault?.();
    stopRef.current();
    gesture.current = { ...next, pointerId: event.pointerId ?? 1 };
    window.addEventListener('pointermove', onMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('lostpointercapture', onPointerEnd, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pagehide', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
  };

  if (Platform.OS !== 'web') return null;

  const startDrag = (event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (maximized) return;
    begin({ kind: 'drag', startX: event.clientX, startY: event.clientY, rect }, event);
  };
  const startResize = (edge: ResizeEdge) => (event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (minimized || maximized) return;
    begin({ kind: 'resize', edge, startX: event.clientX, startY: event.clientY, rect }, event);
  };

  const toggleMinimize = () => {
    if (minimized) {
      setMinimized(false);
      setRect(maximized ? maximizedFloatingRect(bounds) : clampRect(lastNormal.current, bounds));
      return;
    }
    if (!maximized) lastNormal.current = rect;
    setMinimized(true);
    setRect(minimizedFloatingRect({ x: rect.x, y: rect.y }, bounds));
  };
  const toggleMaximize = () => {
    if (maximized) {
      setMaximized(false);
      setMinimized(false);
      setRect(clampRect(restoreRect.current, bounds));
      return;
    }
    restoreRect.current = minimized ? lastNormal.current : rect;
    setMaximized(true);
    setMinimized(false);
    setRect(maximizedFloatingRect(bounds));
  };

  // Everything inside the window must never reach the battlefield canvas.
  const isolate = {
    onPointerDown: (event: any) => event.stopPropagation?.(),
    onPointerMove: (event: any) => event.stopPropagation?.(),
    onPointerUp: (event: any) => event.stopPropagation?.(),
    onTouchStart: (event: any) => event.stopPropagation?.(),
    onTouchMove: (event: any) => event.stopPropagation?.(),
    onWheel: (event: any) => event.stopPropagation?.(),
    onContextMenu: (event: any) => event.stopPropagation?.(),
  } as Record<string, unknown>;

  const barButton = (icon: React.ComponentProps<typeof Feather>['name'], label: string, onPress: () => void, testID: string, danger = false) => (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 4, marginLeft: 2 }}
    >
      <Feather name={icon} size={15} color={danger ? c.destructive : c.primary} />
    </TouchableOpacity>
  );

  return (
    <View
      testID="floating-calculator-window"
      {...(isolate as object)}
      style={{
        position: 'absolute',
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        zIndex: 45,
        elevation: 30,
        borderWidth: 2,
        borderColor: c.primary,
        borderRadius: c.radius,
        backgroundColor: c.background,
        shadowColor: '#000',
        shadowOpacity: 0.5,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      } as never}
    >
      <View style={{ flex: 1, overflow: 'hidden', borderRadius: Math.max(0, c.radius - 2) }}>
        <View
          testID="floating-calculator-titlebar"
          onPointerDown={startDrag as never}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            height: 38,
            paddingLeft: 10,
            paddingRight: 4,
            backgroundColor: `${c.primary}22`,
            borderBottomWidth: minimized ? 0 : 1,
            borderBottomColor: c.primary,
            cursor: maximized ? 'default' : 'move',
            userSelect: 'none',
          } as never}
        >
          <Feather name="cpu" size={14} color={c.primary} style={{ marginRight: 8 }} />
          <View style={{ flex: 1, minWidth: 0, pointerEvents: 'none' } as never}>
            <Text numberOfLines={1} style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.4 }}>
              PIP-BOY · COMBAT CALCULATOR
            </Text>
            {!!subtitle && !minimized && (
              <Text numberOfLines={1} style={{ color: c.mutedForeground, fontSize: 9 }}>{subtitle}</Text>
            )}
          </View>
          <View onPointerDown={((event: any) => event.stopPropagation?.()) as never} style={{ flexDirection: 'row' }}>
            {barButton(minimized ? 'chevron-up' : 'minus', minimized ? 'Restore calculator' : 'Minimize calculator', toggleMinimize, 'floating-calculator-minimize')}
            {barButton(maximized ? 'minimize-2' : 'maximize', maximized ? 'Restore calculator size' : 'Maximize calculator', toggleMaximize, 'floating-calculator-maximize')}
            {barButton('x', 'Close floating calculator', onClose, 'floating-calculator-dock', true)}
          </View>
        </View>
        <View
          style={{ flex: 1, minHeight: 0, display: minimized ? 'none' : 'flex' } as never}
        >
          {children}
        </View>
      </View>
      {!minimized && !maximized && EDGES.map(({ edge, style, cursor }) => (
        <View
          key={edge}
          testID={`floating-calculator-resize-${edge}`}
          onPointerDown={startResize(edge) as never}
          style={{ position: 'absolute', zIndex: 2, cursor, touchAction: 'none', ...style } as never}
        />
      ))}
    </View>
  );
}
