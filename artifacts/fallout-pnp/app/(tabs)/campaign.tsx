import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { LocalizedAlert as Alert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Directory, File as ExpoFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { MultiplayerStatusPill } from '@/components/MultiplayerLobby';
import { confirmLargeJsonFile } from '@/components/confirmLargeJsonFile';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { formatCampaignDuration } from '@/data/campaignTime';
import CampaignLibraryModal from '@/components/CampaignLibraryModal';
import CampaignOptionsModal from '@/components/CampaignOptionsModal';
import CampaignToolsPanel from '@/components/CampaignToolsPanel';
import DiceRollerLauncher from '@/components/DiceRollerLauncher';
import { AppTourTarget } from '@/components/AppTourTarget';
import { useAppTour } from '@/context/AppTourContext';
import QuickRulesReference from '@/components/ManualQuickRulesReference';
import type { Armor, Character, VehicleProfile, Weapon } from '@/context/types';
import type { CampaignAutoBackup } from '@/data/campaignPersistence';
import type { ObstacleLibraryItem } from '@/data/tacticalBoard';
import {
  isCustomCombatWeaponSoundProfileCollection,
  mergeImportedCombatWeaponSoundProfile,
} from '@/data/combatWeaponSoundProfiles';
import { mergeCharacterSoundProfiles } from '@/data/characterImportTransaction';
import {
  CampaignStateSnapshot,
  PortablePortraitAsset,
  campaignPortraitRestoreFailureMessage,
  campaignImportReviewMessage,
  createCampaignBundle,
  createCharacterBundle,
  createEquipmentBundle,
  createVehicleBundle,
  missingCustomWeaponMountsForVehicleExport,
  missingCustomWeaponMountsForCampaignExport,
  findBuiltInWeaponConflictsForVehicleImport,
  findOtherVehicleWeaponReferences,
  resolveVehicleImportChoices,
  parseCampaignFile,
  parseIndividualFile,
  portraitAsset,
  portraitDataUri,
  readPortablePortraitAsset,
  restoreAndCommitCampaign,
  vehiclePortraitAsset,
  restoreCharacterPortrait,
  restoreVehiclePortrait,
  withParsedCampaignFile,
  withParsedIndividualFile,
} from '@/data/portableExports';
import {
  protectPortraitImportDirectory,
  releasePortraitImportDirectory,
} from '@/data/portraitStorageCleanup';

function defaultExportName(campaignName: string) {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stem = campaignName.trim()
    .replace(/\.json$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80) || 'My-Campaign';
  return `${stem}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function campaignAutoBackupPreview(backup: CampaignAutoBackup) {
  try {
    const state = JSON.parse(backup.serializedState) as Record<string, unknown>;
    const characters = Array.isArray(state.characters) ? state.characters : [];
    const board = state.tacticalBoard && typeof state.tacticalBoard === 'object'
      ? state.tacticalBoard as Record<string, unknown>
      : {};
    const tokens = Array.isArray(board.tokens) ? board.tokens : [];
    const maps = Array.isArray(state.tacticalMaps) ? state.tacticalMaps : [];
    const activeMapId = typeof state.activeTacticalMapId === 'string' ? state.activeTacticalMapId : '';
    const activeMap = maps.find(map => !!map && typeof map === 'object'
      && (map as Record<string, unknown>).id === activeMapId) as Record<string, unknown> | undefined;
    return {
      campaignName: typeof state.campaignName === 'string' ? state.campaignName : backup.campaignName,
      characters: characters.length,
      tokens: tokens.length,
      campaignElapsedMinutes: typeof state.campaignElapsedMinutes === 'number'
        && Number.isFinite(state.campaignElapsedMinutes)
        ? state.campaignElapsedMinutes
        : 0,
      currentRound: typeof state.currentRound === 'number' && Number.isFinite(state.currentRound)
        ? state.currentRound
        : 1,
      activeMapName: typeof activeMap?.name === 'string' ? activeMap.name : 'Current battlefield',
      combatActive: state.combatActive === true,
    };
  } catch {
    return null;
  }
}

function sanitizeFilename(name: string) {
  const trimmed = name.trim().replace(/\.json$/i, '');
  const cleaned = trimmed
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, '-');
  const base = cleaned.length > 0 ? cleaned : defaultExportName('My Campaign');
  return `${base}.json`;
}

type CampaignExportCategory = 'players' | 'npcs' | 'weapons' | 'armor' | 'vehicles' | 'propsBuildings';

function IndividualExportRow({ name, detail, busy, disabled, onExport }: {
  name: string;
  detail: string;
  busy: boolean;
  disabled: boolean;
  onExport: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{name}</Text>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{detail}</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Export ${name}`}
        onPress={onExport}
        disabled={disabled}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary, opacity: disabled ? 0.5 : 1 }}
      >
        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>JSON</Text>
        <Feather name={busy ? 'clock' : 'download'} size={15} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function webDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function mimeTypeForUri(uri: string, reportedType?: string | null): string {
  if (reportedType?.startsWith('image/')) return reportedType;
  const path = uri.toLowerCase().split(/[?#]/)[0];
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function readLocalPortrait(uri: string): Promise<{ mimeType: string; base64: string } | null> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) return null;
    const blob = await response.blob();
    return {
      mimeType: mimeTypeForUri(uri, blob.type),
      base64: arrayBufferToBase64(await blob.arrayBuffer()),
    };
  }

  const file = new ExpoFile(uri);
  if (!file.exists) return null;
  return {
    mimeType: mimeTypeForUri(uri, file.type),
    base64: await file.base64(),
  };
}

async function readPortrait(character: Character): Promise<PortablePortraitAsset | null> {
  return readPortablePortraitAsset(character.id, character.portrait, portraitAsset, readLocalPortrait);
}

async function readVehiclePortrait(vehicle: VehicleProfile): Promise<PortablePortraitAsset | null> {
  return readPortablePortraitAsset(vehicle.id, vehicle.portrait, vehiclePortraitAsset, readLocalPortrait);
}

