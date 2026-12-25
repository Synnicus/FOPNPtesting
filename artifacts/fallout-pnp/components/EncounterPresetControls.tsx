import React, { useMemo, useState } from 'react';
import { Directory, File as ExpoFile, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Feather } from '@expo/vector-icons';
import { Platform, Share, View } from 'react-native';
import {
  LocalizedText as Text,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { usePipBoyDialog } from '@/context/PipBoyDialogContext';
import { useColors } from '@/hooks/useColors';
import {
  createEncounterPreset,
  createEncounterPresetExport,
  parseEncounterPresetImport,
  type EncounterPreset,
  type EncounterPresetLoadMode,
} from '@/data/encounterPresets';
import { BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS } from '@/data/battlefieldTerrainPresets';
import { defaultBackgroundSceneryForTerrain } from '@/data/backgroundScenery';
import { BUILT_IN_ENCOUNTER_PRESETS } from '@/data/builtInEncounterPresets';

function uniqueId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function choosePresetMode(
  dialog: ReturnType<typeof usePipBoyDialog>,
  name: string,
): Promise<EncounterPresetLoadMode | null> {
  let mode: EncounterPresetLoadMode | null = null;
  await dialog.choice(
    'Load encounter preset?',
    `Load ${name} onto the active battlefield. Merge adds its combatants and obstacles while keeping the current map surface; replace swaps the active battlefield setup.`,
    [
      { text: 'CANCEL', style: 'cancel' },
      { text: 'MERGE', onPress: () => { mode = 'merge'; } },
      { text: 'REPLACE', style: 'destructive', onPress: () => { mode = 'replace'; } },
    ],
  );
  return mode;
}

async function readSelectedJson(): Promise<string | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: 'application/json',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];
  if (Platform.OS === 'web') {
    const file = (asset as typeof asset & { file?: globalThis.File }).file;
    return file ? file.text() : null;
  }
  return new ExpoFile(asset.uri).text();
}

