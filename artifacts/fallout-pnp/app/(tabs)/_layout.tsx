import { Tabs, useRouter, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalization } from '@/context/LocalizationContext';
import { translateText } from '@/data/localization';
import { useSystemUiSounds } from '@/context/SystemSoundsContext';
import { AppTourTarget } from '@/components/AppTourTarget';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';

export default function TabLayout() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { locale } = useLocalization();
  const { playUiClick } = useSystemUiSounds();
  const { width } = useWindowDimensions();
  const mobileWebLandscape = useMobileWebLandscape();
  const desktopWeb = Platform.OS === 'web' && width >= 900 && !mobileWebLandscape;
  // Respect the device's bottom safe area (home indicator / nav bar) so the
  // labels never get cut off, with a sensible minimum padding.
  const bottomPad = Math.max(
    insets.bottom,
    mobileWebLandscape ? 4 : Platform.OS === 'web' ? 14 : 20,
  ) + (mobileWebLandscape ? 2 : 6);
  const tabBarStyle = {
    backgroundColor: colors.card,
    ...(desktopWeb
      ? {
          width: 214,
          height: '100%' as const,
          borderTopWidth: 0,
          borderRightWidth: 1,
          borderRightColor: colors.border,
          paddingTop: 67,
          paddingBottom: 20,
          paddingHorizontal: 12,
        }
      : {
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: (mobileWebLandscape ? 38 : 58) + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: mobileWebLandscape ? 2 : 8,
        }),
  };
  const activeTint = colors.primary;
  const inactiveTint = colors.mutedForeground;
  const tabRoutes: Record<'combat' | 'characters' | 'bestiary' | 'equipment' | 'campaign' | 'multiplayer', Href> = {
    combat: '/(tabs)',
    characters: '/(tabs)/characters',
    bestiary: '/(tabs)/bestiary',
    equipment: '/(tabs)/equipment',
    campaign: '/(tabs)/campaign',
    multiplayer: '/(tabs)/multiplayer',
  };
  const tourIcon = (id: keyof typeof tabRoutes, name: 'crosshair' | 'users' | 'book-open' | 'tool' | 'archive' | 'radio', color: string, size: number) => (
    <AppTourTarget
      id={`navigation.${id}`}
      onActivate={() => router.navigate(tabRoutes[id])}
      style={{ width: size + 8, height: size + 8, alignItems: 'center', justifyContent: 'center' }}
    >
      <Feather name={name} size={size} color={color} />
    </AppTourTarget>
  );

  return (
    <Tabs screenListeners={{ tabPress: () => playUiClick() }} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background }, tabBarPosition: desktopWeb ? 'left' : 'bottom', tabBarStyle, tabBarActiveTintColor: activeTint, tabBarInactiveTintColor: inactiveTint, tabBarActiveBackgroundColor: desktopWeb ? colors.secondary : undefined, tabBarInactiveBackgroundColor: desktopWeb ? colors.card : undefined, tabBarLabelStyle: { fontFamily: 'Inter_600SemiBold', fontSize: desktopWeb ? 12 : mobileWebLandscape ? 9 : 10, letterSpacing: 0.5, marginHorizontal: mobileWebLandscape ? 3 : 0 }, tabBarItemStyle: desktopWeb ? { minHeight: 48, borderRadius: 4, marginVertical: 3 } : mobileWebLandscape ? { minHeight: 34, borderRadius: 4, marginHorizontal: 2 } : undefined, tabBarLabelPosition: desktopWeb || mobileWebLandscape ? 'beside-icon' : 'below-icon' }}>
      <Tabs.Screen name="index" options={{ title: translateText('Combat', locale), tabBarAccessibilityLabel: translateText('Combat', locale), tabBarIcon: ({ color, size }) => tourIcon('combat', 'crosshair', color, size) }} />
      <Tabs.Screen name="characters" options={{ title: translateText('Characters', locale), tabBarAccessibilityLabel: translateText('Characters', locale), tabBarIcon: ({ color, size }) => tourIcon('characters', 'users', color, size) }} />
      <Tabs.Screen name="bestiary" options={{ title: translateText('Bestiary', locale), tabBarAccessibilityLabel: translateText('Bestiary', locale), tabBarIcon: ({ color, size }) => tourIcon('bestiary', 'book-open', color, size) }} />
      <Tabs.Screen name="equipment" options={{ title: translateText('Equipment', locale), tabBarAccessibilityLabel: translateText('Equipment', locale), tabBarIcon: ({ color, size }) => tourIcon('equipment', 'tool', color, size) }} />
      <Tabs.Screen name="campaign" options={{ title: translateText('Campaign', locale), tabBarAccessibilityLabel: translateText('Campaign', locale), tabBarIcon: ({ color, size }) => tourIcon('campaign', 'archive', color, size) }} />
      <Tabs.Screen name="multiplayer" options={{ title: translateText('Multiplayer', locale), tabBarAccessibilityLabel: translateText('Multiplayer', locale), tabBarIcon: ({ color, size }) => tourIcon('multiplayer', 'radio', color, size) }} />
    </Tabs>
  );
}
