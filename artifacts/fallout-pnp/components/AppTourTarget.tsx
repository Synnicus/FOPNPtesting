import React, { useCallback, useEffect, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTour } from '@/context/AppTourContext';

/**
 * Wrap a real control so the guided tour can point to it and, for safe
 * navigation controls, invoke the same action as a user tap.
 */
export function AppTourTarget({
  id,
  onTourPress,
  children,
  style,
}: {
  id: string;
  onTourPress?: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const viewRef = useRef<View>(null);
  const owner = useRef<object>({});
  const actionRef = useRef(onTourPress);
  actionRef.current = onTourPress;
  const { registerTarget } = useAppTour();

  const measureTarget = useCallback(() => {
    viewRef.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        registerTarget(id, owner.current, { x, y, width, height }, actionRef.current);
      }
    });
  }, [id, registerTarget]);

  useEffect(() => {
    const timer = setTimeout(measureTarget, 0);
    return () => {
      clearTimeout(timer);
      registerTarget(id, owner.current, null);
    };
  }, [id, measureTarget, registerTarget]);

  return (
    <View
      ref={viewRef}
      collapsable={false}
      onLayout={measureTarget}
      pointerEvents="box-none"
      style={style}
    >
      {children}
    </View>
  );
}
