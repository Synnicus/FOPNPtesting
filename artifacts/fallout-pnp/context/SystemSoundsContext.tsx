import React, { createContext, useContext, useMemo, useRef } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { usePathname, useSegments } from 'expo-router';
import { useApp } from '@/context/AppContext';
import { createSystemUiClickPlayback } from '@/data/systemUiSounds';

const SystemSoundsContext = createContext({ playUiClick: () => {} });

export function SystemSoundsProvider({ children }: { children: React.ReactNode }) {
  const { systemSoundsEnabled } = useApp();
  const pathname = usePathname();
  const segments: string[] = useSegments();
  const isMainMenuRoute = (pathname === '/' || pathname === '/main-menu')
    && !segments.includes('(tabs)');
  const clickPlayer = useAudioPlayer(require('../assets/ui-button-click.mp3'));
  const latestSystemSoundsEnabled = useRef(systemSoundsEnabled);
  latestSystemSoundsEnabled.current = systemSoundsEnabled;
  const latestIsMainMenuRoute = useRef(isMainMenuRoute);
  latestIsMainMenuRoute.current = isMainMenuRoute;
  const clickPlayback = useMemo(() => createSystemUiClickPlayback(
    clickPlayer,
    () => latestSystemSoundsEnabled.current,
    () => latestIsMainMenuRoute.current,
  ), [clickPlayer]);
  const playUiClick = clickPlayback.play;

  return (
    <SystemSoundsContext.Provider value={{ playUiClick }}>
      {children}
    </SystemSoundsContext.Provider>
  );
}

export function useSystemUiSounds() {
  return useContext(SystemSoundsContext);
}
