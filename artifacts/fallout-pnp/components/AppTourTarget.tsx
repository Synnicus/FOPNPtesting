import React, { useCallback, useEffect, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTour } from '@/context/AppTourContext';

function findPressHandler(children: React.ReactNode): (() => void) | undefined {
  for (const child of React.Children.toArray(children)) {
    if (!React.isValidElement(child)) continue;
    const props = child.props as {
      onPress?: unknown;
      onClick?: unknown;
      children?: React.ReactNode;
    };
    const handler = props.onPress ?? props.onClick;
    if (typeof handler === 'function') return () => (handler as () => void)();
    const nestedHandler = findPressHandler(props.children);
    if (nestedHandler) return nestedHandler;
  }
  return undefined;
}

/**
 * Wrap a real control so the guided tour can point to it without intercepting
 * it. Tutorial Next can invoke the wrapped control's action when that action is
 * the current highlighted step.
 */
export function AppTourTarget({
  id,
  children,
  style,
  onActivate,
}: {
  id: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onActivate?: () => void;
}) {
  const viewRef = useRef<View>(null);
  const owner = useRef<object>({});
  const { registerTarget } = useAppTour();
  const activationRef = useRef<(() => void) | undefined>(undefined);
  activationRef.current = onActivate ?? findPressHandler(children);

  const activate = useCallback(() => {
    activationRef.current?.();
  }, []);

  const measureTarget = useCallback(() => {
    viewRef.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        registerTarget(id, owner.current, { x, y, width, height }, activationRef.current ? activate : undefined);
      }
    });
  }, [activate, id, registerTarget]);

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
