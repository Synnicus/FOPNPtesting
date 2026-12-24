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
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import type {
  CampaignCurrency,
  CampaignLootItemType,
  CampaignMap,
  CampaignMerchantShop,
  CampaignMerchantStock,
  CampaignTable,
  Character,
} from '@/context/types';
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
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import CampaignMapEditorModal from '@/components/CampaignMapEditorModal';
import CampaignMapPngExporter from '@/components/CampaignMapPngExporter';
import EncounterPresetControls from './EncounterPresetControls';
import CharacterArtManager from './CharacterArtManager';
import CustomRulesPanel from '@/components/CustomRulesPanel';
import GoogleMapImportModal from '@/components/GoogleMapImportModal';
import GoogleMapViewerModal from '@/components/GoogleMapViewerModal';
import { importFromMid } from '@/data/googleMyMapsClient';
import { mergeResync } from '@/data/googleMyMaps';
import type { GoogleMyMapData } from '@/context/types';
import { ObstacleLibraryManager } from '@/components/tactical/ObstacleLibraryManager';
import { BUILT_IN_CURRENCIES, currencyToCaps, formatCapsEquivalent, getCampaignCurrencies } from '../data/currencies';
import { BUILT_IN_BESTIARY, resolveBestiaryTemplates } from '../data/bestiary';
import { CHEMS, ALCOHOL_CONSUMABLES } from '../data/chems';
import { BUILT_IN_TOOLS } from '../data/tools';
import { PERKS } from '../data/perks';
import { TRAITS } from '../data/traits';
import {
  createSpreadsheetRow,
  createCampaignSpreadsheetFiles,
  createSpreadsheetArchive,
  SPREADSHEET_GROUPS,
  type CampaignSpreadsheetCatalogs,
} from '../data/spreadsheetExport';

type ToolTab = 'home' | 'loot' | 'encounters' | 'encounterPresets' | 'characterArt' | 'maps' | 'currencies' | 'shops' | 'spreadsheets';

