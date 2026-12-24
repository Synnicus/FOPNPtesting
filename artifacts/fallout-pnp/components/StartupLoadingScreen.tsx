import React, { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import BrandMask from '@/components/BrandMask';

const LOGO_GEAR = require('@/assets/images/logo-gear.png');

export default function StartupLoadingScreen({
  color,
  backgroundColor,
}: {
  color: string;
  backgroundColor: string;
}) {
  const rotation = useSharedValue(0);

  useEffect(() => {
    rotation.value = 0;
    rotation.value = withRepeat(
      withTiming(360, { duration: 7800, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(rotation);
  }, [rotation]);

  const rotationStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <View
      testID="startup-loading-screen"
      accessible
      accessibilityLabel="Please stand by while Atomic Tabletop VTT starts"
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 18,
        backgroundColor,
      }}
    >
      <Animated.View style={rotationStyle}>
        <BrandMask source={LOGO_GEAR} size={78} color={color} />
      </Animated.View>
      <Text
        accessibilityLiveRegion="polite"
        style={{
          color,
          fontFamily: 'monospace',
          fontSize: 12,
          fontWeight: '700',
          letterSpacing: 2.2,
          textShadowColor: color,
          textShadowRadius: 8,
        }}
      >
        PLEASE STAND BY...
      </Text>
    </View>
  );
}
