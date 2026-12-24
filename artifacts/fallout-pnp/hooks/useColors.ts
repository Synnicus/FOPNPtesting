import colors from '@/constants/colors';
import { useApp } from '@/context/AppContext';

/** Returns semantic colors for the selected campaign theme and device appearance. */
export function useColors() {
  const { visualTheme } = useApp();
  const theme = visualTheme === 'eastern' ? colors.eastern : colors;
  // The terminal UI is dark-only; never follow a light device/WebView scheme.
  const palette = theme.dark;
  return { ...palette, radius: colors.radius };
}