export default function EncounterPresetControls({
  compact = false,
  embedded = false,
  pickerMode = false,
  onLoaded,
}: {
  compact?: boolean;
  embedded?: boolean;
  pickerMode?: boolean;
  onLoaded?: () => void;
}) {
  const colors = useColors();
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const dialog = usePipBoyDialog();
  const [busy, setBusy] = useState(false);
  const isReadOnly = !!multiplayer && multiplayer.role !== 'host';
  const activeMap = app.tacticalMaps.find(map => map.id === app.activeTacticalMapId);
  const presets = useMemo(
    () => [...app.encounterPresets].sort((a, b) => b.savedAt - a.savedAt),
    [app.encounterPresets],
  );
  const actionStyle = {
    minHeight: 36,
    paddingHorizontal: compact ? 8 : 12,
    borderWidth: 1,
    borderColor: colors.primary + '88',
    borderRadius: 7,
    backgroundColor: colors.secondary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    opacity: busy || isReadOnly ? 0.5 : 1,
  };

  const saveCurrent = async () => {
    if (busy || isReadOnly) return;
    const name = await dialog.prompt('Save Encounter Preset', 'Name this complete battlefield setup.', activeMap?.name ?? 'Encounter');
    if (name === null) return;
    try {
      app.saveEncounterPreset(name);
      await dialog.alert('Encounter preset saved', `${name.trim()} is now available in the campaign Encounters list.`);
    } catch (error) {
      await dialog.alert('Could not save encounter', error instanceof Error ? error.message : 'The encounter preset could not be saved.');
    }
  };

  const exportPreset = async (preset: EncounterPreset) => {
    try {
      const fileData = createEncounterPresetExport(preset);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const objectUrl = URL.createObjectURL(new Blob([fileData.json], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileData.filename;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      }
      const directory = new Directory(Paths.cache, 'encounter-preset-exports');
      directory.create({ idempotent: true, intermediates: true });
      const file = new ExpoFile(directory, fileData.filename);
      file.write(fileData.json);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
      } else {
        await Share.share({ title: fileData.filename, message: fileData.json });
      }
    } catch (error) {
      await dialog.alert('Export failed', error instanceof Error ? error.message : 'The encounter JSON could not be exported.');
    }
  };

  const exportActiveEncounter = async () => {
    if (!activeMap) return;
    try {
      const preset = createEncounterPreset({
        id: uniqueId(),
        name: activeMap.name,
        savedAt: Date.now(),
        activeMap,
        obstacleLibrary: app.obstacleLibrary,
        characters: app.characters,
        initiativeEntries: app.initiativeEntries,
        currentRound: app.currentRound,
        combatActive: app.combatActive,
        activeEntryId: app.activeEntryId,
        combatLogEntries: app.combatLogEntries,
        catalogs: {
          customWeapons: app.customWeapons,
          customArmor: app.customArmor,
          customAmmo: app.customAmmo,
          customWeaponMods: app.customWeaponMods,
          customPerks: app.customPerks,
          customRaces: app.customRaces,
          customVehicles: app.customVehicles,
          customConsumables: app.customConsumables,
          customTools: app.customTools,
          campaignStatuses: app.campaignStatuses,
          campaignRuleTags: app.campaignRuleTags,
          campaignChemTags: app.campaignChemTags,
          campaignRaceTags: app.campaignRaceTags,
          customCombatVoiceProfiles: app.customCombatVoiceProfiles,
          customCombatWeaponSoundProfiles: app.customCombatWeaponSoundProfiles,
        },
      });
      const fileData = createEncounterPresetExport(preset);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const objectUrl = URL.createObjectURL(new Blob([fileData.json], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileData.filename;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      }
      const directory = new Directory(Paths.cache, 'encounter-preset-exports');
      directory.create({ idempotent: true, intermediates: true });
      const file = new ExpoFile(directory, fileData.filename);
      file.write(fileData.json);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
      } else {
        await Share.share({ title: fileData.filename, message: fileData.json });
      }
    } catch (error) {
      await dialog.alert('Export failed', error instanceof Error ? error.message : 'The active encounter JSON could not be exported.');
    }
  };

  const loadPreset = async (preset: EncounterPreset) => {
    if (isReadOnly) return;
    const mode = await choosePresetMode(dialog, preset.name);
    if (!mode) return;
    try {
      await app.loadEncounterPreset(preset, mode);
      onLoaded?.();
      await dialog.alert('Encounter loaded', `${preset.name} was ${mode === 'replace' ? 'loaded as the active battlefield' : 'merged with the active battlefield'}.`);
    } catch (error) {
      await dialog.alert('Could not load encounter', error instanceof Error ? error.message : 'The encounter could not be loaded.');
    }
  };

  const loadBuiltInPreset = async (preset: EncounterPreset) => {
    if (busy || isReadOnly) return;
    const confirmed = await dialog.confirm(
      'Load built-in encounter?',
      `Load ${preset.name} onto the active battlefield? This replaces the current board setup and keeps the rest of the campaign.`,
      { confirmLabel: 'LOAD' },
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      await app.loadEncounterPreset(preset, 'replace');
      onLoaded?.();
      await dialog.alert('Encounter loaded', `${preset.name} is now the active battlefield.`);
    } catch (error) {
      await dialog.alert('Could not load encounter', error instanceof Error ? error.message : 'The encounter could not be loaded.');
    } finally {
      setBusy(false);
    }
  };

  const copyBuiltInPreset = async (preset: EncounterPreset) => {
    if (busy || isReadOnly) return;
    const baseName = `${preset.name} (Copy)`;
    let suggestedName = baseName;
    let suffix = 2;
    while (presets.some(saved => saved.name.trim().toLocaleLowerCase() === suggestedName.toLocaleLowerCase())) {
      suggestedName = `${preset.name} (Copy ${suffix++})`;
    }

    const name = await dialog.prompt(
      'Save built-in encounter as preset',
      'Choose a name for this customizable campaign copy.',
      suggestedName,
    );
    if (name === null) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      await dialog.alert('Encounter name required', 'Enter a name to save this encounter preset.');
      return;
    }
    if (trimmedName.length > 80) {
      await dialog.alert('Encounter name too long', 'Encounter preset names can be up to 80 characters.');
      return;
    }

    setBusy(true);
    try {
      const copy = JSON.parse(JSON.stringify(preset)) as EncounterPreset;
      app.storeEncounterPreset({
        ...copy,
        id: uniqueId(),
        name: trimmedName,
        savedAt: Date.now(),
      });
      await dialog.alert('Encounter preset saved', `${trimmedName} is now available in the campaign Encounters list.`);
    } catch (error) {
      await dialog.alert('Could not save encounter', error instanceof Error ? error.message : 'The encounter preset could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const importPreset = async () => {
    if (busy || isReadOnly) return;
    setBusy(true);
    try {
      const json = await readSelectedJson();
      if (json === null) return;
      const parsed = parseEncounterPresetImport(json);
      if (!parsed.ok) {
        const messages = {
          'file-too-large': 'The selected JSON exceeds the encounter preset size limit.',
          'invalid-json': 'The selected file is not valid JSON.',
          'unsupported-format': 'The selected file is not a Fallout PnP encounter preset.',
          'unsupported-version': 'This encounter preset version is not supported.',
          'invalid-preset': 'The encounter preset is missing valid board, character, or initiative data.',
        } as const;
        await dialog.alert('Invalid encounter preset', messages[parsed.reason]);
        return;
      }
      const mode = await choosePresetMode(dialog, parsed.preset.name);
      if (!mode) return;
      await app.loadEncounterPreset(parsed.preset, mode);
      app.storeEncounterPreset({ ...parsed.preset, id: uniqueId(), savedAt: Date.now() });
      onLoaded?.();
      await dialog.alert('Encounter imported', `${parsed.preset.name} was loaded and saved to the campaign Encounters list.`);
    } catch (error) {
      await dialog.alert('Import failed', error instanceof Error ? error.message : 'The encounter JSON could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  const removePreset = async (preset: EncounterPreset) => {
    if (isReadOnly) return;
    if (await dialog.confirm('Delete encounter preset?', `Remove ${preset.name} from this campaign?`, { destructive: true, confirmLabel: 'DELETE' })) {
      app.removeEncounterPreset(preset.id);
    }
  };

  const addBuiltInBattlefield = async (presetId: typeof BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS[number]['id']) => {
    if (busy || isReadOnly) return;
    const preset = BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS.find(item => item.id === presetId);
    if (!preset) return;
    setBusy(true);
    try {
      const names = new Set(app.tacticalMaps.map(map => map.name.trim().toLocaleLowerCase()));
      let mapName: string = preset.name;
      let suffix = 2;
      while (names.has(mapName.toLocaleLowerCase())) {
        mapName = `${preset.name} (${suffix++})`.slice(0, 80);
      }
      app.createTacticalMap(mapName);
      app.updateTacticalBoard(board => ({
        ...board,
        backgroundDataUri: undefined,
        backgroundTextureColumns: board.columns,
        backgroundTextureRows: board.rows,
        terrainPresetId: preset.id,
        backgroundSceneryId: defaultBackgroundSceneryForTerrain(preset.id),
      }));
      onLoaded?.();
    } catch (error) {
      await dialog.alert(
        'Could not create battlefield',
        error instanceof Error ? error.message : 'The battlefield template could not be applied.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID="encounter-preset-controls" style={{ gap: 8 }}>
      {pickerMode ? (
        <View
          testID="built-in-battlefield-presets"
          style={{
            padding: compact ? 8 : 12,
            gap: 7,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 9,
            backgroundColor: colors.card,
          }}
        >
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
            BUILT-IN BATTLEFIELDS
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 14 }}>
            Add a ready-to-use terrain map to this campaign.
          </Text>
          {BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS.map(preset => (
            <TouchableOpacity
              key={preset.id}
              testID={`battlefield-template-${preset.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Create ${preset.name} battlefield`}
              disabled={busy || isReadOnly}
              onPress={() => void addBuiltInBattlefield(preset.id)}
              style={{
                minHeight: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 9,
                paddingHorizontal: 9,
                paddingVertical: 7,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 8,
                backgroundColor: colors.background,
                opacity: busy || isReadOnly ? 0.55 : 1,
              }}
            >
              <Feather name={preset.icon} size={16} color={colors.primary} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                  {preset.name}
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                  {preset.description}
                </Text>
              </View>
              <Feather name="plus-circle" size={16} color={colors.primary} />
            </TouchableOpacity>
          ))}
          {isReadOnly ? (
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              Only the GM host can add battlefield templates.
            </Text>
          ) : null}
        </View>
      ) : null}
      {pickerMode ? (
        <View
          testID="encounter-import-export-section"
          style={{
            padding: compact ? 8 : 12,
            gap: 7,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 9,
            backgroundColor: colors.card,
          }}
        >
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
            IMPORT / EXPORT ENCOUNTER
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              testID="encounter-export-active-json"
              accessibilityRole="button"
              accessibilityLabel="Export active encounter JSON"
              disabled={!activeMap}
              onPress={() => void exportActiveEncounter()}
              style={[actionStyle, { flex: 1 }]}
            >
              <Feather name="download" size={13} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>EXPORT JSON</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="encounter-import-json"
              accessibilityRole="button"
              accessibilityLabel="Import encounter JSON"
              disabled={busy || isReadOnly}
              onPress={() => void importPreset()}
              style={[actionStyle, { flex: 1 }]}
            >
              <Feather name="upload" size={13} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>
                {busy ? 'IMPORTING…' : 'IMPORT JSON'}
              </Text>
            </TouchableOpacity>
          </View>
          {isReadOnly ? (
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              Only the GM host can import or change campaign encounter presets.
            </Text>
          ) : null}
        </View>
      ) : !embedded ? <View style={{
        padding: compact ? 8 : 12,
        gap: 7,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 9,
        backgroundColor: colors.card,
      }}>
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>
          ENCOUNTERS
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
          Save a portable battlefield with its terrain, grid, obstacles, vehicles, characters, equipment, and initiative.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <TouchableOpacity
            testID="encounter-preset-save-current"
            accessibilityRole="button"
            accessibilityLabel="Save current encounter preset"
            disabled={busy || isReadOnly}
            onPress={() => void saveCurrent()}
            style={actionStyle}
          >
            <Feather name="save" size={13} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>SAVE CURRENT</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="encounter-preset-import-json"
            accessibilityRole="button"
            accessibilityLabel="Import encounter JSON"
            disabled={busy || isReadOnly}
            onPress={() => void importPreset()}
            style={actionStyle}
          >
            <Feather name="upload" size={13} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>
              {busy ? 'IMPORTING…' : 'IMPORT JSON'}
            </Text>
          </TouchableOpacity>
        </View>
        {isReadOnly ? (
          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
            Only the GM host can change the campaign’s encounter presets.
          </Text>
        ) : null}
      </View> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <TouchableOpacity
            testID="encounter-preset-save-current"
            accessibilityRole="button"
            accessibilityLabel="Save current encounter preset"
            disabled={busy || isReadOnly}
            onPress={() => void saveCurrent()}
            style={actionStyle}
          >
            <Feather name="save" size={13} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>SAVE ENCOUNTER</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="encounter-preset-import-json"
            accessibilityRole="button"
            accessibilityLabel="Import encounter JSON"
            disabled={busy || isReadOnly}
            onPress={() => void importPreset()}
            style={actionStyle}
          >
            <Feather name="upload" size={13} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>
              {busy ? 'IMPORTING…' : 'IMPORT JSON'}
            </Text>
          </TouchableOpacity>
          {isReadOnly ? (
            <Text style={{ color: colors.mutedForeground, fontSize: 9, alignSelf: 'center' }}>
              Only the GM host can change the campaign’s encounter presets.
            </Text>
          ) : null}
        </View>
      )}
      {!pickerMode && !embedded ? (
        <View testID="built-in-encounter-presets" style={{ gap: 8 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
            BUILT-IN ENCOUNTER PRESETS
          </Text>
          {BUILT_IN_ENCOUNTER_PRESETS.map(preset => (
            <View
              key={preset.id}
              testID={`built-in-encounter-${preset.id}`}
              style={{
                padding: compact ? 8 : 10,
                gap: 8,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 8,
                backgroundColor: colors.card,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="map" size={15} color={colors.primary} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
                    {preset.name}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                    {preset.map.board.columns} × {preset.map.board.rows} grid · ready to load
                  </Text>
                </View>
                <View
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderWidth: 1,
                    borderColor: colors.primary + '88',
                    borderRadius: 5,
                    backgroundColor: colors.secondary,
                  }}
                >
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.7 }}>
                    BUILT-IN
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  testID={`built-in-encounter-load-${preset.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Load built-in encounter ${preset.name}`}
                  disabled={busy || isReadOnly}
                  onPress={() => void loadBuiltInPreset(preset)}
                  style={[actionStyle, { flex: 1, minHeight: 42 }]}
                >
                  <Feather name="play" size={12} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>LOAD</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`built-in-encounter-copy-${preset.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Copy built-in encounter ${preset.name} as a saved preset`}
                  disabled={busy || isReadOnly}
                  onPress={() => void copyBuiltInPreset(preset)}
                  style={[actionStyle, { flex: 2, minHeight: 42 }]}
                >
                  <Feather name="copy" size={12} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 8, textAlign: 'center' }}>
                    COPY / SAVE AS PRESET
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                testID={`built-in-encounter-export-${preset.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Export built-in encounter ${preset.name} as JSON`}
                onPress={() => void exportPreset(preset)}
                style={[actionStyle, { minHeight: 40 }]}
              >
                <Feather name="download" size={12} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>EXPORT JSON</Text>
              </TouchableOpacity>
            </View>
          ))}
          {isReadOnly ? (
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              Only the GM host can load or save campaign encounter presets.
            </Text>
          ) : null}
        </View>
      ) : null}
      {pickerMode || presets.length > 0 ? (
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8, paddingTop: 4 }}>
          SAVED CAMPAIGN ENCOUNTERS
        </Text>
      ) : null}
      {presets.map(preset => (
        <View
          key={preset.id}
          testID={`encounter-preset-${preset.id}`}
          style={{
            padding: compact ? 8 : 10,
            gap: 7,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 8,
            backgroundColor: colors.card,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Feather name="map" size={15} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
                {preset.name}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                {preset.map.board.tokens.length} tokens · {preset.map.board.obstacles.length} obstacles · {preset.initiativeEntries.length} initiative entries
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            <TouchableOpacity
              testID={`encounter-preset-load-${preset.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Load encounter preset ${preset.name}`}
              disabled={isReadOnly}
              onPress={() => void loadPreset(preset)}
              style={[actionStyle, { flex: 1 }]}
            >
              <Feather name="play" size={12} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>LOAD</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID={`encounter-preset-export-${preset.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Export encounter preset ${preset.name}`}
              onPress={() => void exportPreset(preset)}
              style={[actionStyle, { flex: 1 }]}
            >
              <Feather name="download" size={12} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>EXPORT JSON</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID={`encounter-preset-delete-${preset.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Delete encounter preset ${preset.name}`}
              disabled={isReadOnly}
              onPress={() => void removePreset(preset)}
              style={actionStyle}
            >
              <Feather name="trash-2" size={12} color={colors.destructive} />
            </TouchableOpacity>
          </View>
        </View>
      ))}
      {!presets.length && pickerMode ? (
        <Text style={{ color: colors.mutedForeground, fontSize: 10, paddingHorizontal: 2 }}>
          No encounter presets saved in this campaign yet.
        </Text>
      ) : null}
    </View>
  );
}
