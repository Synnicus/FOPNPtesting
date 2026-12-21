import React, { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import {
  getFo3Library, isFo3PickerSupported, pickFo3DataFolder, restoreFo3DataFolder, subscribeFo3Library, unloadFo3Library,
} from '@/data/fo3/library';

/** Local Fallout 3 / New Vegas asset loader for the Multiplayer tab (GM host and players). */
export default function Fo3LobbyCard() {
  const c = useColors();
  const { fo3LocalAssetsEnabled } = useApp();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  useEffect(() => { if (fo3LocalAssetsEnabled) void restoreFo3DataFolder(); }, [fo3LocalAssetsEnabled]);
  if (!fo3LocalAssetsEnabled) return null;
  const supported = isFo3PickerSupported();
  const ready = library.status === 'ready';
  const status = library.status === 'loading'
    ? 'Loading game files…'
    : ready
      ? `Loaded: ${[...library.plugins, library.archives.length ? `${library.archives.length} BSA${library.archives.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ')}`
      : library.status === 'error'
        ? `Not Loaded — ${library.message || 'could not read files'}`
        : 'Not Loaded — Using 2D Standees';
  const button = (label: string, onPress: () => void, testID: string) => (
    <TouchableOpacity testID={testID} accessibilityRole="button" onPress={onPress}
      style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: c.radius, borderWidth: 1, borderColor: c.primary, backgroundColor: c.card }}>
      <Text style={{ color: c.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5 }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View testID="fo3-lobby-card" style={{ gap: 8, padding: 14, borderRadius: c.radius, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
      <Text style={{ color: c.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.5 }}>LOCAL 3D ASSETS (FALLOUT 3 / NEW VEGAS)</Text>
      <Text style={{ color: c.mutedForeground, fontSize: 10, lineHeight: 15 }}>
        The GM is using 3D models from local game files. Files stay on your device and are never uploaded. Combatants with saved looks rebuild as 3D models as soon as your Data folder loads.
      </Text>
      <Text testID="fo3-lobby-status" style={{ color: library.status === 'error' ? c.destructive : ready ? c.success : c.foreground, fontSize: 11 }}>{status}</Text>
      {supported ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {button('CHOOSE GAME DATA FOLDER', () => { void pickFo3DataFolder(); }, 'fo3-lobby-pick')}
          {ready ? button('UNLOAD', unloadFo3Library, 'fo3-lobby-unload') : null}
        </View>
      ) : (
        <Text testID="fo3-lobby-unsupported" style={{ color: c.mutedForeground, fontSize: 10 }}>
          Local game files require desktop Chrome/Edge — displaying 2D standees.
        </Text>
      )}
    </View>
  );
}
