import { Tabs, router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalization } from '@/context/LocalizationContext';
import { translateText } from '@/data/localization';
import { useSystemUiSounds } from '@/context/SystemSoundsContext';
import { AppTourTarget } from '@/components/AppTourTarget';

export default function TabLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { locale } = useLocalization();
  const { playUiClick } = useSystemUiSounds();
  // Respect the device's bottom safe area (home indicator / nav bar) so the
  // labels never get cut off, with a sensible minimum padding.
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'web' ? 14 : 20) + 6;
  const tabBarStyle = {
    backgroundColor: colors.card,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    height: 58 + bottomPad,
    paddingBottom: bottomPad,
    paddingTop: 8,
  };
  const activeTint = colors.primary;
  const inactiveTint = colors.mutedForeground;
  const tourIcon = (id: string, path: string, name: 'crosshair' | 'users' | 'book-open' | 'tool' | 'archive', color: string, size: number) => (
    <AppTourTarget
      id={`navigation.${id}`}
      onTourPress={() => router.navigate(path as never)}
      style={{ width: size + 8, height: size + 8, alignItems: 'center', justifyContent: 'center' }}
    >
      <Feather name={name} size={size} color={color} />
    </AppTourTarget>
  );

  return (
    <Tabs screenListeners={{ tabPress: () => playUiClick() }} screenOptions={{ headerShown: false, tabBarStyle, tabBarActiveTintColor: activeTint, tabBarInactiveTintColor: inactiveTint, tabBarLabelStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 0.5 } }}>
      <Tabs.Screen name="index" options={{ title: translateText('Combat', locale), tabBarIcon: ({ color, size }) => tourIcon('combat', '/(tabs)', 'crosshair', color, size) }} />
      <Tabs.Screen name="characters" options={{ title: translateText('Characters', locale), tabBarIcon: ({ color, size }) => tourIcon('characters', '/(tabs)/characters', 'users', color, size) }} />
      <Tabs.Screen name="bestiary" options={{ title: translateText('Bestiary', locale), tabBarIcon: ({ color, size }) => tourIcon('bestiary', '/(tabs)/bestiary', 'book-open', color, size) }} />
      <Tabs.Screen name="equipment" options={{ title: translateText('Equipment', locale), tabBarIcon: ({ color, size }) => tourIcon('equipment', '/(tabs)/equipment', 'tool', color, size) }} />
      <Tabs.Screen name="campaign" options={{ title: translateText('Campaign', locale), tabBarIcon: ({ color, size }) => tourIcon('campaign', '/(tabs)/campaign', 'archive', color, size) }} />
    </Tabs>
  );
}
