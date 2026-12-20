import React, { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setBaseUrl } from '@workspace/api-client-react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AppProvider } from '@/context/AppContext';
import { LocalizationProvider } from '@/context/LocalizationContext';
import { SystemSoundsProvider } from '@/context/SystemSoundsContext';
import { VaultRadioProvider } from '@/context/VaultRadioContext';
import { MultiplayerProvider } from '@/context/MultiplayerContext';
import { PipBoyDialogProvider } from '@/context/PipBoyDialogContext';
import { AppTourProvider } from '@/context/AppTourContext';
import AppTourOverlay from '@/components/AppTourOverlay';
import CampaignSaveWarning from '@/components/CampaignSaveWarning';
import { recoverSavedCampaigns } from '@/data/campaignLibrary';

if (process.env.EXPO_PUBLIC_DOMAIN?.trim()) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}
if (Platform.OS !== 'web') SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function RootLayoutNav() {
  return (
    <View style={{ flex: 1 }}>
      <CampaignSaveWarning />
      <Stack screenOptions={{ headerBackTitle: 'Back' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="main-menu" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="combat-tool-panels-test" options={{ headerShown: false }} />
        <Stack.Screen name="aimed-critical-test" options={{ headerShown: false }} />
        <Stack.Screen name="armor-tag-perk-test" options={{ headerShown: false }} />
        <Stack.Screen name="defender-trait-perk-test" options={{ headerShown: false }} />
        <Stack.Screen name="bestiary-identity-test" options={{ headerShown: false }} />
        <Stack.Screen name="character-critical-test" options={{ headerShown: false }} />
        <Stack.Screen name="character-injury-language-test" options={{ headerShown: false }} />
        <Stack.Screen name="combat-shot-tracers-test" options={{ headerShown: false }} />
        <Stack.Screen name="combat-multiplayer-sync-test" options={{ headerShown: false }} />
        <Stack.Screen name="combat-burst-audio-test" options={{ headerShown: false }} />
        <Stack.Screen name="combat-weapon-sound-test" options={{ headerShown: false }} />
        <Stack.Screen name="equipment-weapon-sound-test" options={{ headerShown: false }} />
        <Stack.Screen name="equipment-vehicle-art-test" options={{ headerShown: false }} />
        <Stack.Screen name="combat-double-shot-ammo-test" options={{ headerShown: false }} />
        <Stack.Screen name="scene-performance-test" options={{ headerShown: false }} />
        <Stack.Screen name="animated-standee-test" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-artwork-test" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-built-in-art-test" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-sides-test" options={{ headerShown: false }} />
        <Stack.Screen name="vehicle-crew-badges-test" options={{ headerShown: false }} />
      </Stack>
      <AppTourOverlay />
    </View>
  );
}

export default function RootLayout() {
  const [webMounted, setWebMounted] = useState(Platform.OS !== 'web');

  useEffect(() => {
    void recoverSavedCampaigns().catch(error => {
      // Keep files untouched on I/O failure; opening the library retries and
      // displays its existing read-error message.
      console.warn('Campaign library recovery could not finish.', error);
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') setWebMounted(true);
  }, []);

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Overseer: require('../assets/Overseer.otf'),
  });

  useEffect(() => {
    if (Platform.OS === 'web' || fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  // Keep the browser preview visible while local fonts resolve; native builds
  // continue to wait for the configured font set before hiding their splash.
  if (Platform.OS !== 'web' && !fontsLoaded && !fontError) return null;

  // Expo Router server-renders routes, but browser-only APIs such as Audio are
  // unavailable there. Mount the app tree after hydration so audio players are
  // created only in the browser instead of failing the initial render.
  if (!webMounted) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111318' }}>
        <Text style={{ color: '#c5c9d2', fontSize: 14 }}>Starting Fallout PnP…</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <VaultRadioProvider>
            <MultiplayerProvider>
              <SystemSoundsProvider>
                <LocalizationProvider>
                  <AppTourProvider>
                    <ErrorBoundary>
                      <GestureHandlerRootView style={{ flex: 1 }}>
                        <KeyboardProvider>
                          <PipBoyDialogProvider>
                            <RootLayoutNav />
                          </PipBoyDialogProvider>
                        </KeyboardProvider>
                      </GestureHandlerRootView>
                    </ErrorBoundary>
                  </AppTourProvider>
                </LocalizationProvider>
              </SystemSoundsProvider>
            </MultiplayerProvider>
          </VaultRadioProvider>
        </AppProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
