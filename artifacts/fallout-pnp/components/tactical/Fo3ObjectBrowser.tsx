import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Modal, ScrollView, TextInput, View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { getFo3Library, listFo3Assets, subscribeFo3Library } from '@/data/fo3/library';
import { searchRecords, type Fo3RecordType } from '@/data/fo3/esm';
import { footprintCells } from '@/data/fo3/collision';
import type { ObstacleLibraryItem } from '@/data/tacticalBoard';
import { fo3CollisionBounds } from './fo3Object';
import { Btn, Note } from './ui';

interface Entry { key: string; label: string; path: string }

function meshPath(model: string): string {
  const path = model.replace(/\//g, '\\');
  return /^meshes\\/i.test(path) ? path : `meshes\\${path}`;
}

/** Search STAT / ACTI / FURN records and architecture meshes in the loaded archives. */
export default function Fo3ObjectBrowser({ visible, metersPerCell, onImport, onClose }: {
  visible: boolean;
  metersPerCell: number;
  onImport: (item: Omit<ObstacleLibraryItem, 'id'>) => string | undefined;
  onClose: () => void;
}) {
  const colors = useColors();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const entries = useMemo<Entry[]>(() => {
    if (!visible || !library.index) return [];
    const found: Entry[] = [];
    const seen = new Set<string>();
    for (const type of ['STAT', 'ACTI', 'FURN'] as Fo3RecordType[]) {
      for (const record of searchRecords(library.index, type, query, 60)) {
        if (!record.model) continue;
        const path = meshPath(record.model);
        if (seen.has(path.toLowerCase())) continue;
        seen.add(path.toLowerCase());
        found.push({ key: `${type}-${record.formId}`, label: `${record.name || record.editorId} (${type})`, path });
      }
    }
    const needle = query.trim().toLowerCase();
    if (needle) {
      for (const path of listFo3Assets('meshes\\architecture\\', /\.nif$/)) {
        if (found.length >= 150) break;
        if (path.includes(needle) && !seen.has(path)) found.push({ key: path, label: path.replace(/^meshes\\/, ''), path });
      }
    }
    return found.slice(0, 150);
  }, [visible, library.index, query]);

  const choose = async (entry: Entry) => {
    setBusy(true);
    setMessage('');
    try {
      const bounds = await fo3CollisionBounds(entry.path);
      if (!bounds) { setMessage('This mesh could not be read from the loaded archives.'); return; }
      const cells = footprintCells(bounds, metersPerCell);
      const error = onImport({
        name: entry.label.replace(/ \((STAT|ACTI|FURN)\)$/, '').slice(0, 60),
        width: cells.width,
        length: cells.length,
        displayMode: 'flat',
        defaultHeight: Math.max(0.1, Math.min(100, Number(bounds.height.toFixed(2)))),
        defaultExtrusionHeight: Math.max(0.05, Math.min(100, Number(bounds.height.toFixed(2)))),
        customSupportHeight: false,
        fo3ModelPath: entry.path,
        collisionEnabled: true,
        blocksMovement: true,
        blocksSight: true,
        providesCover: true,
        difficultTerrain: false,
      });
      if (error) setMessage(error); else onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not import this object.');
    } finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 14 }}>
        <View testID="fo3-object-browser" style={{ maxHeight: '88%', padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card }}>
          <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.2 }}>IMPORT GAME BUILDING / OBJECT</Text>
          <Note>Read from your own game files. Collision comes from the mesh's Havok data when present, otherwise from its bounding box.</Note>
          <TextInput
            testID="fo3-object-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search statics, activators, furniture or architecture meshes…"
            placeholderTextColor={colors.mutedForeground}
            style={{ padding: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text, fontSize: 12 }}
          />
          {message ? <Note tone="error">{message}</Note> : null}
          <ScrollView style={{ minHeight: 120 }} keyboardShouldPersistTaps="handled">
            {entries.map(entry => (
              <Touch key={entry.key} disabled={busy} accessibilityRole="button" onPress={() => { void choose(entry); }} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11 }}>{entry.label}</Text>
              </Touch>
            ))}
            {entries.length === 0 ? <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>{query.trim() ? 'No matches.' : 'Type to search.'}</Text> : null}
          </ScrollView>
          <Btn label="CLOSE" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