async function collectPortraitAssets(
  characters: readonly Character[],
  vehicles: readonly VehicleProfile[] = [],
  onProgress?: (completed: number, total: number) => void,
) {
  const items = [
    ...characters.filter(character => character.portrait).map(character => () => readPortrait(character)),
    ...vehicles.filter(vehicle => vehicle.portrait).map(vehicle => () => readVehiclePortrait(vehicle)),
  ];
  const results: (PortablePortraitAsset | null)[] = [];
  for (let index = 0; index < items.length; index += 1) {
    onProgress?.(index, items.length);
    if (onProgress) await new Promise<void>(resolve => setTimeout(resolve, 0));
    results.push(await items[index]());
    onProgress?.(index + 1, items.length);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  return {
    assets: results.filter((asset): asset is PortablePortraitAsset => !!asset),
    failed: characters.filter(character => character.portrait).length
      + vehicles.filter(vehicle => vehicle.portrait).length
      - results.filter(Boolean).length,
  };
}

function portraitExtension(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/gif') return 'gif';
  return 'jpg';
}

function createPortraitImportSession(): {
  materialize: (asset: PortablePortraitAsset) => Promise<string>;
  cleanup: () => void;
  finish: () => void;
} {
  if (Platform.OS === 'web') {
    return {
      materialize: async asset => portraitDataUri(asset),
      cleanup: () => {},
      finish: () => {},
    };
  }

  const directory = new Directory(
    Paths.document,
    `fallout-pnp-import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  directory.create({ intermediates: true, idempotent: true });
  protectPortraitImportDirectory(directory.uri);
  let assetIndex = 0;
  let materializedCount = 0;
  let registered = true;
  const finish = () => {
    if (!registered) return;
    registered = false;
    releasePortraitImportDirectory(directory.uri);
    if (materializedCount === 0 && directory.exists) directory.delete();
  };
  return {
    materialize: async asset => {
      const ownerId = asset.kind === 'character-portrait' ? asset.characterId : asset.vehicleId;
      const safeId = ownerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const file = new ExpoFile(
        directory,
        `${assetIndex++}-${safeId}.${portraitExtension(asset.mimeType)}`,
      );
      file.create({ overwrite: false });
      file.write(asset.base64, { encoding: 'base64' });
      materializedCount += 1;
      return file.uri;
    },
    cleanup: () => {
      try {
        if (directory.exists) directory.delete();
      } finally {
        finish();
      }
    },
    finish,
  };
}

const yieldToUi = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function confirmCampaignReplacement(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') return pipBoyDialog.confirm(title, message, { destructive: true, confirmLabel: 'Replace Campaign' });
  return new Promise(resolve => {
    let settled = false;
    const settle = (confirmed: boolean) => {
      if (settled) return;
      settled = true;
      resolve(confirmed);
    };
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => settle(false) },
      { text: 'Replace Campaign', style: 'destructive', onPress: () => settle(true) },
    ], { cancelable: true, onDismiss: () => settle(false) });
  });
}

export default function CampaignScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const mobileWebLandscape = useMobileWebLandscape();
  const {
    campaignName,
    campaignElapsedMinutes,
    advanceCampaignTime,
    campaignAutoBackupError,
    listCampaignAutoBackups,
    restoreCampaignAutoBackup,
    characters,
    adjustCharacterCaps,
    awardCapsToParty,
    customWeapons,
    customArmor,
    customVehicles,
    lootTables,
    encounterTables,
    campaignMaps,
    obstacleLibrary,
    campaignRaceTags,
    customAmmo,
    customCombatWeaponSoundProfiles,
    saveCampaignTools,
    saveCustomCombatWeaponSoundProfiles,
    saveCampaignRaceTags,
    allVehicles,
    allWeapons,
    allArmor,
    importIndividualCharacterBundle,
    addCustomWeapon,
    updateCustomWeapon,
    addCustomArmor,
    updateCustomArmor,
    addCustomVehicle,
    updateCustomVehicle,
    exportCampaign,
    importCampaign,
  } = useApp();
  const multiplayer = useOptionalMultiplayer();
  const isPlayerClient = multiplayer?.role === 'player';
  const {
    active: appTourActive,
    topicId: appTourTopicId,
    stepIndex: appTourStepIndex,
    completeAction,
  } = useAppTour();
  const campaignScrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!appTourActive || appTourTopicId !== 'rules-options') return;
    const timer = setTimeout(() => {
      if (appTourStepIndex === 1) campaignScrollRef.current?.scrollToEnd({ animated: true });
      else if (appTourStepIndex === 0 || appTourStepIndex === 2) {
        campaignScrollRef.current?.scrollTo({ y: 0, animated: true });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [appTourActive, appTourStepIndex, appTourTopicId]);
  const [importJson, setImportJson] = useState('');
  const [status, setStatus] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCampaignOptions, setShowCampaignOptions] = useState(false);
  const [showCampaignLibrary, setShowCampaignLibrary] = useState(false);
  const [showCampaignToolChest, setShowCampaignToolChest] = useState(false);
  const [showQuickTools, setShowQuickTools] = useState(false);
  const [capsAwardInput, setCapsAwardInput] = useState('');
  const [capsActionMode, setCapsActionMode] = useState<'award' | 'deduct' | 'split'>('award');
  const [capsAwardMessage, setCapsAwardMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showAutoBackupModal, setShowAutoBackupModal] = useState(false);
  const [autoBackups, setAutoBackups] = useState<CampaignAutoBackup[]>([]);
  const [selectedAutoBackupId, setSelectedAutoBackupId] = useState<string | null>(null);
  const [autoBackupsLoading, setAutoBackupsLoading] = useState(false);
  const [autoBackupRestoring, setAutoBackupRestoring] = useState(false);
  const [expandedExportCategory, setExpandedExportCategory] = useState<CampaignExportCategory | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportName, setExportName] = useState(defaultExportName(campaignName));
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [operationProgress, setOperationProgress] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    title: string;
    message: string;
    resolve: (choice: 'replace' | 'keep' | 'cancel') => void;
  } | null>(null);

  const pcs = characters.filter(c => c.type === 'pc' && !c.vehicle);
  const vehicleCharacters = characters.filter(c => !!c.vehicle);
  const npcs = characters.filter(c => c.type === 'npc' && !c.vehicle);
  const customPropBuildingItems = obstacleLibrary.items.filter(item => !item.id.startsWith('preset-'));
  const selectedAutoBackup = autoBackups.find(backup => backup.id === selectedAutoBackupId) ?? null;
  const selectedAutoBackupPreview = selectedAutoBackup ? campaignAutoBackupPreview(selectedAutoBackup) : null;

  const showStatus = (type: 'success' | 'warning' | 'error', message: string, durationMs = 3000) => {
    setStatus({ type, message });
    setTimeout(() => setStatus(null), durationMs);
  };

  const adjustCapsForCharacter = (character: Character) => {
    const amount = Number.parseInt(capsAwardInput, 10);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      setCapsAwardMessage({ type: 'error', text: 'Enter a whole Caps amount greater than zero.' });
      return;
    }
    const delta = capsActionMode === 'deduct' ? -amount : amount;
    if (!adjustCharacterCaps(character.id, delta, 'GM Quick Tools')) {
      setCapsAwardMessage({ type: 'error', text: capsActionMode === 'deduct'
        ? `${character.name} does not have enough Caps for that deduction.`
        : 'That award would exceed the maximum Caps balance.' });
      return;
    }
    setCapsAwardInput('');
    setCapsAwardMessage({
      type: 'success',
      text: `${amount.toLocaleString()} Caps ${capsActionMode === 'deduct' ? 'deducted from' : 'awarded to'} ${character.name}.`,
    });
  };

  const splitCapsAcrossParty = () => {
    const amount = Number.parseInt(capsAwardInput, 10);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      setCapsAwardMessage({ type: 'error', text: 'Enter a whole Caps amount greater than zero.' });
      return;
    }
    if (!awardCapsToParty(amount)) {
      setCapsAwardMessage({ type: 'error', text: 'Caps could not be split across the active party.' });
      return;
    }
    setCapsAwardInput('');
    setCapsAwardMessage({ type: 'success', text: `${amount.toLocaleString()} Caps split evenly across active player characters.` });
  };

  const openAutoBackupModal = async () => {
    setShowAutoBackupModal(true);
    setAutoBackupsLoading(true);
    try {
      const backups = await listCampaignAutoBackups();
      setAutoBackups(backups);
      setSelectedAutoBackupId(backups[0]?.id ?? null);
    } catch {
      setAutoBackups([]);
      setSelectedAutoBackupId(null);
      showStatus('error', 'Campaign recovery history could not be opened.');
    } finally {
      setAutoBackupsLoading(false);
    }
  };

  const restoreSelectedAutoBackup = async () => {
    if (!selectedAutoBackupId || autoBackupRestoring) return;
    const selected = autoBackups.find(backup => backup.id === selectedAutoBackupId);
    if (!selected) return;
    const preview = campaignAutoBackupPreview(selected);
    if (!preview) {
      showStatus('error', 'This recovery snapshot could not be previewed.');
      return;
    }
    const confirmed = await confirmCampaignReplacement(
      'Restore this auto-backup?',
      `Restore ${new Date(selected.createdAt).toLocaleString()} for ${preview.campaignName}? The current campaign will be saved as a recovery point before it is replaced.`,
    );
    if (!confirmed) return;
    setAutoBackupRestoring(true);
    try {
      const restored = await restoreCampaignAutoBackup(selected.id);
      if (!restored) {
        showStatus('error', campaignAutoBackupError
          ?? 'The recovery snapshot could not be restored. The current campaign was kept.');
        return;
      }
      setShowAutoBackupModal(false);
      showStatus('success', `Restored campaign from ${new Date(selected.createdAt).toLocaleString()}.`);
    } catch (error) {
      showStatus('error', error instanceof Error
        ? error.message
        : 'The recovery snapshot could not be restored. The current campaign was kept.');
    } finally {
      setAutoBackupRestoring(false);
    }
  };

  const requestConflictChoice = (title: string, message: string) =>
    new Promise<'replace' | 'keep' | 'cancel'>(resolve => {
      setConflictPrompt({ title, message, resolve });
    });

  const openExportModal = () => {
    setExportName(defaultExportName(campaignName));
    setShowExportModal(true);
  };

  const settleConflictPrompt = (choice: 'replace' | 'keep' | 'cancel') => {
    const resolve = conflictPrompt?.resolve;
    setConflictPrompt(null);
    resolve?.(choice);
  };

  const saveJsonFile = async (json: string, filename: string): Promise<string | null> => {
    if (!await confirmLargeJsonFile(json.length, 'download')) return null;
    if (Platform.OS === 'web') {
      webDownload(json, filename);
      return `Saved to Downloads as ${filename}.`;
    }

    const file = new ExpoFile(Paths.document, filename);
    file.create({ intermediates: true, overwrite: true });
    file.write(json);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
    }
    return `Saved to ${file.uri}`;
  };

  const handleExport = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setBusyAction('campaign');
    setOperationProgress('Preparing campaign export…');
    await yieldToUi();
    try {
      const state = JSON.parse(exportCampaign()) as CampaignStateSnapshot;
      setOperationProgress('Collecting campaign portraits…');
      const portraits = await collectPortraitAssets(
        state.characters,
        state.customVehicles ?? [],
        (completed, total) => setOperationProgress(`Collecting campaign portraits (${completed}/${total})…`),
      );
      setOperationProgress('Building export file…');
      await yieldToUi();
      const bundle = createCampaignBundle(state, portraits.assets);
      const missingWeaponMounts = missingCustomWeaponMountsForCampaignExport(state);
      const filename = sanitizeFilename(exportName);
      const json = JSON.stringify(bundle, null, 2);
      const omittedPortraits = portraits.failed + portraits.assets.length - bundle.assets.length;
      const portraitNote = bundle.assets.length > 0
        ? ` Included ${bundle.assets.length} portrait${bundle.assets.length === 1 ? '' : 's'}.`
        : '';
      const warning = omittedPortraits > 0
        ? ` ${omittedPortraits} portrait${omittedPortraits === 1 ? '' : 's'} could not be included.`
        : '';
      const missingMountNote = missingWeaponMounts.length > 0
        ? ` Custom weapon definitions were missing for: ${missingWeaponMounts.map(vehicle => {
          const vehicleLabel = vehicle.characterName
            ? `${vehicle.characterName} (${vehicle.vehicleName})`
            : vehicle.vehicleName;
          const mountLabels = vehicle.mounts
            .map(mount => `${mount.name || 'Unnamed mount'} [${mount.weaponId}]`)
            .join(', ');
          return `${vehicleLabel} — ${mountLabels}`;
        }).join('; ')}. The campaign file was still exported.`
        : '';
      setOperationProgress('Saving campaign file…');
      const saved = await saveJsonFile(json, filename);
      if (saved === null) return;
      showStatus(
        missingWeaponMounts.length > 0 ? 'warning' : 'success',
        `${saved}${portraitNote}${warning}${missingMountNote}`,
        missingWeaponMounts.length > 0 ? 10000 : 3000,
      );
    } catch {
      showStatus('error', 'Campaign export failed. Try again.');
    } finally {
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const importCampaignJson = async (parsed: Extract<ReturnType<typeof parseCampaignFile>, { ok: true }>) => {
    setBusyAction('import');
    setOperationProgress('Checking campaign data…');
    let importSession: ReturnType<typeof createPortraitImportSession> | null = null;
    try {
      let restored = 0;
      let failed = 0;
      let ignored = 0;
      let result: Awaited<ReturnType<typeof importCampaign>>;
      if (parsed.source === 'portable') {
        importSession = createPortraitImportSession();
        const outcome = await restoreAndCommitCampaign(
          parsed.bundle,
          importSession.materialize,
          importedState => importCampaign(JSON.stringify(importedState)),
          importSession.cleanup,
          failures => ({
            ok: false,
            message: campaignPortraitRestoreFailureMessage(failures),
          }),
          progress => setOperationProgress(progress.stage === 'commit'
            ? 'Saving campaign…'
            : `Restoring campaign portraits (${progress.completed}/${progress.total})…`),
          { allowPartialRestore: true },
        );
        restored = outcome.restoration.restored;
        failed = outcome.restoration.failed;
        result = outcome.result;
        ignored = parsed.ignoredAssets;
      } else {
        setOperationProgress('Saving campaign…');
        result = await importCampaign(JSON.stringify(parsed.state));
      }

      if (!result.ok) {
        showStatus('error', result.message);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const portraitNote = restored > 0
        ? ` Restored ${restored} portrait${restored === 1 ? '' : 's'}.`
        : '';
      const warning = failed > 0
        ? ` ${failed} portrait${failed === 1 ? '' : 's'} could not be restored.`
        : '';
      const ignoredNote = ignored > 0
        ? ` Ignored ${ignored} invalid portrait asset${ignored === 1 ? '' : 's'}.`
        : '';
      showStatus('success', `Campaign loaded successfully.${portraitNote}${warning}${ignoredNote}`);
      setShowImportModal(false);
      setImportJson('');
    } catch {
      importSession?.cleanup();
      showStatus('error', 'The campaign file could not be restored safely.');
    } finally {
      importSession?.finish();
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const importIndividualJson = async (
    parsed: Extract<ReturnType<typeof parseIndividualFile>, { ok: true }>,
  ) => {
    if (parsed.kind === 'vehicle') {
      const vehicle = parsed.bundle.vehicle;
      if (allVehicles.some(existing => existing.id === vehicle.id && !existing.isCustom)) {
        showStatus('error', `${vehicle.name} uses an ID reserved by a built-in vehicle and cannot be imported.`);
        return;
      }
      const builtInWeaponConflicts = findBuiltInWeaponConflictsForVehicleImport(
        parsed.bundle.customWeapons,
        allWeapons,
      );
      if (builtInWeaponConflicts.length > 0) {
        showStatus('error', `Cannot import because linked weapons use built-in IDs: ${builtInWeaponConflicts.map(item => item.name).join(', ')}.`);
        return;
      }

      const existing = customVehicles.find(candidate => candidate.id === vehicle.id);
      const weaponConflicts = parsed.bundle.customWeapons.filter(item =>
        customWeapons.some(current => current.id === item.id));
      let choice: 'replace' | 'keep' | 'cancel' = 'replace';
      if (existing) {
        choice = await requestConflictChoice(
          'Vehicle ID already exists',
          `"${vehicle.name}" has the same ID as "${existing.name}". Replace the existing vehicle or keep it unchanged?`,
        );
      }
      let weaponChoice: 'replace' | 'keep' | 'cancel' = 'replace';
      if (choice !== 'cancel' && !(existing && choice === 'keep') && weaponConflicts.length > 0) {
        const otherVehicleReferences = findOtherVehicleWeaponReferences({
          importedVehicleId: vehicle.id,
          importedWeapons: weaponConflicts,
          characters,
          customVehicles,
        });
        const sharedWeaponWarning = otherVehicleReferences.length > 0
          ? ` Replacing changes each matching weapon definition for every vehicle that mounts it:\n${otherVehicleReferences
            .map(reference => `"${reference.weaponName}" affects ${reference.vehicleLabels.map(label => `"${label}"`).join(', ')}`)
            .join('\n')}\nKeep Existing leaves those weapon definitions unchanged.`
          : '';
        weaponChoice = await requestConflictChoice(
          'Weapon IDs already exist',
          `${weaponConflicts.map(item => `"${item.name}"`).join(', ')} ${weaponConflicts.length === 1 ? 'has' : 'have'} matching IDs. Replace matching weapons or keep the current versions?${sharedWeaponWarning}`,
        );
      }
      const resolution = resolveVehicleImportChoices({
        vehicle,
        customWeapons: parsed.bundle.customWeapons,
        existingVehicle: existing,
        existingWeapons: customWeapons,
        vehicleChoice: choice,
        weaponChoice,
      });
      if (resolution.kind === 'cancel') return;
      if (resolution.kind === 'keep') {
        showStatus('success', `Kept the existing vehicle. No changes were made.`);
        return;
      }

      setBusyAction('import');
      setOperationProgress('Restoring vehicle picture…');
      let importSession: ReturnType<typeof createPortraitImportSession> | null = null;
      try {
        let importedVehicle = resolution.vehicle;
        let restored = 0;
        let failed = 0;
        if (parsed.bundle.assets.length > 0) {
          importSession = createPortraitImportSession();
          const result = await restoreVehiclePortrait(parsed.bundle, importSession.materialize);
          importedVehicle = result.vehicle;
          restored = result.restored;
          failed = result.failed;
          if (failed > 0) importSession.cleanup();
        }

        if (existing) updateCustomVehicle(importedVehicle);
        else addCustomVehicle(importedVehicle);
        for (const weapon of resolution.weaponsToReplace) updateCustomWeapon(weapon);
        for (const weapon of resolution.weaponsToAdd) addCustomWeapon(weapon);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const pictureNote = restored > 0
          ? ' Picture restored.'
          : failed > 0
            ? ' Picture could not be restored.'
            : '';
        const ignoredNote = parsed.ignoredAssets > 0
          ? ` Ignored ${parsed.ignoredAssets} invalid picture asset${parsed.ignoredAssets === 1 ? '' : 's'}.`
          : '';
        const weaponNote = parsed.bundle.customWeapons.length > 0
          ? ` Processed ${parsed.bundle.customWeapons.length} linked custom weapon${parsed.bundle.customWeapons.length === 1 ? '' : 's'}.`
          : '';
        showStatus('success', `${vehicle.name} was imported as a custom vehicle.${weaponNote}${pictureNote}${ignoredNote}`);
        setShowImportModal(false);
        setImportJson('');
      } catch {
        importSession?.cleanup();
        showStatus('error', `Could not import ${vehicle.name}.`);
      } finally {
        importSession?.finish();
        setBusyAction(null);
        setOperationProgress(null);
      }
      return;
    }

    if (parsed.kind === 'equipment') {
      const { equipmentType, item } = parsed.bundle;
      const builtInConflict = equipmentType === 'weapon'
        ? allWeapons.some(existing => existing.id === item.id && !existing.isCustom)
        : allArmor.some(existing => existing.id === item.id && !existing.isCustom);
      if (builtInConflict) {
        showStatus('error', `${item.name} uses an ID reserved by built-in equipment and cannot be imported.`);
        return;
      }

      const existing = equipmentType === 'weapon'
        ? customWeapons.find(candidate => candidate.id === item.id)
        : customArmor.find(candidate => candidate.id === item.id);
      let choice: 'replace' | 'keep' | 'cancel' = 'replace';
      if (existing) {
        choice = await requestConflictChoice(
          'Equipment ID already exists',
          `"${item.name}" has the same ID as "${existing.name}". Replace the existing item or keep it unchanged?`,
        );
      }
      if (choice === 'cancel') return;
      if (choice === 'keep') {
        showStatus('success', `Kept the existing ${equipmentType}. No changes were made.`);
        return;
      }

      const incomingSoundProfile = equipmentType === 'weapon'
        ? parsed.bundle.customCombatWeaponSoundProfile
        : undefined;
      const existingSoundProfile = incomingSoundProfile
        ? customCombatWeaponSoundProfiles.find(profile => profile.id === incomingSoundProfile.id)
        : undefined;
      let soundProfileChoice: 'replace' | 'keep' | 'cancel' = 'replace';
      if (incomingSoundProfile && existingSoundProfile
        && (incomingSoundProfile.label !== existingSoundProfile.label
          || incomingSoundProfile.audioDataUri !== existingSoundProfile.audioDataUri)) {
        soundProfileChoice = await requestConflictChoice(
          'Weapon sound profile ID already exists',
          `"${incomingSoundProfile.label}" has the same ID as "${existingSoundProfile.label}". Replace the existing sound profile or keep it unchanged?`,
        );
      }
      if (soundProfileChoice === 'cancel') return;

      const nextSoundProfiles = mergeImportedCombatWeaponSoundProfile(
        customCombatWeaponSoundProfiles,
        incomingSoundProfile,
        soundProfileChoice,
      );
      if (nextSoundProfiles !== customCombatWeaponSoundProfiles
        && !isCustomCombatWeaponSoundProfileCollection(nextSoundProfiles)) {
        showStatus(
          'error',
          'The weapon sound profile cannot be imported because the campaign sound profile or audio storage limit would be exceeded.',
        );
        return;
      }

      setBusyAction('import');
      setOperationProgress('Importing equipment…');
      try {
        if (nextSoundProfiles !== customCombatWeaponSoundProfiles) {
          saveCustomCombatWeaponSoundProfiles(nextSoundProfiles);
        }
        if (equipmentType === 'weapon') {
          const weapon = item as Weapon;
          if (existing) updateCustomWeapon(weapon);
          else addCustomWeapon(weapon);
        } else {
          const armor = item as Armor;
          if (existing) updateCustomArmor(armor);
          else addCustomArmor(armor);
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showStatus('success', `${item.name} was imported as custom ${equipmentType}.`);
        setShowImportModal(false);
        setImportJson('');
      } catch {
        showStatus('error', `Could not import ${item.name}.`);
      } finally {
        setBusyAction(null);
        setOperationProgress(null);
      }
      return;
    }

    const { bundle, ignoredAssets } = parsed;
    const builtInWeaponConflicts = bundle.customWeapons.filter(item =>
      allWeapons.some(existing => existing.id === item.id && !existing.isCustom));
    const builtInArmorConflicts = bundle.customArmor.filter(item =>
      allArmor.some(existing => existing.id === item.id && !existing.isCustom));
    if (builtInWeaponConflicts.length > 0 || builtInArmorConflicts.length > 0) {
      const names = [...builtInWeaponConflicts, ...builtInArmorConflicts]
        .map(item => item.name)
        .join(', ');
      showStatus('error', `Cannot import because linked equipment uses built-in IDs: ${names}.`);
      return;
    }

    const characterExists = characters.some(existing => existing.id === bundle.character.id);
    const weaponConflicts = bundle.customWeapons.filter(item =>
      customWeapons.some(existing => existing.id === item.id));
    const armorConflicts = bundle.customArmor.filter(item =>
      customArmor.some(existing => existing.id === item.id));
    const conflicts = [
      ...(characterExists ? [`character "${bundle.character.name}"`] : []),
      ...weaponConflicts.map(item => `weapon "${item.name}"`),
      ...armorConflicts.map(item => `armor "${item.name}"`),
    ];
    let choice: 'replace' | 'keep' | 'cancel' = 'replace';
    if (conflicts.length > 0) {
      choice = await requestConflictChoice(
        'Imported IDs already exist',
        `${conflicts.join(', ')} ${conflicts.length === 1 ? 'has' : 'have'} matching IDs. Replace matching records or keep the current versions? New records will still be added.`,
      );
    }
    if (choice === 'cancel') {
      return;
    }

    const soundProfileChoices: Record<string, 'replace' | 'keep'> = {};
    for (const incomingSoundProfile of bundle.customCombatWeaponSoundProfiles ?? []) {
      const existingSoundProfile = customCombatWeaponSoundProfiles.find(
        profile => profile.id === incomingSoundProfile.id,
      );
      if (!existingSoundProfile
        || (incomingSoundProfile.label === existingSoundProfile.label
          && incomingSoundProfile.audioDataUri === existingSoundProfile.audioDataUri)) continue;
      const soundProfileChoice = await requestConflictChoice(
        'Weapon sound profile ID already exists',
        `"${incomingSoundProfile.label}" has the same ID as "${existingSoundProfile.label}". Replace the existing sound profile or keep it unchanged?`,
      );
      if (soundProfileChoice === 'cancel') return;
      soundProfileChoices[incomingSoundProfile.id] = soundProfileChoice;
    }
    const nextSoundProfiles = mergeCharacterSoundProfiles(
      customCombatWeaponSoundProfiles,
      bundle.customCombatWeaponSoundProfiles,
      soundProfileChoices,
    );
    if (!isCustomCombatWeaponSoundProfileCollection(nextSoundProfiles)) {
      showStatus(
        'error',
        'The weapon sound profiles cannot be imported because the campaign sound profile or audio storage limit would be exceeded.',
      );
      return;
    }

    const willImportCharacter = !characterExists || choice === 'replace';
    setBusyAction('import');
    setOperationProgress('Restoring character portrait…');
    let importSession: ReturnType<typeof createPortraitImportSession> | null = null;
    try {
      let importedCharacter = bundle.character;
      let restored = 0;
      let failed = 0;
      if (willImportCharacter && bundle.assets.length > 0) {
        importSession = createPortraitImportSession();
        const portraitResult = await restoreCharacterPortrait(bundle, importSession.materialize);
        importedCharacter = portraitResult.character;
        restored = portraitResult.restored;
        failed = portraitResult.failed;
        if (failed > 0) importSession.cleanup();
      }

      const existingAmmoIds = new Set(customAmmo.map(ammo => ammo.id));
      let ammoAdded = 0;
      for (const ammo of bundle.customAmmo ?? []) {
        if (existingAmmoIds.has(ammo.id)) continue;
        existingAmmoIds.add(ammo.id);
        ammoAdded += 1;
      }
      importIndividualCharacterBundle(
        { ...bundle, character: importedCharacter },
        choice,
        willImportCharacter,
        soundProfileChoices,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const characterNote = willImportCharacter
        ? `${bundle.character.name} was imported.`
        : `Kept the existing ${bundle.character.name}.`;
      const equipmentAdded = bundle.customWeapons.length + bundle.customArmor.length;
      const equipmentNote = equipmentAdded > 0
        ? ` Processed ${equipmentAdded} linked custom equipment item${equipmentAdded === 1 ? '' : 's'}.`
        : '';
      const ammoNote = ammoAdded > 0
        ? ` Added ${ammoAdded} custom ammo type${ammoAdded === 1 ? '' : 's'}.`
        : '';
      const portraitNote = restored > 0
        ? ' Portrait restored.'
        : failed > 0
          ? ' Portrait could not be restored.'
          : '';
      const ignoredNote = ignoredAssets > 0
        ? ` Ignored ${ignoredAssets} invalid portrait asset${ignoredAssets === 1 ? '' : 's'}.`
        : '';
      showStatus('success', `${characterNote}${equipmentNote}${ammoNote}${portraitNote}${ignoredNote}`);
      setShowImportModal(false);
      setImportJson('');
    } catch {
      importSession?.cleanup();
      showStatus('error', `Could not import ${bundle.character.name}.`);
    } finally {
      importSession?.finish();
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const importJsonFile = async (
    json: string,
    sizeBytesOrTextLength = json.length,
    sizeWarningAlreadyConfirmed = false,
  ) => {
    if (!sizeWarningAlreadyConfirmed && !await confirmLargeJsonFile(sizeBytesOrTextLength, 'upload')) return;
    setBusyAction('import');
    setOperationProgress('Checking JSON file…');
    await yieldToUi();
    const trimmed = json.trim();
    const campaign = await withParsedCampaignFile(trimmed, async parsed => {
      setBusyAction(null);
      setOperationProgress(null);
      const importedState = parsed.source === 'portable' ? parsed.bundle.state : parsed.state;
      const confirmed = await confirmCampaignReplacement(
        'Review campaign before replacing',
        campaignImportReviewMessage(importedState),
      );
      if (!confirmed) return;
      await importCampaignJson(parsed);
    }, setOperationProgress);
    if (campaign.ok) return;
    const individual = await withParsedIndividualFile(trimmed, async parsed => {
      setBusyAction(null);
      setOperationProgress(null);
      await importIndividualJson(parsed);
    });
    if (individual.ok) return;
    setBusyAction(null);
    setOperationProgress(null);
    const error = campaign.error.includes('individual asset file')
      ? individual.error
      : campaign.error;
    showStatus('error', error);
  };

  const handleImportFile = async () => {
    try {
      if (Platform.OS === 'web') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          try {
            const file = input.files?.[0];
            if (!file) return;
            const fileSize = typeof file.size === 'number' ? file.size : null;
            if (fileSize !== null && !await confirmLargeJsonFile(fileSize, 'upload')) return;
            setBusyAction('import');
            setOperationProgress('Reading JSON file…');
            await yieldToUi();
            const json = await file.text();
            await importJsonFile(json, fileSize ?? json.length, fileSize !== null);
          } catch {
            showStatus('error', 'The JSON file could not be opened.');
          } finally {
            setBusyAction(null);
            setOperationProgress(null);
          }
        };
        input.click();
        return;
      }
      const picked = await ExpoFile.pickFileAsync(undefined, 'application/json');
      const file = Array.isArray(picked) ? picked[0] : picked;
      if (file) {
        const fileSize = typeof file.size === 'number' ? file.size : null;
        if (fileSize !== null && !await confirmLargeJsonFile(fileSize, 'upload')) return;
        setBusyAction('import');
        setOperationProgress('Reading JSON file…');
        await yieldToUi();
        const json = await file.text();
        await importJsonFile(json, fileSize ?? json.length, fileSize !== null);
      }
    } catch (error) {
      setBusyAction(null);
      setOperationProgress(null);
      if (error instanceof Error && /cancel/i.test(error.message)) return;
      showStatus('error', 'The JSON file could not be opened.');
    }
  };

  const handleImportText = async () => {
    if (busyAction !== null) return;
    await importJsonFile(importJson);
  };

  const exportCharacter = async (character: Character) => {
    setBusyAction(`character:${character.id}`);
    setOperationProgress(`Preparing ${character.name} export…`);
    await yieldToUi();
    try {
      setOperationProgress(`Collecting ${character.name}'s portrait…`);
      const asset = await readPortrait(character);
      const bundle = createCharacterBundle(
        character,
        customWeapons,
        customArmor,
        asset,
        campaignRaceTags,
        customAmmo,
        customCombatWeaponSoundProfiles,
      );
      const filename = sanitizeFilename(`${character.vehicle ? 'fallout-vehicle' : 'fallout-character'}-${character.name}`);
      setOperationProgress('Building export file…');
      await yieldToUi();
      const saved = await saveJsonFile(JSON.stringify(bundle, null, 2), filename);
      if (saved === null) return;
      const dependencyCount = bundle.customWeapons.length + bundle.customArmor.length;
      const portraitNote = asset
        ? ' Portrait included.'
        : character.portrait
          ? ' Portrait could not be read and was omitted.'
          : '';
      showStatus('success', `${saved}${portraitNote}${dependencyCount > 0 ? ` Included ${dependencyCount} custom equipment item${dependencyCount === 1 ? '' : 's'}.` : ''}`);
    } catch {
      showStatus('error', `Could not export ${character.name}.`);
    } finally {
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const exportEquipment = async (equipmentType: 'weapon' | 'armor', item: Weapon | Armor) => {
    setBusyAction(`${equipmentType}:${item.id}`);
    setOperationProgress(`Preparing ${item.name} export…`);
    await yieldToUi();
    try {
      const soundProfile = equipmentType === 'weapon'
        ? customCombatWeaponSoundProfiles.find(profile => profile.id === (item as Weapon).combatSoundProfileId)
        : undefined;
      const bundle = createEquipmentBundle(equipmentType, item, soundProfile);
      const filename = sanitizeFilename(`fallout-${equipmentType}-${item.name}`);
      const saved = await saveJsonFile(JSON.stringify(bundle, null, 2), filename);
      if (saved === null) return;
      showStatus('success', saved);
    } catch {
      showStatus('error', `Could not export ${item.name}.`);
    } finally {
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const exportVehicle = async (vehicle: VehicleProfile) => {
    setBusyAction(`vehicle:${vehicle.id}`);
    setOperationProgress(`Collecting ${vehicle.name}'s picture…`);
    await yieldToUi();
    try {
      const portrait = await readVehiclePortrait(vehicle);
      const asset = portrait?.kind === 'vehicle-portrait' ? portrait : null;
      const bundle = createVehicleBundle(vehicle, customWeapons, asset);
      const missingWeaponMounts = missingCustomWeaponMountsForVehicleExport(vehicle, customWeapons);
      const filename = sanitizeFilename(`fallout-vehicle-${vehicle.name}`);
      const saved = await saveJsonFile(JSON.stringify(bundle, null, 2), filename);
      if (saved === null) return;
      const portraitNote = asset ? ' Picture included.' : vehicle.portrait ? ' Picture could not be read and was omitted.' : '';
      const missingMountNames = missingWeaponMounts.map(slot => slot.name || slot.weaponId || 'Unnamed mount');
      const shownMountNames = missingMountNames.slice(0, 3).join(', ');
      const additionalMounts = missingMountNames.length > 3 ? `, and ${missingMountNames.length - 3} more` : '';
      const warningNote = missingMountNames.length > 0
        ? ` Custom weapon definitions for these mounts were not included: ${shownMountNames}${additionalMounts}. The vehicle file was still exported.`
        : '';
      showStatus(missingMountNames.length > 0 ? 'warning' : 'success', `${saved}${portraitNote}${warningNote}`);
    } catch {
      showStatus('error', `Could not export ${vehicle.name}.`);
    } finally {
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const exportPropBuilding = async (item: ObstacleLibraryItem) => {
    setBusyAction(`prop:${item.id}`);
    try {
      const bundle = { type: 'fallout-pnp-campaign-prop', version: 1, item };
      const saved = await saveJsonFile(JSON.stringify(bundle, null, 2),
        sanitizeFilename(`fallout-prop-${item.name}`));
      if (saved === null) return;
      showStatus('success', saved);
    } catch {
      showStatus('error', `Could not export ${item.name}.`);
    } finally {
      setBusyAction(null);
      setOperationProgress(null);
    }
  };

  const handleReset = () => {
    const doReset = async () => {
      const result = await importCampaign(JSON.stringify({ characters: [], customWeapons: [], customArmor: [] }));
      if (result.ok) showStatus('success', 'Campaign cleared.');
      else showStatus('error', result.message);
    };
    if (Platform.OS === 'web') {
      void pipBoyDialog.confirm('Clear Campaign', 'Clear all campaign data? This cannot be undone.', { destructive: true, confirmLabel: 'Clear All' }).then(confirmed => { if (confirmed) void doReset(); });
    } else {
      Alert.alert('Clear Campaign', 'This will remove all characters and custom equipment. Continue?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: doReset },
      ]);
    }
  };

  const renderEmptyExportCategory = (message: string) => (
    <Text style={{ paddingVertical: 8, fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
      {message}
    </Text>
  );

  const renderCategoryExports = (category: CampaignExportCategory) => {
    if (category === 'players') {
      return pcs.length === 0
        ? renderEmptyExportCategory('No player characters to export.')
        : pcs.map(character => (
          <IndividualExportRow
            key={character.id}
            name={character.name}
            detail={`${character.inStorage ? 'IN STORAGE · ' : ''}portrait and linked custom gear included`}
            busy={busyAction === `character:${character.id}`}
            disabled={busyAction !== null}
            onExport={() => void exportCharacter(character)}
          />
        ));
    }
    if (category === 'npcs') {
      return npcs.length === 0
        ? renderEmptyExportCategory('No NPCs or enemies to export.')
        : npcs.map(character => (
          <IndividualExportRow
            key={character.id}
            name={character.name}
            detail={`${character.inStorage ? 'IN STORAGE · ' : ''}NPC · portrait and linked custom gear included`}
            busy={busyAction === `character:${character.id}`}
            disabled={busyAction !== null}
            onExport={() => void exportCharacter(character)}
          />
        ));
    }
    if (category === 'weapons') {
      return customWeapons.length === 0
        ? renderEmptyExportCategory('No custom weapons to export.')
        : customWeapons.map(weapon => (
          <IndividualExportRow
            key={weapon.id}
            name={weapon.name}
            detail="CUSTOM WEAPON"
            busy={busyAction === `weapon:${weapon.id}`}
            disabled={busyAction !== null}
            onExport={() => void exportEquipment('weapon', weapon)}
          />
        ));
    }
    if (category === 'armor') {
      return customArmor.length === 0
        ? renderEmptyExportCategory('No custom armor to export.')
        : customArmor.map(armor => (
          <IndividualExportRow
            key={armor.id}
            name={armor.name}
            detail="CUSTOM ARMOR"
            busy={busyAction === `armor:${armor.id}`}
            disabled={busyAction !== null}
            onExport={() => void exportEquipment('armor', armor)}
          />
        ));
    }
    if (category === 'propsBuildings') {
      return customPropBuildingItems.length === 0
        ? renderEmptyExportCategory('No custom props or buildings have been saved yet.')
        : customPropBuildingItems.map(item => (
          <IndividualExportRow
            key={item.id}
            name={item.name}
            detail={`${item.displayMode === 'building' ? 'BUILDING' : 'PROP'} · reusable campaign library item${item.fo3ModelPath ? ' · local FO3/FNV mesh reference' : ''}`}
            busy={busyAction === `prop:${item.id}`}
            disabled={busyAction !== null}
            onExport={() => void exportPropBuilding(item)}
          />
        ));
    }

    if (customVehicles.length === 0 && vehicleCharacters.length === 0) {
      return renderEmptyExportCategory('No vehicles to export.');
    }
    return (
      <View>
        {customVehicles.length > 0 && (
          <>
            <Text style={{ paddingTop: 6, fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>CUSTOM VEHICLE PROFILES</Text>
            {customVehicles.map(vehicle => (
              <IndividualExportRow
                key={`profile:${vehicle.id}`}
                name={vehicle.name}
                detail={`${vehicle.category.toUpperCase()} · editable vehicle profile${vehicle.portrait ? ' · picture included' : ''}`}
                busy={busyAction === `vehicle:${vehicle.id}`}
                disabled={busyAction !== null}
                onExport={() => void exportVehicle(vehicle)}
              />
            ))}
          </>
        )}
        {vehicleCharacters.length > 0 && (
          <>
            <Text style={{ paddingTop: 10, fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>VEHICLES IN CAMPAIGN</Text>
            {vehicleCharacters.map(character => {
              const structure = character.vehicle?.systems.find(system => system.kind === 'structure');
              return (
                <IndividualExportRow
                  key={`campaign:${character.id}`}
                  name={character.name}
                  detail={`CAMPAIGN VEHICLE · structure ${character.currentHp}/${character.maxHp}${structure ? ` · ${structure.currentHp}/${structure.maxHp} HP` : ''}`}
                  busy={busyAction === `character:${character.id}`}
                  disabled={busyAction !== null}
                  onExport={() => void exportCharacter(character)}
                />
              );
            })}
          </>
        )}
      </View>
    );
  };

  return (
    <View testID="landscape-screen-campaign" style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'web' ? (mobileWebLandscape ? 8 : 67) : 0 }}>
      <ScrollView
        ref={campaignScrollRef}
        contentContainerStyle={{ padding: mobileWebLandscape ? 10 : 16, paddingBottom: insets.bottom + 100 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 8, marginBottom: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Text style={{ fontSize: mobileWebLandscape ? 18 : 22, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2, textAlign: 'center' }}>CAMPAIGN</Text>
            <MultiplayerStatusPill compact />
            <DiceRollerLauncher testID="campaign-dice-roller-open" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 7 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Main Menu"
              testID="campaign-main-menu-button"
              onPress={() => router.replace('/main-menu')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
            >
              <Feather name="home" size={14} color={colors.primary} />
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.7, textTransform: 'uppercase' }}>
                Main Menu
              </Text>
            </TouchableOpacity>
            <AppTourTarget id="campaign.options">
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Campaign options"
                testID="campaign-options-button"
                onPress={() => {
                  setShowCampaignOptions(true);
                  completeAction('campaign-options-opened');
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
              >
                <Feather name="settings" size={15} color={colors.primary} />
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>OPTIONS</Text>
              </TouchableOpacity>
            </AppTourTarget>
            <AppTourTarget id="campaign.save">
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Save Campaign"
                testID="campaign-save-button"
                onPress={() => {
                  setShowCampaignLibrary(true);
                  completeAction('campaign-library-opened');
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
              >
                <Feather name="save" size={14} color={colors.primary} />
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.7, textTransform: 'uppercase' }}>
                  Save Campaign
                </Text>
              </TouchableOpacity>
            </AppTourTarget>
          </View>
        </View>
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, letterSpacing: 1, marginBottom: mobileWebLandscape ? 10 : 20 }}>
          Manage campaign assets, save/load campaigns, and use campaign tools.
        </Text>

        {/* Status */}
        {status && (
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 14,
            borderRadius: colors.radius,
            borderWidth: 1,
            backgroundColor: status.type === 'success'
              ? colors.success + '22'
              : status.type === 'warning'
                ? colors.warning + '22'
                : colors.destructive + '22',
            borderColor: status.type === 'success' ? colors.success : status.type === 'warning' ? colors.warning : colors.destructive,
            marginBottom: 16,
          }}>
            <Feather
              name={status.type === 'success' ? 'check-circle' : status.type === 'warning' ? 'alert-triangle' : 'alert-circle'}
              size={18}
              color={status.type === 'success' ? colors.success : status.type === 'warning' ? colors.warning : colors.destructive}
            />
            <Text style={{ color: status.type === 'success' ? colors.success : status.type === 'warning' ? colors.warning : colors.destructive, fontFamily: 'Inter_500Medium', fontSize: 14, flex: 1 }}>
              {status.message}
            </Text>
          </View>
        )}

        {!isPlayerClient ? (
          <TouchableOpacity
            testID="campaign-quick-tools-open"
            accessibilityRole="button"
            accessibilityLabel="Open GM Quick Tools"
            onPress={() => {
              setCapsAwardInput('');
              setCapsAwardMessage(null);
              setShowQuickTools(true);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 9,
              minHeight: 48,
              padding: 14,
              marginBottom: 9,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.primary + '77',
              borderRadius: colors.radius,
            }}
          >
            <Feather name="zap" size={17} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
              GM QUICK TOOLS
            </Text>
            <Feather name="chevron-down" size={15} color={colors.primary} />
          </TouchableOpacity>
        ) : null}

        <AppTourTarget id="campaign.toolChest" style={{ width: '100%' }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Open Campaign Tool Chest"
            testID="campaign-tool-chest-open"
            onPress={() => {
              setShowCampaignToolChest(true);
              completeAction('campaign-tool-chest-opened');
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 9,
              padding: 14,
              marginBottom: 16,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.primary + '77',
              borderRadius: colors.radius,
            }}
          >
            <Feather name="briefcase" size={17} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
              CAMPAIGN TOOL CHEST
            </Text>
          </TouchableOpacity>
        </AppTourTarget>
        <CampaignToolsPanel
          visible={showCampaignToolChest}
          onClose={() => setShowCampaignToolChest(false)}
          lootTables={lootTables}
          encounterTables={encounterTables}
          campaignMaps={campaignMaps}
          characters={characters}
          onChange={saveCampaignTools}
          isPlayer={isPlayerClient}
          assignedPlayerCharacterId={multiplayer?.assignedCharacter?.id}
          onRemoteShopPurchase={(shopId, stockId, itemName) => {
            if (!multiplayer?.assignedCharacter?.id || !multiplayer.submitCombatAction) {
              return Promise.reject(new Error('No online character is assigned to this player.'));
            }
            return multiplayer.submitCombatAction({
              characterId: multiplayer.assignedCharacter.id,
              kind: 'interact',
              summary: `Buy ${itemName} from merchant`,
              apCost: 0,
              stage: 'shop-purchase',
              shopId,
              stockId,
              quantity: 1,
            });
          }}
        />
        {/* Campaign asset summary and individual JSON exports */}
        <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 16 }}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2, marginBottom: 4 }}>CAMPAIGN ASSETS</Text>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 10 }}>
            Tap a category to see its records and download individual JSON files.
          </Text>
          {([
            { id: 'players', label: 'Player Characters', value: pcs.length, icon: 'user' },
            { id: 'npcs', label: 'NPCs / Enemies', value: npcs.length, icon: 'user-x' },
            { id: 'weapons', label: 'Custom Weapons', value: customWeapons.length, icon: 'crosshair' },
            { id: 'armor', label: 'Custom Armor', value: customArmor.length, icon: 'shield' },
            { id: 'vehicles', label: 'Vehicles', value: customVehicles.length + vehicleCharacters.length, icon: 'truck' },
            { id: 'propsBuildings', label: 'Custom Props / Buildings', value: customPropBuildingItems.length, icon: 'box' },
          ] as const).map((stat, index, list) => {
            const expanded = expandedExportCategory === stat.id;
            return (
              <View key={stat.id} style={{ borderBottomWidth: index < list.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityLabel={`${stat.label}, ${stat.value} items${expanded ? ', expanded' : ', collapsed'}`}
                  testID={`campaign-assets-toggle-${stat.id}`}
                  onPress={() => setExpandedExportCategory(current => current === stat.id ? null : stat.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingVertical: 7 }}
                >
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: expanded ? colors.primary + '22' : colors.secondary, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                    <Feather name={stat.icon} size={16} color={colors.primary} />
                  </View>
                  <Text style={{ flex: 1, fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{stat.label}</Text>
                  <Text style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.primary, marginRight: 8 }}>{stat.value}</Text>
                  <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={colors.mutedForeground} />
                </TouchableOpacity>
                {expanded && (
                  <View testID={`campaign-assets-content-${stat.id}`} style={{ paddingLeft: 42, paddingBottom: 8 }}>
                    {renderCategoryExports(stat.id)}
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* Actions */}
        <View style={{ gap: 12 }}>
          {/* Export */}
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.primary,
              borderRadius: colors.radius,
              padding: 16,
              gap: 14,
            }}
            onPress={openExportModal}
            disabled={busyAction !== null}
          >
            <Feather name="download" size={22} color={colors.primaryForeground} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, textTransform: 'uppercase' }}>{busyAction === 'campaign' ? 'PREPARING CAMPAIGN…' : 'Export Campaign'}</Text>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.primaryForeground + 'cc', marginTop: 2 }}>
                Save characters, portraits & custom equipment in one JSON file
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.primaryForeground} />
          </TouchableOpacity>

          {/* Import */}
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.secondary,
              borderRadius: colors.radius,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 14,
            }}
            onPress={handleImportFile}
            disabled={busyAction !== null}
          >
            <Feather name="upload" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{busyAction === 'import' ? 'IMPORTING JSON…' : 'LOAD JSON FILE'}</Text>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
                Import a campaign, character, custom weapon, or custom armor
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>

          <TouchableOpacity
            style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7 }}
            onPress={() => setShowImportModal(true)}
            disabled={busyAction !== null}
          >
            <Feather name="clipboard" size={14} color={colors.primary} />
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.5 }}>PASTE JSON INSTEAD</Text>
          </TouchableOpacity>

          {!isPlayerClient ? (
            <TouchableOpacity
              testID="campaign-auto-backup-open"
              accessibilityRole="button"
              accessibilityLabel="Restore Auto-Backup"
              onPress={() => void openAutoBackupModal()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 9,
                minHeight: 46,
                paddingHorizontal: 14,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.primary + '77',
                borderRadius: colors.radius,
              }}
            >
              <Feather name="rotate-ccw" size={16} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.8 }}>
                RESTORE AUTO-BACKUP
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* Clear */}
          <TouchableOpacity
            testID="campaign-clear-button"
            accessibilityRole="button"
            accessibilityLabel="Clear Campaign"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.secondary,
              borderRadius: colors.radius,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.destructive + '66',
              gap: 14,
            }}
            onPress={handleReset}
          >
            <Feather name="trash-2" size={22} color={colors.destructive} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.destructive }}>CLEAR CAMPAIGN</Text>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
                Remove all characters and custom equipment
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {operationProgress ? (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 12, borderRadius: colors.radius, backgroundColor: colors.secondary }}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text testID="campaign-operation-progress" style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
              {operationProgress}
            </Text>
          </View>
        ) : null}

        <QuickRulesReference />
      </ScrollView>

      <Modal
        visible={showQuickTools}
        transparent
        animationType="slide"
        onRequestClose={() => setShowQuickTools(false)}
        testID="campaign-quick-tools-modal"
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.78)' }}>
          <View style={{
            width: '100%',
            maxWidth: 600,
            alignSelf: 'center',
            paddingBottom: Math.max(insets.bottom, 10),
            backgroundColor: colors.background,
            borderTopLeftRadius: 18,
            borderTopRightRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 18,
              paddingVertical: 15,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              backgroundColor: colors.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
            }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                <Feather name="zap" size={17} color={colors.primary} />
                <Text accessibilityRole="header" style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 14, letterSpacing: 1.2 }}>
                  GM QUICK TOOLS
                </Text>
              </View>
              <TouchableOpacity
                testID="campaign-quick-tools-close"
                accessibilityRole="button"
                accessibilityLabel="Close GM Quick Tools"
                onPress={() => setShowQuickTools(false)}
                style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 570 }} contentContainerStyle={{ padding: 16, gap: 14 }}>
            <View testID="campaign-clock" style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Feather name="clock" size={16} color={colors.primary} />
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.2 }}>CAMPAIGN CLOCK</Text>
                </View>
                <Text testID="campaign-clock-elapsed" style={{ fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
                  {formatCampaignDuration(campaignElapsedMinutes)}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                {([1, 6, 12, 24] as const).map(hours => (
                  <TouchableOpacity
                    key={hours}
                    testID={`campaign-advance-time-${hours}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Advance campaign time by ${hours} hour${hours === 1 ? '' : 's'}`}
                    onPress={() => {
                      void advanceCampaignTime(hours).catch(error => {
                        showStatus('error', error instanceof Error
                          ? `Time was not advanced: ${error.message}`
                          : 'Time was not advanced because a recovery snapshot could not be saved.');
                      });
                    }}
                    style={{ flexGrow: 1, minWidth: 74, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 11, borderRadius: 7, borderWidth: 1, borderColor: colors.primary + '77', backgroundColor: colors.card }}
                  >
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>+{hours} HOUR{hours === 1 ? '' : 'S'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 15 }}>
                Advance time to resolve recovery, withdrawal, radiation, poison, and chem timers.
              </Text>
            </View>
            <View
              testID="campaign-caps-award"
              style={{
                padding: 14,
                gap: 10,
                borderRadius: colors.radius,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="dollar-sign" size={16} color={colors.primary} />
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.2 }}>
                  CAPS WALLET
                </Text>
              </View>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 15 }}>
                Adjust one character's balance or split an award evenly across active player characters. Every change is recorded in the campaign and combat logs.
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {([
                  ['award', 'AWARD ONE'],
                  ['deduct', 'DEDUCT ONE'],
                  ['split', 'SPLIT PARTY'],
                ] as const).map(([mode, label]) => (
                  <TouchableOpacity
                    key={mode}
                    testID={`campaign-caps-mode-${mode}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: capsActionMode === mode }}
                    onPress={() => {
                      setCapsActionMode(mode);
                      setCapsAwardMessage(null);
                    }}
                    style={{
                      flexGrow: 1,
                      minHeight: 38,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: 10,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: capsActionMode === mode ? colors.primary : colors.border,
                      backgroundColor: capsActionMode === mode ? colors.primary + '18' : colors.background,
                    }}
                  >
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                testID="campaign-caps-award-amount"
                accessibilityLabel="Caps amount"
                value={capsAwardInput}
                onChangeText={value => setCapsAwardInput(value.replace(/[^0-9]/g, '').slice(0, 16))}
                keyboardType="number-pad"
                placeholder={capsActionMode === 'deduct' ? 'Amount to deduct' : 'Amount'}
                placeholderTextColor={colors.mutedForeground}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 12,
                  borderRadius: colors.radius,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  color: colors.foreground,
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                }}
              />
              {capsAwardMessage ? (
                <Text
                  testID="campaign-caps-award-message"
                  style={{
                    fontSize: 10,
                    color: capsAwardMessage.type === 'success' ? colors.success : colors.destructive,
                  }}
                >
                  {capsAwardMessage.text}
                </Text>
              ) : null}
              {capsActionMode === 'split' ? (
                <TouchableOpacity
                  testID="campaign-caps-split-party"
                  accessibilityRole="button"
                  accessibilityLabel={`Split ${capsAwardInput || 'Caps'} evenly across the active party`}
                  disabled={!Number.isSafeInteger(Number.parseInt(capsAwardInput, 10))
                    || Number.parseInt(capsAwardInput, 10) < 1
                    || pcs.filter(character => !character.inStorage).length === 0}
                  onPress={splitCapsAcrossParty}
                  style={{
                    minHeight: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 10,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: colors.primary + '77',
                    backgroundColor: colors.background,
                    opacity: !Number.isSafeInteger(Number.parseInt(capsAwardInput, 10))
                      || Number.parseInt(capsAwardInput, 10) < 1
                      || pcs.filter(character => !character.inStorage).length === 0 ? 0.5 : 1,
                  }}
                >
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                    SPLIT EVENLY ACROSS ACTIVE PARTY
                  </Text>
                </TouchableOpacity>
              ) : pcs.length === 0 ? (
                <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                  No player characters are available for a Caps award.
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {pcs.map(character => {
                    const amount = Number.parseInt(capsAwardInput, 10);
                    const disabled = !Number.isSafeInteger(amount) || amount < 1
                      || (capsActionMode === 'deduct' && amount > (character.caps ?? 0));
                    return (
                      <TouchableOpacity
                        key={character.id}
                        testID={`campaign-caps-award-${character.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${capsActionMode === 'deduct' ? 'Deduct' : 'Award'} ${capsAwardInput || 'Caps'} ${capsActionMode === 'deduct' ? 'from' : 'to'} ${character.name}`}
                        disabled={disabled}
                        onPress={() => adjustCapsForCharacter(character)}
                        style={{
                          minHeight: 48,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 9,
                          paddingHorizontal: 10,
                          borderRadius: 7,
                          borderWidth: 1,
                          borderColor: disabled ? colors.border : colors.primary + '77',
                          backgroundColor: colors.background,
                          opacity: disabled ? 0.5 : 1,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>
                            {character.name || 'Unnamed character'}{character.inStorage ? ' · IN STORAGE' : ''}
                          </Text>
                          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                            Balance: {(character.caps ?? 0).toLocaleString()} Caps
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <Feather name={capsActionMode === 'deduct' ? 'minus-circle' : 'plus-circle'} size={15} color={disabled ? colors.mutedForeground : colors.primary} />
                          <Text style={{ color: disabled ? colors.mutedForeground : colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>
                            {capsActionMode === 'deduct' ? 'DEDUCT' : 'AWARD'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showExportModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowExportModal(false)}
        testID="campaign-export-modal"
      >
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.85)' }}>
          <View style={{ width: '100%', maxWidth: 440, backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <Text accessibilityRole="header" style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, textTransform: 'uppercase' }}>
                Export Campaign
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={() => setShowExportModal(false)}
                style={{ padding: 6 }}
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5, marginBottom: 8 }}>
              Export file name
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TextInput
                testID="campaign-export-filename"
                accessibilityLabel="Export file name"
                style={{
                  flex: 1,
                  backgroundColor: colors.input,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  color: colors.foreground,
                  fontFamily: 'Inter_400Regular',
                  fontSize: 14,
                }}
                value={exportName}
                onChangeText={setExportName}
                placeholder={defaultExportName(campaignName)}
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.mutedForeground, marginLeft: 8 }}>.json</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <TouchableOpacity
                testID="campaign-export-cancel"
                onPress={() => setShowExportModal(false)}
                style={{ paddingHorizontal: 14, paddingVertical: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="campaign-export-confirm"
                disabled={busyAction !== null || !exportName.trim()}
                onPress={() => {
                  setShowExportModal(false);
                  void handleExport();
                }}
                style={{ paddingHorizontal: 14, paddingVertical: 11, borderRadius: colors.radius, backgroundColor: busyAction === null && exportName.trim() ? colors.primary : colors.secondary }}
              >
                <Text style={{ color: busyAction === null && exportName.trim() ? colors.primaryForeground : colors.mutedForeground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>Export Campaign</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showAutoBackupModal}
        animationType="slide"
        onRequestClose={() => {
          if (!autoBackupRestoring) setShowAutoBackupModal(false);
        }}
      >
        <View style={{
          flex: 1,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingHorizontal: 12,
          backgroundColor: colors.background,
        }}>
          <View style={{
            flex: 1,
            width: '100%',
            maxWidth: 680,
            alignSelf: 'center',
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: colors.radius,
            overflow: 'hidden',
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                <Feather name="rotate-ccw" size={17} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.2 }}>
                  RESTORE AUTO-BACKUP
                </Text>
              </View>
              <TouchableOpacity
                testID="campaign-auto-backup-close"
                accessibilityRole="button"
                accessibilityLabel="Close auto-backup history"
                disabled={autoBackupRestoring}
                onPress={() => setShowAutoBackupModal(false)}
                style={{ padding: 5, opacity: autoBackupRestoring ? 0.5 : 1 }}
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17 }}>
                Up to five recent recovery points are kept on this device. Select one to preview it before restoring.
              </Text>
              {campaignAutoBackupError ? (
                <Text testID="campaign-auto-backup-error" style={{ color: colors.destructive, fontSize: 11, lineHeight: 16 }}>
                  {campaignAutoBackupError}
                </Text>
              ) : null}
              {autoBackupsLoading ? (
                <View style={{ alignItems: 'center', paddingVertical: 28 }}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 8 }}>Loading recovery points…</Text>
                </View>
              ) : autoBackups.length === 0 ? (
                <View testID="campaign-auto-backup-empty" style={{
                  alignItems: 'center',
                  padding: 20,
                  gap: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  backgroundColor: colors.background,
                }}>
                  <Feather name="archive" size={22} color={colors.mutedForeground} />
                  <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>
                    No auto-backups yet
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, textAlign: 'center', lineHeight: 16 }}>
                    A recovery point is created as you edit the campaign, advance time, or load an encounter.
                  </Text>
                </View>
              ) : (
                <View testID="campaign-auto-backup-list" style={{ gap: 7 }}>
                  {autoBackups.map(backup => {
                    const selected = backup.id === selectedAutoBackupId;
                    return (
                      <TouchableOpacity
                        key={backup.id}
                        testID={`campaign-auto-backup-row-${backup.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Recovery snapshot ${new Date(backup.createdAt).toLocaleString()}`}
                        accessibilityState={{ selected }}
                        onPress={() => setSelectedAutoBackupId(backup.id)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          padding: 11,
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: selected ? colors.primary : colors.border,
                          borderRadius: colors.radius,
                          backgroundColor: selected ? colors.primary + '18' : colors.background,
                        }}
                      >
                        <Feather name={selected ? 'check-circle' : 'clock'} size={17} color={selected ? colors.primary : colors.mutedForeground} />
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>
                            {new Date(backup.createdAt).toLocaleString()}
                          </Text>
                          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                            {backup.reason === 'before-time'
                              ? 'Before advancing campaign time'
                              : backup.reason === 'before-encounter'
                                ? 'Before loading an encounter'
                                : backup.reason === 'before-restore'
                                  ? 'Before restoring another backup'
                                  : 'Campaign edit recovery point'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              {selectedAutoBackup && selectedAutoBackupPreview ? (
                <View testID="campaign-auto-backup-preview" style={{
                  padding: 13,
                  gap: 8,
                  borderWidth: 1,
                  borderColor: colors.primary + '77',
                  borderRadius: colors.radius,
                  backgroundColor: colors.background,
                }}>
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 }}>
                    SNAPSHOT PREVIEW
                  </Text>
                  <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>
                    {selectedAutoBackupPreview.campaignName}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17 }}>
                    {selectedAutoBackupPreview.activeMapName} · {selectedAutoBackupPreview.characters} characters · {selectedAutoBackupPreview.tokens} board tokens
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17 }}>
                    Campaign time: {formatCampaignDuration(selectedAutoBackupPreview.campaignElapsedMinutes)} · Round {selectedAutoBackupPreview.currentRound}
                    {selectedAutoBackupPreview.combatActive ? ' · Combat active' : ''}
                  </Text>
                </View>
              ) : selectedAutoBackup ? (
                <Text style={{ color: colors.destructive, fontSize: 11 }}>
                  This snapshot could not be previewed and cannot be restored.
                </Text>
              ) : null}
              <TouchableOpacity
                testID="campaign-auto-backup-confirm-restore"
                accessibilityRole="button"
                accessibilityLabel="Restore selected auto-backup"
                disabled={autoBackupsLoading || autoBackupRestoring || !selectedAutoBackup || !selectedAutoBackupPreview}
                accessibilityState={{
                  disabled: autoBackupsLoading || autoBackupRestoring || !selectedAutoBackup || !selectedAutoBackupPreview,
                }}
                onPress={() => void restoreSelectedAutoBackup()}
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 48,
                  marginTop: 2,
                  borderRadius: colors.radius,
                  backgroundColor: selectedAutoBackup && selectedAutoBackupPreview && !autoBackupRestoring
                    ? colors.primary
                    : colors.secondary,
                  opacity: autoBackupRestoring ? 0.65 : 1,
                }}
              >
                {autoBackupRestoring ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Text style={{
                    color: selectedAutoBackup && selectedAutoBackupPreview ? colors.primaryForeground : colors.mutedForeground,
                    fontFamily: 'Inter_700Bold',
                    fontSize: 11,
                    letterSpacing: 0.8,
                  }}>
                    RESTORE SELECTED SNAPSHOT
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Cross-platform import conflict prompt */}
      <Modal visible={conflictPrompt !== null} transparent animationType="fade" onRequestClose={() => settleConflictPrompt('cancel')}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.85)' }}>
          <View style={{ width: '100%', maxWidth: 440, backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 18 }}>
            <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, marginBottom: 8 }}>
              {conflictPrompt?.title}
            </Text>
            <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 19, marginBottom: 18 }}>
              {conflictPrompt?.message}
            </Text>
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => settleConflictPrompt('replace')}
                style={{ backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 12, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>REPLACE MATCHING</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => settleConflictPrompt('keep')}
                style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingVertical: 12, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>KEEP EXISTING</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => settleConflictPrompt('cancel')} style={{ paddingVertical: 10, alignItems: 'center' }}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CANCEL IMPORT</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <CampaignOptionsModal
        visible={showCampaignOptions}
        onClose={() => {
          setShowCampaignOptions(false);
          completeAction('campaign-options-closed');
        }}
        onTourDismiss={() => setShowCampaignOptions(false)}
      />
      <CampaignLibraryModal
        visible={showCampaignLibrary}
        onClose={() => setShowCampaignLibrary(false)}
        onTourDismiss={() => setShowCampaignLibrary(false)}
        onCampaignLoaded={statusMessage => {
          setShowCampaignLibrary(false);
          completeAction('campaign-library-loaded');
          if (statusMessage) showStatus('success', statusMessage);
        }}
      />

      {/* Import JSON Paste Modal (web + native fallback) */}
      <Modal
        visible={showImportModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (busyAction === null) setShowImportModal(false);
        }}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>PASTE EXPORTED JSON</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Close import"
                accessibilityState={{ disabled: busyAction !== null }}
                disabled={busyAction !== null}
                onPress={() => setShowImportModal(false)}
                style={{ opacity: busyAction !== null ? 0.45 : 1 }}
              >
                <Feather name="x" size={22} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <TextInput
              testID="campaign-import-json-input"
              editable={busyAction === null}
              style={{
                backgroundColor: colors.input,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: colors.radius,
                padding: 12,
                color: colors.foreground,
                fontFamily: 'Inter_400Regular',
                fontSize: 12,
                height: 160,
                textAlignVertical: 'top',
              }}
              value={importJson}
              onChangeText={setImportJson}
              placeholder="Paste campaign, character, weapon, or armor JSON here..."
              placeholderTextColor={colors.mutedForeground}
              multiline
            />
            {busyAction === 'import' && operationProgress ? (
              <View
                accessibilityLiveRegion="polite"
                testID="campaign-import-progress"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: colors.radius, backgroundColor: colors.secondary }}
              >
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                  {operationProgress}
                </Text>
              </View>
            ) : null}
            <TouchableOpacity
              testID="campaign-import-json-submit"
              style={{ backgroundColor: importJson.trim() ? colors.primary : colors.secondary, borderRadius: colors.radius, paddingVertical: 14, alignItems: 'center', marginTop: 12, marginBottom: 8 }}
              accessibilityState={{ disabled: !importJson.trim() || busyAction !== null }}
              disabled={!importJson.trim() || busyAction !== null}
              onPress={handleImportText}
            >
              <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: importJson.trim() && busyAction === null ? colors.primaryForeground : colors.mutedForeground, letterSpacing: 1 }}>
                {busyAction === 'import' ? 'IMPORTING JSON…' : 'IMPORT JSON'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({});
