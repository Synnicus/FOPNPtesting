import React, { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  getFo3Library, isFo3PickerSupported, pickFo3DataFolder, restoreFo3DataFolder, subscribeFo3Library, unloadFo3Library,
} from '@/data/fo3/library';

/** Folder picker and status for the experimental local Fallout 3 / New Vegas assets option. */
export default function Fo3AssetsSettings({ enabled }: { enabled: boolean }) {
  const colors = useColors();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  useEffect(() => { if (enabled) void restoreFo3DataFolder(); }, [enabled]);
  if (!enabled) return null;
  const supported = isFo3PickerSupported();
  const button = (label: string, onPress: () => void, testID: string) => (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card }}
    >
      <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View testID="fo3-assets-settings" style={{ gap: 8, marginTop: 4, marginBottom: 10 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14 }}>
        Bring your own game files: select the Data folder of your own Fallout 3 or New Vegas install. Files are read in place and never uploaded or bundled. Combatants of built-in races switch to 3D models when the files load; everything stays 2D otherwise.
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {supported
          ? button(library.status === 'ready' ? 'Choose a different Data folder' : 'Choose game Data folder', () => { void pickFo3DataFolder(); }, 'fo3-pick-folder')
          : null}
        {library.status === 'ready' ? button('Unload game files', unloadFo3Library, 'fo3-unload') : null}
      </View>
      {!supported ? (
        <Text style={{ color: colors.destructive, fontSize: 10 }}>
          Folder selection needs a desktop browser with the File System Access API (Chrome or Edge). Native desktop folder scanning is not available in this build.
        </Text>
      ) : null}
      {library.message ? (
        <Text testID="fo3-status" style={{ color: library.status === 'error' ? colors.destructive : colors.text, fontSize: 10 }}>
          {library.status === 'ready' ? `${library.message} ${library.index?.byType.get('NPC_')?.length ?? 0} NPC presets found.` : library.message}
        </Text>
      ) : null}
    </View>
  );
}