const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const EMPTY_CURRENCIES: CampaignCurrency[] = [];
const EMPTY_SHOPS: CampaignMerchantShop[] = [];
const BUILT_IN_CURRENCY_IDS = new Set(BUILT_IN_CURRENCIES.map(currency => currency.id));
const stableJson = (value: unknown): string => Array.isArray(value)
  ? `[${value.map(stableJson).join(',')}]`
  : value && typeof value === 'object'
    ? `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
    : JSON.stringify(value) ?? 'undefined';

function confirmDestructive(title: string, message: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'CANCEL', style: 'cancel' },
    { text: 'DELETE', style: 'destructive', onPress: onConfirm },
  ]);
}

async function saveSpreadsheetFile(filename: string, contents: string | Uint8Array, mimeType: string, uti: string) {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const body = typeof contents === 'string'
      ? contents
      : contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength) as ArrayBuffer;
    const objectUrl = URL.createObjectURL(new Blob([body], { type: mimeType }));
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return;
  }

  const directory = new Directory(Paths.cache, 'campaign-spreadsheets');
  directory.create({ idempotent: true, intermediates: true });
  const file = new ExpoFile(directory, filename);
  file.write(contents);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Spreadsheet sharing is unavailable.');
  await Sharing.shareAsync(file.uri, { mimeType, UTI: uti });
}

export default function CampaignToolsPanel({
  visible,
  onClose,
  lootTables,
  encounterTables,
  campaignMaps,
  characters,
  onChange,
  isPlayer = false,
  assignedPlayerCharacterId,
  onRemoteShopPurchase,
}: {
  visible: boolean;
  onClose: () => void;
  lootTables: CampaignTable[];
  encounterTables: CampaignTable[];
  campaignMaps: CampaignMap[];
  characters: Character[];
  onChange: (value: { lootTables: CampaignTable[]; encounterTables: CampaignTable[]; campaignMaps: CampaignMap[] }) => void;
  isPlayer?: boolean;
  assignedPlayerCharacterId?: string;
  onRemoteShopPurchase?: (shopId: string, stockId: string, itemName: string) => Promise<void>;
}) {
  const colors = useColors();
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const customCurrencies = app.customCurrencies ?? EMPTY_CURRENCIES;
  const savedMerchantShops = app.merchantShops ?? EMPTY_SHOPS;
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
  const [showCampaignTagManager, setShowCampaignTagManager] = useState(false);
  const [lootPicker, setLootPicker] = useState<{ tableId: string; type: Exclude<CampaignLootItemType, 'caps'> } | null>(null);
  const [lootSearch, setLootSearch] = useState('');
  const [bestiarySearch, setBestiarySearch] = useState('');
  const [showLootLinks, setShowLootLinks] = useState<Record<string, boolean>>({});
  const [currencyDraft, setCurrencyDraft] = useState<CampaignCurrency[]>(() => getCampaignCurrencies(customCurrencies));
  const [currencyRateText, setCurrencyRateText] = useState<Record<string, string>>(
    Object.fromEntries(getCampaignCurrencies(customCurrencies).map(currency => [currency.id, String(currency.capsPerUnit)])),
  );
  const [shopDraft, setShopDraft] = useState<CampaignMerchantShop[]>(savedMerchantShops);
  const [shopItemPicker, setShopItemPicker] = useState<{ shopId: string; type: Exclude<CampaignLootItemType, 'caps'> } | null>(null);
  const [shopItemSearch, setShopItemSearch] = useState('');
  const [selectedShopBuyerId, setSelectedShopBuyerId] = useState<string | null>(null);
  const [exportingSpreadsheet, setExportingSpreadsheet] = useState<string | null>(null);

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
    setShowCampaignTagManager(false);
    setLootPicker(null);
    setShopItemPicker(null);
    setCurrencyDraft(getCampaignCurrencies(customCurrencies));
    setCurrencyRateText(Object.fromEntries(getCampaignCurrencies(customCurrencies).map(currency => [currency.id, String(currency.capsPerUnit)])));
    setShopDraft(savedMerchantShops);
    setScreen('home');
  }, [visible, customCurrencies, savedMerchantShops]);

  const referencedObstacleItemIds = new Set([
    ...app.tacticalBoard.obstacles,
    ...app.tacticalMaps.flatMap(map => map.board?.obstacles ?? []),
  ].map(obstacle => obstacle.libraryItemId).filter((itemId): itemId is string => !!itemId));
  for (const item of app.obstacleLibrary.items) {
    for (const prop of item.building?.gridLayout?.props ?? []) {
      referencedObstacleItemIds.add(prop.libraryItemId);
    }
  }

  const tablesFor = (kind: 'loot' | 'encounters') => kind === 'loot' ? lootTables : encounterTables;
  const openToolSection = (kind: 'loot' | 'encounters' | 'encounterPresets' | 'characterArt' | 'maps' | 'currencies' | 'shops' | 'spreadsheets') => {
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
    if (kind === 'loot' && (table.lootSettings?.capsMax ?? 0) > 0) {
      const min = Math.max(0, table.lootSettings?.capsMin ?? 0);
      const max = Math.max(min, table.lootSettings?.capsMax ?? min);
      const amount = min + Math.floor(Math.random() * (max - min + 1));
      if (amount > 0) results.push({
        entryId: `caps-${table.id}`,
        name: 'Bottle Caps',
        description: '',
        quantity: amount,
        itemType: 'caps',
      });
    }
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

  const lootCatalogItems = (type: Exclude<CampaignLootItemType, 'caps'>) => {
    if (type === 'weapon') return app.allWeapons.map(item => ({ id: item.id, name: item.name, value: item.value }));
    if (type === 'armor') return app.allArmor.map(item => ({ id: item.id, name: item.name, value: item.value }));
    if (type === 'ammo') return app.allAmmo.map(item => ({ id: item.id, name: item.name, value: item.value }));
    if (type === 'tool') {
      return [...BUILT_IN_TOOLS, ...app.customTools].map(item => ({ id: item.id, name: item.name, value: item.value }));
    }
    if (type === 'consumable') {
      return [
        ...CHEMS,
        ...ALCOHOL_CONSUMABLES,
        ...app.customConsumables,
       ].map(item => ({ id: item.id, name: item.name, value: item.value }));
    }
    return getCampaignCurrencies(customCurrencies)
      .filter(item => item.id !== 'caps')
      .map(item => ({ id: item.id, name: item.name, value: item.capsPerUnit }));
  };

  const addCatalogLootItem = (
    tableId: string,
    type: Exclude<CampaignLootItemType, 'caps'>,
    itemId: string,
  ) => {
    const table = lootTables.find(item => item.id === tableId);
    const item = lootCatalogItems(type).find(candidate => candidate.id === itemId);
    if (!table || !item) return;
    updateTable('loot', {
      ...table,
      entries: [...table.entries, {
        id: id(),
        name: item.name,
        description: '',
        weight: 1,
        quantityMin: 1,
        quantityMax: 1,
        itemType: type,
        itemId,
      }],
    });
    setLootPicker(null);
    setLootSearch('');
  };

  const updateLootSettings = (table: CampaignTable, patch: Partial<NonNullable<CampaignTable['lootSettings']>>) => {
    updateTable('loot', {
      ...table,
      lootSettings: { ...table.lootSettings, ...patch },
    });
  };

  const bestiaryTemplates = resolveBestiaryTemplates(
    BUILT_IN_BESTIARY,
    app.builtInBestiaryOverrides ?? [],
    app.removedBuiltInBestiaryTemplateIds ?? [],
    app.customBestiaryTemplates ?? [],
  );

  const renderEnemyLootSettings = (table: CampaignTable) => (
    <View style={{ gap: 7, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.secondary }}>
      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1 }}>AUTOMATED ENEMY LOOT</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 14 }}>
        Typed catalog entries use their table weights. Equipped gear and matching firearm ammunition are extracted separately.
      </Text>
      {([
        ['includeWornGear', 'Extract equipped weapons and armor'],
        ['includeMatchingAmmo', 'Add ammo for equipped firearms'],
      ] as const).map(([key, label]) => (
        <TouchableOpacity
          key={key}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: table.lootSettings?.[key] === true }}
          testID={`loot-settings-${table.id}-${key}`}
          onPress={() => updateLootSettings(table, { [key]: table.lootSettings?.[key] !== true })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 }}
        >
          <Feather name={table.lootSettings?.[key] ? 'check-square' : 'square'} size={16} color={table.lootSettings?.[key] ? colors.primary : colors.mutedForeground} />
          <Text style={{ color: colors.foreground, fontSize: 10, flex: 1 }}>{label}</Text>
        </TouchableOpacity>
      ))}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([
          ['capsMin', 'CAPS MIN'],
          ['capsMax', 'CAPS MAX'],
        ] as const).map(([key, label]) => (
          <View key={key} style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              keyboardType="number-pad"
              value={String(table.lootSettings?.[key] ?? 0)}
              onChangeText={value => {
                const next = Math.max(0, Math.min(1_000_000, Number.parseInt(value, 10) || 0));
                const capsMin = key === 'capsMin' ? next : table.lootSettings?.capsMin ?? 0;
                const capsMax = key === 'capsMax' ? Math.max(capsMin, next) : Math.max(next, table.lootSettings?.capsMax ?? next);
                updateLootSettings(table, { capsMin, capsMax });
              }}
              style={inputStyle}
            />
          </View>
        ))}
      </View>
      {table.lootSettings?.includeWornGear ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([
            ['conditionMinPercent', 'CONDITION MIN %'],
            ['conditionMaxPercent', 'CONDITION MAX %'],
          ] as const).map(([key, label]) => (
            <View key={key} style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>{label}</Text>
              <TextInput
                accessibilityLabel={label}
                keyboardType="number-pad"
                value={String(table.lootSettings?.[key] ?? (key === 'conditionMinPercent' ? 25 : 85))}
                onChangeText={value => {
                  const next = Math.max(0, Math.min(100, Number.parseInt(value, 10) || 0));
                  const conditionMinPercent = key === 'conditionMinPercent'
                    ? next
                    : table.lootSettings?.conditionMinPercent ?? 25;
                  const conditionMaxPercent = key === 'conditionMaxPercent'
                    ? Math.max(conditionMinPercent, next)
                    : Math.max(next, table.lootSettings?.conditionMaxPercent ?? next);
                  updateLootSettings(table, { conditionMinPercent, conditionMaxPercent });
                }}
                style={inputStyle}
              />
            </View>
          ))}
        </View>
      ) : null}
      <TouchableOpacity
        accessibilityRole="button"
        testID={`loot-links-toggle-${table.id}`}
        onPress={() => setShowLootLinks(current => ({ ...current, [table.id]: !current[table.id] }))}
        style={buttonStyle}
      >
        <Feather name="users" size={14} color={colors.primary} />
        <Text style={[{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }, buttonTextStyle]}>
          LINK BESTIARY PROFILES · {table.lootSettings?.linkedBestiaryTemplateIds?.length ?? 0}
        </Text>
      </TouchableOpacity>
      {showLootLinks[table.id] ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
            Raider, Super Mutant/Nightkin, and Ghoul names auto-match unless a profile is explicitly linked.
          </Text>
          <TextInput
            accessibilityLabel="Search Bestiary profiles"
            value={bestiarySearch}
            onChangeText={setBestiarySearch}
            placeholder="Search Bestiary profiles"
            style={inputStyle}
          />
          {bestiaryTemplates
            .filter(template => template.name.toLocaleLowerCase().includes(bestiarySearch.trim().toLocaleLowerCase()))
            .map(template => {
              const linked = table.lootSettings?.linkedBestiaryTemplateIds?.includes(template.id) ?? false;
              return (
                <TouchableOpacity
                  key={template.id}
                  testID={`loot-link-${table.id}-${template.id}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: linked }}
                  onPress={() => {
                    const ids = new Set(table.lootSettings?.linkedBestiaryTemplateIds ?? []);
                    if (linked) ids.delete(template.id);
                    else ids.add(template.id);
                    updateLootSettings(table, { linkedBestiaryTemplateIds: [...ids] });
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 5 }}
                >
                  <Feather name={linked ? 'check-square' : 'square'} size={14} color={linked ? colors.primary : colors.mutedForeground} />
                  <Text style={{ color: colors.foreground, fontSize: 9 }}>{template.name}</Text>
                </TouchableOpacity>
              );
            })}
        </View>
      ) : null}
    </View>
  );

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
            {renderEnemyLootSettings(table)}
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
              editable={kind !== 'loot' || entry.itemType === undefined}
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
            <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>
              {entry.itemType
                ? `CATALOG ITEM · ${entry.itemType.toUpperCase()}${entry.itemType === 'currency' && entry.itemId
                  ? ` · ≈ ${formatCapsEquivalent(currencyToCaps(entry.quantityMin ?? 1, entry.itemId, customCurrencies) ?? 0)}`
                  : ''}`
                : 'MANUAL TEXT ONLY · not included in automated enemy loot'}
            </Text>
          ) : null}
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
      {kind === 'loot' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {([
            ['weapon', 'WEAPON'],
            ['armor', 'ARMOR'],
            ['ammo', 'AMMO'],
            ['consumable', 'CONSUMABLE'],
            ['tool', 'TOOL'],
            ['currency', 'CURRENCY'],
          ] as const).map(([type, label]) => (
            <TouchableOpacity
              key={type}
              accessibilityRole="button"
              testID={`loot-add-catalog-${table.id}-${type}`}
              onPress={() => {
                setLootSearch('');
                setLootPicker({ tableId: table.id, type });
              }}
              style={buttonStyle}
            >
              <Feather name="plus" size={13} color={colors.primary} />
              <Text style={[{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }, buttonTextStyle]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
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
      )}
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
              disabled={!table.entries.length && !(kind === 'loot' && (table.lootSettings?.capsMax ?? 0) > 0)}
              onPress={() => rollTable(table, kind)}
              style={[buttonStyle, { flex: 1, opacity: table.entries.length || (kind === 'loot' && (table.lootSettings?.capsMax ?? 0) > 0) ? 1 : 0.45 }]}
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
                {result.itemType === 'currency' && result.itemId ? (() => {
                  const equivalent = currencyToCaps(result.quantity, result.itemId, customCurrencies);
                  return equivalent === null ? null : (
                    <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>≈ {formatCapsEquivalent(equivalent)}</Text>
                  );
                })() : null}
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

  const updateCurrencyDraft = (currencyId: string, patch: Partial<CampaignCurrency>) => {
    setCurrencyDraft(current => current.map(currency => currency.id === currencyId
      ? { ...currency, ...patch }
      : currency));
  };

  const addCurrencyDraft = () => {
    const currencyId = `custom-currency-${id()}`;
    setCurrencyDraft(current => [...current, {
      id: currencyId,
      name: '',
      capsPerUnit: 1,
    }]);
    setCurrencyRateText(current => ({ ...current, [currencyId]: '1' }));
  };

  const saveCurrencyDraft = () => {
    const currencies = currencyDraft.map(currency => ({
      ...currency,
      capsPerUnit: currency.id === 'caps'
        ? 1
        : Number(currencyRateText[currency.id] ?? currency.capsPerUnit),
    }));
    if (currencies.some(currency => !currency.name.trim() || currency.name.length > 80
      || !Number.isFinite(currency.capsPerUnit) || currency.capsPerUnit <= 0)) {
      Alert.alert('Invalid conversion rate', 'Every custom currency needs a value greater than zero Caps per unit.');
      return;
    }
    app.saveCampaignCurrencies(currencies);
    Alert.alert('Currencies saved', 'The campaign currency list and conversion rates were saved.');
  };

  const resetCurrencyDefaults = () => {
    const preservedCustom = currencyDraft.filter(currency => !BUILT_IN_CURRENCY_IDS.has(currency.id));
    const reset = [...BUILT_IN_CURRENCIES, ...preservedCustom];
    setCurrencyDraft(reset);
    setCurrencyRateText(Object.fromEntries(reset.map(currency => [currency.id, String(currency.capsPerUnit)])));
  };

  const removeCurrencyDraft = (currencyId: string) => {
    const inInventory = characters.some(character =>
      character.inventoryItems?.some(item => item.category === 'currency' && item.itemId === currencyId));
    const inLootTable = lootTables.some(table =>
      table.entries.some(entry => entry.itemType === 'currency' && entry.itemId === currencyId));
    const inShop = [...savedMerchantShops, ...shopDraft].some(shop =>
      shop.stock.some(stock => stock.currencyId === currencyId));
    const inPendingLoot = (app.pendingLoot ?? []).some(batch =>
      batch.drops.some(drop => drop.currencyId === currencyId));
    if (inInventory || inLootTable || inShop || inPendingLoot) {
      Alert.alert(
        'Currency is in use',
        'Remove it from inventories, loot tables, shops, and unclaimed loot before deleting its conversion rate.',
      );
      return;
    }
    setCurrencyDraft(current => current.filter(item => item.id !== currencyId));
    setCurrencyRateText(current => {
      const next = { ...current };
      delete next[currencyId];
      return next;
    });
  };

  const addMerchantShop = () => {
    const shop: CampaignMerchantShop = {
      id: id(),
      name: translateText('New Merchant'),
      ownerName: '',
      barterSkill: 0,
      capsReserve: 0,
      currencyReserves: {},
      stock: [],
    };
    setShopDraft(current => [...current, shop]);
  };

  const chooseMerchantPortrait = async (shopId: string) => {
    try {
      const ImagePicker = await import('expo-image-picker');
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Photo access required', 'Allow access to choose a merchant portrait.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.55,
        base64: true,
      });
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset?.base64) return;
      const mime = asset.mimeType === 'image/png' || asset.mimeType === 'image/webp' || asset.mimeType === 'image/jpeg'
        ? asset.mimeType
        : null;
      if (!mime) {
        Alert.alert('Unsupported image', 'Choose a PNG, JPEG, or WebP portrait.');
        return;
      }
      const dataUri = `data:${mime};base64,${asset.base64}`;
      if (dataUri.length > 1_500_000) {
        Alert.alert('Portrait too large', 'Choose a smaller square portrait image.');
        return;
      }
      updateMerchantShop(shopId, current => ({ ...current, portraitDataUri: dataUri }));
    } catch (error) {
      Alert.alert('Portrait unavailable', error instanceof Error ? error.message : 'Could not load the image.');
    }
  };

  const updateMerchantShop = (shopId: string, update: (shop: CampaignMerchantShop) => CampaignMerchantShop) => {
    setShopDraft(current => current.map(shop => shop.id === shopId ? update(shop) : shop));
  };

  const addCatalogShopItem = (
    shopId: string,
    type: Exclude<CampaignLootItemType, 'caps'>,
    itemId: string,
  ) => {
    const item = lootCatalogItems(type).find(candidate => candidate.id === itemId);
    if (!item) return;
    updateMerchantShop(shopId, shop => ({
      ...shop,
      stock: [...shop.stock, {
        id: id(),
        itemType: type,
        itemId,
        quantity: 1,
         price: Math.max(0, item.value ?? 0),
        currencyId: 'caps',
      }],
    }));
    setShopItemPicker(null);
    setShopItemSearch('');
  };

  const merchantItemName = (stock: CampaignMerchantStock) =>
    lootCatalogItems(stock.itemType).find(item => item.id === stock.itemId)?.name ?? stock.itemId;

  const saveMerchantDraft = () => {
    const availableCurrencyIds = new Set(getCampaignCurrencies(customCurrencies).map(currency => currency.id));
    const hasInvalidStock = shopDraft.some(shop => shop.stock.some(stock =>
      !Number.isSafeInteger(stock.quantity) || stock.quantity < 0
      || !Number.isSafeInteger(stock.price) || stock.price < 0
      || !availableCurrencyIds.has(stock.currencyId)
      || !lootCatalogItems(stock.itemType).some(item => item.id === stock.itemId)));
    if (hasInvalidStock) {
      Alert.alert('Invalid merchant stock', 'Check each stock quantity, catalog item, price, and currency before saving.');
      return;
    }
    app.saveCampaignMerchantShops(shopDraft);
    Alert.alert('Merchant shops saved', 'Shop stock and prices were saved to this campaign.');
  };

  const buyMerchantStock = async (shop: CampaignMerchantShop, stock: CampaignMerchantStock) => {
    const buyerId = isPlayer
      ? assignedPlayerCharacterId
      : selectedShopBuyerId ?? characters.find(character => character.type === 'pc' && !character.inStorage)?.id;
    if (!buyerId) {
      Alert.alert('No character selected', 'Choose an active player character before making a purchase.');
      return;
    }
    if (isPlayer) {
      try {
        if (!onRemoteShopPurchase) throw new Error('Online purchases are unavailable in this session.');
        await onRemoteShopPurchase(shop.id, stock.id, merchantItemName(stock));
      } catch (error) {
        Alert.alert('Purchase failed', error instanceof Error ? error.message : 'The host could not process this purchase.');
      }
      return;
    }
    if (!app.purchaseMerchantStock(buyerId, shop.id, stock.id, 1)) {
      Alert.alert('Purchase failed', 'The shop may be out of stock or the character may not have enough currency.');
    }
  };

  const renderCurrenciesWorkspace = () => (
    <View style={{ gap: 10 }} testID="campaign-tool-workspace-currencies">
      <View style={panelStyle}>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
          Caps remains fixed at 1:1; edit built-in and custom currency names and rates for this campaign.
        </Text>
      </View>
      {currencyDraft.map(currency => (
        <View key={currency.id} style={[panelStyle, { gap: 7 }]} testID={`campaign-currency-${currency.id}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Currency Name</Text>
            {BUILT_IN_CURRENCY_IDS.has(currency.id)
              ? <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Built-in</Text>
              : null}
            {!isPlayer && !BUILT_IN_CURRENCY_IDS.has(currency.id) ? <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Remove ${currency.name}`}
              onPress={() => removeCurrencyDraft(currency.id)}
              style={buttonStyle}
            >
              <Feather name="trash-2" size={14} color={colors.destructive} />
            </TouchableOpacity> : null}
          </View>
          <TextInput
            accessibilityLabel="Currency Name"
            editable={!isPlayer}
            value={currency.name}
            onChangeText={name => updateCurrencyDraft(currency.id, { name })}
      placeholder="Currency Name"
            style={inputStyle}
          />
          <View style={{ gap: 5 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Caps per unit</Text>
            <TextInput
              accessibilityLabel={`Caps conversion rate for ${currency.name}`}
              editable={!isPlayer && currency.id !== 'caps'}
              value={currency.id === 'caps' ? '1' : currencyRateText[currency.id] ?? String(currency.capsPerUnit)}
              onChangeText={value => setCurrencyRateText(current => ({ ...current, [currency.id]: value }))}
              keyboardType="decimal-pad"
              style={[inputStyle, { flex: 1 }]}
            />
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
            {currency.id === 'caps' || Number(currencyRateText[currency.id] ?? currency.capsPerUnit) > 0
              ? `1 ${currency.name || 'unit'} = ${formatCapsEquivalent(currency.id === 'caps' ? 1 : Number(currencyRateText[currency.id] ?? currency.capsPerUnit))}`
              : 'Enter a rate greater than zero'}
          </Text>
        </View>
      ))}
      {!isPlayer ? <View style={{ flexDirection: 'row', gap: 7 }}>
        <TouchableOpacity accessibilityRole="button" testID="campaign-currency-reset-defaults" onPress={resetCurrencyDefaults} style={[buttonStyle, { flex: 1 }]}>
          <Feather name="rotate-ccw" size={14} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }, buttonTextStyle]}>RESET DEFAULTS</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" testID="campaign-currency-add" onPress={addCurrencyDraft} style={[buttonStyle, { flex: 1 }]}>
          <Feather name="plus" size={14} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }, buttonTextStyle]}>ADD CURRENCY</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" testID="campaign-currency-save" onPress={saveCurrencyDraft} style={[buttonStyle, { flex: 1 }]}>
          <Feather name="save" size={14} color={colors.primary} />
          <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }, buttonTextStyle]}>SAVE CURRENCIES</Text>
        </TouchableOpacity>
      </View> : null}
    </View>
  );

  const campaignSpreadsheetCatalogs = (): CampaignSpreadsheetCatalogs => {
    const bestiary = resolveBestiaryTemplates(
      BUILT_IN_BESTIARY,
      app.builtInBestiaryOverrides,
      app.removedBuiltInBestiaryTemplateIds,
      app.customBestiaryTemplates,
    );
    return {
      weapons: app.allWeapons.map(weapon => createSpreadsheetRow(
        weapon.isCustom ? 'Campaign custom' : 'Built-in Manual',
        weapon,
        true,
      )),
      armor: app.allArmor.map(armor => createSpreadsheetRow(
        armor.isCustom ? 'Campaign custom' : 'Built-in Manual',
        armor,
        true,
      )),
      ammunition: app.allAmmo.map(ammo => createSpreadsheetRow(
        ammo.isCustom ? 'Campaign custom' : 'Built-in Manual',
        ammo,
        true,
      )),
      chemsAndConsumables: [
        ...CHEMS.map(item => createSpreadsheetRow('Built-in Manual', item, true)),
        ...ALCOHOL_CONSUMABLES.map(item => createSpreadsheetRow('Built-in Manual', item, true)),
        ...app.customConsumables.map(item => createSpreadsheetRow('Campaign custom', item, true)),
      ],
      perksAndTraits: [
        ...PERKS.map(item => createSpreadsheetRow('Built-in Manual', item)),
        ...TRAITS.map(item => createSpreadsheetRow('Built-in Manual', item)),
        ...app.customPerks.map(item => createSpreadsheetRow('Campaign custom', item)),
      ],
      bestiaryAndNpcs: [
        ...bestiary.map(template => createSpreadsheetRow(
          app.customBestiaryTemplates.some(item => item.id === template.id)
            ? 'Campaign custom'
            : app.builtInBestiaryOverrides.some(item => item.id === template.id)
              ? 'Campaign override'
              : 'Built-in Manual',
          template,
        )),
        ...app.characters
          .filter(character => character.type === 'npc' && !character.vehicle && !character.combatDevice)
          .map(character => createSpreadsheetRow('Campaign NPC', character)),
      ],
      vehicles: app.allVehicles.map(vehicle => createSpreadsheetRow(
        vehicle.isCustom ? 'Campaign custom' : 'Built-in Manual',
        vehicle,
      )),
    };
  };

  const exportSpreadsheet = async (groupId: string) => {
    setExportingSpreadsheet(groupId);
    try {
      const files = createCampaignSpreadsheetFiles(campaignSpreadsheetCatalogs());
      const file = files.find(candidate => candidate.id === groupId);
      if (!file) throw new Error('Spreadsheet category is unavailable.');
      await saveSpreadsheetFile(file.filename, file.csv, 'text/csv;charset=utf-8', 'public.comma-separated-values-text');
    } catch {
      Alert.alert('Spreadsheet export failed', 'The requested spreadsheet could not be created.');
    } finally {
      setExportingSpreadsheet(null);
    }
  };

  const exportAllSpreadsheets = async () => {
    setExportingSpreadsheet('all');
    try {
      const files = createCampaignSpreadsheetFiles(campaignSpreadsheetCatalogs());
      const archive = createSpreadsheetArchive(files);
      await saveSpreadsheetFile('fallout-pnp-campaign-spreadsheets.zip', archive, 'application/zip', 'public.zip-archive');
    } catch {
      Alert.alert('Spreadsheet export failed', 'The requested spreadsheet could not be created.');
    } finally {
      setExportingSpreadsheet(null);
    }
  };

  const renderSpreadsheetWorkspace = () => {
    const files = createCampaignSpreadsheetFiles(campaignSpreadsheetCatalogs());
    return (
    <View style={{ gap: 10 }} testID="campaign-tool-workspace-spreadsheets">
      <View style={panelStyle}>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
          Download current CSVs from the built-in manual tables and this campaign’s custom catalogs.
        </Text>
      </View>
      {SPREADSHEET_GROUPS.map(group => {
        const busy = exportingSpreadsheet === group.id || exportingSpreadsheet === 'all';
        return (
          <TouchableOpacity
            key={group.id}
            accessibilityRole="button"
            accessibilityLabel={group.titleKey}
            testID={`campaign-spreadsheet-${group.id}`}
            disabled={exportingSpreadsheet !== null}
            onPress={() => void exportSpreadsheet(group.id)}
            style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12, opacity: busy ? 0.65 : 1 }]}
          >
            <View style={{
              width: 40, height: 40, borderRadius: 8, backgroundColor: colors.secondary,
              borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
            }}>
              <Feather name="download" size={17} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.7 }}>
                {group.titleKey}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                {`${files.find(file => file.id === group.id)?.rowCount ?? 0} rows · CSV`}
              </Text>
            </View>
            <Feather name="download-cloud" size={17} color={colors.primary} />
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="DOWNLOAD ALL"
        testID="campaign-spreadsheet-download-all"
        disabled={exportingSpreadsheet !== null}
        onPress={() => void exportAllSpreadsheets()}
        style={[panelStyle, {
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
          backgroundColor: colors.secondary, opacity: exportingSpreadsheet !== null ? 0.65 : 1,
        }]}
      >
        <Feather name={exportingSpreadsheet === 'all' ? 'loader' : 'archive'} size={16} color={colors.primary} />
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.8 }}>
          {exportingSpreadsheet === 'all' ? 'Preparing spreadsheet…' : 'DOWNLOAD ALL'}
        </Text>
      </TouchableOpacity>
    </View>
    );
  };

  const renderMerchantWorkspace = () => {
    const shops = isPlayer ? savedMerchantShops : shopDraft;
    const buyerCandidates = isPlayer
      ? characters.filter(character => character.id === assignedPlayerCharacterId)
      : characters.filter(character => character.type === 'pc' && !character.inStorage && !character.vehicle);
    const buyer = isPlayer
      ? buyerCandidates[0]
      : buyerCandidates.find(character => character.id === selectedShopBuyerId) ?? buyerCandidates[0];
    const shopIsSaved = (shop: CampaignMerchantShop) => {
      const saved = savedMerchantShops.find(candidate => candidate.id === shop.id);
      return !!saved
        && saved.name === shop.name
        && (saved.ownerName ?? '') === (shop.ownerName ?? '')
        && (saved.portraitDataUri ?? '') === (shop.portraitDataUri ?? '')
        && (saved.barterSkill ?? 0) === (shop.barterSkill ?? 0)
        && (saved.capsReserve ?? 0) === (shop.capsReserve ?? 0)
        && stableJson(saved.currencyReserves ?? {}) === stableJson(shop.currencyReserves ?? {})
        && stableJson(saved.stock) === stableJson(shop.stock);
    };
    return (
      <View style={{ gap: 10 }} testID="campaign-tool-workspace-shops">
        <View style={panelStyle}>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
            Buy and sell catalog items. Prices use the selected currency, and every price shows its Caps equivalent.
          </Text>
          {buyer ? (
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, marginTop: 6 }}>
              BUYER: {buyer.name}
            </Text>
          ) : null}
          {!isPlayer && buyerCandidates.length > 1 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
              {buyerCandidates.map(character => (
                <TouchableOpacity
                  key={character.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: (buyer?.id ?? buyerCandidates[0]?.id) === character.id }}
                  onPress={() => setSelectedShopBuyerId(character.id)}
                  style={[buttonStyle, (buyer?.id ?? buyerCandidates[0]?.id) === character.id ? { borderColor: colors.primary } : null]}
                >
                  <Text style={{ color: colors.primary, fontSize: 9 }}>{character.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
        {!isPlayer ? (
          <View style={{ flexDirection: 'row', gap: 7 }}>
            <TouchableOpacity accessibilityRole="button" testID="campaign-shop-add" onPress={addMerchantShop} style={[buttonStyle, { flex: 1 }]}>
              <Feather name="plus" size={14} color={colors.primary} />
              <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }, buttonTextStyle]}>ADD MERCHANT</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" testID="campaign-shop-save" onPress={saveMerchantDraft} style={[buttonStyle, { flex: 1 }]}>
              <Feather name="save" size={14} color={colors.primary} />
              <Text style={[{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }, buttonTextStyle]}>SAVE SHOPS</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {shops.map(shop => (
          <View key={shop.id} style={[panelStyle, { gap: 8 }]} testID={`campaign-shop-${shop.id}`}>
            {!isPlayer ? (
              <View style={{ gap: 5 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Shop Name</Text>
                <View style={{ flexDirection: 'row', gap: 7 }}>
                <TextInput
                  accessibilityLabel="Shop Name"
                  value={shop.name}
                  onChangeText={name => updateMerchantShop(shop.id, current => ({ ...current, name }))}
                  style={[inputStyle, { flex: 1 }]}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${shop.name}`}
                  onPress={() => setShopDraft(current => current.filter(item => item.id !== shop.id))}
                  style={buttonStyle}
                >
                  <Feather name="trash-2" size={14} color={colors.destructive} />
                </TouchableOpacity>
                </View>
              </View>
            ) : (
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{shop.name}</Text>
            )}
            {!isPlayer ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  {shop.portraitDataUri ? <Image source={{ uri: shop.portraitDataUri }} style={{ width: 38, height: 38, borderRadius: 19 }} /> : null}
                  <TouchableOpacity accessibilityRole="button" onPress={() => void chooseMerchantPortrait(shop.id)} style={buttonStyle}>
                    <Feather name="image" size={13} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>{shop.portraitDataUri ? 'CHANGE PORTRAIT' : 'ADD PORTRAIT'}</Text>
                  </TouchableOpacity>
                  {shop.portraitDataUri ? (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove ${shop.name} portrait`} onPress={() => updateMerchantShop(shop.id, current => ({ ...current, portraitDataUri: undefined }))} style={buttonStyle}>
                      <Feather name="x" size={13} color={colors.destructive} />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  <View style={{ flex: 1, minWidth: 130, gap: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Owner Name</Text>
                    <TextInput
                      accessibilityLabel="Owner Name"
                      value={shop.ownerName ?? ''}
                      onChangeText={ownerName => updateMerchantShop(shop.id, current => ({ ...current, ownerName }))}
                      style={inputStyle}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 130, gap: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Merchant Barter Skill (%)</Text>
                    <TextInput
                      accessibilityLabel="Merchant Barter Skill (%)"
                      value={String(shop.barterSkill ?? 0)}
                      onChangeText={value => updateMerchantShop(shop.id, current => ({ ...current, barterSkill: Math.max(0, Math.min(300, Number.parseInt(value, 10) || 0)) }))}
                      keyboardType="number-pad"
                      style={inputStyle}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 130, gap: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>Merchant Caps Reserve</Text>
                    <TextInput
                      accessibilityLabel="Merchant Caps Reserve"
                      value={String(shop.capsReserve ?? 0)}
                      onChangeText={value => updateMerchantShop(shop.id, current => ({ ...current, capsReserve: Math.max(0, Math.min(1_000_000_000, Number.parseInt(value, 10) || 0)) }))}
                      keyboardType="number-pad"
                      style={inputStyle}
                    />
                  </View>
                </View>
                {getCampaignCurrencies(customCurrencies).filter(currency => currency.id !== 'caps').map(currency => (
                  <View key={currency.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 9 }}>{currency.name} <Text>Reserve</Text></Text>
                    <TextInput
                      accessibilityLabel={`${currency.name} reserve`}
                      value={String(shop.currencyReserves?.[currency.id] ?? 0)}
                      onChangeText={value => updateMerchantShop(shop.id, current => ({
                        ...current,
                        currencyReserves: { ...(current.currencyReserves ?? {}), [currency.id]: Math.max(0, Math.min(1_000_000_000, Number.parseInt(value, 10) || 0)) },
                      }))}
                      keyboardType="number-pad"
                      style={[inputStyle, { width: 100 }]}
                    />
                  </View>
                ))}
              </>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {shop.portraitDataUri ? <Image source={{ uri: shop.portraitDataUri }} style={{ width: 36, height: 36, borderRadius: 18 }} /> : null}
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                  {shop.ownerName ? `${shop.ownerName} · ` : ''}Barter {shop.barterSkill ?? 0}
                </Text>
              </View>
            )}
            {!isPlayer && multiplayer?.role === 'host' ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  testID={`campaign-shop-barter-local-${shop.id}`}
                  accessibilityRole="button"
                  disabled={!buyer || !shopIsSaved(shop)}
                  onPress={() => buyer && multiplayer.openMerchantBarter(shop.id, buyer.id, false)}
                  style={[buttonStyle, { flex: 1, opacity: buyer && shopIsSaved(shop) ? 1 : 0.45 }]}
                >
                  <Feather name="repeat" size={13} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>OPEN BARTER LOCALLY</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`campaign-shop-barter-player-${shop.id}`}
                  accessibilityRole="button"
                  disabled={!buyer || !shopIsSaved(shop) || !Object.values(multiplayer.assignments).includes(buyer.id)}
                  onPress={() => buyer && multiplayer.openMerchantBarter(shop.id, buyer.id, true)}
                  style={[buttonStyle, { flex: 1, opacity: buyer && shopIsSaved(shop) && Object.values(multiplayer.assignments).includes(buyer.id) ? 1 : 0.45 }]}
                >
                  <Feather name="send" size={13} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>PUSH BARTER TO PLAYER</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {shop.stock.map(stock => {
              const equivalent = currencyToCaps(stock.price, stock.currencyId, customCurrencies);
              return (
                <View key={stock.id} style={{ padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 6, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{merchantItemName(stock)}</Text>
                       <Text style={{ color: colors.mutedForeground, fontSize: 9 }}><Text>In stock</Text>: {stock.quantity}</Text>
                    </View>
                    {!isPlayer ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${merchantItemName(stock)} from stock`}
                        onPress={() => updateMerchantShop(shop.id, current => ({
                          ...current,
                          stock: current.stock.filter(item => item.id !== stock.id),
                        }))}
                        style={buttonStyle}
                      >
                        <Feather name="x" size={14} color={colors.destructive} />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        accessibilityRole="button"
                        testID={`campaign-shop-buy-${shop.id}-${stock.id}`}
                        disabled={stock.quantity < 1 || !buyer}
                        onPress={() => void buyMerchantStock(shop, stock)}
                        style={[buttonStyle, { opacity: stock.quantity < 1 || !buyer ? 0.45 : 1 }]}
                      >
                        <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>BUY 1</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {!isPlayer ? (
                    <>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <View style={{ flex: 1, minWidth: 105, gap: 4 }}>
                          <Text style={{ color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Unit Price</Text>
                        <TextInput
                          accessibilityLabel={`Price for ${merchantItemName(stock)}`}
                          value={String(stock.price)}
                          onChangeText={value => updateMerchantShop(shop.id, current => ({
                            ...current,
                            stock: current.stock.map(item => item.id === stock.id ? { ...item, price: Number(value) } : item),
                          }))}
                          keyboardType="number-pad"
                          style={inputStyle}
                        />
                        </View>
                        <View style={{ flex: 1, minWidth: 105, gap: 4 }}>
                          <Text style={{ color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Stock Quantity</Text>
                        <TextInput
                          accessibilityLabel={`Quantity in stock for ${merchantItemName(stock)}`}
                          value={String(stock.quantity)}
                          onChangeText={value => updateMerchantShop(shop.id, current => ({
                            ...current,
                            stock: current.stock.map(item => item.id === stock.id ? { ...item, quantity: Number.parseInt(value, 10) || 0 } : item),
                          }))}
                          keyboardType="number-pad"
                          style={inputStyle}
                        />
                        </View>
                        <View style={{ flex: 1, minWidth: 90, gap: 4 }}>
                          <Text style={{ color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Condition (%)</Text>
                        <TextInput
                          accessibilityLabel={`Condition for ${merchantItemName(stock)}`}
                          value={String(stock.conditionPercent ?? 100)}
                          onChangeText={value => updateMerchantShop(shop.id, current => ({
                            ...current,
                            stock: current.stock.map(item => item.id === stock.id ? { ...item, conditionPercent: Math.max(0, Math.min(100, Number.parseInt(value, 10) || 0)) } : item),
                          }))}
                          keyboardType="number-pad"
                          style={[inputStyle, { width: 74 }]}
                        />
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                        <Text style={{ width: '100%', color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Price Currency</Text>
                        {getCampaignCurrencies(customCurrencies).map(currency => (
                          <TouchableOpacity
                            key={currency.id}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: stock.currencyId === currency.id }}
                            onPress={() => updateMerchantShop(shop.id, current => ({
                              ...current,
                              stock: current.stock.map(item => item.id === stock.id ? { ...item, currencyId: currency.id } : item),
                            }))}
                            style={[buttonStyle, stock.currencyId === currency.id ? { borderColor: colors.primary } : null]}
                          >
                            <Text style={{ color: colors.primary, fontSize: 8 }}>{currency.name}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : null}
                  {equivalent !== null ? (
                    <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                      {stock.price} {getCampaignCurrencies(customCurrencies).find(item => item.id === stock.currencyId)?.name ?? stock.currencyId} · ≈ {formatCapsEquivalent(equivalent)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            {!isPlayer ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                {([
                  ['weapon', 'WEAPON'],
                  ['armor', 'ARMOR'],
                  ['ammo', 'AMMO'],
                  ['consumable', 'SUPPLY'],
                  ['tool', 'TOOL'],
                  ['currency', 'CURRENCY'],
                ] as const).map(([type, label]) => (
                  <TouchableOpacity
                    key={type}
                    accessibilityRole="button"
                    onPress={() => {
                      setShopItemSearch('');
                      setShopItemPicker({ shopId: shop.id, type });
                    }}
                    style={buttonStyle}
                  >
                    <Feather name="plus" size={12} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        ))}
        {shops.length === 0 ? (
          <View style={[panelStyle, { alignItems: 'center', paddingVertical: 20 }]}>
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
              {isPlayer ? 'The GM has not added any merchant shops yet.' : 'Add a merchant and stock it from the campaign catalogs.'}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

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
                        : screen === 'currencies'
                          ? 'CURRENCIES'
                          : screen === 'shops'
                            ? 'MERCHANT SHOPS'
                            : screen === 'spreadsheets'
                              ? 'SPREADSHEETS'
                            : 'MAPS'}
            </Text>
            {screen !== 'maps' && screen !== 'encounterPresets' && screen !== 'characterArt' && screen !== 'spreadsheets' ? (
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
        <KeyboardAwareScrollViewCompat
          keyboardShouldPersistTaps="handled"
          bottomOffset={20}
          contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 10 }}
        >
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
                { kind: 'currencies' as const, title: 'CURRENCIES', detail: `${getCampaignCurrencies(customCurrencies).length} available · custom conversions`, icon: 'dollar-sign' as const },
                { kind: 'shops' as const, title: 'MERCHANT SHOPS', detail: `${savedMerchantShops.length} campaign shops · manage stock and barter`, icon: 'shopping-cart' as const },
                {
                  kind: 'spreadsheets' as const,
                  title: 'SPREADSHEETS',
                  detail: 'Download current CSVs from the built-in manual tables and this campaign’s custom catalogs.',
                  icon: 'download-cloud' as const,
                },
              ]).map(item => (
                <TouchableOpacity
                  key={item.kind}
                  accessibilityRole="button"
                  testID={`campaign-tools-open-${item.kind}`}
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
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>{item.title}</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{item.detail}</Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={colors.primary} />
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Manage Campaign Tags"
                testID="campaign-manage-tags-open"
                onPress={() => setShowCampaignTagManager(true)}
                style={[panelStyle, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}
              >
                <View style={{
                  width: 42, height: 42, borderRadius: 9, backgroundColor: colors.secondary,
                  borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
                }}>
                  <Feather name="tag" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                    MANAGE CAMPAIGN TAGS
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                    Review campaign equipment and chem tags
                  </Text>
                </View>
                <Feather name="chevron-right" size={17} color={colors.primary} />
              </TouchableOpacity>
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
          ) : screen === 'currencies' ? (
            renderCurrenciesWorkspace()
          ) : screen === 'shops' ? (
            renderMerchantWorkspace()
          ) : screen === 'spreadsheets' ? (
            renderSpreadsheetWorkspace()
          ) : renderMapsWorkspace()}
        </KeyboardAwareScrollViewCompat>
      </View>
      <AppTourGuideLayer
        layer="campaign-tool-chest-modal"
        visible={visible}
        onTourDismiss={onClose}
      />
    </Modal>
    <Modal visible={lootPicker !== null} transparent animationType="fade" onRequestClose={() => setLootPicker(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.82)' }}>
        <View style={{ maxHeight: '82%', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}>
          <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              ADD {lootPicker?.type.toUpperCase() ?? 'ITEM'}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close loot catalog" onPress={() => setLootPicker(null)}>
              <Feather name="x" size={19} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <TextInput
            accessibilityLabel="Search loot catalog"
            value={lootSearch}
            onChangeText={setLootSearch}
            placeholder="Search built-in and custom catalog"
            style={[inputStyle, { margin: 10 }]}
          />
          <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 10, gap: 5 }}>
            {(lootPicker ? lootCatalogItems(lootPicker.type) : [])
              .filter(item => item.name.toLocaleLowerCase().includes(lootSearch.trim().toLocaleLowerCase()))
              .map(item => (
                <TouchableOpacity
                  key={item.id}
                  accessibilityRole="button"
                  testID={`loot-catalog-choice-${item.id}`}
                  onPress={() => lootPicker && addCatalogLootItem(lootPicker.tableId, lootPicker.type, item.id)}
                  style={{ padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.secondary }}
                >
                  <Text style={{ color: colors.foreground, fontSize: 10 }}>{item.name}</Text>
                </TouchableOpacity>
              ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
    <Modal visible={shopItemPicker !== null} transparent animationType="fade" onRequestClose={() => setShopItemPicker(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.82)' }}>
        <View style={{ maxHeight: '82%', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}>
          <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              ADD {shopItemPicker?.type.toUpperCase() ?? 'STOCK'}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close merchant catalog" onPress={() => setShopItemPicker(null)}>
              <Feather name="x" size={19} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <TextInput
            accessibilityLabel="Search merchant catalog"
            value={shopItemSearch}
            onChangeText={setShopItemSearch}
            placeholder="Search built-in and custom catalog"
            style={[inputStyle, { margin: 10 }]}
          />
          <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 10, gap: 5 }}>
            {(shopItemPicker ? lootCatalogItems(shopItemPicker.type) : [])
              .filter(item => item.name.toLocaleLowerCase().includes(shopItemSearch.trim().toLocaleLowerCase()))
              .map(item => (
                <TouchableOpacity
                  key={item.id}
                  accessibilityRole="button"
                  testID={`merchant-catalog-choice-${item.id}`}
                  onPress={() => shopItemPicker && addCatalogShopItem(shopItemPicker.shopId, shopItemPicker.type, item.id)}
                  style={{ padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.secondary }}
                >
                  <Text style={{ color: colors.foreground, fontSize: 10 }}>{item.name}</Text>
                </TouchableOpacity>
              ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
    <CustomRulesPanel
      section="campaign-tags"
      visible={visible && showCampaignTagManager}
      onClose={() => setShowCampaignTagManager(false)}
    />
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
