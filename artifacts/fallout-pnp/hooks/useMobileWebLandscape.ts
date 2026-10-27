import { Platform, useWindowDimensions } from 'react-native';

/**
 * Detects short landscape browser viewports without changing native or portrait
 * layouts. The upper width limit keeps ordinary desktop layouts on their
 * existing path.
 */
export function useMobileWebLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return Platform.OS === 'web' && width > height && height <= 700 && width <= 1200;
}
