import React, { useEffect, useState } from 'react';
import { Image, Modal, Platform, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { Directory, File as ExpoFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedAlert as Alert,
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { AppTourTarget } from '@/components/AppTourTarget';
import { AppTourGuideLayer } from '@/components/AppTourOverlay';
import { useAppTour } from '@/context/AppTourContext';
import type { CampaignMap, CampaignTable, Character } from '@/context/types';
import {
  createCampaignMapCopy,
  exportCampaignMap,
  findDuplicateCampaignMap,
  parseCampaignMapImport,
  replaceCampaignMap,
  rollEncounterTable,
  rollLootTable,
  type CampaignTableRollResult,
} from '@/data/campaignTools';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { translateText } from '@/data/localization';
import { useApp } from '@/context/AppContext';
import CampaignMapEditorModal from '@/components/CampaignMapEditorModal';
import CampaignMapPngExporter from '@/components/CampaignMapPngExporter';
import EncounterPresetControls from './EncounterPresetControls';
import CharacterArtManager from './CharacterArtManager';
import GoogleMapImportModal from '@/components/GoogleMapImportModal';
import GoogleMapViewerModal from '@/components/GoogleMapViewerModal';
import { importFromMid } from '@/data/googleMyMapsClient';
import { mergeResync } from '@/data/googleMyMaps';
import type { GoogleMyMapData } from '@/context/types';
import { ObstacleLibraryManager } from '@/components/tactical/ObstacleLibraryManager';

type ToolTab = 'home' | 'loot' | 'encounters' | 'encounterPresets' | 'characterArt' | 'maps';

const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function confirmDestructive(title: string, message: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'CANCEL', style: 'cancel' },
    { text: 'DELETE', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function CampaignToolsPanel({
  visible,
  onClose,
  lootTables,
  encounterTables,
  campaignMaps,
  characters,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  lootTables: CampaignTable[];
  encounterTables: CampaignTable[];
  campaignMaps: CampaignMap[];
  characters: Character[];
  onChange: (value: { lootTables: CampaignTable[]; encounterTables: CampaignTable[]; campaignMaps: CampaignMap[] }) => void;
}) {
  const colors = useColors();
  const app = useApp();
  const { completeAction } = useAppTour();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isNarrowScreen = windowWidth < 400;
  const modalTopInset = Math.max(insets.top, Platform.OS === 'web' ? 67 : 56);
  const [activeTableId, setActiveTableId] = useState<string | null>(null);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [lastRolls, setLastRolls] = useState<Record<string, { kind: ToolTab; results: CampaignTableRollResult[] }>>({});
  const [screen, setScreen] = useState<ToolTab>('home');
  const [mapEditorId, setMapEditorId] = useState<string | null>(null);
  const [googleImportOpen, setGoogleImportOpen] = useState(false);
  const [googleViewerId, setGoogleViewerId] = useState<string | null>(null);
  const [googleSyncing, setGoogleSyncing] = useState(false);
  const [newMapDraft, setNewMapDraft] = useState<CampaignMap | null>(null);
  const [pendingMapImport, setPendingMapImport] = useState<CampaignMap | null>(null);
  const [isNamingMapCopy, setIsNamingMapCopy] = useState(false);
  const [mapCopyNameDraft, setMapCopyNameDraft] = useState('');
  const [exportChoiceMap, setExportChoiceMap] = useState<CampaignMap | null>(null);
  const [pngExportMap, setPngExportMap] = useState<CampaignMap | null>(null);
  const [propsLibraryOpen, setPropsLibraryOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setActiveTableId(null);
    setEditingTableId(null);
    setMapEditorId(null);
    setNewMapDraft(null);
    setPendingMapImport(null);
    setIsNamingMapCopy(false);
    setMapCopyNameDraft('');
    setExportChoiceMap(null);
    setPngExportMap(null);
    setPropsLibraryOpen(false);
    setScreen('home');
  }, [visible]);

  const referencedObstacleItemIds = new Set([
    ...app.tacticalBoard.obstacles,
    ...app.tacticalMaps.flatMap(map => map.board?.obstacles ?? []),
  ].map(obstacle => obstacle.libraryItemId).filter((itemId): itemId is string => !!itemId));

  const tablesFor = (kind: 'loot' | 'encounters') => kind === 'loot' ? lootTables : encounterTables;
  const openToolSection = (kind: 'loot' | 'encounters' | 'encounterPresets' | 'characterArt' | 'maps') => {
    setScreen(kind);
    completeAction(`campaign-tools-${kind}-opened`);
  };
  const returnToToolHome = () => {
    setScreen('home');
    completeAction('campaign-tools-back');
  };
  const closeToolChest = () => {
    completeAction('campaign-tools-closed');
    onClose();
  };
  const updateTable = (kind: 'loot' | 'encounters', changed: CampaignTable) => {
    const list = tablesFor(kind);
    const next = list.map(table => table.id === changed.id ? changed : table);
    onChange({
      lootTables: kind === 'loot' ? next : lootTables,
      encounterTables: kind === 'encounters' ? next : encounterTables,
      campaignMaps,
    });
  };

  const addTable = (kind: 'loot' | 'encounters') => {
    const created: CampaignTable = {
      id: id(),
      name: kind === 'loot' ? 'New Loot Table' : 'New Encounter Table',
      description: '',
      entries: [],
      rollCountMin: 1,
      rollCountMax: 1,
    };
    onChange({
      lootTables: kind === 'loot' ? [...lootTables, created] : lootTables,
      encounterTables: kind === 'encounters' ? [...encounterTables, created] : encounterTables,
      campaignMaps,
    });
    setActiveTableId(created.id);
    setEditingTableId(created.id);
    setScreen(kind);
  };

  const deleteTable = (tableId: string, kind: 'loot' | 'encounters') => {
    const table = tablesFor(kind).find(item => item.id === tableId);
    if (!table) return;
    const remove = () => {
      onChange({
        lootTables: kind === 'loot' ? lootTables.filter(item => item.id !== tableId) : lootTables,
        encounterTables: kind === 'encounters' ? encounterTables.filter(item => item.id !== tableId) : encounterTables,
        campaignMaps,
      });
      if (activeTableId === tableId) setActiveTableId(null);
      if (editingTableId === tableId) setEditingTableId(null);
    };
    confirmDestructive(`Delete ${table.name}?`, 'This table and its entries will be removed from the campaign.', remove);
  };

  const addMap = () => {
    const created: CampaignMap = {
      id: id(), name: 'New Map', description: '', tintMarkersToTheme: true, locations: [], party: [],
    };
    setNewMapDraft(created);
    setMapEditorId(created.id);
    setScreen('maps');
  };

  const showMapImportError = (message: string) => {
    Alert.alert(translateText('Map import failed'), translateText(message));
  };

  const addImportedMap = (importedMap: CampaignMap) => {
    onChange({
      lootTables,
      encounterTables,
      campaignMaps: [...campaignMaps, importedMap],
    });
  };

  const startNamingMapCopy = () => {
    if (!pendingMapImport) return;
    const existingNames = new Set(campaignMaps.map(map => map.name.trim().toLocaleLowerCase()));
    let suffix = 1;
    let name = '';
    do {
      const ending = suffix === 1 ? ' (Copy)' : ` (Copy ${suffix})`;
      name = `${pendingMapImport.name.slice(0, Math.max(0, 120 - ending.length))}${ending}`;
      suffix += 1;
    } while (
      existingNames.has(name.trim().toLocaleLowerCase())
      || name.trim().toLocaleLowerCase() === pendingMapImport.name.trim().toLocaleLowerCase()
    );
    setMapCopyNameDraft(name);
    setIsNamingMapCopy(true);
  };

  const cancelNamingMapCopy = () => {
    setIsNamingMapCopy(false);
    setMapCopyNameDraft('');
    setPendingMapImport(null);
  };

  const confirmNamedMapCopy = () => {
    if (!pendingMapImport) return;
    const name = mapCopyNameDraft.trim();
    if (!name || name.toLocaleLowerCase() === pendingMapImport.name.trim().toLocaleLowerCase()) return;
    if (campaignMaps.some(map => map.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) return;
    onChange({
      lootTables,
      encounterTables,
      campaignMaps: [...campaignMaps, createCampaignMapCopy(pendingMapImport, name, id())],
    });
    setIsNamingMapCopy(false);
    setMapCopyNameDraft('');
    setPendingMapImport(null);
  };

  const mapCopyName = mapCopyNameDraft.trim();
  const mapCopyNameIsTaken = !!mapCopyName && campaignMaps.some(
    map => map.name.trim().toLocaleLowerCase() === mapCopyName.toLocaleLowerCase(),
  );
  const mapCopyNameMatchesSource = !!pendingMapImport
    && mapCopyName.toLocaleLowerCase() === pendingMapImport.name.trim().toLocaleLowerCase();

  const updateImportedMap = () => {
    if (!pendingMapImport) return;
    const updatedMaps = replaceCampaignMap(pendingMapImport, campaignMaps);
    setPendingMapImport(null);
    if (!updatedMaps) return;
    onChange({
      lootTables,
      encounterTables,
      campaignMaps: updatedMaps,
    });
  };

  const importMapJson = (json: string) => {
    const result = parseCampaignMapImport(json);
    if (!result.ok) {
      const message = result.reason === 'file-too-large'
        ? 'This map file is too large to import.'
        : result.reason === 'invalid-json'
          ? 'This file is not valid JSON.'
          : result.reason === 'unsupported-format'
            ? 'This file is not a Fallout PnP map export.'
            : result.reason === 'unsupported-version'
              ? 'This map file uses an unsupported format version.'
              : 'The map contains invalid image, marker, or position data.';
      showMapImportError(message);
      return;
    }

    const duplicate = findDuplicateCampaignMap(result.map, campaignMaps);
    if (!duplicate) {
      addImportedMap(result.map);
      return;
    }

    setPendingMapImport(result.map);
  };

  const importMap = async () => {
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          try {
            const file = input.files?.[0];
            if (file) importMapJson(await file.text());
          } catch {
            showMapImportError('The selected file could not be opened.');
          }
        };
        input.click();
        return;
      }

      const picked = await ExpoFile.pickFileAsync(undefined, 'application/json');
      const file = Array.isArray(picked) ? picked[0] : picked;
      if (file) importMapJson(await file.text());
    } catch (error) {
      if (error instanceof Error && /cancel/i.test(error.message)) return;
      showMapImportError('The selected file could not be opened.');
    }
  };

  const downloadMap = async (map: CampaignMap) => {
    await exportCampaignMap(map, Platform.OS === 'web' && typeof document !== 'undefined' ? 'web' : 'native', {
      download: ({ filename, json }) => {
        const anchor = document.createElement('a');
        const objectUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        anchor.href = objectUrl;
        anchor.download = filename;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
      },
      share: async ({ filename, json }) => {
        const directory = new Directory(Paths.cache, 'campaign-map-exports');
        directory.create({ idempotent: true, intermediates: true });
        const file = new ExpoFile(directory, filename);
        file.write(json);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
        } else {
          await Share.share({ title: filename, message: json });
        }
      },
    });
  };

  const downloadMapPng = async (filename: string, bytes: Uint8Array) => {
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const objectUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' }));
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      }

      const directory = new Directory(Paths.cache, 'campaign-map-exports');
      directory.create({ idempotent: true, intermediates: true });
      const file = new ExpoFile(directory, filename);
      file.write(bytes);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png' });
      } else {
        throw new Error('Sharing is unavailable on this device.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The map PNG could not be saved.';
      Alert.alert('Map export failed', message);
    } finally {
      setPngExportMap(null);
    }
  };

  const requestMapExport = (map: CampaignMap) => setExportChoiceMap(map);
  const choosePngExport = () => {
    if (!exportChoiceMap) return;
    setPngExportMap(exportChoiceMap);
    setExportChoiceMap(null);
  };
  const chooseJsonExport = () => {
    if (!exportChoiceMap) return;
    const map = exportChoiceMap;
    setExportChoiceMap(null);
    void downloadMap(map);
  };

  const panelStyle = {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: colors.radius,
    backgroundColor: colors.card,
    padding: 12,
    gap: 10,
  } as const;
  const inputStyle = {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: 9,
    color: colors.foreground,
    backgroundColor: colors.input,
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
  } as const;
  const buttonStyle = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.primary + '77',
    borderRadius: 7,
    backgroundColor: colors.secondary,
    paddingHorizontal: 10,
    paddingVertical: 9,
    minHeight: 44,
    flexWrap: 'wrap' as const,
  };
  const buttonTextStyle = {
    flexShrink: 1,
    textAlign: 'center' as const,
  };

  const rollTable = (table: CampaignTable, kind: 'loot' | 'encounters') => {
    const results = kind === 'loot' ? rollLootTable(table) : rollEncounterTable(table);
    setLastRolls(current => ({ ...current, [table.id]: { kind, results } }));
    setActiveTableId(table.id);
    setEditingTableId(null);
  };

  const updateEntry = (
    table: CampaignTable,
    kind: 'loot' | 'encounters',
    entryId: string,
    patch: Partial<CampaignTable['entries'][number]>,
  ) => updateTable(kind, {
    ...table,
    entries: table.entries.map(entry => entry.id === entryId ? { ...entry, ...patch } : entry),
  });

  const removeEntry = (table: CampaignTable, kind: 'loot' | 'encounters', entryId: string) => {
    const entry = table.entries.find(item => item.id === entryId);
    if (!entry) return;
    confirmDestructive(`Remove ${translateText(entry.name || 'this entry')}?`, 'This entry will be removed from the table.', () => {
      updateTable(kind, { ...table, entries: table.entries.filter(item => item.id !== entryId) });
    });
  };

  const renderTableEditor = (table: CampaignTable, kind: 'loot' | 'encounters') => (
    <View style={{ gap: 9, borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 }}>
      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 }}>
        EDIT TABLE
      </Text>
      <TextInput
        accessibilityLabel="Table name"
        value={table.name}
        onChangeText={name => updateTable(kind, { ...table, name })}
        placeholder="Table name"
        style={inputStyle}
      />
      <TextInput
        accessibilityLabel="Table description"
        value={table.description}
        onChangeText={description => updateTable(kind, { ...table, description })}
        placeholder="Purpose and GM notes"
        style={inputStyle}
      />
      {kind === 'loot' ? (
        <>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
            Each roll draws a random number of items. Entry weights set relative chances; item quantities roll separately.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>MIN ITEM DRAWS</Text>
              <TextInput
                accessibilityLabel="Minimum items per loot roll"
                keyboardType="number-pad"
                value={String(table.rollCountMin ?? 1)}
                onChangeText={value => {
                  const min = Math.min(200, Math.max(1, Number.parseInt(value, 10) || 1));
                  updateTable(kind, {
                    ...table,
                    rollCountMin: min,
                    rollCountMax: Math.max(min, table.rollCountMax ?? min),
                  });
                }}
                style={inputStyle}
              />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>MAX ITEM DRAWS</Text>
              <TextInput
                accessibilityLabel="Maximum items per loot roll"
                keyboardType="number-pad"
                value={String(table.rollCountMax ?? 1)}
                onChangeText={value => {
                  const max = Math.min(200, Math.max(table.rollCountMin ?? 1, Number.parseInt(value, 10) || 1));
                  updateTable(kind, { ...table, rollCountMax: max });
                }}
                style={inputStyle}
              />
            </View>
          </View>
        </>
      ) : (
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
          Every encounter entry has an equal chance to be selected.
        </Text>
      )}
      {table.entries.map(entry => (
        <View key={entry.id} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 8, gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 7 }}>
            <TextInput
              accessibilityLabel="Entry name"
              value={entry.name}
              onChangeText={name => updateEntry(table, kind, entry.id, { name })}
              placeholder="Entry name"
              style={[inputStyle, { flex: 1 }]}
            />
            {kind === 'loot' ? (
              <TextInput
                accessibilityLabel="Entry chance weight"
                keyboardType="number-pad"
                value={String(entry.weight)}
                onChangeText={value => updateEntry(table, kind, entry.id, {
                  weight: Math.min(1_000_000, Math.max(1, Number.parseInt(value, 10) || 1)),
                })}
                style={[inputStyle, { width: 66 }]}
              />
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Remove ${entry.name}`}
              onPress={() => removeEntry(table, kind, entry.id)}
              style={buttonStyle}
            >
              <Feather name="x" size={15} color={colors.destructive} />
            </TouchableOpacity>
          </View>
          {kind === 'loot' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>CHANCE WEIGHT</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Higher = more likely</Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>MIN QUANTITY</Text>
                <TextInput
                  accessibilityLabel={`Minimum quantity of ${entry.name}`}
                  keyboardType="number-pad"
                  value={String(entry.quantityMin ?? 1)}
                  onChangeText={value => {
                    const min = Math.min(200, Math.max(1, Number.parseInt(value, 10) || 1));
                    updateEntry(table, kind, entry.id, {
                      quantityMin: min,
                      quantityMax: Math.max(min, entry.quantityMax ?? min),
                    });
                  }}
                  style={inputStyle}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>MAX QUANTITY</Text>
                <TextInput
                  accessibilityLabel={`Maximum quantity of ${entry.name}`}
                  keyboardType="number-pad"
                  value={String(entry.quantityMax ?? 1)}
                  onChangeText={value => {
                    const max = Math.min(200, Math.max(entry.quantityMin ?? 1, Number.parseInt(value, 10) || 1));
                    updateEntry(table, kind, entry.id, { quantityMax: max });
                  }}
                  style={inputStyle}
                />
              </View>
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Entry details"
            value={entry.description}
            onChangeText={description => updateEntry(table, kind, entry.id, { description })}
            placeholder="Details, result, or reward"
            style={inputStyle}
          />
        </View>
      ))}
      <TouchableOpacity
        accessibilityRole="button"
        onPress={() => updateTable(kind, {
          ...table,
          entries: [...table.entries, {
            id: id(),
            name: '',
            description: '',
            weight: 1,
            quantityMin: 1,
            quantityMax: 1,
          }],
        })}
        style={buttonStyle}
      >
        <Feather name="plus" size={15} color={colors.primary} />
        <Text style={[{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold' }, buttonTextStyle]}>ADD TABLE ENTRY</Text>
      </TouchableOpacity>
    </View>
  );

  const renderTable = (table: CampaignTable, kind: 'loot' | 'encounters') => {
    const isActive = activeTableId === table.id;
    const isEditing = editingTableId === table.id;
    const roll = lastRolls[table.id];
    return (
      <View key={table.id} style={panelStyle} testID={`campaign-table-${table.id}`}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ expanded: isActive }}
          disabled={isEditing}
          onPress={() => {
            setActiveTableId(isActive ? null : table.id);
            if (isActive) setEditingTableId(null);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 13 }}>
              {table.name || 'Untitled table'}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14 }}>
              {table.description || `${table.entries.length} entries`}
            </Text>
          </View>
          <Feather name={isActive ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
        </TouchableOpacity>
        {isActive && !isEditing ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={!table.entries.length}
              onPress={() => rollTable(table, kind)}
              style={[buttonStyle, { flex: 1, opacity: table.entries.length ? 1 : 0.45 }]}
            >
              <Feather name="shuffle" size={14} color={colors.primary} />
              <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>ROLL</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setEditingTableId(table.id)}
              style={[buttonStyle, { flex: 1 }]}
            >
              <Feather name="edit-2" size={14} color={colors.primary} />
              <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>EDIT</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Delete table"
              onPress={() => deleteTable(table.id, kind)}
              style={buttonStyle}
            >
              <Feather name="trash-2" size={14} color={colors.destructive} />
            </TouchableOpacity>
          </View>
        ) : null}
        {isEditing ? (
          <>
            {renderTableEditor(table, kind)}
            <TouchableOpacity accessibilityRole="button" onPress={() => setEditingTableId(null)} style={buttonStyle}>
              <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>DONE EDITING</Text>
            </TouchableOpacity>
          </>
        ) : null}
        {roll?.results.length ? (
          <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 9, gap: 5 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 }}>
              {roll.kind === 'loot' ? 'LOOT ROLL RESULT' : 'ENCOUNTER RESULT'}
            </Text>
            {roll.results.map((result, index) => (
              <View key={`${result.entryId}-${index}`} style={{ gap: 2 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>
                  {result.name || 'Unnamed result'}{roll.kind === 'loot' && result.quantity > 1 ? ` × ${result.quantity}` : ''}
                </Text>
                {result.description ? (
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14 }}>{result.description}</Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        {isActive && !table.entries.length ? (
          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Add entries before rolling this table.</Text>
        ) : null}
      </View>
    );
  };

  const renderTableSection = (
    kind: 'loot' | 'encounters',
    title: string,
    perkTip: string,
  ) => {
    const tables = tablesFor(kind);
    return (
      <AppTourTarget
        id={`campaign-tools.${kind}`}
        style={{ width: '100%' }}
      >
        <TouchableOpacity
          key={kind}
          accessibilityRole="button"
          onPress={() => openToolSection(kind)}
          style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
          testID={`campaign-tool-section-${kind}`}
        >
          <View style={{
            width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
            borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
          }}>
            <Feather name={kind === 'loot' ? 'package' : 'shuffle'} size={19} color={colors.primary} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
              {title}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
              {tables.length} {tables.length === 1 ? 'table' : 'tables'}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              {perkTip}
            </Text>
          </View>
          <Feather name="chevron-right" size={17} color={colors.primary} />
        </TouchableOpacity>
      </AppTourTarget>
    );
  };

  const renderTableWorkspace = (
    kind: 'loot' | 'encounters',
    perkTip: string,
  ) => {
    const tables = tablesFor(kind);
    return (
      <View style={{ gap: 10 }} testID={`campaign-tool-workspace-${kind}`}>
        <View style={panelStyle}>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15 }}>
            {perkTip} These are GM prompts; apply relevant perk effects when appropriate.
          </Text>
        </View>
        <TouchableOpacity accessibilityRole="button" onPress={() => addTable(kind)} style={buttonStyle}>
          <Feather name="plus" size={15} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>
            {kind === 'loot' ? 'ADD LOOT TABLE' : 'ADD ENCOUNTER TABLE'}
          </Text>
        </TouchableOpacity>
        {tables.map(table => renderTable(table, kind))}
        {tables.length === 0 ? (
          <View style={[panelStyle, { alignItems: 'center', paddingVertical: 24 }]}>
            <Feather name={kind === 'loot' ? 'package' : 'shuffle'} size={24} color={colors.mutedForeground} />
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, textAlign: 'center' }}>
              No tables yet. Add one to start building this campaign tool.
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  const deleteMap = (map: CampaignMap) => {
    confirmDestructive(
      `Delete ${map.name || translateText('this map')}?`,
      'The map image and markers will be removed from the campaign.',
      () => {
        onChange({
          lootTables,
          encounterTables,
          campaignMaps: campaignMaps.filter(item => item.id !== map.id),
        });
        if (mapEditorId === map.id) setMapEditorId(null);
      },
    );
  };

  const renderMapsWorkspace = () => (
    <View style={{ gap: 10 }} testID="campaign-tool-workspace-maps">
      <View style={panelStyle}>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15 }}>
          {translateText('Upload custom maps, place and edit locations, and import or export maps as JSON files.')}
        </Text>
      </View>
      <View style={{ flexDirection: isNarrowScreen ? 'column' : 'row', gap: 6 }}>
        <TouchableOpacity accessibilityRole="button" onPress={addMap} style={[buttonStyle, { flex: 1 }]}>
          <Feather name="plus" size={15} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>ADD MAP</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Import map JSON"
          testID="campaign-map-import"
          onPress={() => void importMap()}
          style={[buttonStyle, { flex: 1 }]}
        >
          <Feather name="upload" size={15} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>
            {translateText('IMPORT MAP JSON')}
          </Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        testID="campaign-map-add-google"
        onPress={() => setGoogleImportOpen(true)}
        style={[buttonStyle, { width: '100%' }]}
      >
        <Feather name="globe" size={15} color={colors.primary} />
        <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>+ ADD GOOGLE MAP</Text>
      </TouchableOpacity>
      {campaignMaps.map(map => (
        <View key={map.id} style={panelStyle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{
              width: 84, height: 64, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 8,
              backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center',
            }}>
              {map.imageDataUri
                ? <Image accessibilityLabel={map.name} source={{ uri: map.imageDataUri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
                : <Feather name="map" size={18} color={colors.primary} />}
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>
                {map.name || 'Untitled map'}
              </Text>
              <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 10 }}>
                {map.description || translateText('{0} locations').replace('{0}', String(map.locations.length))}
              </Text>
            </View>
          </View>
          {isNarrowScreen ? (
            <View style={{ gap: 6 }}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => (map.googleMap ? setGoogleViewerId(map.id) : setMapEditorId(map.id))}
                style={[buttonStyle, { width: '100%' }]}
              >
                <Feather name="edit-2" size={14} color={colors.primary} />
                <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>VIEW / EDIT MAP</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Export map"
                  onPress={() => requestMapExport(map)}
                  style={[buttonStyle, { flex: 1 }]}
                >
                  <Feather name="download" size={14} color={colors.primary} />
                  <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>EXPORT</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${map.name}`}
                  onPress={() => deleteMap(map)}
                  style={[buttonStyle, { width: 48 }]}
                >
                  <Feather name="trash-2" size={14} color={colors.destructive} />
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => (map.googleMap ? setGoogleViewerId(map.id) : setMapEditorId(map.id))}
                style={[buttonStyle, { flex: 1 }]}
              >
                <Feather name="edit-2" size={14} color={colors.primary} />
                <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>VIEW / EDIT MAP</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Export map" onPress={() => requestMapExport(map)} style={buttonStyle}>
                <Feather name="download" size={14} color={colors.primary} />
                <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }, buttonTextStyle]}>EXPORT</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Delete ${map.name}`}
                onPress={() => deleteMap(map)}
                style={buttonStyle}
              >
                <Feather name="trash-2" size={14} color={colors.destructive} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))}
      {campaignMaps.length === 0 ? (
        <View style={[panelStyle, { alignItems: 'center', paddingVertical: 24 }]}>
          <Feather name="map" size={24} color={colors.mutedForeground} />
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, textAlign: 'center' }}>
            No maps yet. Add one to upload a map and mark locations.
          </Text>
        </View>
      ) : null}
    </View>
  );

  const renderEncounterPresetsWorkspace = () => (
    <View style={{ gap: 10 }} testID="campaign-tool-workspace-encounter-presets">
      <View style={panelStyle}>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15 }}>
          Save complete battlefields with ground texture and tiling, props, buildings, vehicles, placed NPCs, and initiative. Load, merge, or replace encounters and exchange standalone JSON files.
        </Text>
      </View>
      <EncounterPresetControls />
    </View>
  );

  const renderCharacterArtWorkspace = () => (
    <View style={{ gap: 10 }} testID="campaign-tool-workspace-character-art">
      <CharacterArtManager characters={characters} />
    </View>
  );

  const updateGoogleMap = (mapId: string, googleMap: GoogleMyMapData) => {
    onChange({
      lootTables,
      encounterTables,
      campaignMaps: campaignMaps.map(item => item.id === mapId ? { ...item, googleMap } : item),
    });
  };

  const resyncGoogleMap = async (map: CampaignMap) => {
    const previous = map.googleMap;
    if (!previous?.mid) return;
    setGoogleSyncing(true);
    try {
      const { name: _name, description: _description, ...fresh } = await importFromMid(previous.mid);
      updateGoogleMap(map.id, mergeResync(previous, fresh, Date.now()));
    } catch (error) {
      showMapImportError(error instanceof Error ? error.message : 'Re-sync failed.');
    } finally {
      setGoogleSyncing(false);
    }
  };

  const googleMapBeingViewed = campaignMaps.find(map => map.id === googleViewerId && map.googleMap) ?? null;

  const mapBeingEdited = (newMapDraft?.id === mapEditorId ? newMapDraft : null)
    ?? campaignMaps.find(map => map.id === mapEditorId)
    ?? null;

  return (
    <>
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      onRequestClose={() => screen === 'home' ? closeToolChest() : returnToToolHome()}
    >
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: modalTopInset }} testID="campaign-tools-panel">
        <View style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          backgroundColor: colors.card,
        }}>
          {screen !== 'home' ? (
            <AppTourTarget id="campaign-tools.back">
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={returnToToolHome}
                style={{ padding: 7, marginRight: 6 }}
              >
                <Feather name="arrow-left" size={19} color={colors.primary} />
              </TouchableOpacity>
            </AppTourTarget>
          ) : null}
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: 1.5 }}>
              {screen === 'home'
                ? 'CAMPAIGN TOOL CHEST'
                : screen === 'loot'
                  ? 'LOOT TABLES'
                  : screen === 'encounters'
                    ? 'ENCOUNTER TABLES'
                    : screen === 'encounterPresets'
                      ? 'ENCOUNTERS'
                      : screen === 'characterArt'
                        ? 'CHARACTER ART MANAGER'
                        : 'MAPS'}
            </Text>
            {screen !== 'maps' && screen !== 'encounterPresets' && screen !== 'characterArt' ? (
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 3 }}>
                Open a category to manage its assets. Open an individual table to roll on it or edit its rules.
              </Text>
            ) : null}
          </View>
          <AppTourTarget id="campaign-tools.close">
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close Campaign Tool Chest"
              onPress={closeToolChest}
              style={{ padding: 6 }}
            >
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </AppTourTarget>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 10 }}>
          {screen === 'home' ? (
            <>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16 }}>
                Open a category to manage its assets. Open an individual table to roll on it or edit its rules.
              </Text>
              {renderTableSection(
                'loot',
                'LOOT TABLES',
                'Perks to consider: Fortune Finder, Scrounger, Treasure Hunter, Explorer.',
              )}
              {renderTableSection(
                'encounters',
                'ENCOUNTER TABLES',
                'Perks to consider: Cautious Nature, Explorer, Mysterious Stranger, Ranger, Scout, Animal Friend.',
              )}
              {([
                { kind: 'maps' as const, title: 'MAPS', count: campaignMaps.length, icon: 'map' as const },
              ]).map(item => (
                <AppTourTarget
                  key={item.kind}
                  id="campaign-tools.maps"
                  style={{ width: '100%' }}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    testID="campaign-tools-open-maps"
                    onPress={() => openToolSection(item.kind)}
                    style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
                  >
                  <View style={{
                    width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
                    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Feather name={item.icon} size={19} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                      {item.title}
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      {item.count} {item.kind === 'maps'
                        ? item.count === 1 ? 'map' : 'maps'
                        : item.count === 1 ? 'table' : 'tables'}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={colors.primary} />
                  </TouchableOpacity>
                </AppTourTarget>
              ))}
              <AppTourTarget id="campaign-tools.encounter-presets" style={{ width: '100%' }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  testID="campaign-tools-open-encounter-presets"
                  onPress={() => openToolSection('encounterPresets')}
                  style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
                >
                  <View style={{
                    width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
                    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Feather name="crosshair" size={19} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                      ENCOUNTERS
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      {app.encounterPresets.length} saved {app.encounterPresets.length === 1 ? 'encounter' : 'encounters'}
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                      Battlefield setups, portable JSON, and placed combatants
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={colors.primary} />
                </TouchableOpacity>
              </AppTourTarget>
              <AppTourTarget id="campaign-tools.character-art" style={{ width: '100%' }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  testID="campaign-tools-open-character-art"
                  onPress={() => openToolSection('characterArt')}
                  style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
                >
                  <View style={{
                    width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
                    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Feather name="image" size={19} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                      CHARACTER ART MANAGER
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      {characters.filter(character => !character.combatDevice).length} campaign characters and vehicles
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                      Review portraits, sprites, 3D models, and FO3/FNV engine art
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={colors.primary} />
                </TouchableOpacity>
              </AppTourTarget>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Open Props and Buildings Library"
                testID="campaign-tools-open-props-buildings"
                onPress={() => setPropsLibraryOpen(true)}
                style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
              >
                <View style={{
                  width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
                  borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
                }}>
                  <Feather name="box" size={19} color={colors.primary} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                    PROPS / BUILDINGS LIBRARY
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                    {app.obstacleLibrary.items.filter(item => !item.id.startsWith('preset-')).length} custom campaign props and buildings
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                    Design grid-built structures and reuse local game meshes
                  </Text>
                </View>
                <Feather name="chevron-right" size={17} color={colors.primary} />
              </TouchableOpacity>
            </>
          ) : screen === 'loot' ? (
            renderTableWorkspace('loot', 'Perks to consider: Fortune Finder, Scrounger, Treasure Hunter, Explorer.')
          ) : screen === 'encounters' ? (
            renderTableWorkspace('encounters', 'Perks to consider: Cautious Nature, Explorer, Mysterious Stranger, Ranger, Scout, Animal Friend.')
          ) : screen === 'encounterPresets' ? (
            renderEncounterPresetsWorkspace()
          ) : screen === 'characterArt' ? (
            renderCharacterArtWorkspace()
          ) : renderMapsWorkspace()}
        </ScrollView>
      </View>
      <AppTourGuideLayer
        layer="campaign-tool-chest-modal"
        visible={visible}
        onTourDismiss={onClose}
      />
    </Modal>
    <ObstacleLibraryManager
      visible={visible && propsLibraryOpen}
      fullScreen
      library={app.obstacleLibrary}
      grid={app.tacticalBoard.grid}
      metersPerCell={app.tacticalBoard.metersPerCell}
      referencedItemIds={referencedObstacleItemIds}
      updateLibrary={app.updateObstacleLibrary}
      onClose={() => setPropsLibraryOpen(false)}
    />
    {visible && googleImportOpen ? (
      <GoogleMapImportModal
        visible
        onClose={() => setGoogleImportOpen(false)}
        onImported={imported => {
          addImportedMap(imported);
          setScreen('maps');
          setGoogleViewerId(imported.id);
        }}
      />
    ) : null}
    {visible && googleMapBeingViewed ? (
      <GoogleMapViewerModal
        visible
        map={googleMapBeingViewed}
        syncing={googleSyncing}
        onClose={() => setGoogleViewerId(null)}
        onChange={data => updateGoogleMap(googleMapBeingViewed.id, data)}
        onResync={() => void resyncGoogleMap(googleMapBeingViewed)}
      />
    ) : null}
    {visible && mapBeingEdited ? (
      <CampaignMapEditorModal
        visible
        map={mapBeingEdited}
        onClose={() => {
          setMapEditorId(null);
          if (newMapDraft && !campaignMaps.some(item => item.id === newMapDraft.id)) setNewMapDraft(null);
        }}
        onSave={savedMap => {
          const exists = campaignMaps.some(item => item.id === savedMap.id);
          onChange({
            lootTables,
            encounterTables,
            campaignMaps: exists
              ? campaignMaps.map(item => item.id === savedMap.id ? savedMap : item)
              : [...campaignMaps, savedMap],
          });
          if (newMapDraft?.id === savedMap.id) setNewMapDraft(savedMap);
        }}
        onExport={requestMapExport}
      />
    ) : null}
    {pngExportMap ? (
      <CampaignMapPngExporter
        map={pngExportMap}
        colors={{ background: colors.background, foreground: colors.foreground, primary: colors.primary }}
        onPngReady={downloadMapPng}
        onError={message => {
          Alert.alert('Map export failed', message);
          setPngExportMap(null);
        }}
      />
    ) : null}
    <Modal
      visible={!!exportChoiceMap}
      transparent
      animationType="fade"
      onRequestClose={() => setExportChoiceMap(null)}
    >
      <View style={{
        flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0, 0, 0, 0.68)',
      }}>
        <View style={{
          padding: 18, gap: 11, borderWidth: 1, borderColor: colors.border,
          borderRadius: 14, backgroundColor: colors.card,
        }}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 15, letterSpacing: 1 }}>
            EXPORT MAP
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
            Choose a full-quality image of the map or a portable campaign map file.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={choosePngExport}
            style={{
              padding: 13, gap: 4, borderRadius: 9, borderWidth: 1,
              borderColor: colors.primary, backgroundColor: colors.background,
            }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
              FULL-QUALITY MAP PNG
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
              Includes the map image, markers, and location names.
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={chooseJsonExport}
            style={{
              padding: 13, gap: 4, borderRadius: 9, borderWidth: 1,
              borderColor: colors.border, backgroundColor: colors.background,
            }}
          >
            <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
              CAMPAIGN JSON FILE
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
              Portable map data with its embedded images and marker library.
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setExportChoiceMap(null)}
            style={{ alignItems: 'center', padding: 10 }}
          >
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>CANCEL</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
    <Modal
      visible={!!pendingMapImport && !isNamingMapCopy}
      transparent
      animationType="fade"
      onRequestClose={() => setPendingMapImport(null)}
    >
      <View style={{
        flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0, 0, 0, 0.68)',
      }}>
        <View style={{
          padding: 18, gap: 11, borderWidth: 1, borderColor: colors.border,
          borderRadius: 14, backgroundColor: colors.card,
        }}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 15, letterSpacing: 1 }}>
            {translateText('Map already in campaign')}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
            {translateText('"{0}" is already in this campaign. Updating replaces its map image, locations, and party positions.')
              .replace('{0}', () => pendingMapImport?.name || '')}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            testID="campaign-map-import-update"
            onPress={updateImportedMap}
            style={{
              padding: 13, gap: 4, borderRadius: 9, borderWidth: 1,
              borderColor: colors.primary, backgroundColor: colors.background,
            }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
              {translateText('UPDATE EXISTING MAP')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            testID="campaign-map-import-copy"
            onPress={startNamingMapCopy}
            style={{
              padding: 13, gap: 4, borderRadius: 9, borderWidth: 1,
              borderColor: colors.border, backgroundColor: colors.background,
            }}
          >
            <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
              {translateText('ADD ANOTHER COPY')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            testID="campaign-map-import-cancel"
            onPress={() => setPendingMapImport(null)}
            style={{ alignItems: 'center', padding: 10 }}
          >
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              {translateText('KEEP EXISTING MAP')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
    <Modal
      visible={!!pendingMapImport && isNamingMapCopy}
      transparent
      animationType="fade"
      onRequestClose={cancelNamingMapCopy}
    >
      <View style={{
        flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0, 0, 0, 0.68)',
      }}>
        <View style={{
          padding: 18, gap: 11, borderWidth: 1, borderColor: colors.border,
          borderRadius: 14, backgroundColor: colors.card,
        }}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 15, letterSpacing: 1 }}>
            {translateText('Name this map copy')}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
            {translateText('Choose a name that is different from the original and other campaign maps.')}
          </Text>
          <TextInput
            accessibilityLabel={translateText('Map copy name')}
            testID="campaign-map-import-copy-name"
            value={mapCopyNameDraft}
            onChangeText={setMapCopyNameDraft}
            placeholder={translateText('Map copy name')}
            maxLength={120}
            autoFocus
            style={inputStyle}
          />
          {(mapCopyNameIsTaken || mapCopyNameMatchesSource) && (
            <Text style={{ color: colors.destructive, fontSize: 11 }}>
              {translateText('Enter a name that is different from existing campaign maps.')}
            </Text>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            testID="campaign-map-import-copy-confirm"
            disabled={!mapCopyName || mapCopyNameIsTaken || mapCopyNameMatchesSource}
            onPress={confirmNamedMapCopy}
            style={{
              padding: 13, gap: 4, borderRadius: 9, borderWidth: 1,
              borderColor: colors.primary, backgroundColor: colors.background,
              opacity: !mapCopyName || mapCopyNameIsTaken || mapCopyNameMatchesSource ? 0.5 : 1,
            }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
              {translateText('ADD NAMED COPY')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            testID="campaign-map-import-copy-cancel"
            onPress={cancelNamingMapCopy}
            style={{ alignItems: 'center', padding: 10 }}
          >
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              {translateText('CANCEL')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
    </>
  );
}
