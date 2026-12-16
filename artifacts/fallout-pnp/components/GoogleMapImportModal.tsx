import React, { useState } from 'react';
import { Modal, Platform, View } from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { CampaignMap } from '@/context/types';
import { FALLOUT_UNIVERSE_MID, extractMyMapsMid } from '@/data/googleMyMaps';
import { canCacheImagery, captureMosaic } from '@/data/mapTileCapture';
import { importFromFileBytes, importFromMid, toMapData, type ParsedGoogleMap } from '@/data/googleMyMapsClient';

export default function GoogleMapImportModal({
  visible,
  onClose,
  onImported,
}: {
  visible: boolean;
  onClose: () => void;
  onImported: (map: CampaignMap) => void;
}) {
  const colors = useColors();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const finish = async (parsed: ParsedGoogleMap, source: { mid?: string; sourceUrl?: string }, fallbackName: string) => {
    const googleMap = toMapData(parsed, source, Date.now());
    // Snapshot the fitted region so the whole map is available offline right away.
    // Offline or on native this is skipped; the viewer retries when it opens.
    if (googleMap.region && canCacheImagery()) {
      try {
        googleMap.region = { ...googleMap.region, overview: await captureMosaic(googleMap.region.bounds) };
      } catch {
        // Imagery is optional; the vector map still imports.
      }
    }
    onImported({
      id: `gmap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: parsed.name === 'Google Map' ? fallbackName : parsed.name,
      description: parsed.description,
      tintMarkersToTheme: true,
      googleMap,
      locations: [],
      party: [],
    });
    setLink('');
    onClose();
  };

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await task(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import failed.');
    } finally { setBusy(false); }
  };

  const importMid = (mid: string, name: string) => run(async () => {
    await finish(await importFromMid(mid), { mid, sourceUrl: `https://www.google.com/maps/d/viewer?mid=${mid}` }, name);
  });

  const importLink = () => {
    const mid = extractMyMapsMid(link);
    if (!mid) { setError('Paste a Google My Maps link that contains "mid=…".'); return; }
    void importMid(mid, 'Google My Map');
  };

  const importFile = async () => {
    const handle = async (name: string, read: () => Promise<Uint8Array>) => run(async () => {
      await finish(await importFromFileBytes(await read()), {}, name.replace(/\.(kml|kmz)$/i, '') || 'Imported Map');
    });
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.kml,.kmz';
        input.onchange = () => {
          const file = input.files?.[0];
          if (file) void handle(file.name, async () => new Uint8Array(await file.arrayBuffer()));
        };
        input.click();
        return;
      }
      const picked = await ExpoFile.pickFileAsync(undefined, undefined);
      const file = Array.isArray(picked) ? picked[0] : picked;
      if (file) await handle(decodeURIComponent(file.uri.split('/').pop() ?? 'Imported Map'), () => file.bytes());
    } catch (cause) {
      if (cause instanceof Error && /cancel/i.test(cause.message)) return;
      setError('The selected file could not be opened.');
    }
  };

  const btn = {
    borderWidth: 1, borderColor: colors.primary, borderRadius: 8, paddingVertical: 11, paddingHorizontal: 12,
    flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 8,
    backgroundColor: colors.secondary, opacity: busy ? 0.6 : 1,
  };
  const label = { color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.8 } as const;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 18 }}>
        <View testID="google-map-import-modal" style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary, borderRadius: 10, padding: 14, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 14, letterSpacing: 1.5 }}>ADD GOOGLE MAP</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}><Feather name="x" size={18} color={colors.primary} /></TouchableOpacity>
          </View>
          <TouchableOpacity accessibilityRole="button" testID="google-map-preset" disabled={busy} onPress={() => void importMid(FALLOUT_UNIVERSE_MID, 'Fallout Universe Map')} style={btn}>
            <Feather name="globe" size={15} color={colors.primary} />
            <Text style={{ ...label, flexShrink: 1, textAlign: 'center' }}>FALLOUT UNIVERSE MAP (CANON / NON-CANON / FANON)</Text>
          </TouchableOpacity>
          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Or import your own map (shared as “Anyone with the link”):</Text>
          <TextInput
            testID="google-map-link"
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Paste a Google My Maps link"
            placeholderTextColor={colors.mutedForeground}
            style={{ color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, fontSize: 12, backgroundColor: colors.input }}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity accessibilityRole="button" testID="google-map-import-link" disabled={busy} onPress={importLink} style={[btn, { flex: 1 }]}>
              <Feather name="link" size={14} color={colors.primary} /><Text style={label}>IMPORT LINK</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" testID="google-map-import-file" disabled={busy} onPress={() => void importFile()} style={[btn, { flex: 1 }]}>
              <Feather name="upload" size={14} color={colors.primary} /><Text style={label}>KML / KMZ FILE</Text>
            </TouchableOpacity>
          </View>
          {busy ? <Text style={{ color: colors.primary, fontSize: 11 }}>Downloading map and caching icons…</Text> : null}
          {error ? <Text style={{ color: colors.destructive, fontSize: 11 }}>{error}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}
