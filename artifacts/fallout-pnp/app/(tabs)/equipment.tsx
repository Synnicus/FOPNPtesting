import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  AppState,
  Image, Modal, Platform, ScrollView, View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { LocalizedAlert as Alert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity, localizedConfirm } from '@/components/LocalizedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer, useAudioPlayer } from 'expo-audio';
import Svg, { G, Path } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { useApp } from '@/context/AppContext';
import type { CombatWeaponSoundProfileId, CustomCombatWeaponSoundProfile } from '@/context/types';
import {
  COMBAT_WEAPON_SOUND_PROFILES,
  COMBAT_WEAPON_SOUND_BASE_VOLUME,
  getCombatWeaponSoundProfile,
  getCombatWeaponSoundProfileId,
  getDefaultCombatWeaponSoundProfileId,
  getWeaponsUsingCombatWeaponSoundProfile,
} from '@/data/combatSoundProfiles';
import { COMBAT_WEAPON_SOUND_ASSETS, getCombatWeaponSoundAsset } from '@/data/combatSoundAssets';
import {
  isCustomCombatWeaponSoundProfileCollection,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES,
  updateCustomCombatWeaponSoundProfile,
} from '@/data/combatWeaponSoundProfiles';
import {
  BUILT_IN_RULE_TAGS,
  getSelectableArmorTags,
  getSelectableWeaponTags,
  getCampaignRuleTagDisplayLabel,
  inferWeaponTags,
  normalizeRuleTag,
  parseRuleTagList,
  snapshotSelectedRuleTagLabels,
  computeCustomWeaponModEffects,
} from '@/data/customRules';
import { ScrollableTabStrip } from '@/components/ScrollableTabStrip';
import { AppTourTarget } from '@/components/AppTourTarget';
import { BUILT_IN_WEAPONS, WEAPON_CATEGORIES, WEAPON_CATEGORY_LABELS, WEAPON_CATEGORY_ORDER, DAMAGE_TYPES, formatWeaponDamage, formatWeaponAP, formatWeaponCapacity, getWeaponAttackModes, getWeaponHands, weaponCategorySupportsAmmo } from '@/data/weapons';
import { WEAPON_MOD_DEFS, computeModEffects, WeaponModDef, ModAppliesTo } from '@/data/mods';
import { AMMO_TYPES, estimateAmmoBoxWeight, getAmmoBoxWeightFields, getAmmoReferenceEffects, getCustomAmmoReferenceUsage, validateCustomAmmo, type AmmoDamageComponent, type AmmoType, type AmmoComponentType, type AmmoWeightProfile } from '@/data/ammo';
import { requestCustomAmmoDeletionConfirmation } from '@/data/ammoDeletionConfirmation';
import {
  buildCustomChemDeletionMessage,
  requestCustomChemDeletionConfirmation,
} from '@/data/customChemDeletionConfirmation';
import { ALCOHOL_CONSUMABLES, CHEMS } from '@/data/chems';
import { CONSUMABLE_CATEGORIES, validateCustomConsumable } from '@/data/consumables';
import { ConsumableEffectBuilder } from '@/components/ConsumableEffectBuilder';
import { describeConsumableMechanics, hasConsumableMechanics } from '@/data/customConsumableEffects';
import { BUILT_IN_ARMOR } from '@/data/armor';
import { AP_COSTS } from '@/data/apCosts';
import { Weapon, WeaponCategory, Armor, DamageType, DAMAGE_TYPE_LABELS, DAMAGE_TYPE_NAMES, SPECIALStats, CharacterSkills, VehicleProfile, CustomConsumable, ConsumableCategory, ConsumableMechanics, CustomToolDefensiveBuffs, CustomToolProfile, SkillType, CustomAreaEffect, AreaAttackKind, CustomAreaDamageType, AreaRangeUnit, SKILL_LABELS as CHARACTER_SKILL_LABELS } from '@/context/types';
import { VehicleFormModal } from '@/components/VehicleFormModal';
import { CatalogImageEditor } from '@/components/CatalogImageEditor';
import { PortraitCardBackground } from '@/components/PortraitCardBackground';
import { MouseDraggableFlatList } from '@/components/MouseDraggableFlatList';
import { BUILT_IN_TOOLS, validateCustomTool, type ToolProfile } from '@/data/tools';
import CustomRulesPanel from '@/components/CustomRulesPanel';
import { SelectableTagMenu } from '@/components/SelectableTagMenu';
import { AREA_ATTACK_KINDS, AREA_DAMAGE_TYPES, groupCustomAreaEffectsByRadius, validateCustomAreaEffects } from '@/data/customAreaEffects';
import type { CustomAreaEffectZone } from '@/data/customAreaEffects';
import { vehicleTopDownSilhouette } from '@/data/vehicleSilhouettes';
import { defaultTrapIconId, trapIconAsset, type TrapArtworkOverride } from '@/data/trapArtwork';
import TrapTokenArtworkModal from '@/components/tactical/TrapTokenArtworkModal';
import type { TacticalBoard } from '@/data/tacticalBoard';
import { tr } from '@/components/tactical/i18n';
import {
  builtInVehicleArtId,
  builtInVehicleTopUri,
  useBuiltInVehicleTopArtLoading,
} from '@/components/tactical/builtInVehicleArt';
import {
  builtInVehicleCatalogId,
  resolveVehiclePerformance,
  spawnVehicleCharacter,
  vehiclePerformanceSummary,
  vehicleNozTankStatus,
  vehicleUpgradePlayNotes,
  VEHICLE_CATEGORIES,
} from '@/data/vehicles';

const genId = () => Date.now().toString() + Math.random().toString(36).substr(2, 9);
const AUDIO_BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function audioBytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index], second = bytes[index + 1], third = bytes[index + 2];
    result += AUDIO_BASE64[first >> 2] + AUDIO_BASE64[((first & 3) << 4) | ((second ?? 0) >> 4)]
      + (second === undefined ? '=' : AUDIO_BASE64[((second & 15) << 2) | ((third ?? 0) >> 6)])
      + (third === undefined ? '=' : AUDIO_BASE64[third & 63]);
  }
  return result;
}

function measureBrowserAudioDuration(file: globalThis.File): Promise<number> {
  const objectUrl = globalThis.URL.createObjectURL(file);
  const audio = new globalThis.Audio();
  audio.preload = 'metadata';
  return new Promise((resolve, reject) => {
    const finish = (durationMs?: number) => {
      clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      globalThis.URL.revokeObjectURL(objectUrl);
      if (durationMs && Number.isSafeInteger(durationMs) && durationMs > 0) resolve(durationMs);
      else reject(new Error('Audio duration is unavailable'));
    };
    const timeout = setTimeout(() => finish(), 15000);
    audio.onloadedmetadata = () => finish(Math.ceil(audio.duration * 1000));
    audio.onerror = () => finish();
    audio.src = objectUrl;
    audio.load();
  });
}

function measureNativeAudioDuration(uri: string): Promise<number> {
  const player = createAudioPlayer(uri, { updateInterval: 100 });
  return new Promise((resolve, reject) => {
    let finished = false;
    let subscription: { remove: () => void } | undefined;
    const finish = (durationSeconds?: number) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      subscription?.remove();
      player.remove();
      const durationMs = durationSeconds === undefined ? 0 : Math.ceil(durationSeconds * 1000);
      if (Number.isSafeInteger(durationMs) && durationMs > 0) resolve(durationMs);
      else reject(new Error('Audio duration is unavailable'));
    };
    const checkStatus = (status: { isLoaded: boolean; duration: number }) => {
      if (status.isLoaded && Number.isFinite(status.duration) && status.duration > 0) {
        finish(status.duration);
      }
    };
    const timeout = setTimeout(() => finish(), 15000);
    subscription = player.addListener('playbackStatusUpdate', checkStatus);
    checkStatus(player.currentStatus);
  });
}

function alertCombatWeaponSound(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    void pipBoyDialog.alert(title, message);
    return;
  }
  Alert.alert(title, message);
}

async function chooseCombatWeaponAudio(): Promise<{ audioDataUri: string; durationMs: number } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  if (asset.size !== undefined && asset.size > MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES) {
    alertCombatWeaponSound('Audio file is too large', 'Choose a sound clip under 6 MB.');
    return null;
  }
  const extension = asset.name.toLowerCase().split('.').pop();
  const mimeType = asset.mimeType?.toLowerCase()
    ?? ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' } as Record<string, string>)[extension ?? ''];
  if (!mimeType || !/^audio\/(?:mpeg|mp3|wav|x-wav|ogg|aac|mp4|webm)$/.test(mimeType)) {
    alertCombatWeaponSound('Unsupported audio file', 'Choose an MP3, WAV, OGG, AAC, M4A, or WebM sound clip.');
    return null;
  }
  const browserFile = Platform.OS === 'web'
    ? (asset as typeof asset & { file?: globalThis.File }).file
    : undefined;
  if (Platform.OS === 'web' && !browserFile) {
    alertCombatWeaponSound('Could not read audio', 'Try selecting the audio file again.');
    return null;
  }
  const durationMs = Platform.OS === 'web'
    ? await measureBrowserAudioDuration(browserFile!)
    : await measureNativeAudioDuration(asset.uri);
  let bytes: Uint8Array;
  if (Platform.OS === 'web') {
    bytes = new Uint8Array(await browserFile!.arrayBuffer());
  } else {
    bytes = new Uint8Array(await new ExpoFile(asset.uri).bytes());
  }
  if (bytes.byteLength > MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES) {
    alertCombatWeaponSound('Audio file is too large', 'Choose a sound clip under 6 MB.');
    return null;
  }
  if (bytes.byteLength === 0) {
    alertCombatWeaponSound('Audio file is empty', 'Choose an audio clip that contains sound.');
    return null;
  }
  return { audioDataUri: `data:${mimeType};base64,${audioBytesToBase64(bytes)}`, durationMs };
}

const SKILL_LABELS: Record<string, string> = {
  smallGuns: 'Small Guns', bigGuns: 'Big Guns', energyWeapons: 'Energy Weapons',
  meleeWeapons: 'Melee Weapons', unarmed: 'Unarmed', throwing: 'Throwing', natural: 'Natural', minesTraps: 'Mines & Traps',
};

const ARMOR_SPECIAL_FIELDS: { key: keyof SPECIALStats; label: string }[] = [
  { key: 'strength', label: 'Strength' }, { key: 'perception', label: 'Perception' },
  { key: 'endurance', label: 'Endurance' }, { key: 'charisma', label: 'Charisma' },
  { key: 'intelligence', label: 'Intelligence' }, { key: 'agility', label: 'Agility' },
  { key: 'luck', label: 'Luck' },
];
const ARMOR_SKILL_FIELDS: { key: keyof CharacterSkills; label: string }[] = [
  { key: 'smallGuns', label: 'Small Guns' }, { key: 'bigGuns', label: 'Big Guns' },
  { key: 'energyWeapons', label: 'Energy Weapons' }, { key: 'meleeWeapons', label: 'Melee Weapons' },
  { key: 'unarmed', label: 'Unarmed' }, { key: 'throwing', label: 'Throwing' },
  { key: 'firstAid', label: 'First Aid' }, { key: 'doctor', label: 'Doctor' },
  { key: 'sneak', label: 'Sneak' }, { key: 'lockpick', label: 'Lockpick' },
  { key: 'steal', label: 'Steal' }, { key: 'traps', label: 'Traps' },
  { key: 'science', label: 'Science' }, { key: 'repair', label: 'Repair' },
  { key: 'speech', label: 'Speech' }, { key: 'barter', label: 'Barter' },
  { key: 'gambling', label: 'Gambling' }, { key: 'outdoorsman', label: 'Outdoorsman' },
  { key: 'pilot', label: 'Pilot' },
];
const EMPTY_ARMOR_SPECIAL: Record<keyof SPECIALStats, number> = {
  strength: 0, perception: 0, endurance: 0, charisma: 0, intelligence: 0, agility: 0, luck: 0,
};
const EMPTY_ARMOR_SKILLS: Record<keyof CharacterSkills, number> = {
  smallGuns: 0, bigGuns: 0, energyWeapons: 0, meleeWeapons: 0, unarmed: 0, throwing: 0,
  firstAid: 0, doctor: 0, sneak: 0, lockpick: 0, steal: 0, traps: 0, science: 0, repair: 0,
  speech: 0, barter: 0, gambling: 0, outdoorsman: 0, pilot: 0,
};

// Categories that behave like a "gun" (use ammo types + gun-style mods).
const GUN_CATEGORIES: string[] = ['smallGuns', 'bigGuns', 'energyWeapons'];
const isGunCategory = (cat: string) => GUN_CATEGORIES.includes(cat);
const isMeleeCategory = (cat: string) => cat === 'meleeWeapons' || cat === 'unarmed' || cat === 'natural';

function CustomAreaEffectsEditor({
  effects,
  onChange,
  rangeUnit,
}: {
  effects: CustomAreaEffect[];
  onChange: (effects: CustomAreaEffect[]) => void;
  rangeUnit: AreaRangeUnit;
}) {
  const colors = useColors();
  const update = (id: string, patch: Partial<CustomAreaEffect>) =>
    onChange(effects.map(effect => effect.id === id ? { ...effect, ...patch } : effect));
  const zones = groupCustomAreaEffectsByRadius(effects);
  const addEffectToZone = (zone: CustomAreaEffectZone) => {
    if (effects.length >= 8) return;
    onChange([...effects, {
      id: genId(),
      label: `Effect ${effects.length + 1}`,
      kind: 'explosion',
      damageType: 'normal',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      radius: zone.radius,
    }]);
  };
  const addZone = () => {
    if (effects.length >= 8) return;
    const maximumRadius = Math.max(0, ...effects.map(effect => effect.radius ?? 0));
    const radius = Math.min(100000, maximumRadius + 1);
    onChange([...effects, {
      id: genId(),
      label: `Effect ${effects.length + 1}`,
      kind: 'explosion',
      damageType: 'normal',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      radius,
    }]);
  };
  const updateZoneRadius = (zone: CustomAreaEffectZone, radius?: number) => {
    const zoneEffectIds = new Set(zone.effects.map(effect => effect.id));
    onChange(effects.map(effect => zoneEffectIds.has(effect.id) ? { ...effect, radius } : effect));
  };
  const removeZone = (zone: CustomAreaEffectZone) => {
    const zoneEffectIds = new Set(zone.effects.map(effect => effect.id));
    onChange(effects.filter(effect => !zoneEffectIds.has(effect.id)));
  };
  const numberInput = (value: number | undefined, placeholder: string, onValue: (value: number | undefined) => void) => (
    <TextInput
      value={value === undefined ? '' : String(value)}
      onChangeText={text => {
        const cleaned = text.replace(/[^0-9]/g, '');
        onValue(cleaned === '' ? undefined : Number.parseInt(cleaned, 10));
      }}
      keyboardType="numeric"
      placeholder={placeholder}
      placeholderTextColor={colors.mutedForeground}
      style={{ width: 75, padding: 7, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: 5, textAlign: 'center' }}
    />
  );
  const chipStyle = (selected: boolean) => ({
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: selected ? colors.primary : colors.border,
    borderRadius: 5,
    backgroundColor: selected ? colors.primary + '22' : colors.secondary,
  });
  const validationMessage = validateCustomAreaEffects(effects, rangeUnit)[0]
    ?? (effects.some(effect => effect.radius === undefined)
      ? 'Set a radius for every blast zone before using this profile in combat.'
      : undefined);

  return (
    <View style={{ gap: 10, padding: 11, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>AREA BLAST ZONES</Text>
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Distances use hexes; 1 hex = 1 meter.</Text>
        </View>
        {effects.length < 8 && (
          <TouchableOpacity testID="custom-area-add-zone" onPress={addZone} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 5, borderWidth: 1, borderColor: colors.primary }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>+ BLAST ZONE</Text>
          </TouchableOpacity>
        )}
      </View>
      {zones.map((zone, zoneIndex) => (
        <View key={zone.radius === undefined ? 'missing-radius' : `radius-${zone.radius}`} testID={`custom-area-zone-${zoneIndex}`} style={{ gap: 9, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 0.5 }}>BLAST ZONE</Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{zoneIndex + 1}</Text>
            </View>
            <TouchableOpacity testID={`custom-area-remove-zone-${zoneIndex}`} onPress={() => removeZone(zone)} accessibilityLabel={`Remove blast zone ${zoneIndex + 1}`}>
              <Feather name="trash-2" size={16} color={colors.destructive} />
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 9, color: colors.mutedForeground }}>MAX RADIUS</Text>
            {numberInput(zone.radius, 'Required', value => updateZoneRadius(zone, value))}
          </View>
          {zone.effects.map((effect, effectIndex) => (
            <View key={effect.id} style={{ gap: 8, padding: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 5, backgroundColor: colors.secondary }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <TextInput
                  value={effect.label}
                  onChangeText={label => update(effect.id, { label })}
                  placeholder={`Effect ${effectIndex + 1}`}
                  placeholderTextColor={colors.mutedForeground}
                  style={{ flex: 1, padding: 6, color: colors.foreground, borderBottomWidth: 1, borderBottomColor: colors.border }}
                />
                <TouchableOpacity onPress={() => onChange(effects.filter(item => item.id !== effect.id))} accessibilityLabel={`Remove ${effect.label}`}>
                  <Feather name="trash-2" size={16} color={colors.destructive} />
                </TouchableOpacity>
              </View>
              <Text style={{ fontSize: 9, color: colors.mutedForeground }}>EFFECT KIND</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                {AREA_ATTACK_KINDS.map((kind: AreaAttackKind) => (
                  <TouchableOpacity key={kind} onPress={() => update(effect.id, { kind })} style={chipStyle(effect.kind === kind)}>
                    <Text style={{ fontSize: 9, color: effect.kind === kind ? colors.primary : colors.foreground }}>{kind.replace(/([A-Z])/g, ' $1')}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 9, color: colors.mutedForeground }}>DAMAGE / EXPOSURE TYPE</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                {AREA_DAMAGE_TYPES.map((type: CustomAreaDamageType) => (
                  <TouchableOpacity key={type} onPress={() => update(effect.id, { damageType: type })} style={chipStyle(effect.damageType === type)}>
                    <Text style={{ fontSize: 9, color: effect.damageType === type ? colors.primary : colors.foreground }}>{type}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                {[
                  { label: 'DICE', value: effect.damageDieCount, key: 'damageDieCount' as const },
                  { label: 'DIE', value: effect.damageDie, key: 'damageDie' as const },
                  { label: effect.damageType === 'radiation' ? 'EXPOSURE' : 'BONUS', value: effect.damageBonus, key: 'damageBonus' as const },
                ].map(field => (
                  <View key={field.key} style={{ gap: 3, alignItems: 'center' }}>
                    <Text style={{ fontSize: 8, color: colors.mutedForeground }}>{field.label}</Text>
                    <TextInput
                      value={String(field.value)}
                      onChangeText={text => {
                        const parsed = Number.parseInt(text.replace(/[^0-9-]/g, ''), 10);
                        update(effect.id, { [field.key]: Number.isFinite(parsed) ? parsed : 0 });
                      }}
                      keyboardType="numeric"
                      style={{ width: 54, padding: 6, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: 5, textAlign: 'center' }}
                    />
                  </View>
                ))}
                <View style={{ gap: 3, alignItems: 'center' }}>
                  <Text style={{ fontSize: 8, color: colors.mutedForeground }}>MIN DIST.</Text>
                  {numberInput(effect.minDistance, '0', value => update(effect.id, { minDistance: value }))}
                </View>
              </View>
            </View>
          ))}
          {effects.length < 8 && (
            <TouchableOpacity testID={`custom-area-add-effect-${zoneIndex}`} onPress={() => addEffectToZone(zone)} style={{ alignItems: 'center', padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>+ ADD EFFECT TO ZONE</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      {effects.length === 0 && <Text style={{ fontSize: 10, color: colors.mutedForeground }}>No blast zones configured.</Text>}
      {validationMessage && <Text style={{ fontSize: 10, color: colors.destructive }}>{validationMessage}</Text>}
    </View>
  );
}

/**
 * Whether a weapon mod (by its appliesTo tag) can be applied to a weapon of
 * the given category. Gun-specific tags (revolver/rifle/pistolSmg/heavy) are
 * offered on any gun category since the app doesn't model sub-types; the mod's
 * own description explains the manual restriction. 'any' always applies.
 */
function modAppliesToCategory(appliesTo: ModAppliesTo, category: string): boolean {
  if (appliesTo === 'any') return true;
  const gun = isGunCategory(category);
  const melee = isMeleeCategory(category);
  switch (appliesTo) {
    case 'melee':
    case 'blade':
    case 'piercing':
      return melee;
    case 'ranged':
    case 'gun':
    case 'revolver':
    case 'pistolSmg':
    case 'rifle':
    case 'heavy':
      return gun;
    default:
      return false;
  }
}

/** Short structured-behaviour chip text for a mod definition. */
function modBehaviorSummary(mod: WeaponModDef): string {
  const parts: string[] = [];
  if (mod.toHitBonus) parts.push(`${mod.toHitBonus > 0 ? '+' : ''}${mod.toHitBonus}% hit`);
  if (mod.damageBonus) parts.push(`${mod.damageBonus > 0 ? '+' : ''}${mod.damageBonus} dmg`);
  if (mod.rangeBonus) parts.push(`+${mod.rangeBonus}m range`);
  if (mod.magazineMult && mod.magazineMult !== 1) parts.push(`×${mod.magazineMult} mag`);
  if (mod.negatesAimedPenalty) parts.push('no aim penalty');
  if (mod.ignoresLightPenalty) parts.push('ignores light');
  if (mod.forcesAimed) parts.push('always targeted');
  if (mod.silencer) parts.push('silent');
  if (mod.sling) parts.push('sling');
  if (mod.reloadApOverride !== undefined) parts.push(`reload ${mod.reloadApOverride} AP`);
  if (mod.poison) parts.push(`poison ${mod.poison.type}`);
  if (mod.festering) parts.push('festering');
  if (mod.barbed) parts.push('barbed');
  return parts.join(' · ');
}

// ─── Weapon Form Modal ────────────────────────────────────────────────────────
function CombatWeaponSoundPicker({ visible, selectedId, onClose, onSelect }: {
  visible: boolean;
  selectedId: CombatWeaponSoundProfileId;
  onClose: () => void;
  onSelect: (id: CombatWeaponSoundProfileId) => void;
}) {
  const colors = useColors();
  const {
    combatEffectsVolume,
    customCombatWeaponSoundProfiles,
    customWeapons,
    saveCustomCombatWeaponSoundProfiles,
  } = useApp();
  const weapons = [...BUILT_IN_WEAPONS, ...customWeapons];
  const getAssignedWeapons = (profileId: CombatWeaponSoundProfileId) =>
    getWeaponsUsingCombatWeaponSoundProfile(profileId, weapons, customCombatWeaponSoundProfiles);
  const renderWeaponAssignments = (profileId: CombatWeaponSoundProfileId) => {
    const assignedWeapons = getAssignedWeapons(profileId);
    return (
      <View style={{ gap: 3, paddingTop: 5 }}>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.6 }}>
          USED BY
        </Text>
        <Text
          testID={`weapon-sound-assignments-${profileId}`}
          style={{ color: assignedWeapons.length ? colors.foreground : colors.mutedForeground, fontSize: 10, lineHeight: 15 }}
        >
          {assignedWeapons.length
            ? assignedWeapons.map(weapon => weapon.name).join(', ')
            : 'No weapons assigned'}
        </Text>
      </View>
    );
  };
  const previewPlayer = useAudioPlayer(null);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileLabel, setProfileLabel] = useState('');
  const [profileAudioDataUri, setProfileAudioDataUri] = useState('');
  const [profileAudioDurationMs, setProfileAudioDurationMs] = useState<number | undefined>();
  const stopPreview = useCallback(() => {
    previewPlayer.pause();
  }, [previewPlayer]);

  const preview = useCallback((source: number | string) => {
    stopPreview();
    previewPlayer.volume = COMBAT_WEAPON_SOUND_BASE_VOLUME * combatEffectsVolume;
    previewPlayer.replace(source);
    previewPlayer.play();
  }, [combatEffectsVolume, previewPlayer, stopPreview]);

  const saveProfile = () => {
    if (!profileLabel.trim()) {
      alertCombatWeaponSound('Name required', 'Give this campaign sound a name.');
      return;
    }
    if (!profileAudioDataUri && !editingProfileId) {
      alertCombatWeaponSound('Audio required', 'Choose an audio file for this sound.');
      return;
    }
    if (editingProfileId) {
      const nextProfiles = updateCustomCombatWeaponSoundProfile(
        customCombatWeaponSoundProfiles,
        editingProfileId,
        {
          label: profileLabel.trim().slice(0, 80),
          audioDataUri: profileAudioDataUri,
          durationMs: profileAudioDurationMs,
        },
      );
      if (!nextProfiles) {
        alertCombatWeaponSound(
          'Profile storage limit reached',
          `Campaign weapon sounds are limited to ${MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES} profiles and 20 MB of audio.`,
        );
        return;
      }
      saveCustomCombatWeaponSoundProfiles(nextProfiles);
      setCreatingProfile(false);
      setEditingProfileId(null);
      setProfileLabel('');
      setProfileAudioDataUri('');
      setProfileAudioDurationMs(undefined);
      return;
    }
    const profile: CustomCombatWeaponSoundProfile = {
      id: `weapon_sound_${genId()}`,
      label: profileLabel.trim().slice(0, 80),
      audioDataUri: profileAudioDataUri,
      durationMs: profileAudioDurationMs,
    };
    const nextProfiles = [...customCombatWeaponSoundProfiles, profile];
    if (!isCustomCombatWeaponSoundProfileCollection(nextProfiles)) {
      alertCombatWeaponSound(
        'Profile storage limit reached',
        `Campaign weapon sounds are limited to ${MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES} profiles and 20 MB of audio.`,
      );
      return;
    }
    saveCustomCombatWeaponSoundProfiles(nextProfiles);
    onSelect(profile.id);
    setCreatingProfile(false);
    setProfileLabel('');
    setProfileAudioDataUri('');
    setProfileAudioDurationMs(undefined);
  };

  const handleClose = useCallback(() => {
    stopPreview();
    setCreatingProfile(false);
    setEditingProfileId(null);
    onClose();
  }, [onClose, stopPreview]);

  useEffect(() => {
    if (!visible) stopPreview();
  }, [stopPreview, visible]);

  useEffect(() => {
    let wasInterrupted = false;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        wasInterrupted = true;
        stopPreview();
        return;
      }
      if (wasInterrupted) stopPreview();
      wasInterrupted = false;
    });
    return () => {
      subscription.remove();
      stopPreview();
    };
  }, [stopPreview]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.82)' }}>
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '82%', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}>
          <View style={{ padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>WEAPON SOUND PROFILES</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close sound profiles" onPress={handleClose} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          {creatingProfile ? (
            <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
              <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
                {editingProfileId
                  ? 'Rename this campaign sound or replace its audio clip. Assigned weapons will keep using it.'
                  : 'Add one short audio clip. It will be stored in this campaign and included in campaign exports.'}
              </Text>
              {editingProfileId && renderWeaponAssignments(editingProfileId)}
              <TextInput
                accessibilityLabel="Campaign weapon sound name"
                testID="custom-weapon-sound-name"
                value={profileLabel}
                onChangeText={setProfileLabel}
                maxLength={80}
                placeholder="Name this sound"
                style={{ color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: colors.radius, padding: 10 }}
              />
              <View style={{ gap: 8, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                  {profileAudioDataUri
                    ? `Audio clip ready${profileAudioDurationMs ? ` · ${profileAudioDurationMs} ms` : ''}`
                    : 'No audio file selected'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    testID="choose-custom-weapon-sound-audio"
                    onPress={async () => {
                      try {
                        const audio = await chooseCombatWeaponAudio();
                        if (audio) {
                          setProfileAudioDataUri(audio.audioDataUri);
                          setProfileAudioDurationMs(audio.durationMs);
                        }
                      } catch {
                        alertCombatWeaponSound('Could not read audio', 'Choose a supported audio file and try again.');
                      }
                    }}
                    style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
                  >
                    <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>
                      {profileAudioDataUri ? 'REPLACE AUDIO' : 'CHOOSE AUDIO'}
                    </Text>
                  </TouchableOpacity>
                  {!!profileAudioDataUri && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Preview custom weapon sound"
                      onPress={() => preview(profileAudioDataUri)}
                      style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius }}
                    >
                      <Feather name="play" size={14} color={colors.primary} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <TouchableOpacity accessibilityRole="button" testID="save-custom-weapon-sound" onPress={saveProfile} style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, backgroundColor: colors.primary }}>
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>{editingProfileId ? 'SAVE SOUND CHANGES' : 'SAVE SOUND PROFILE'}</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
          <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }}>
            {COMBAT_WEAPON_SOUND_PROFILES.map(profile => (
              <View key={profile.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderWidth: 1, borderColor: selectedId === profile.id ? colors.primary : colors.border, borderRadius: colors.radius, backgroundColor: selectedId === profile.id ? colors.primary + '12' : colors.secondary }}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedId === profile.id }}
                  testID={`weapon-sound-profile-${profile.id}`}
                  onPress={() => { onSelect(profile.id); handleClose(); }}
                  style={{ flex: 1, gap: 3 }}
                >
                  <Text style={{ color: selectedId === profile.id ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{profile.label}</Text>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 }}>{profile.description}</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Preview ${profile.label}`} onPress={() => preview(COMBAT_WEAPON_SOUND_ASSETS[profile.id])} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingVertical: 7, paddingHorizontal: 10 }}>
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>PREVIEW</Text>
                </TouchableOpacity>
              </View>
            ))}
            {customCombatWeaponSoundProfiles.map(profile => {
              const selected = selectedId === profile.id;
              return (
                <View key={profile.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, borderRadius: colors.radius, backgroundColor: selected ? colors.primary + '12' : colors.secondary }}>
                  <View style={{ flex: 1 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      testID={`weapon-sound-profile-${profile.id}`}
                      onPress={() => { onSelect(profile.id); handleClose(); }}
                      style={{ gap: 3 }}
                    >
                      <Text style={{ color: selected ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{profile.label}</Text>
                      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 }}>Campaign sound</Text>
                    </TouchableOpacity>
                    {renderWeaponAssignments(profile.id)}
                  </View>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Preview ${profile.label}`} onPress={() => preview(profile.audioDataUri)} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingVertical: 7, paddingHorizontal: 10 }}>
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>PREVIEW</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${profile.label}`}
                    testID={`edit-weapon-sound-profile-${profile.id}`}
                    onPress={() => {
                      setEditingProfileId(profile.id);
                      setProfileLabel(profile.label);
                      setProfileAudioDataUri(profile.audioDataUri);
                      setProfileAudioDurationMs(profile.durationMs);
                      setCreatingProfile(true);
                    }}
                    style={{ padding: 7 }}
                  >
                    <Feather name="edit-2" size={14} color={colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${profile.label}`}
                    onPress={() => Alert.alert(
                      'Delete weapon sound?',
                      `${profile.label} will be removed from this campaign. Assigned weapons will return to their normal sound profile.`,
                      [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Delete', style: 'destructive', onPress: () => saveCustomCombatWeaponSoundProfiles(customCombatWeaponSoundProfiles.filter(item => item.id !== profile.id)) },
                      ],
                    )}
                    style={{ padding: 7 }}
                  >
                    <Feather name="trash-2" size={14} color={colors.destructive} />
                  </TouchableOpacity>
                </View>
              );
            })}
            <TouchableOpacity
              accessibilityRole="button"
              testID="add-custom-weapon-sound"
              onPress={() => {
                if (customCombatWeaponSoundProfiles.length >= MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES) {
                  Alert.alert('Profile limit reached', `Campaign weapon sounds are limited to ${MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES} profiles.`);
                  return;
                }
                setProfileLabel('');
                setProfileAudioDataUri('');
                setProfileAudioDurationMs(undefined);
                setEditingProfileId(null);
                setCreatingProfile(true);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderWidth: 1, borderColor: colors.primary, borderStyle: 'dashed', borderRadius: colors.radius }}
            >
              <Feather name="plus" size={15} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 }}>ADD CAMPAIGN SOUND</Text>
            </TouchableOpacity>
          </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function WeaponFormModal({ visible, onClose, onSave, editWeapon, initialCategory }: {
  visible: boolean; onClose: () => void; onSave: (w: Weapon) => void;
  editWeapon?: Weapon | null;
  initialCategory?: WeaponCategory;
}) {
  const colors = useColors();
  const mobileWebLandscape = useMobileWebLandscape();
  const {
    allAmmo, customWeaponMods, customPerks, campaignRuleTags, saveCustomRules, customCombatWeaponSoundProfiles,
  } = useApp();
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [category, setCategory] = useState<WeaponCategory>('smallGuns');
  const [damageType, setDamageType] = useState<DamageType>('normal');
  const [dieCount, setDieCount] = useState(1);
  const [dieSides, setDieSides] = useState(6);
  const [damageBonus, setDamageBonus] = useState(0);
  const [burstLimit, setBurstLimit] = useState(1);
  const [isDoubleShot, setIsDoubleShot] = useState(false);
  const [magazineSize, setMagazineSize] = useState(0);
  const [minStr, setMinStr] = useState(3);
  const [rangeNormal, setRangeNormal] = useState(15);
  const [apSingle, setApSingle] = useState<number>(AP_COSTS.ATTACK_SINGLE);
  const [canSingle, setCanSingle] = useState(true);
  const [apTargeted, setApTargeted] = useState<number>(AP_COSTS.ATTACK_AIMED);
  const [canTarget, setCanTarget] = useState(true);
  const [apBurst, setApBurst] = useState<number>(AP_COSTS.ATTACK_BURST);
  const [canBurst, setCanBurst] = useState(false);
  const [hands, setHands] = useState<1 | 2>(1);
  const [compatibleAmmo, setCompatibleAmmo] = useState<string[]>([]);
  const [selectedMods, setSelectedMods] = useState<string[]>([]);
  const [tagText, setTagText] = useState('');
  const [showCustomModsManager, setShowCustomModsManager] = useState(false);
  const [tab, setTab] = useState<'basic' | 'advanced' | 'mods'>('basic');
  const [showPresets, setShowPresets] = useState(false);
  const [combatSoundProfileId, setCombatSoundProfileId] = useState<CombatWeaponSoundProfileId>('lightPistol');
  const [soundProfileManuallySelected, setSoundProfileManuallySelected] = useState(false);
  const [showCombatSoundPicker, setShowCombatSoundPicker] = useState(false);
  const [areaAttackProfileId, setAreaAttackProfileId] = useState<string | undefined>();
  const [customAreaEffects, setCustomAreaEffects] = useState<CustomAreaEffect[]>([]);
  const [areaRangeUnit, setAreaRangeUnit] = useState<AreaRangeUnit>('hex');
  const [blastRadiusEnabled, setBlastRadiusEnabled] = useState(false);
  const [empEnabled, setEmpEnabled] = useState(false);

  const isEditing = !!editWeapon;
  const isTrapForm = category === 'minesTraps';
  const isCreatingTrap = !isEditing && initialCategory === 'minesTraps';

  const applyWeaponFields = (w: Weapon, nameOverride?: string) => {
    setName(nameOverride ?? w.name);
    setPriceText(w.value === undefined ? '' : String(w.value));
    setCategory(w.category);
    setCombatSoundProfileId(w.combatSoundProfileId ?? getCombatWeaponSoundProfileId(w) ?? getDefaultCombatWeaponSoundProfileId(w.category));
    setSoundProfileManuallySelected(!!w.combatSoundProfileId);
    setAreaAttackProfileId(w.areaAttackProfileId);
    setCustomAreaEffects((w.customAreaEffects ?? []).map(effect => ({ ...effect })));
    setAreaRangeUnit(w.areaRangeUnit ?? 'hex');
    setBlastRadiusEnabled(w.hasBlastRadius
      ?? (!!w.customAreaEffects?.length || w.areaAttackProfileId === 't13_antipersonnel_mine' || w.areaAttackProfileId === 't45_se_antivehicle_mine'));
    setEmpEnabled(!!w.emp);
    setDamageType(w.damageType);
    setDieCount(w.damageDieCount);
    setDieSides(w.damageDie);
    setDamageBonus(w.damageBonus);
    setBurstLimit(w.burstLimit);
    setIsDoubleShot(w.isDoubleShot);
    setMagazineSize(w.magazineSize);
    setMinStr(w.minStr);
    setRangeNormal(w.rangeNormal);
    const attackModes = getWeaponAttackModes(w);
    setCanSingle(attackModes.single);
    setApSingle(w.apSingle ?? AP_COSTS.ATTACK_SINGLE);
    setCanTarget(attackModes.targeted);
    setApTargeted(w.apTargeted ?? AP_COSTS.ATTACK_AIMED);
    setCanBurst(attackModes.burst);
    setApBurst(w.apBurst ?? AP_COSTS.ATTACK_BURST);
    setHands(getWeaponHands(w));
    setCompatibleAmmo([...(w.compatibleAmmo ?? [])]);
    setSelectedMods([...w.mods]);
    setTagText((w.tags ?? []).join(', '));
  };

  React.useEffect(() => {
    if (!visible) return;
    setTab('basic');
    setShowPresets(false);
    setShowCustomModsManager(false);
    setShowCombatSoundPicker(false);
    if (editWeapon) {
      applyWeaponFields(editWeapon);
    } else {
      setName(''); setPriceText(''); setCategory(initialCategory ?? 'smallGuns'); setDamageType('normal');
      setDieCount(1); setDieSides(6); setDamageBonus(0); setBurstLimit(1);
      setIsDoubleShot(false); setMagazineSize(0); setMinStr(3); setRangeNormal(15);
      setApSingle(AP_COSTS.ATTACK_SINGLE); setCanSingle(true); setCanTarget(true); setApTargeted(AP_COSTS.ATTACK_AIMED);
      setCanBurst(false); setApBurst(AP_COSTS.ATTACK_BURST);
      setHands(1); setCompatibleAmmo([]);
      setSelectedMods([]);
      setTagText('');
      setCombatSoundProfileId(getDefaultCombatWeaponSoundProfileId(initialCategory ?? 'smallGuns'));
      setSoundProfileManuallySelected(false);
      setAreaAttackProfileId(undefined);
      setCustomAreaEffects([]);
      setAreaRangeUnit('hex');
      setBlastRadiusEnabled(false);
      setEmpEnabled(false);
    }
  }, [visible, editWeapon, initialCategory]);

  const areaEffectErrors = validateCustomAreaEffects(customAreaEffects, areaRangeUnit);
  const inferredCombatSoundProfileId = getCombatWeaponSoundProfileId({
    id: editWeapon?.id ?? 'custom-sound-preview',
    name: name.trim(),
    category,
    damageType,
    tags: tagText.split(',').map(tag => tag.trim()).filter(Boolean),
    combatSoundProfileId: undefined,
    areaAttackProfileId,
    hasBlastRadius: category === 'minesTraps' ? blastRadiusEnabled : undefined,
  });
  const currentCombatSoundProfileId = soundProfileManuallySelected
    ? combatSoundProfileId
    : inferredCombatSoundProfileId ?? getDefaultCombatWeaponSoundProfileId(category);
  const hasPresetBlastProfile = areaAttackProfileId === 't13_antipersonnel_mine'
    || areaAttackProfileId === 't45_se_antivehicle_mine';
  const blastProfileConfigured = !blastRadiusEnabled
    || (hasPresetBlastProfile
      || (!areaAttackProfileId && customAreaEffects.length > 0
        && customAreaEffects.every(effect => effect.radius !== undefined)));
  const updateBurstLimit = (value: number) => {
    setBurstLimit(value);
    if (value < 3) setCanBurst(false);
  };
  const parsedPrice = priceText.trim() ? Number(priceText) : undefined;
  const validPrice = parsedPrice === undefined
    || Number.isSafeInteger(parsedPrice) && parsedPrice >= 0 && parsedPrice <= 1_000_000_000;
  const isValid = name.trim().length > 0 && validPrice
    && (isTrapForm || canSingle || canTarget || (canBurst && burstLimit >= 3) || isDoubleShot)
    && ((dieCount > 0 && dieSides > 0) || !!areaAttackProfileId || customAreaEffects.length > 0)
    && areaEffectErrors.length === 0
    && (category !== 'minesTraps' || blastProfileConfigured);

  const modEffects = computeModEffects(selectedMods);
  const ammoCompatibleCategory = weaponCategorySupportsAmmo(category);

  // Mods offered for the current category, plus any already-selected mods
  // (so editing an existing weapon never silently drops a mod).
  const availableMods = WEAPON_MOD_DEFS.filter(
    m => modAppliesToCategory(m.appliesTo, category) || selectedMods.includes(m.id)
  );
  const categoryTag: Record<WeaponCategory, string> = {
    smallGuns: 'small-guns',
    bigGuns: 'big-guns',
    energyWeapons: 'energy-weapons',
    meleeWeapons: 'melee-weapons',
    unarmed: 'unarmed',
    throwing: 'throwing',
    minesTraps: 'explosive',
    natural: 'unarmed',
  };
  const inferredDraftTags = [
    ...new Set([
      ...parseRuleTagList(tagText),
      categoryTag[category],
      ...(editWeapon ? inferWeaponTags({ ...editWeapon, category, name, burstLimit, tags: parseRuleTagList(tagText) }) : []),
    ]),
  ];
  const availableCustomMods = customWeaponMods.filter(mod =>
    selectedMods.includes(mod.id)
    || !(mod.appliesToTags?.length)
    || mod.appliesToTags.some(tag => inferredDraftTags.includes(tag))
  );
  const previewWeapon = {
    ...(editWeapon ?? {}),
    id: editWeapon?.id ?? 'custom-weapon-preview',
    name,
    category,
    skill: editWeapon?.skill ?? category,
    burstLimit,
    tags: parseRuleTagList(tagText),
  } as Weapon;
  const customModEffects = computeCustomWeaponModEffects(selectedMods, customWeaponMods, previewWeapon);
  const visibleWeaponTags = getSelectableWeaponTags(
    campaignRuleTags, parseRuleTagList(tagText), editWeapon?.tagLabels,
  );

  const toggleWeaponTag = (tagId: string) => {
    setTagText(current => {
      const selected = parseRuleTagList(current);
      return (selected.includes(tagId)
        ? selected.filter(item => item !== tagId)
        : [...selected, tagId]).join(', ');
    });
  };

  const addCustomWeaponTag = (value: string) => {
    const label = value.trim();
    const tagId = normalizeRuleTag(label);
    if (!tagId) return;
    const builtIn = BUILT_IN_RULE_TAGS.find(tag => tag.id === tagId);
    if (builtIn) {
      if (builtIn.appliesTo === 'weapon' || builtIn.appliesTo === 'both') {
        setTagText(current => {
          const selected = parseRuleTagList(current);
          return selected.includes(tagId) ? current : [...selected, tagId].join(', ');
        });
      }
      return;
    }
    const existing = campaignRuleTags.find(tag =>
      tag.id === tagId || normalizeRuleTag(tag.label) === tagId);
    const nextTags = existing
      ? campaignRuleTags.map(tag => tag.id === existing.id
        ? {
          ...tag,
          retired: false,
          appliesTo: tag.appliesTo === 'weapon' || tag.appliesTo === 'both' ? tag.appliesTo : 'both' as const,
        }
        : tag)
      : [...campaignRuleTags, { id: tagId, label, appliesTo: 'weapon' as const }];
    saveCustomRules({ customWeaponMods, customPerks, campaignRuleTags: nextTags });
    const selectedId = existing?.id ?? tagId;
    setTagText(current => {
      const selected = parseRuleTagList(current);
      return selected.includes(selectedId) ? current : [...selected, selectedId].join(', ');
    });
  };

  const toggleMod = (id: string) => {
    setSelectedMods(prev => prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]);
  };

  const toggleAmmo = (id: string) => {
    setCompatibleAmmo(prev => prev.includes(id) ? prev.filter(a => a !== id) : [...prev, id]);
  };

  const copyFromPreset = (w: Weapon) => {
    applyWeaponFields(w, `${w.name} (Copy)`);
    setShowPresets(false);
  };

  const handleSave = () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSave({
      id: isEditing ? editWeapon!.id : genId(), name: name.trim(),
      value: parsedPrice,
      category,
      combatSoundProfileId: currentCombatSoundProfileId,
      areaAttackProfileId: category === 'minesTraps' ? areaAttackProfileId : undefined,
      customAreaEffects: category === 'minesTraps' && customAreaEffects.length ? customAreaEffects : undefined,
      areaRangeUnit: category === 'minesTraps' ? areaRangeUnit : undefined,
      hasBlastRadius: category === 'minesTraps' ? blastRadiusEnabled : undefined,
      emp: category === 'minesTraps' && empEnabled ? true : undefined,
      damageType, damageDieCount: dieCount, damageDie: dieSides,
      damageBonus, skill: (category === 'minesTraps' ? 'traps' : category === 'meleeWeapons' ? 'meleeWeapons' : category === 'unarmed' || category === 'natural' ? 'unarmed' : category === 'throwing' ? 'throwing' : category) as Weapon['skill'],
      burstLimit: isTrapForm ? 1 : burstLimit,
      isDoubleShot: !isTrapForm && isDoubleShot && canSingle,
      magazineSize: isTrapForm ? 0 : magazineSize,
      weight: 0,
      minStr: isTrapForm ? 1 : minStr,
      rangeNormal: isTrapForm ? 0 : rangeNormal,
      knockdownChance: 0,
      apSingle: isTrapForm ? null : canSingle ? apSingle : null,
      apTargeted: isTrapForm ? null : canTarget ? apTargeted : null,
      apBurst: isTrapForm ? null : canBurst && burstLimit >= 3 ? apBurst : null,
      attackModes: isTrapForm
        ? { single: false, targeted: false, burst: false }
        : { single: canSingle, targeted: canTarget, burst: canBurst && burstLimit >= 3 },
      hands,
      compatibleAmmo: !isTrapForm && ammoCompatibleCategory && compatibleAmmo.length > 0 ? compatibleAmmo : undefined,
      mods: isTrapForm ? [] : selectedMods,
      isCustom: true,
      tags: parseRuleTagList(tagText),
      tagLabels: snapshotSelectedRuleTagLabels(
        parseRuleTagList(tagText), editWeapon?.tagLabels ?? {}, campaignRuleTags,
      ),
    });
    onClose();
  };

  const NumStepper = ({ label, val, min, max, set }: { label: string; val: number; min: number; max: number; set: (v: number) => void }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground, flex: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(Math.max(min, val - 1))}><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
        <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 36, textAlign: 'center' }}>{val}</Text>
        <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(Math.min(max, val + 1))}><Feather name="plus" size={14} color={colors.foreground} /></TouchableOpacity>
      </View>
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
        <View style={{ maxHeight: mobileWebLandscape ? '98%' : '90%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>
              {isEditing
                ? category === 'minesTraps' ? 'EDIT CUSTOM TRAP' : 'EDIT CUSTOM WEAPON'
                : isCreatingTrap ? 'CREATE CUSTOM TRAP' : 'CREATE CUSTOM WEAPON'}
            </Text>
            <TouchableOpacity testID="custom-weapon-modal-close" accessibilityRole="button" accessibilityLabel="Close custom weapon editor" onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>

          {/* Copy from preset */}
          <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
              onPress={() => setShowPresets(v => !v)}
            >
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>COPY FROM PRESET</Text>
              <Feather name={showPresets ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {showPresets && (
              <View style={{ maxHeight: 180, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                <ScrollView>
                  {BUILT_IN_WEAPONS.filter(w => !isTrapForm || w.category === 'minesTraps').map(w => (
                    <TouchableOpacity key={w.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => copyFromPreset(w)}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{w.name}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{formatWeaponDamage(w)} · {SKILL_LABELS[w.category] ?? w.category}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}
          </View>

          {!isTrapForm && (
            <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border }}>
              {(['basic', 'advanced', 'mods'] as const).map(t => (
                <TouchableOpacity key={t} style={{ flex: 1, paddingVertical: 12, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: tab === t ? colors.primary : 'transparent' }} onPress={() => setTab(t)}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: tab === t ? colors.primary : colors.mutedForeground, letterSpacing: 0.5 }}>{t.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <ScrollView
            testID="custom-weapon-scroll"
            style={mobileWebLandscape ? { flex: 1, minHeight: 0 } : undefined}
            contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 100 }}
            keyboardShouldPersistTaps="handled"
          >
            {(isTrapForm || tab === 'basic') && (
              <>
                <TextInput
                  style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: isValid ? colors.border : colors.destructive + '88', borderRadius: colors.radius, paddingHorizontal: 14, paddingVertical: 10, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 15 }}
                  placeholder={category === 'minesTraps' ? 'Trap name*' : 'Weapon name*'} placeholderTextColor={colors.mutedForeground}
                  testID="custom-weapon-name"
                  value={name} onChangeText={setName}
                />
                <View style={{ gap: 5 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>Price (Caps)</Text>
                  <TextInput
                    testID="custom-weapon-price-caps"
                    accessibilityLabel="Price (Caps)"
                    keyboardType="number-pad"
                    value={priceText}
                    onChangeText={setPriceText}
                    placeholder="Optional"
                    placeholderTextColor={colors.mutedForeground}
                    style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground }}
                  />
                </View>
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>COMBAT SOUND PROFILE</Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    testID="weapon-sound-profile-picker"
                    onPress={() => setShowCombatSoundPicker(true)}
                    style={{ minHeight: 44, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.secondary }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{getCombatWeaponSoundProfile(currentCombatSoundProfileId, customCombatWeaponSoundProfiles)?.label ?? 'Select a sound'}</Text>
                      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 }}>Burst shots use overlapping players so each shot can ring out.</Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={colors.primary} />
                  </TouchableOpacity>
                </View>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Weapon tags connect weapons to custom perk triggers and existing perk bonuses. Select all tags that apply.
                </Text>
                <SelectableTagMenu
                  title="WEAPON TAGS"
                  buttonLabel="SELECT WEAPON TAGS"
                  customTagButtonLabel="+ CUSTOM WEAPON TAG"
                  testID="custom-weapon-tag-menu"
                  options={visibleWeaponTags}
                  selectedTagIds={parseRuleTagList(tagText)}
                  onToggle={toggleWeaponTag}
                  onAddCustomTag={addCustomWeaponTag}
                />
                {isTrapForm && (
                  <>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 6 }}>HANDS REQUIRED</Text>
                    <View testID="custom-trap-hands-required" style={{ flexDirection: 'row', gap: 8 }}>
                      {([1, 2] as const).map(h => (
                        <TouchableOpacity key={h} style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: hands === h ? colors.primary : colors.secondary, borderWidth: 1, borderColor: hands === h ? colors.primary : colors.border }} onPress={() => setHands(h)}>
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: hands === h ? colors.primaryForeground : colors.mutedForeground }}>{h === 1 ? 'ONE-HANDED (1H)' : 'TWO-HANDED (2H)'}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}
                {/* Category */}
                {!isCreatingTrap && (
                  <>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CATEGORY</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {Object.entries(WEAPON_CATEGORIES).map(([label, val]) => (
                        <TouchableOpacity key={val} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: colors.radius, backgroundColor: category === val ? colors.primary : colors.secondary, borderWidth: 1, borderColor: category === val ? colors.primary : colors.border }} onPress={() => {
                          setCategory(val);
                          if (val === 'minesTraps') {
                            setTab('basic');
                            setShowCustomModsManager(false);
                          }
                          if (!soundProfileManuallySelected) setCombatSoundProfileId(getDefaultCombatWeaponSoundProfileId(val));
                        }}>
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: category === val ? colors.primaryForeground : colors.foreground }}>{label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>DIRECT HIT DAMAGE TYPE</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(Object.keys(DAMAGE_TYPES) as string[]).map(label => {
                    const val = DAMAGE_TYPES[label];
                    return (
                      <TouchableOpacity key={val} style={{ flex: 1, paddingVertical: 8, borderRadius: colors.radius, alignItems: 'center', backgroundColor: damageType === val ? colors.primary : colors.secondary, borderWidth: 1, borderColor: damageType === val ? colors.primary : colors.border }} onPress={() => setDamageType(val)}>
                        <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: damageType === val ? colors.primaryForeground : colors.primary }}>{DAMAGE_TYPE_LABELS[val]}</Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: damageType === val ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{DAMAGE_TYPE_NAMES[val]}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {/* Damage dice */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
                  DAMAGE: {dieCount}d{dieSides}{damageBonus !== 0 ? (damageBonus > 0 ? `+${damageBonus}` : `${damageBonus}`) : ''} ({DAMAGE_TYPE_LABELS[damageType]})
                </Text>
                <NumStepper label="Number of dice" val={dieCount} min={1} max={10} set={setDieCount} />
                <NumStepper label="Die sides" val={dieSides} min={2} max={12} set={setDieSides} />
                <NumStepper label="Flat bonus" val={damageBonus} min={-20} max={50} set={setDamageBonus} />
                {category === 'minesTraps' && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Optional preset trap behavior. Choose Custom profile to define a new blast.</Text>
                    {[undefined, 't13_antipersonnel_mine', 't45_se_antivehicle_mine'].map(id => (
                      <TouchableOpacity key={id ?? 'custom'} onPress={() => {
                        setAreaAttackProfileId(id);
                        if (id) setCustomAreaEffects([]);
                        setBlastRadiusEnabled(id === undefined
                          || id === 't13_antipersonnel_mine'
                          || id === 't45_se_antivehicle_mine');
                      }} style={{ padding: 8, borderWidth: 1, borderColor: areaAttackProfileId === id ? colors.primary : colors.border }}>
                        <Text style={{ color: colors.foreground }}>{id ? (BUILT_IN_WEAPONS.find(w => w.areaAttackProfileId === id)?.name ?? id) : 'Custom profile'}</Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity
                      testID="custom-weapon-blast-radius-toggle"
                      accessibilityRole="switch"
                      accessibilityState={{ checked: blastRadiusEnabled }}
                      onPress={() => setBlastRadiusEnabled(enabled => !enabled)}
                      style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: blastRadiusEnabled ? colors.primary : colors.border, backgroundColor: blastRadiusEnabled ? colors.primary + '22' : colors.secondary }}
                    >
                      <Text style={{ fontFamily: 'Inter_700Bold', color: blastRadiusEnabled ? colors.primary : colors.foreground }}>
                        BLAST RADIUS: {blastRadiusEnabled ? 'ON' : 'OFF'} {blastRadiusEnabled ? '⌃' : '⌄'}
                      </Text>
                    </TouchableOpacity>
                    {blastRadiusEnabled && !areaAttackProfileId && (
                      <CustomAreaEffectsEditor
                        effects={customAreaEffects}
                        onChange={effects => {
                          setCustomAreaEffects(effects);
                          if (effects.length) setAreaAttackProfileId(undefined);
                        }}
                        rangeUnit={areaRangeUnit}
                      />
                    )}
                    {blastRadiusEnabled && !blastProfileConfigured && (
                      <Text style={{ fontSize: 10, color: colors.destructive }}>
                        Select a preset blast or set a radius for every blast zone.
                      </Text>
                    )}
                    <TouchableOpacity
                      testID="custom-mine-emp-toggle"
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: empEnabled }}
                      onPress={() => setEmpEnabled(enabled => !enabled)}
                      style={{ padding: 11, borderWidth: 1, borderColor: empEnabled ? colors.primary : colors.border, backgroundColor: empEnabled ? colors.primary + '22' : colors.secondary, borderRadius: colors.radius }}
                    >
                      <Text style={{ fontFamily: 'Inter_700Bold', color: empEnabled ? colors.primary : colors.foreground }}>
                        {empEnabled ? '✓ ' : ''}EMP ATTACK
                      </Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                      EMP affects electronic vehicle systems only; Structure, tires, and treads are unaffected.
                    </Text>
                  </View>
                )}
              </>
            )}

            {!isTrapForm && tab === 'advanced' && (
              <>
                <NumStepper label="Magazine size (0 = unlimited / no ammo)" val={magazineSize} min={0} max={999} set={setMagazineSize} />
                <NumStepper label="Burst limit (maximum shots; minimum 3)" val={burstLimit} min={1} max={20} set={updateBurstLimit} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>Double-shot weapon</Text>
                  <TouchableOpacity style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4, backgroundColor: isDoubleShot ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => setIsDoubleShot(v => !v)}>
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: isDoubleShot ? colors.primaryForeground : colors.mutedForeground }}>{isDoubleShot ? 'YES' : 'NO'}</Text>
                  </TouchableOpacity>
                </View>
                <NumStepper label="Min STR required" val={minStr} min={1} max={10} set={setMinStr} />
                <NumStepper label="Range (squares)" val={rangeNormal} min={1} max={200} set={setRangeNormal} />
                {/* Hands */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 6 }}>HANDS REQUIRED</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {([1, 2] as const).map(h => (
                    <TouchableOpacity key={h} style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: hands === h ? colors.primary : colors.secondary, borderWidth: 1, borderColor: hands === h ? colors.primary : colors.border }} onPress={() => setHands(h)}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: hands === h ? colors.primaryForeground : colors.mutedForeground }}>{h === 1 ? 'ONE-HANDED (1H)' : 'TWO-HANDED (2H)'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {/* Compatible ammo for guns and powered melee/unarmed weapons */}
                {ammoCompatibleCategory && (
                  <>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 6 }}>
                      COMPATIBLE AMMO {compatibleAmmo.length > 0 ? `(${compatibleAmmo.length})` : ''}
                    </Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                      Select the ammo types this weapon can load. Leave empty for a weapon that uses no ammo types.
                    </Text>
                    {isEditing && (
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                        Saving removes loaded rounds of any ammo type you deselect; those rounds will not be converted to another type.
                      </Text>
                    )}
                    <View style={{ maxHeight: 240, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                      <ScrollView nestedScrollEnabled>
                        {allAmmo.map(ammo => {
                          const active = compatibleAmmo.includes(ammo.id);
                          return (
                            <TouchableOpacity key={ammo.id} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 10, backgroundColor: active ? colors.primary + '22' : 'transparent' }} onPress={() => toggleAmmo(ammo.id)}>
                              <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: active ? colors.primary : colors.mutedForeground, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.primary : 'transparent' }}>
                                {active && <Feather name="check" size={11} color={colors.primaryForeground} />}
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: active ? colors.primary : colors.foreground }}>{ammo.name}</Text>
                                <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                                  {ammo.dmgDieCount > 0 ? `+${ammo.dmgDieCount}d${ammo.dmgDie}${ammo.dmgBonus !== 0 ? (ammo.dmgBonus > 0 ? `+${ammo.dmgBonus}` : ammo.dmgBonus) : ''} dmg` : 'no dice'}
                                  {ammo.ignoresDT ? ' · ignores DT' : ''}
                                </Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  </>
                )}
                {/* Available attack modes and their manual AP costs */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 6 }}>AVAILABLE ATTACKS & AP COSTS</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>Single attack (S)</Text>
                    <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Turn off for weapons that can only fire in another mode.</Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="switch"
                    accessibilityState={{ checked: canSingle }}
                    style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4, backgroundColor: canSingle ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                    onPress={() => {
                      const next = !canSingle;
                      setCanSingle(next);
                      if (!next) setIsDoubleShot(false);
                    }}
                  >
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: canSingle ? colors.primaryForeground : colors.mutedForeground }}>{canSingle ? 'YES' : 'NO'}</Text>
                  </TouchableOpacity>
                </View>
                {canSingle && <NumStepper label="AP — Single attack (S)" val={apSingle} min={1} max={20} set={setApSingle} />}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>Targeted attack (T)</Text>
                  <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: canTarget }} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4, backgroundColor: canTarget ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => setCanTarget(v => !v)}>
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: canTarget ? colors.primaryForeground : colors.mutedForeground }}>{canTarget ? 'YES' : 'NO'}</Text>
                  </TouchableOpacity>
                </View>
                {canTarget && <NumStepper label="AP — Targeted attack (T)" val={apTargeted} min={1} max={20} set={setApTargeted} />}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>Burst attack (B)</Text>
                    <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Manual bursts require at least 3 shots.</Text>
                  </View>
                  <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: canBurst }} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4, backgroundColor: canBurst ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => {
                    if (!canBurst) {
                      if (burstLimit < 3) setBurstLimit(3);
                      setCanBurst(true);
                    } else {
                      setCanBurst(false);
                    }
                  }}>
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: canBurst ? colors.primaryForeground : colors.mutedForeground }}>{canBurst ? 'YES' : 'NO'}</Text>
                  </TouchableOpacity>
                </View>
                {canBurst && <NumStepper label="AP — Burst attack (B)" val={apBurst} min={1} max={20} set={setApBurst} />}
              </>
            )}

            {!isTrapForm && tab === 'mods' && (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showCustomModsManager }}
                  onPress={() => setShowCustomModsManager(value => !value)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '16' }}
                >
                  <Feather name={showCustomModsManager ? 'minus-circle' : 'plus-circle'} size={15} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>
                    {showCustomModsManager ? 'HIDE CUSTOM MODS' : '+ CUSTOM MOD'}
                  </Text>
                </TouchableOpacity>
                {showCustomModsManager && <CustomRulesPanel section="mods" />}
                {(() => {
                  const summaryParts: string[] = [];
                  if (modEffects.toHit !== 0) summaryParts.push(`${modEffects.toHit > 0 ? '+' : ''}${modEffects.toHit}% to-hit`);
                  if (modEffects.damage !== 0) summaryParts.push(`${modEffects.damage > 0 ? '+' : ''}${modEffects.damage} damage`);
                  if (modEffects.range !== 0) summaryParts.push(`+${modEffects.range}m range`);
                  if (customModEffects.toHit !== 0) summaryParts.push(`${customModEffects.toHit > 0 ? '+' : ''}${customModEffects.toHit}% custom to-hit`);
                  if (customModEffects.range !== 0) summaryParts.push(`${customModEffects.range > 0 ? '+' : ''}${customModEffects.range} sq custom range`);
                  if (customModEffects.damageComponents.length) summaryParts.push(`${customModEffects.damageComponents.length} typed damage/radiation component(s)`);
                  if (customModEffects.apDiscount) summaryParts.push(`−${customModEffects.apDiscount} AP per attack`);
                  if (customModEffects.ignoreDT) summaryParts.push(`ignores ${customModEffects.ignoreDT} DT`);
                  if (customModEffects.reloadApOverride !== undefined) summaryParts.push(`reload ${customModEffects.reloadApOverride} AP`);
                  if (customModEffects.magazineMult !== 1) summaryParts.push(`×${customModEffects.magazineMult} custom magazine`);
                  if (modEffects.magazineMult !== 1) summaryParts.push(`×${modEffects.magazineMult} magazine`);
                  if (modEffects.negatesAimedPenalty) summaryParts.push('negates aimed penalty');
                  if (modEffects.ignoresLightPenalty) summaryParts.push('ignores light penalty');
                  if (modEffects.forcesAimed) summaryParts.push('all shots targeted');
                  if (modEffects.silencer) summaryParts.push('silenced');
                  if (modEffects.sling) summaryParts.push('sling');
                  if (modEffects.reloadApOverride !== undefined) summaryParts.push(`reload ${modEffects.reloadApOverride} AP`);
                  if (modEffects.poisons.length) summaryParts.push(`poison ${modEffects.poisons.map(p => p.type).join('/')}`);
                  if (modEffects.festering) summaryParts.push('festering');
                  if (modEffects.barbed) summaryParts.push('barbed');
                  return summaryParts.length ? (
                    <View style={{ backgroundColor: colors.success + '22', borderRadius: colors.radius, padding: 10, gap: 2, borderWidth: 1, borderColor: colors.success + '66' }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.success, letterSpacing: 1 }}>ACTIVE MOD EFFECTS</Text>
                      {summaryParts.map((p, i) => (
                        <Text key={i} style={{ fontSize: 12, color: colors.success }}>{p}</Text>
                      ))}
                    </View>
                  ) : null;
                })()}
                {availableMods.length === 0 && availableCustomMods.length === 0 && (
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    No weapon enhancements apply to this category.
                  </Text>
                )}
                {availableMods.map(mod => {
                  const active = selectedMods.includes(mod.id);
                  const behavior = modBehaviorSummary(mod);
                  return (
                    <TouchableOpacity key={mod.id} style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '22' : colors.secondary, gap: 10 }} onPress={() => toggleMod(mod.id)}>
                      <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: active ? colors.primary : colors.mutedForeground, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.primary : 'transparent', marginTop: 1 }}>
                        {active && <Feather name="check" size={12} color={colors.primaryForeground} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: active ? colors.primary : colors.foreground }}>{mod.name}</Text>
                        {behavior ? (
                          <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.success, marginTop: 1 }}>{behavior}</Text>
                        ) : null}
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 1 }}>{mod.description}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {availableCustomMods.map(mod => {
                  const active = selectedMods.includes(mod.id);
                  const summary = mod.effects.map(effect =>
                    `${effect.kind}${effect.damageType ? ` ${effect.damageType}` : ''} ${effect.value >= 0 ? '+' : ''}${effect.value}`,
                  ).join(' · ');
                  return (
                    <TouchableOpacity key={mod.id} style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '22' : colors.secondary, gap: 10 }} onPress={() => toggleMod(mod.id)}>
                      <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: active ? colors.primary : colors.mutedForeground, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.primary : 'transparent', marginTop: 1 }}>
                        {active && <Feather name="check" size={12} color={colors.primaryForeground} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: active ? colors.primary : colors.foreground }}>{mod.name} · CUSTOM</Text>
                        {mod.programmatic && !!summary && <Text style={{ fontSize: 10, color: colors.success, marginTop: 1 }}>{summary}</Text>}
                        <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 1 }}>{mod.description || 'No description provided.'}</Text>
                        {!mod.programmatic && <Text style={{ fontSize: 9, color: colors.mutedForeground, marginTop: 2 }}>Contextual description only; no automatic combat effects.</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
          </ScrollView>

          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity testID="custom-weapon-save" accessibilityRole="button" style={{ paddingVertical: 14, borderRadius: colors.radius, alignItems: 'center', backgroundColor: isValid ? colors.primary : colors.secondary, opacity: isValid ? 1 : 0.5 }} onPress={handleSave} disabled={!isValid}>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: isValid ? colors.primaryForeground : colors.mutedForeground }}>
                {isEditing ? 'SAVE CHANGES' : category === 'minesTraps' ? 'CREATE TRAP' : 'CREATE WEAPON'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <CombatWeaponSoundPicker
          visible={visible && showCombatSoundPicker}
          selectedId={currentCombatSoundProfileId}
          onClose={() => setShowCombatSoundPicker(false)}
          onSelect={id => {
            setCombatSoundProfileId(id);
            setSoundProfileManuallySelected(true);
          }}
        />
      </View>
    </Modal>
  );
}

// ─── Armor Form Modal ─────────────────────────────────────────────────────────
function ArmorFormModal({ visible, onClose, onSave, editArmor }: {
  visible: boolean; onClose: () => void; onSave: (a: Armor) => void;
  editArmor?: Armor | null;
}) {
  const colors = useColors();
  const mobileWebLandscape = useMobileWebLandscape();
  const { campaignRuleTags, customWeaponMods, customPerks, saveCustomRules } = useApp();
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [slot, setSlot] = useState<'body' | 'helmet'>('body');
  const [tagText, setTagText] = useState('');
  const [tab, setTab] = useState<'dt' | 'dr' | 'effects'>('dt');
  // DT fields
  const [dtNormal, setDtNormal] = useState(0);
  const [dtLaser, setDtLaser] = useState(0);
  const [dtFire, setDtFire] = useState(0);
  const [dtPlasma, setDtPlasma] = useState(0);
  const [dtExplosion, setDtExplosion] = useState(0);
  // DR fields
  const [drNormal, setDrNormal] = useState(0);
  const [drLaser, setDrLaser] = useState(0);
  const [drFire, setDrFire] = useState(0);
  const [drPlasma, setDrPlasma] = useState(0);
  const [drExplosion, setDrExplosion] = useState(0);
  const [acBonus, setAcBonus] = useState(0);
  const [specialEffects, setSpecialEffects] = useState<Record<keyof SPECIALStats, number>>({ ...EMPTY_ARMOR_SPECIAL });
  const [skillEffects, setSkillEffects] = useState<Record<keyof CharacterSkills, number>>({ ...EMPTY_ARMOR_SKILLS });
  const [gasResistance, setGasResistance] = useState(0);
  const [poisonResistance, setPoisonResistance] = useState(0);
  const [radiationResistance, setRadiationResistance] = useState(0);
  const [electricityResistance, setElectricityResistance] = useState(0);
  const [showPresets, setShowPresets] = useState(false);

  const isEditing = !!editArmor;
  const selectedArmorTagIds = parseRuleTagList(tagText);
  const visibleArmorTags = getSelectableArmorTags(
    campaignRuleTags, selectedArmorTagIds, editArmor?.tagLabels,
  );

  const toggleArmorTag = (tagId: string) => {
    setTagText(current => {
      const selected = parseRuleTagList(current);
      return (selected.includes(tagId)
        ? selected.filter(id => id !== tagId)
        : [...selected, tagId]).join(', ');
    });
  };

  const addCustomArmorTag = (value: string) => {
    const label = value.trim();
    const tagId = normalizeRuleTag(label);
    if (!tagId) return;
    const builtIn = BUILT_IN_RULE_TAGS.find(tag => tag.id === tagId);
    if (builtIn) {
      if (builtIn.appliesTo === 'armor' || builtIn.appliesTo === 'both') {
        setTagText(current => {
          const selected = parseRuleTagList(current);
          return selected.includes(tagId) ? current : [...selected, tagId].join(', ');
        });
      }
      return;
    }
    const existing = campaignRuleTags.find(tag =>
      tag.id === tagId || normalizeRuleTag(tag.label) === tagId);
    const nextTags = existing
      ? campaignRuleTags.map(tag => tag.id === existing.id
        ? {
          ...tag,
          retired: false,
          appliesTo: tag.appliesTo === 'armor' || tag.appliesTo === 'both' ? tag.appliesTo : 'both' as const,
        }
        : tag)
      : [...campaignRuleTags, { id: tagId, label, appliesTo: 'armor' as const }];
    saveCustomRules({ customWeaponMods, customPerks, campaignRuleTags: nextTags });
    const selectedId = existing?.id ?? tagId;
    setTagText(current => {
      const selected = parseRuleTagList(current);
      return selected.includes(selectedId) ? current : [...selected, selectedId].join(', ');
    });
  };

  const applyArmorFields = (a: Armor, nameOverride?: string) => {
    setName(nameOverride ?? a.name);
    setPriceText(a.value === undefined ? '' : String(a.value));
    setSlot(a.slot);
    setTagText((a.tags ?? []).join(', '));
    setDtNormal(a.dtNormal); setDtLaser(a.dtLaser); setDtFire(a.dtFire); setDtPlasma(a.dtPlasma); setDtExplosion(a.dtExplosion);
    setDrNormal(a.drNormal); setDrLaser(a.drLaser); setDrFire(a.drFire); setDrPlasma(a.drPlasma); setDrExplosion(a.drExplosion);
    setAcBonus(a.acBonus);
    setSpecialEffects({ ...EMPTY_ARMOR_SPECIAL, ...(a.effects?.special ?? {}) });
    setSkillEffects({ ...EMPTY_ARMOR_SKILLS, ...(a.effects?.skills ?? {}) });
    setGasResistance(a.effects?.gasResistance ?? 0);
    setPoisonResistance(a.effects?.poisonResistance ?? 0);
    setRadiationResistance(a.effects?.radiationResistance ?? 0);
    setElectricityResistance(a.effects?.electricityResistance ?? 0);
  };

  React.useEffect(() => {
    if (!visible) return;
    setTab('dt');
    setShowPresets(false);
    if (editArmor) {
      applyArmorFields(editArmor);
    } else {
      setName(''); setPriceText(''); setSlot('body');
      setTagText('');
      setDtNormal(0); setDtLaser(0); setDtFire(0); setDtPlasma(0); setDtExplosion(0);
      setDrNormal(0); setDrLaser(0); setDrFire(0); setDrPlasma(0); setDrExplosion(0);
      setAcBonus(0);
      setSpecialEffects({ ...EMPTY_ARMOR_SPECIAL });
      setSkillEffects({ ...EMPTY_ARMOR_SKILLS });
      setGasResistance(0); setPoisonResistance(0); setRadiationResistance(0); setElectricityResistance(0);
    }
  }, [visible, editArmor]);

  const parsedPrice = priceText.trim() ? Number(priceText) : undefined;
  const isValid = name.trim().length > 0
    && (parsedPrice === undefined || Number.isSafeInteger(parsedPrice) && parsedPrice >= 0 && parsedPrice <= 1_000_000_000);

  const copyFromPreset = (a: Armor) => {
    applyArmorFields(a, `${a.name} (Copy)`);
    setShowPresets(false);
  };

  const handleSave = () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const nonZeroSpecial = Object.fromEntries(Object.entries(specialEffects).filter(([, value]) => value !== 0)) as Partial<SPECIALStats>;
    const nonZeroSkills = Object.fromEntries(Object.entries(skillEffects).filter(([, value]) => value !== 0)) as Partial<CharacterSkills>;
    onSave({
      id: isEditing ? editArmor!.id : genId(), name: name.trim(), slot,
      value: parsedPrice,
      dtNormal, dtLaser, dtFire, dtPlasma, dtExplosion,
      drNormal, drLaser, drFire, drPlasma, drExplosion,
      acBonus, weight: 0, isCustom: true,
      tags: parseRuleTagList(tagText),
      tagLabels: snapshotSelectedRuleTagLabels(
        parseRuleTagList(tagText), editArmor?.tagLabels ?? {}, campaignRuleTags,
      ),
      effects: {
        special: nonZeroSpecial,
        skills: nonZeroSkills,
        ...(gasResistance !== 0 ? { gasResistance } : {}),
        ...(poisonResistance !== 0 ? { poisonResistance } : {}),
        ...(radiationResistance !== 0 ? { radiationResistance } : {}),
        ...(electricityResistance !== 0 ? { electricityResistance } : {}),
      },
    });
    onClose();
  };

  const NumStepper = ({ label, val, min, max, set }: { label: string; val: number; min: number; max: number; set: (v: number) => void }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground, flex: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TouchableOpacity style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(Math.max(min, val - 1))}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
        <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 36, textAlign: 'center' }}>{tab === 'effects' && val > 0 ? '+' : ''}{val}{tab === 'dr' ? '%' : ''}</Text>
        <TouchableOpacity style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(Math.min(max, val + 1))}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
      </View>
    </View>
  );

  const dtData = [
    { label: 'DT Normal (N)', val: dtNormal, set: setDtNormal },
    { label: 'DT Laser (L)', val: dtLaser, set: setDtLaser },
    { label: 'DT Fire (F)', val: dtFire, set: setDtFire },
    { label: 'DT Plasma (P)', val: dtPlasma, set: setDtPlasma },
    { label: 'DT Explosion (E)', val: dtExplosion, set: setDtExplosion },
  ];
  const drData = [
    { label: 'DR Normal (N) %', val: drNormal, set: setDrNormal },
    { label: 'DR Laser (L) %', val: drLaser, set: setDrLaser },
    { label: 'DR Fire (F) %', val: drFire, set: setDrFire },
    { label: 'DR Plasma (P) %', val: drPlasma, set: setDrPlasma },
    { label: 'DR Explosion (E) %', val: drExplosion, set: setDrExplosion },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
        <View style={{ maxHeight: mobileWebLandscape ? '98%' : '85%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{isEditing ? 'EDIT CUSTOM ARMOR' : 'CREATE CUSTOM ARMOR'}</Text>
            <TouchableOpacity testID="custom-armor-close" accessibilityRole="button" accessibilityLabel="Close custom armor editor" onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>

          {/* Copy from preset */}
          <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
              onPress={() => setShowPresets(v => !v)}
            >
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>COPY FROM PRESET</Text>
              <Feather name={showPresets ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {showPresets && (
              <View style={{ maxHeight: 180, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                <ScrollView>
                  {BUILT_IN_ARMOR.map(a => (
                    <TouchableOpacity key={a.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => copyFromPreset(a)}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{a.name}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{a.slot === 'body' ? 'Body' : 'Helmet'} · AC+{a.acBonus}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}
          </View>

          <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border }}>
            {(['dt', 'dr', 'effects'] as const).map(t => (
              <TouchableOpacity key={t} style={{ flex: 1, paddingVertical: 12, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: tab === t ? colors.primary : 'transparent' }} onPress={() => setTab(t)}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: tab === t ? colors.primary : colors.mutedForeground, letterSpacing: 1 }}>{t === 'dt' ? 'DT (FLAT)' : t === 'dr' ? 'DR (% RESIST)' : 'EFFECTS'}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView
            testID="custom-armor-scroll"
            style={mobileWebLandscape ? { flex: 1, minHeight: 0 } : undefined}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 100 }}
            keyboardShouldPersistTaps="handled"
          >
            {tab === 'dt' && (
              <>
                <TextInput
                  style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 12, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 15 }}
                  placeholder="Armor name*" placeholderTextColor={colors.mutedForeground}
                  testID="custom-armor-name"
                  value={name} onChangeText={setName}
                />
                <View style={{ gap: 5 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>Price (Caps)</Text>
                  <TextInput
                    testID="custom-armor-price-caps"
                    accessibilityLabel="Price (Caps)"
                    keyboardType="number-pad"
                    value={priceText}
                    onChangeText={setPriceText}
                    placeholder="Optional"
                    placeholderTextColor={colors.mutedForeground}
                    style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground }}
                  />
                </View>
                <SelectableTagMenu
                  title="ARMOR TAGS"
                  buttonLabel="SELECT ARMOR TAGS"
                  customTagButtonLabel="+ CUSTOM ARMOR TAG"
                  testID="custom-armor-tag-menu"
                  options={visibleArmorTags}
                  selectedTagIds={selectedArmorTagIds}
                  searchable
                  onToggle={toggleArmorTag}
                  onAddCustomTag={addCustomArmorTag}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['body', 'helmet'] as const).map(s => (
                    <TouchableOpacity key={s} style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: slot === s ? colors.primary : colors.secondary, borderWidth: 1, borderColor: slot === s ? colors.primary : colors.border }} onPress={() => setSlot(s)}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: slot === s ? colors.primaryForeground : colors.mutedForeground, letterSpacing: 1 }}>{s.toUpperCase()}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground, flex: 1 }}>AC Bonus</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setAcBonus(v => Math.max(0, v - 1))}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
                    <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 36, textAlign: 'center' }}>{acBonus}</Text>
                    <TouchableOpacity style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setAcBonus(v => Math.min(50, v + 1))}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
                  </View>
                </View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>DT = flat damage reduction applied before DR percentage.</Text>
                {dtData.map(({ label, val, set }) => (
                  <NumStepper key={label} label={label} val={val} min={0} max={50} set={set} />
                ))}
              </>
            )}
            {tab === 'dr' && (
              <>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  DR = percentage reduction applied after DT. Final damage = max(0, (base−DT) × (1−DR%))
                </Text>
                {drData.map(({ label, val, set }) => (
                  <NumStepper key={label} label={label} val={val} min={0} max={90} set={set} />
                ))}
              </>
            )}
            {tab === 'effects' && (
              <>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Worn modifiers. Positive and negative values are applied while this armor is equipped.
                </Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, marginTop: 4 }}>SPECIAL</Text>
                {ARMOR_SPECIAL_FIELDS.map(({ key, label }) => (
                  <NumStepper key={key} label={label} val={specialEffects[key]} min={-10} max={10}
                    set={value => setSpecialEffects(current => ({ ...current, [key]: value }))} />
                ))}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, marginTop: 8 }}>SKILLS</Text>
                {ARMOR_SKILL_FIELDS.map(({ key, label }) => (
                  <NumStepper key={key} label={label} val={skillEffects[key]} min={-100} max={100}
                    set={value => setSkillEffects(current => ({ ...current, [key]: value }))} />
                ))}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, marginTop: 8 }}>RESISTANCES</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Gas, poison, radiation, and electricity resistance modifiers.</Text>
                <NumStepper label="Gas Resistance" val={gasResistance} min={-100} max={100} set={setGasResistance} />
                <NumStepper label="Poison Resistance" val={poisonResistance} min={-100} max={100} set={setPoisonResistance} />
                <NumStepper label="Radiation Resistance" val={radiationResistance} min={-100} max={100} set={setRadiationResistance} />
                <NumStepper label="Electricity Resistance" val={electricityResistance} min={-100} max={100} set={setElectricityResistance} />
              </>
            )}
          </ScrollView>

          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity testID="custom-armor-save" accessibilityRole="button" style={{ paddingVertical: 14, borderRadius: colors.radius, alignItems: 'center', backgroundColor: isValid ? colors.primary : colors.secondary, opacity: isValid ? 1 : 0.5 }} onPress={handleSave} disabled={!isValid}>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: isValid ? colors.primaryForeground : colors.mutedForeground }}>{isEditing ? 'SAVE CHANGES' : 'CREATE ARMOR'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Consumable Form Modal ────────────────────────────────────────────────────
function ConsumableFormModal({ visible, onClose, onSave, editConsumable, catalog }: {
  visible: boolean;
  onClose: () => void;
  onSave: (consumable: CustomConsumable) => void;
  editConsumable?: CustomConsumable | null;
  catalog: readonly CustomConsumable[];
}) {
  const colors = useColors();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ConsumableCategory>('other');
  const [value, setValue] = useState(0);
  const [description, setDescription] = useState('');
  const [effectText, setEffectText] = useState('');
  const [mechanics, setMechanics] = useState<ConsumableMechanics>({});

  React.useEffect(() => {
    if (!visible) return;
    setMechanics(editConsumable?.mechanics ? JSON.parse(JSON.stringify(editConsumable.mechanics)) as ConsumableMechanics : {});
    setName(editConsumable?.name ?? '');
    setCategory(editConsumable?.category ?? 'other');
    setValue(editConsumable?.value ?? 0);
    setDescription(editConsumable?.description ?? '');
    setEffectText(editConsumable?.effectText ?? '');
  }, [visible, editConsumable]);

  const candidate: CustomConsumable = {
    id: editConsumable?.id ?? '__new_custom_consumable__',
    name: name.trim(),
    category,
    value,
    description: description.trim(),
    effectText: effectText.trim(),
    ...(hasConsumableMechanics(mechanics) ? { mechanics } : {}),
    isCustom: true,
  };
  const validationCatalog = catalog.filter(item => item.id !== editConsumable?.id);
  const errors = validateCustomConsumable(candidate, validationCatalog);
  const isValid = name.trim().length > 0 && errors.length === 0;
  const categoryLabels: Record<ConsumableCategory, string> = {
    chem: 'CHEM / DRUG',
    medical: 'STIMPAK / MEDICAL',
    food: 'FOOD / WATER',
    drink: 'ALCOHOL / BEVERAGE',
    poison: 'POISON / TOXIN',
    other: 'OTHER',
  };

  const save = () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSave({ ...candidate, id: editConsumable?.id ?? genId() });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
        <View style={{ maxHeight: '94%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>
              {editConsumable ? 'EDIT CUSTOM CONSUMABLE' : 'CREATE CUSTOM CONSUMABLE'}
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close consumable editor">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 13, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            <TextInput
              testID="custom-consumable-name"
              style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: name.trim() ? colors.border : colors.destructive + '88', borderRadius: colors.radius, padding: 12, color: colors.foreground }}
              placeholder="Consumable name*"
              placeholderTextColor={colors.mutedForeground}
              value={name}
              onChangeText={setName}
              maxLength={120}
            />
            <View style={{ gap: 7 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CATEGORY</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                {CONSUMABLE_CATEGORIES.map(item => (
                  <TouchableOpacity
                    key={item}
                    testID={`custom-consumable-category-${item}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: category === item }}
                    onPress={() => setCategory(item)}
                    style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: category === item ? colors.primary : colors.secondary, borderWidth: 1, borderColor: category === item ? colors.primary : colors.border }}
                  >
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: category === item ? colors.primaryForeground : colors.mutedForeground }}>
                      {categoryLabels[item]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>Price (Caps)</Text>
              <TextInput
                testID="custom-consumable-value"
                style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 11, color: colors.foreground }}
                keyboardType="number-pad"
                value={String(value)}
                onChangeText={text => {
                  const parsed = Number.parseInt(text, 10);
                  setValue(Number.isFinite(parsed) ? Math.max(0, Math.min(1_000_000, parsed)) : 0);
                }}
              />
            </View>
            <TextInput
              testID="custom-consumable-description"
              style={{ minHeight: 82, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 11, color: colors.foreground, textAlignVertical: 'top' }}
              multiline
              placeholder="Description (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={description}
              onChangeText={setDescription}
              maxLength={4000}
            />
            <TextInput
              testID="custom-consumable-effect-notes"
              style={{ minHeight: 82, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 11, color: colors.foreground, textAlignVertical: 'top' }}
              multiline
              placeholder="Effects / use notes (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={effectText}
              onChangeText={setEffectText}
              maxLength={4000}
            />
            <ConsumableEffectBuilder
              mechanics={mechanics}
              colors={colors}
              onChange={setMechanics}
              onTemplate={(templateCategory, templateMechanics) => { setCategory(templateCategory); setMechanics(templateMechanics); }}
            />
            <Text style={{ fontSize: 11, lineHeight: 16, color: colors.mutedForeground }}>
              Configured effects run automatically when the item is used; the notes above stay as GM reference text.
            </Text>
            {!isValid && errors[0] && <Text style={{ fontSize: 11, color: colors.destructive }}>{errors[0]}</Text>}
          </ScrollView>
          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity
              testID="custom-consumable-save"
              disabled={!isValid}
              onPress={save}
              style={{ paddingVertical: 14, alignItems: 'center', borderRadius: colors.radius, backgroundColor: isValid ? colors.primary : colors.secondary, opacity: isValid ? 1 : 0.5 }}
            >
              <Text style={{ fontFamily: 'Inter_700Bold', color: isValid ? colors.primaryForeground : colors.mutedForeground }}>
                {editConsumable ? 'SAVE CHANGES' : 'CREATE CONSUMABLE'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function hasCustomToolDefensiveBuffs(value: CustomToolDefensiveBuffs): boolean {
  return Object.values(value.damageThreshold ?? {}).some(amount => (amount ?? 0) > 0)
    || Object.values(value.damageResistance ?? {}).some(amount => (amount ?? 0) > 0)
    || (value.radiationResistance ?? 0) > 0
    || (value.gasResistance ?? 0) > 0
    || (value.electricityResistance ?? 0) > 0
    || (value.poisonResistance ?? 0) > 0;
}

function CustomToolFormModal({ visible, onClose, onSave, editTool, catalog }: {
  visible: boolean;
  onClose: () => void;
  onSave: (tool: CustomToolProfile) => void;
  editTool?: CustomToolProfile | null;
  catalog: readonly CustomToolProfile[];
}) {
  const colors = useColors();
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [weight, setWeight] = useState(1);
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'skillBonus' | 'automaticSuccess'>('skillBonus');
  const [skill, setSkill] = useState<SkillType>('repair');
  const [bonus, setBonus] = useState(10);
  const [infiniteUses, setInfiniteUses] = useState(false);
  const [usesPerItem, setUsesPerItem] = useState(1);
  const [defensiveBuffs, setDefensiveBuffs] = useState<CustomToolDefensiveBuffs>({
    damageThreshold: {},
    damageResistance: {},
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    poisonResistance: 0,
  });
  const [showDefensiveBuffs, setShowDefensiveBuffs] = useState(false);

  const updateResistanceBuff = (
    key: 'radiationResistance' | 'gasResistance' | 'electricityResistance' | 'poisonResistance',
    text: string,
  ) => {
    const parsed = Number.parseInt(text, 10);
    setDefensiveBuffs(previous => ({
      ...previous,
      [key]: Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 0,
    }));
  };

  useEffect(() => {
    if (!visible) return;
    setName(editTool?.name ?? '');
    setPriceText(editTool?.value === undefined ? '' : String(editTool.value));
    setWeight(editTool?.weight ?? 1);
    setDescription(editTool?.description ?? '');
    const behavior = editTool?.behavior;
    setKind(behavior?.kind ?? 'skillBonus');
    setSkill(behavior?.skill ?? 'repair');
    setBonus(behavior?.kind === 'skillBonus' ? behavior.bonus : 10);
    setInfiniteUses(behavior?.kind === 'automaticSuccess' && behavior.usesPerItem === null);
    setUsesPerItem(behavior?.kind === 'automaticSuccess' && behavior.usesPerItem !== null
      ? behavior.usesPerItem : 1);
    const storedBuffs = editTool?.defensiveBuffs;
    const nextBuffs: CustomToolDefensiveBuffs = {
      damageThreshold: { ...storedBuffs?.damageThreshold },
      damageResistance: { ...storedBuffs?.damageResistance },
      radiationResistance: storedBuffs?.radiationResistance ?? 0,
      gasResistance: storedBuffs?.gasResistance ?? 0,
      electricityResistance: storedBuffs?.electricityResistance ?? 0,
      poisonResistance: storedBuffs?.poisonResistance ?? 0,
    };
    setDefensiveBuffs(nextBuffs);
    setShowDefensiveBuffs(hasCustomToolDefensiveBuffs(nextBuffs));
  }, [visible, editTool]);

  const candidate: CustomToolProfile = {
    id: editTool?.id ?? '__new_custom_tool__',
    name: name.trim(),
    ...(priceText.trim() && Number.isSafeInteger(Number(priceText)) && Number(priceText) >= 0
      ? { value: Number(priceText) }
      : {}),
    weight,
    description: description.trim(),
    behavior: kind === 'skillBonus'
      ? { kind, skill, bonus }
      : { kind, skill, usesPerItem: infiniteUses ? null : usesPerItem },
    ...(showDefensiveBuffs && hasCustomToolDefensiveBuffs(defensiveBuffs) ? { defensiveBuffs } : {}),
    isCustom: true,
  };
  const errors = validateCustomTool(candidate, catalog.filter(item => item.id !== editTool?.id));
  const isValid = name.trim().length > 0 && errors.length === 0
    && (!priceText.trim() || Number.isSafeInteger(Number(priceText)) && Number(priceText) >= 0 && Number(priceText) <= 1_000_000_000);
  const save = () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSave({ ...candidate, id: editTool?.id ?? genId() });
    onClose();
  };

  const choiceStyle = (selected: boolean) => ({
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: colors.radius,
    borderWidth: 1,
    borderColor: selected ? colors.primary : colors.border,
    backgroundColor: selected ? colors.primary + '22' : colors.secondary,
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
        <View style={{ maxHeight: '94%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>
              {editTool ? 'EDIT CUSTOM TOOL' : 'CREATE CUSTOM TOOL'}
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close custom tool editor">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 13, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            <TextInput
              testID="custom-tool-name"
              style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: name.trim() ? colors.border : colors.destructive + '88', borderRadius: colors.radius, padding: 12, color: colors.foreground }}
              placeholder="Tool name*"
              placeholderTextColor={colors.mutedForeground}
              value={name}
              onChangeText={setName}
              maxLength={120}
            />
            <View style={{ gap: 5 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>Price (Caps)</Text>
              <TextInput
                testID="custom-tool-price-caps"
                accessibilityLabel="Price (Caps)"
                keyboardType="number-pad"
                value={priceText}
                onChangeText={setPriceText}
                placeholder="Optional"
                placeholderTextColor={colors.mutedForeground}
                style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground }}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>WEIGHT (LB)</Text>
                <TextInput
                  testID="custom-tool-weight"
                  keyboardType="decimal-pad"
                  value={String(weight)}
                  onChangeText={text => {
                    const parsed = Number.parseFloat(text);
                    setWeight(Number.isFinite(parsed) ? Math.max(0, Math.min(1_000_000, parsed)) : 0);
                  }}
                  style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.secondary }}
                />
              </View>
              <View style={{ flex: 2, gap: 5 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>EFFECT</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {([
                    ['skillBonus', 'BUFF WHILE CARRIED'],
                    ['automaticSuccess', 'AUTO SUCCESS'],
                  ] as const).map(([value, label]) => (
                    <TouchableOpacity
                      key={value}
                      testID={`custom-tool-effect-${value}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: kind === value }}
                      onPress={() => setKind(value)}
                      style={{ ...choiceStyle(kind === value), flex: 1, alignItems: 'center' }}
                    >
                      <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: kind === value ? colors.primary : colors.mutedForeground, textAlign: 'center' }}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>
            <View style={{ gap: 7 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
                {kind === 'skillBonus' ? 'SKILL BUFF' : 'SKILL FOR AUTOMATIC SUCCESS'}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {(Object.keys(CHARACTER_SKILL_LABELS) as SkillType[]).map(key => (
                  <TouchableOpacity
                    key={key}
                    testID={`custom-tool-skill-${key}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: skill === key }}
                    onPress={() => setSkill(key)}
                    style={choiceStyle(skill === key)}
                  >
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: skill === key ? colors.primary : colors.mutedForeground }}>
                      {CHARACTER_SKILL_LABELS[key].toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            {kind === 'skillBonus' ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>BONUS WHILE CARRIED (%)</Text>
                <TextInput
                  testID="custom-tool-skill-bonus"
                  keyboardType="number-pad"
                  value={String(bonus)}
                  onChangeText={text => {
                    const parsed = Number.parseInt(text, 10);
                    setBonus(Number.isFinite(parsed) ? Math.max(1, Math.min(100, parsed)) : 1);
                  }}
                  style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.secondary }}
                />
                <Text style={{ fontSize: 10, lineHeight: 15, color: colors.mutedForeground }}>
                  This bonus applies only while the character carries at least one copy of this tool.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <TouchableOpacity
                  testID="custom-tool-infinite-uses"
                  accessibilityRole="button"
                  accessibilityState={{ checked: infiniteUses }}
                  onPress={() => setInfiniteUses(value => !value)}
                  style={{ ...choiceStyle(infiniteUses), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: infiniteUses ? colors.primary : colors.mutedForeground }}>INFINITE USES</Text>
                  <Feather name={infiniteUses ? 'check-square' : 'square'} size={15} color={infiniteUses ? colors.primary : colors.mutedForeground} />
                </TouchableOpacity>
                {!infiniteUses && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>USES PER ITEM</Text>
                    <TextInput
                      testID="custom-tool-uses"
                      keyboardType="number-pad"
                      value={String(usesPerItem)}
                      onChangeText={text => {
                        const parsed = Number.parseInt(text, 10);
                        setUsesPerItem(Number.isFinite(parsed) ? Math.max(1, Math.min(100_000, parsed)) : 1);
                      }}
                      style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.secondary }}
                    />
                    <Text style={{ fontSize: 10, lineHeight: 15, color: colors.mutedForeground }}>
                      Each copy starts with this many uses. The inventory removes a copy when its uses run out.
                    </Text>
                  </View>
                )}
              </View>
            )}
            <View style={{ gap: 8, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.card }}>
              <TouchableOpacity
                testID="custom-tool-defensive-buffs-toggle"
                accessibilityRole="button"
                accessibilityState={{ expanded: showDefensiveBuffs }}
                onPress={() => setShowDefensiveBuffs(value => !value)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>DEFENSIVE BUFFS (WHILE CARRIED)</Text>
                  <Text style={{ fontSize: 9, lineHeight: 13, color: colors.mutedForeground }}>Optional protection while at least one copy is in the character’s inventory.</Text>
                </View>
                <Feather name={showDefensiveBuffs ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primary} />
              </TouchableOpacity>
              {showDefensiveBuffs && (
                <View style={{ gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>DAMAGE THRESHOLD / RESISTANCE</Text>
                  {(Object.keys(DAMAGE_TYPE_NAMES) as DamageType[]).map(damageType => (
                    <View key={damageType} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ width: 68, fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{DAMAGE_TYPE_NAMES[damageType].toUpperCase()}</Text>
                      {([
                        ['DT', 'damageThreshold', 1000],
                        ['DR %', 'damageResistance', 100],
                      ] as const).map(([label, field, maximum]) => (
                        <View key={field} style={{ flex: 1, gap: 3 }}>
                          <Text style={{ fontSize: 8, color: colors.mutedForeground }}>{label}</Text>
                          <TextInput
                            testID={`custom-tool-defense-${field}-${damageType}`}
                            accessibilityLabel={`${DAMAGE_TYPE_NAMES[damageType]} ${label} bonus`}
                            keyboardType="number-pad"
                            value={String(defensiveBuffs[field]?.[damageType] ?? 0)}
                            onChangeText={text => {
                              const parsed = Number.parseInt(text, 10);
                              const amount = Number.isFinite(parsed) ? Math.max(0, Math.min(maximum, parsed)) : 0;
                              setDefensiveBuffs(previous => ({
                                ...previous,
                                [field]: { ...previous[field], [damageType]: amount },
                              }));
                            }}
                            style={{ padding: 7, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.secondary, textAlign: 'center' }}
                          />
                        </View>
                      ))}
                    </View>
                  ))}
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 2 }}>EXPOSURE RESISTANCE (%)</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {([
                      ['Radiation', 'radiationResistance'],
                      ['Gas', 'gasResistance'],
                      ['Electricity', 'electricityResistance'],
                      ['Poison', 'poisonResistance'],
                    ] as const).map(([label, key]) => (
                      <View key={key} style={{ minWidth: '46%', flexGrow: 1, gap: 3 }}>
                        <Text style={{ fontSize: 8, color: colors.mutedForeground }}>{label}</Text>
                        <TextInput
                          testID={`custom-tool-defense-${key}`}
                          accessibilityLabel={`${label} resistance bonus`}
                          keyboardType="number-pad"
                          value={String(defensiveBuffs[key] ?? 0)}
                          onChangeText={text => updateResistanceBuff(key, text)}
                          style={{ padding: 7, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.secondary, textAlign: 'center' }}
                        />
                      </View>
                    ))}
                  </View>
                  <Text style={{ fontSize: 9, lineHeight: 14, color: colors.mutedForeground }}>
                    DT and DR bonuses stack with armor and other carried tools. Exposure resistance applies to radiation, gas, electricity, and poison.
                  </Text>
                </View>
              )}
            </View>
            <TextInput
              testID="custom-tool-description"
              style={{ minHeight: 72, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 11, color: colors.foreground, textAlignVertical: 'top' }}
              multiline
              placeholder="Description / GM notes (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={description}
              onChangeText={setDescription}
              maxLength={4000}
            />
            {!isValid && errors[0] && <Text style={{ fontSize: 11, color: colors.destructive }}>{errors[0]}</Text>}
          </ScrollView>
          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity
              testID="custom-tool-save"
              disabled={!isValid}
              onPress={save}
              style={{ paddingVertical: 14, alignItems: 'center', borderRadius: colors.radius, backgroundColor: isValid ? colors.primary : colors.secondary, opacity: isValid ? 1 : 0.5 }}
            >
              <Text style={{ fontFamily: 'Inter_700Bold', color: isValid ? colors.primaryForeground : colors.mutedForeground }}>
                {editTool ? 'SAVE CHANGES' : 'CREATE TOOL'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Ammo Form Modal ──────────────────────────────────────────────────────────
function AmmoFormModal({ visible, onClose, onSave, editAmmo, catalog }: {
  visible: boolean;
  onClose: () => void;
  onSave: (ammo: AmmoType) => void;
  editAmmo?: AmmoType | null;
  catalog: readonly AmmoType[];
}) {
  const colors = useColors();
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [acMod, setAcMod] = useState(0);
  const [drMod, setDrMod] = useState(0);
  const [ignoresDT, setIgnoresDT] = useState(false);
  const [notes, setNotes] = useState('');
  const [poisonEnabled, setPoisonEnabled] = useState(false);
  const [poisonType, setPoisonType] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'>('A');
  const [poisonEffect, setPoisonEffect] = useState('');
  const [components, setComponents] = useState<AmmoDamageComponent[]>([]);
  const [areaEffects, setAreaEffects] = useState<CustomAreaEffect[]>([]);
  const [areaRangeUnit, setAreaRangeUnit] = useState<AreaRangeUnit>('hex');
  const [blastRadiusEnabled, setBlastRadiusEnabled] = useState(false);
  const [empEnabled, setEmpEnabled] = useState(false);

  const newComponent = (index: number): AmmoDamageComponent => ({
    id: genId(),
    label: `Component ${index + 1}`,
    type: 'normal',
    dmgDieCount: 1,
    dmgDie: 6,
    dmgBonus: 0,
  });

  React.useEffect(() => {
    if (!visible) return;
    if (editAmmo) {
      setName(editAmmo.name);
      setPriceText(String(editAmmo.value));
      setAcMod(editAmmo.acMod);
      setDrMod(editAmmo.drMod);
      setIgnoresDT(!!editAmmo.ignoresDT);
      setNotes(editAmmo.notes ?? '');
      setPoisonEnabled(!!editAmmo.poison);
      setPoisonType(editAmmo.poison?.type ?? 'A');
      setPoisonEffect(editAmmo.poison?.effectText ?? '');
      setAreaEffects((editAmmo.areaEffects ?? []).map(effect => ({ ...effect })));
      setAreaRangeUnit(editAmmo.areaRangeUnit ?? 'hex');
      setBlastRadiusEnabled(editAmmo.hasBlastRadius ?? !!editAmmo.areaEffects?.length);
      setEmpEnabled(!!editAmmo.emp);
      setComponents((editAmmo.components ?? [{
        id: genId(), label: 'Damage', type: 'normal',
        dmgDieCount: editAmmo.dmgDieCount, dmgDie: editAmmo.dmgDie, dmgBonus: editAmmo.dmgBonus,
      }]).map(component => ({ ...component })));
    } else {
      setName(''); setPriceText(''); setAcMod(0); setDrMod(0); setIgnoresDT(false); setNotes('');
      setPoisonEnabled(false); setPoisonType('A'); setPoisonEffect('');
      setAreaEffects([]); setAreaRangeUnit('hex');
      setBlastRadiusEnabled(false);
      setEmpEnabled(false);
      setComponents([newComponent(0)]);
    }
  }, [visible, editAmmo]);

  const updateComponent = (id: string, patch: Partial<AmmoDamageComponent>) => {
    setComponents(current => current.map(component => component.id === id ? { ...component, ...patch } : component));
  };

  const candidate: AmmoType = {
    id: editAmmo?.id ?? '__new_custom_ammo__',
    name: name.trim(),
    value: Number(priceText) || 0,
    volume: 0,
    acMod,
    drMod,
    ignoresDT,
    dmgDieCount: components[0]?.dmgDieCount ?? 0,
    dmgDie: components[0]?.dmgDie ?? 0,
    dmgBonus: components[0]?.dmgBonus ?? 0,
    notes: notes.trim() || undefined,
    poison: poisonEnabled ? { type: poisonType, effectText: poisonEffect.trim() } : undefined,
    components,
    areaEffects: areaEffects.length ? areaEffects : undefined,
    areaRangeUnit: areaEffects.length ? areaRangeUnit : undefined,
    hasBlastRadius: blastRadiusEnabled,
    emp: empEnabled ? true : undefined,
    isCustom: true,
  };
  const validationCatalog = catalog.filter(ammo => ammo.id !== editAmmo?.id && ammo.id !== '__new_custom_ammo__');
  const errors = validateCustomAmmo(candidate, validationCatalog);
  const blastRadiusConfigured = !blastRadiusEnabled
    || (areaEffects.length > 0
      && areaEffects.every(effect => effect.radius !== undefined)
      && validateCustomAreaEffects(areaEffects, areaRangeUnit).length === 0);
  const isValid = errors.length === 0
    && validateCustomAreaEffects(areaEffects, areaRangeUnit).length === 0
    && (!poisonEnabled || poisonEffect.trim().length > 0)
    && blastRadiusConfigured;

  const save = () => {
    if (!isValid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSave({ ...candidate, id: editAmmo?.id ?? genId() });
    onClose();
  };

  const step = (component: AmmoDamageComponent, key: 'dmgDieCount' | 'dmgDie' | 'dmgBonus', delta: number) => {
    const minimum = key === 'dmgBonus' ? -999 : 0;
    updateComponent(component.id, { [key]: Math.max(minimum, component[key] + delta) });
  };
  const componentTypes: Array<{ type: AmmoComponentType; label: string }> = [
    ...Object.values(DAMAGE_TYPES).map(type => ({ type, label: DAMAGE_TYPE_NAMES[type] })),
    { type: 'concussion', label: 'Concussion' },
    { type: 'radiation', label: 'Radiation' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.85)' }}>
        <View style={{ maxHeight: '94%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{editAmmo ? 'EDIT CUSTOM AMMO' : 'CREATE CUSTOM AMMO'}</Text>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 100 }}>
            <TextInput style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: name.trim() ? colors.border : colors.destructive + '88', borderRadius: colors.radius, padding: 11, color: colors.foreground }} placeholder="Ammunition name*" placeholderTextColor={colors.mutedForeground} value={name} onChangeText={setName} />
            <View style={{ gap: 5 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>Price (Caps)</Text>
              <TextInput
                testID="custom-ammo-price-caps"
                accessibilityLabel="Price (Caps)"
                keyboardType="number-pad"
                value={priceText}
                onChangeText={setPriceText}
                placeholder="0"
                placeholderTextColor={colors.mutedForeground}
                style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground }}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[{ label: 'TARGET AC', value: acMod, set: setAcMod }, { label: 'TARGET DR %', value: drMod, set: setDrMod }].map(field => (
                <View key={field.label} style={{ flex: 1, gap: 5 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>{field.label}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <TouchableOpacity onPress={() => field.set(field.value - 5)} style={{ padding: 8 }}><Feather name="minus" size={16} color={colors.foreground} /></TouchableOpacity>
                    <Text style={{ fontFamily: 'Inter_700Bold', color: colors.primary }}>{field.value > 0 ? '+' : ''}{field.value}</Text>
                    <TouchableOpacity onPress={() => field.set(field.value + 5)} style={{ padding: 8 }}><Feather name="plus" size={16} color={colors.foreground} /></TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
            <TouchableOpacity onPress={() => setIgnoresDT(value => !value)} style={{ padding: 11, borderWidth: 1, borderColor: ignoresDT ? colors.primary : colors.border, backgroundColor: ignoresDT ? colors.primary + '22' : colors.secondary, borderRadius: colors.radius }}>
              <Text style={{ fontFamily: 'Inter_700Bold', color: ignoresDT ? colors.primary : colors.foreground }}>{ignoresDT ? '✓ ' : ''}BYPASSES DAMAGE THRESHOLD</Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', gap: 5 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>DIRECT HIT DAMAGE / EXPOSURE COMPONENTS</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>({components.length}/3)</Text>
              </View>
              {components.length < 3 && <TouchableOpacity onPress={() => setComponents(current => [...current, newComponent(current.length)])}><Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>+ ADD</Text></TouchableOpacity>}
            </View>
            {components.map((component, index) => (
              <View key={component.id} style={{ padding: 12, gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput style={{ flex: 1, color: colors.foreground, fontFamily: 'Inter_600SemiBold', borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 5 }} value={component.label} onChangeText={label => updateComponent(component.id, { label })} placeholder={`Component ${index + 1} label`} placeholderTextColor={colors.mutedForeground} />
                  {components.length > 1 && <TouchableOpacity onPress={() => setComponents(current => current.filter(item => item.id !== component.id))}><Feather name="trash-2" size={17} color={colors.destructive} /></TouchableOpacity>}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  {componentTypes.map(option => (
                    <TouchableOpacity key={option.type} onPress={() => updateComponent(component.id, { type: option.type })} style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 4, borderWidth: 1, borderColor: component.type === option.type ? colors.primary : colors.border, backgroundColor: component.type === option.type ? colors.primary : colors.secondary }}>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: component.type === option.type ? colors.primaryForeground : colors.foreground }}>{option.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {(['dmgDieCount', 'dmgDie', 'dmgBonus'] as const).map(key => {
                  const label = key === 'dmgDieCount' ? 'Dice count' : key === 'dmgDie' ? 'Die sides' : component.type === 'radiation' ? 'Flat exposure' : 'Flat damage';
                  return (
                    <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, color: colors.foreground }}>{label}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <TouchableOpacity onPress={() => step(component, key, -1)}><Feather name="minus" size={16} color={colors.foreground} /></TouchableOpacity>
                        <Text style={{ minWidth: 35, textAlign: 'center', color: colors.primary, fontFamily: 'Inter_700Bold' }}>{component[key]}</Text>
                        <TouchableOpacity onPress={() => step(component, key, 1)}><Feather name="plus" size={16} color={colors.foreground} /></TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}

            <TouchableOpacity
              testID="custom-ammo-emp-toggle"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: empEnabled }}
              onPress={() => setEmpEnabled(enabled => !enabled)}
              style={{ padding: 11, borderWidth: 1, borderColor: empEnabled ? colors.primary : colors.border, backgroundColor: empEnabled ? colors.primary + '22' : colors.secondary, borderRadius: colors.radius }}
            >
              <Text style={{ fontFamily: 'Inter_700Bold', color: empEnabled ? colors.primary : colors.foreground }}>
                {empEnabled ? '✓ ' : ''}EMP ATTACK
              </Text>
            </TouchableOpacity>
            <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
              EMP affects electronic vehicle systems only; Structure, tires, and treads are unaffected.
            </Text>

            <TouchableOpacity
              testID="custom-ammo-blast-radius-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: blastRadiusEnabled }}
              onPress={() => setBlastRadiusEnabled(value => !value)}
              style={{ padding: 11, borderWidth: 1, borderColor: blastRadiusEnabled ? colors.primary : colors.border, backgroundColor: blastRadiusEnabled ? colors.primary + '22' : colors.secondary, borderRadius: colors.radius }}
            >
              <Text style={{ fontFamily: 'Inter_700Bold', color: blastRadiusEnabled ? colors.primary : colors.foreground }}>
                BLAST RADIUS: {blastRadiusEnabled ? 'ON' : 'OFF'} {blastRadiusEnabled ? '⌃' : '⌄'}
              </Text>
            </TouchableOpacity>
            {blastRadiusEnabled && (
              <CustomAreaEffectsEditor
                effects={areaEffects}
                onChange={setAreaEffects}
                rangeUnit={areaRangeUnit}
              />
            )}
            {blastRadiusEnabled && !blastRadiusConfigured && (
              <Text style={{ fontSize: 10, color: colors.destructive }}>
                Add at least one blast zone and set its radius.
              </Text>
            )}

            <TextInput style={{ minHeight: 72, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 11, color: colors.foreground, textAlignVertical: 'top' }} multiline placeholder="Special notes (optional)" placeholderTextColor={colors.mutedForeground} value={notes} onChangeText={setNotes} />
            <TouchableOpacity onPress={() => setPoisonEnabled(value => !value)} style={{ padding: 11, borderWidth: 1, borderColor: poisonEnabled ? colors.primary : colors.border, borderRadius: colors.radius }}>
              <Text style={{ color: poisonEnabled ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold' }}>{poisonEnabled ? '✓ ' : ''}DELIVERS POISON</Text>
            </TouchableOpacity>
            {poisonEnabled && (
              <>
                <View style={{ flexDirection: 'row', gap: 5 }}>
                  {(['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const).map(type => <TouchableOpacity key={type} onPress={() => setPoisonType(type)} style={{ flex: 1, paddingVertical: 7, alignItems: 'center', backgroundColor: poisonType === type ? colors.primary : colors.secondary, borderRadius: 4 }}><Text style={{ color: poisonType === type ? colors.primaryForeground : colors.foreground, fontFamily: 'Inter_700Bold' }}>{type}</Text></TouchableOpacity>)}
                </View>
                <TextInput style={{ minHeight: 60, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground }} multiline placeholder="Poison effect*" placeholderTextColor={colors.mutedForeground} value={poisonEffect} onChangeText={setPoisonEffect} />
              </>
            )}
            {!isValid && <Text style={{ fontSize: 11, color: colors.destructive }}>{errors[0] ?? 'Poison effect is required.'}</Text>}
          </ScrollView>
          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity disabled={!isValid} onPress={save} style={{ paddingVertical: 14, alignItems: 'center', borderRadius: colors.radius, backgroundColor: isValid ? colors.primary : colors.secondary, opacity: isValid ? 1 : 0.5 }}>
              <Text style={{ fontFamily: 'Inter_700Bold', color: isValid ? colors.primaryForeground : colors.mutedForeground }}>{editAmmo ? 'SAVE CHANGES' : 'CREATE AMMUNITION'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Weapon Row ───────────────────────────────────────────────────────────────
function WeaponRow({
  weapon,
  onDelete,
  onEdit,
  onCopy,
  trapArtwork,
  onEditTrapArtwork,
}: {
  weapon: Weapon;
  onDelete?: () => void;
  onEdit?: () => void;
  onCopy?: () => void;
  trapArtwork?: TrapArtworkOverride;
  onEditTrapArtwork?: () => void;
}) {
  const colors = useColors();
  const { customWeaponMods, campaignRuleTags } = useApp();
  const modEffects = computeModEffects(weapon.mods);
  const modDefs = weapon.mods.map(id => WEAPON_MOD_DEFS.find(m => m.id === id)).filter((m): m is WeaponModDef => !!m);
  const customModDefs = weapon.mods.map(id => customWeaponMods.find(mod => mod.id === id)).filter((mod): mod is NonNullable<typeof mod> => !!mod);
  const hands = getWeaponHands(weapon);
  const ammoNames = (weapon.compatibleAmmo ?? [])
    .map(id => AMMO_TYPES.find(a => a.id === id)?.name)
    .filter((n): n is string => !!n);
  const capacityLabel = formatWeaponCapacity(weapon);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 10 }}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{weapon.name}</Text>
          {weapon.isCustom && <View style={{ paddingHorizontal: 5, paddingVertical: 2, backgroundColor: colors.primary + '33', borderRadius: 3 }}><Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>CUSTOM</Text></View>}
          <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.secondary, borderRadius: 3, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{DAMAGE_TYPE_LABELS[weapon.damageType]}</Text>
          </View>
          <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.secondary, borderRadius: 3, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{hands}H</Text>
          </View>
        </View>
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
          {formatWeaponDamage(weapon)} · {SKILL_LABELS[weapon.category] ?? weapon.category}
          {capacityLabel ? ` · ${capacityLabel}` : ''}
          {weapon.burstLimit > 1 ? ` · Burst ${weapon.burstLimit}` : ''}
          {weapon.isDoubleShot ? ' · Double' : ''}
          {` · Range ${weapon.rangeNormal}sq`}
        </Text>
        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.primary, marginTop: 2 }}>
          AP COST: {formatWeaponAP(weapon)}
        </Text>
        {ammoNames.length > 0 && (
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
            Ammo: {ammoNames.slice(0, 3).join(', ')}{ammoNames.length > 3 ? ` +${ammoNames.length - 3} more` : ''}
          </Text>
        )}
        {modDefs.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
            {modDefs.map(mod => {
              const behavior = modBehaviorSummary(mod);
              return (
                <View key={mod.id} style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.success + '22', borderRadius: 3, borderWidth: 1, borderColor: colors.success + '66' }}>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.success }}>
                    {mod.name}{behavior ? ` · ${behavior}` : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        {customModDefs.length > 0 && (
          <View style={{ marginTop: 4, gap: 3 }}>
            {customModDefs.map(mod => (
              <View key={mod.id} style={{ paddingHorizontal: 7, paddingVertical: 4, backgroundColor: colors.primary + '16', borderRadius: 4, borderWidth: 1, borderColor: colors.primary + '55' }}>
                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>{mod.name} · CUSTOM</Text>
                {!!mod.description && <Text style={{ fontSize: 10, color: colors.mutedForeground, marginTop: 2 }}>{mod.description}</Text>}
                {!mod.programmatic && <Text style={{ fontSize: 9, color: colors.mutedForeground }}>Contextual only · no automatic combat math</Text>}
              </View>
            ))}
          </View>
        )}
        {!!weapon.tags?.length && (
          <Text style={{ fontSize: 9, color: colors.mutedForeground, marginTop: 3 }}>
            Tags: {weapon.tags.map(tagId => getCampaignRuleTagDisplayLabel(tagId, campaignRuleTags, weapon.tagLabels)).join(', ')}
          </Text>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        {weapon.category === 'minesTraps' && onEditTrapArtwork ? (
          <TouchableOpacity
            testID={`trap-art-preview-${weapon.id}`}
            accessibilityRole="button"
            accessibilityLabel={tr('Edit trap artwork')}
            onPress={onEditTrapArtwork}
            style={{
              width: 46,
              height: 46,
              marginRight: 3,
              borderRadius: 23,
              borderWidth: 1,
              borderColor: colors.primary,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Image
              source={trapArtwork?.imageDataUri
                ? { uri: trapArtwork.imageDataUri }
                : trapIconAsset(trapArtwork?.iconId ?? defaultTrapIconId(weapon.id))}
              resizeMode="contain"
              style={{
                width: 36,
                height: 36,
                tintColor: trapArtwork?.imageDataUri ? undefined : colors.primary,
                transform: [{ scale: trapArtwork?.scale ?? 1 }],
              }}
            />
          </TouchableOpacity>
        ) : null}
        {onCopy && (
          <TouchableOpacity onPress={onCopy} style={{ padding: 6 }}>
            <Feather name="copy" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}
        {onEdit && (
          <TouchableOpacity testID={`edit-custom-weapon-${weapon.id}`} onPress={onEdit} style={{ padding: 6 }}>
            <Feather name="edit-2" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}
        {onDelete && (
          <TouchableOpacity onPress={onDelete} style={{ padding: 6 }}>
            <Feather name="trash-2" size={16} color={colors.destructive} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// ─── Armor Row ────────────────────────────────────────────────────────────────
function ArmorRow({ armor, onDelete, onEdit, onCopy }: { armor: Armor; onDelete?: () => void; onEdit?: () => void; onCopy?: () => void }) {
  const colors = useColors();
  const { campaignRuleTags } = useApp();
  const dtTypes: (keyof Armor)[] = ['dtNormal', 'dtLaser', 'dtFire', 'dtPlasma', 'dtExplosion'];
  const drTypes: (keyof Armor)[] = ['drNormal', 'drLaser', 'drFire', 'drPlasma', 'drExplosion'];
  const typeLabels = ['N', 'L', 'F', 'P', 'E'];
  const effectSummary = [
    ...ARMOR_SPECIAL_FIELDS.map(({ key, label }) => ({ label, value: armor.effects?.special?.[key] ?? 0 })),
    ...ARMOR_SKILL_FIELDS.map(({ key, label }) => ({ label, value: armor.effects?.skills?.[key] ?? 0 })),
    { label: 'Gas Resistance', value: armor.effects?.gasResistance ?? 0 },
    { label: 'Poison Resistance', value: armor.effects?.poisonResistance ?? 0 },
    { label: 'Radiation Resistance', value: armor.effects?.radiationResistance ?? 0 },
    { label: 'Electricity Resistance', value: armor.effects?.electricityResistance ?? 0 },
  ].filter(effect => effect.value !== 0);
  return (
    <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{armor.name}</Text>
          {armor.isCustom && <View style={{ paddingHorizontal: 5, paddingVertical: 2, backgroundColor: colors.primary + '33', borderRadius: 3 }}><Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>CUSTOM</Text></View>}
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{armor.slot === 'body' ? 'Body' : 'Helmet'} · AC+{armor.acBonus}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {onCopy && <TouchableOpacity onPress={onCopy} style={{ padding: 6 }}><Feather name="copy" size={16} color={colors.mutedForeground} /></TouchableOpacity>}
          {onEdit && <TouchableOpacity onPress={onEdit} style={{ padding: 6 }}><Feather name="edit-2" size={16} color={colors.primary} /></TouchableOpacity>}
          {onDelete && <TouchableOpacity onPress={onDelete} style={{ padding: 6 }}><Feather name="trash-2" size={16} color={colors.destructive} /></TouchableOpacity>}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        {typeLabels.map((l, i) => {
          const dt = (armor[dtTypes[i]] as number);
          const dr = (armor[drTypes[i]] as number);
          return (dt > 0 || dr > 0) ? (
            <View key={l} style={{ paddingHorizontal: 6, paddingVertical: 3, backgroundColor: colors.secondary, borderRadius: 4, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>{l}</Text>
              {dt > 0 && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.foreground }}>DT {dt}</Text>}
              {dr > 0 && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.success }}>DR {dr}%</Text>}
            </View>
          ) : null;
        })}
        {typeLabels.every((_, i) => (armor[dtTypes[i]] as number) === 0 && (armor[drTypes[i]] as number) === 0) && (
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>No protection values</Text>
        )}
      </View>
      {!!armor.tags?.length && (
        <Text style={{ fontSize: 9, color: colors.mutedForeground, marginTop: 3 }}>
          Tags: {armor.tags.map(tagId => getCampaignRuleTagDisplayLabel(tagId, campaignRuleTags, armor.tagLabels)).join(', ')}
        </Text>
      )}
      {effectSummary.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
          {effectSummary.map(({ label, value }) => (
            <View key={label} style={{ paddingHorizontal: 6, paddingVertical: 3, backgroundColor: colors.primary + '1c', borderRadius: 4, borderWidth: 1, borderColor: colors.primary + '55' }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                {label} {value > 0 ? '+' : ''}{value}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// ─── Ammo Reference Row ───────────────────────────────────────────────────────
function AmmoRow({ ammo, weightEnabled, weightProfile, onWeightProfileChange, onCopy, onEdit, onDelete }: {
  ammo: AmmoType;
  weightEnabled: boolean;
  weightProfile?: AmmoWeightProfile;
  onWeightProfileChange: (profile: AmmoWeightProfile) => void;
  onCopy?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const colors = useColors();
  const effects = getAmmoReferenceEffects(ammo);
  const packageWeight = getAmmoBoxWeightFields(ammo, weightProfile);
  const [weightDraft, setWeightDraft] = useState(String(Number(packageWeight.weightPerBox!.toFixed(4))));
  const [roundsDraft, setRoundsDraft] = useState(String(packageWeight.roundsPerBox));
  useEffect(() => {
    setWeightDraft(String(Number(packageWeight.weightPerBox!.toFixed(4))));
    setRoundsDraft(String(packageWeight.roundsPerBox));
  }, [ammo.id]);
  const commitBoxWeight = () => {
    const parsed = weightDraft.trim() ? Number(weightDraft) : undefined;
    if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < 0)) {
      setWeightDraft(String(Number(packageWeight.weightPerBox!.toFixed(4))));
      return;
    }
    onWeightProfileChange({
      mode: 'box',
      ...(parsed !== undefined && Number.isFinite(parsed) && parsed >= 0 ? { weightPerBox: parsed } : {}),
      roundsPerBox: packageWeight.roundsPerBox,
    });
    setWeightDraft(String(Number((parsed ?? estimateAmmoBoxWeight(ammo)).toFixed(4))));
  };
  const commitBoxCount = () => {
    const parsed = Number(roundsDraft);
    if (!Number.isInteger(parsed) || parsed < 1) {
      setRoundsDraft(String(packageWeight.roundsPerBox));
      return;
    }
    onWeightProfileChange({
      mode: 'box',
      ...(packageWeight.weightPerBox !== undefined ? { weightPerBox: packageWeight.weightPerBox } : {}),
      roundsPerBox: parsed,
    });
    setRoundsDraft(String(parsed));
  };
  const signed = (value: number, suffix = '') => `${value > 0 ? '+' : ''}${value}${suffix}`;
  const chips = [
    { label: `DMG ${effects.damage}`, emphasized: effects.damage !== 'No direct damage' },
    { label: `AC ${signed(effects.acModifier)}`, emphasized: effects.acModifier !== 0 },
    { label: `DR ${signed(effects.drModifier, '%')}`, emphasized: effects.drModifier !== 0 },
    { label: effects.ignoresDT ? 'IGNORES DT' : 'DT APPLIES', emphasized: effects.ignoresDT },
    ...(ammo.emp ? [{ label: 'EMP · ELECTRONIC SYSTEMS', emphasized: true }] : []),
  ];

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 10, padding: 14, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{ammo.name}</Text>
          {ammo.isCustom && <View style={{ paddingHorizontal: 5, paddingVertical: 2, backgroundColor: colors.primary + '33', borderRadius: 3 }}><Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>CUSTOM</Text></View>}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {onCopy && <TouchableOpacity onPress={onCopy} style={{ padding: 6 }}><Feather name="copy" size={16} color={colors.mutedForeground} /></TouchableOpacity>}
          {onEdit && <TouchableOpacity onPress={onEdit} style={{ padding: 6 }}><Feather name="edit-2" size={16} color={colors.primary} /></TouchableOpacity>}
          {onDelete && <TouchableOpacity onPress={onDelete} style={{ padding: 6 }}><Feather name="trash-2" size={16} color={colors.destructive} /></TouchableOpacity>}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {chips.map(chip => (
          <View
            key={chip.label}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 5,
              borderRadius: 4,
              borderWidth: 1,
              borderColor: chip.emphasized ? colors.primary : colors.border,
              backgroundColor: chip.emphasized ? colors.primary + '18' : colors.secondary,
            }}
          >
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 0.4, color: chip.emphasized ? colors.primary : colors.mutedForeground }}>
              {chip.label}
            </Text>
          </View>
        ))}
      </View>
      {weightEnabled ? <View testID={`equipment-ammo-package-${ammo.id}`} style={{ padding: 10, gap: 7, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 0.7 }}>
            PACKAGE WEIGHT
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
            MANUAL VOL: {ammo.volume} / BOX · {weightProfile?.mode === 'box' && weightProfile.weightPerBox !== undefined ? 'CAMPAIGN WEIGHT' : 'ROUNDED ESTIMATE'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>LB PER BOX</Text>
            <TextInput
              testID={`equipment-ammo-weight-box-${ammo.id}`}
              accessibilityLabel={`${ammo.name} weight per box in pounds`}
              value={weightDraft}
              onChangeText={setWeightDraft}
              onEndEditing={commitBoxWeight}
              placeholder="Rounded estimate"
              keyboardType="decimal-pad"
              placeholderTextColor={colors.mutedForeground}
              style={{ minWidth: 0, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 5, borderWidth: 1, borderColor: colors.border, color: colors.foreground }}
            />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>AMMO PER BOX</Text>
            <TextInput
              testID={`equipment-ammo-rounds-box-${ammo.id}`}
              accessibilityLabel={`${ammo.name} ammunition per box`}
              value={roundsDraft}
              onChangeText={setRoundsDraft}
              onEndEditing={commitBoxCount}
              keyboardType="number-pad"
              placeholderTextColor={colors.mutedForeground}
              style={{ minWidth: 0, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 5, borderWidth: 1, borderColor: colors.border, color: colors.foreground }}
            />
          </View>
        </View>
        <Text testID={`equipment-ammo-round-weight-${ammo.id}`} style={{ color: packageWeight.weightPerRound === undefined ? colors.mutedForeground : colors.foreground, fontSize: 10 }}>
          {packageWeight.weightPerRound === undefined
            ? `Set box weight to calculate individual round weight · box weight not listed in manual`
            : `${Number(packageWeight.weightPerRound.toFixed(4))} lb per round (${Number(packageWeight.weightPerBox!.toFixed(2))} lb ÷ ${packageWeight.roundsPerBox})`}
        </Text>
      </View> : null}
      {!!ammo.components?.length && (
        <View style={{ gap: 3 }}>
          {ammo.components.map(component => (
            <Text key={component.id} style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
              {component.label}: {component.dmgDieCount > 0 ? `${component.dmgDieCount}d${component.dmgDie}` : ''}{component.dmgBonus !== 0 ? `${component.dmgBonus > 0 && component.dmgDieCount > 0 ? '+' : ''}${component.dmgBonus}` : ''} · {component.type === 'radiation' ? 'Radiation exposure' : component.type === 'concussion' ? 'Concussion' : DAMAGE_TYPE_NAMES[component.type]}
            </Text>
          ))}
        </View>
      )}
      {!!effects.notes && (
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          {effects.notes}
        </Text>
      )}
      {!!effects.poisonType && (
        <View style={{ padding: 10, borderRadius: colors.radius, backgroundColor: colors.destructive + '12', borderWidth: 1, borderColor: colors.destructive + '55', gap: 2 }}>
          <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>
            POISON TYPE {effects.poisonType}
          </Text>
          {!!effects.poisonEffect && (
            <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
              {effects.poisonEffect}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

interface EquipmentConsumableRow {
  id: string;
  name: string;
  category: ConsumableCategory;
  value: number | null;
  description: string;
  effectText: string;
  isCustom: boolean;
}

function ConsumableRow({ consumable, onCopy, onEdit, onDelete }: {
  consumable: EquipmentConsumableRow;
  onCopy?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 10, padding: 14, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{consumable.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
            <View style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.5 }}>{consumable.category.toUpperCase()}</Text>
            </View>
            {consumable.isCustom && (
              <View style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, backgroundColor: colors.primary + '22', borderWidth: 1, borderColor: colors.primary }}>
                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.5 }}>CUSTOM</Text>
              </View>
            )}
            <Text style={{ alignSelf: 'center', fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
              {consumable.value === null ? 'NO LISTED VALUE' : `${consumable.value.toLocaleString()} CAPS`}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {onCopy && <TouchableOpacity onPress={onCopy} style={{ padding: 6 }} accessibilityLabel={`Copy ${consumable.name} as a custom consumable`}><Feather name="copy" size={16} color={colors.mutedForeground} /></TouchableOpacity>}
          {onEdit && <TouchableOpacity onPress={onEdit} style={{ padding: 6 }} accessibilityLabel={`Edit ${consumable.name}`}><Feather name="edit-2" size={16} color={colors.primary} /></TouchableOpacity>}
          {onDelete && <TouchableOpacity onPress={onDelete} style={{ padding: 6 }} accessibilityLabel={`Delete ${consumable.name}`}><Feather name="trash-2" size={16} color={colors.destructive} /></TouchableOpacity>}
        </View>
      </View>
      {consumable.description ? (
        <Text style={{ fontSize: 12, lineHeight: 17, color: colors.mutedForeground }}>{consumable.description}</Text>
      ) : null}
      {consumable.effectText ? (
        <View style={{ padding: 9, borderRadius: 5, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ fontSize: 11, lineHeight: 16, color: colors.foreground }}>{consumable.effectText}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ─── Vehicle catalog row ──────────────────────────────────────────────────────
function VehicleCategoryFallbackArtwork({ category, testID }: {
  category: VehicleProfile['category'];
  testID?: string;
}) {
  const colors = useColors();
  const silhouette = vehicleTopDownSilhouette(category);

  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessible={false}
      style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 180 100" preserveAspectRatio="xMidYMid meet">
        <G transform="translate(90 50) rotate(90) translate(-50 -40)" opacity={0.2}>
          <Path d={silhouette.body} fill={colors.primary} stroke={colors.background} strokeWidth={2.5} strokeLinejoin="round" />
          {silhouette.detail.map((path, index) => (
            <Path
              key={`${category}-detail-${index}`}
              d={path}
              fill="none"
              stroke={colors.background}
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </G>
      </Svg>
    </View>
  );
}

function VehicleCatalogArtwork({ vehicle, variant = 'background' }: {
  vehicle: VehicleProfile;
  variant?: 'background' | 'card';
}) {
  const colors = useColors();
  if (vehicle.portrait) return null;

  const builtInId = builtInVehicleArtId(vehicle);
  if (!builtInId) return variant === 'background'
    ? <VehicleCategoryFallbackArtwork
      category={vehicle.category}
      testID={`vehicle-category-fallback-${vehicle.id}`}
    />
    : null;

  const topUri = builtInVehicleTopUri(builtInId);
  if (!topUri) return null;

  if (variant === 'card') {
    return (
      <View
        testID={`vehicle-built-in-art-${vehicle.id}`}
        pointerEvents="none"
        accessible={false}
        style={{
          height: 170,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: colors.radius,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
        }}
      >
        <Image
          source={{ uri: topUri }}
          resizeMode="contain"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, width: '100%', height: '100%' }}
        />
      </View>
    );
  }

  return (
    <View
      testID={`vehicle-built-in-art-${vehicle.id}`}
      pointerEvents="none"
      accessible={false}
      style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
    >
      <Image
        source={{ uri: topUri }}
        resizeMode="contain"
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, width: '100%', height: '100%', opacity: 0.3 }}
      />
    </View>
  );
}

function VehicleRow({ vehicle, onView, onCopy, onEdit, onDelete }: {
  vehicle: VehicleProfile;
  onView: () => void;
  onCopy: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ position: 'relative', overflow: 'hidden', marginHorizontal: 16, marginBottom: 10, padding: 12, gap: 8, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: vehicle.portrait ? 'transparent' : colors.card }}>
      <PortraitCardBackground
        uri={vehicle.portrait}
        fit={vehicle.portraitFit ?? 'cover'}
        offset={vehicle.portraitOffset}
        scrimColor={colors.card}
        animated
      />
      <VehicleCatalogArtwork vehicle={vehicle} />
      <TouchableOpacity
        testID={`vehicle-catalog-open-${vehicle.id}`}
        onPress={onView}
        accessibilityRole="button"
        accessibilityLabel={`View ${vehicle.name} stats and spawn`}
        style={{ gap: 8 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.foreground, fontSize: 15, fontFamily: 'Inter_700Bold' }}>{vehicle.name}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
              {VEHICLE_CATEGORIES[vehicle.category].toUpperCase()} · AC {vehicle.armorClass} · {vehicle.fuelCharges === null ? 'NO FUEL' : `${vehicle.fuelCharges} CHARGES`}
            </Text>
          </View>
          {vehicle.isCustom && <Text style={{ fontSize: 9, color: colors.primary, fontFamily: 'Inter_700Bold' }}>CUSTOM</Text>}
          <Feather name="chevron-right" size={18} color={colors.primary} />
        </View>
        {vehicle.description ? <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: 'Inter_400Regular' }}>{vehicle.description}</Text> : null}
        <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>VIEW FULL STATS · SPAWN</Text>
      </TouchableOpacity>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <TouchableOpacity onPress={onCopy} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 7 }} accessibilityLabel={`Copy ${vehicle.name} as a custom vehicle`}>
          <Feather name="copy" size={14} color={colors.primary} /><Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CUSTOMIZE COPY</Text>
        </TouchableOpacity>
        {onEdit && <TouchableOpacity onPress={onEdit} style={{ padding: 7 }} accessibilityLabel={`Edit ${vehicle.name}`}><Feather name="edit-2" size={15} color={colors.primary} /></TouchableOpacity>}
        {onDelete && <TouchableOpacity onPress={onDelete} style={{ padding: 7 }} accessibilityLabel={`Delete ${vehicle.name}`}><Feather name="trash-2" size={15} color={colors.destructive} /></TouchableOpacity>}
      </View>
    </View>
  );
}

function VehicleDetailsModal({ vehicle, onClose, onSpawn, onCopy, onEdit, onSetPortrait }: {
  vehicle: VehicleProfile | null;
  onClose: () => void;
  onSpawn: () => void;
  onCopy: () => void;
  onEdit?: () => void;
  onSetPortrait: (selection: import('@/context/types').CatalogPortraitSelection) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [cropDragging, setCropDragging] = useState(false);
  if (!vehicle) return null;
  const performance = resolveVehiclePerformance(vehicle);
  const structure = performance.systems.find(system => system.kind === 'structure') ?? performance.systems[0];
  const nozTankStatus = vehicleNozTankStatus(vehicle);
  const detailRows: [string, string][] = [
    ['Top speed', performance.topSpeedKph === null ? '—' : `${performance.topSpeedKph} km/h`],
    ['Acceleration', performance.accelerationKphPerRound === null ? '—' : `${performance.accelerationKphPerRound} km/h per round`],
    ['Braking', performance.brakingKphPerRound === null ? '—' : `${performance.brakingKphPerRound} km/h per round`],
    ['Turning radius', performance.turningRadiusMeters === null ? '—' : `${performance.turningRadiusMeters} m`],
    ['Range', performance.rangeKm === null ? '—' : `${performance.rangeKm} km`],
    ['Passengers', performance.passengers || '—'],
    ['Cargo capacity', performance.carryingWeightLb ? `${performance.carryingWeightLb} lb` : '—'],
    ['Fuel charges', performance.fuelCharges === null ? 'No fuel use' : `${performance.fuelCharges}`],
    ['Terrain pilot modifier', `${performance.terrainPilotModifier >= 0 ? '+' : ''}${performance.terrainPilotModifier}%`],
  ];
  const resistanceRows: [string, number][] = [
    ['Normal DR', performance.damageResistance.normal],
    ['Laser DR', performance.damageResistance.laser],
    ['Fire DR', performance.damageResistance.fire],
    ['Plasma DR', performance.damageResistance.plasma],
    ['Explosive DR', performance.damageResistance.explosion],
  ];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} testID={`vehicle-details-${vehicle.id}`}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.78)' }}>
        <View style={{ maxHeight: '92%', paddingTop: Math.max(insets.top, 12), paddingBottom: insets.bottom + 12, backgroundColor: colors.background, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.border }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: 1.2 }}>{vehicle.name}</Text>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 10 }}>
                {VEHICLE_CATEGORIES[vehicle.category]} · AC {vehicle.armorClass} · Structure {structure?.maxHp ?? 0} HP
              </Text>
            </View>
            <TouchableOpacity testID="vehicle-details-close" onPress={onClose} accessibilityRole="button" accessibilityLabel="Close vehicle details" style={{ padding: 8 }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <ScrollView
            scrollEnabled={!cropDragging}
            contentContainerStyle={{ padding: 16, gap: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            {!vehicle.portrait && builtInVehicleArtId(vehicle) ? (
              <VehicleCatalogArtwork vehicle={vehicle} variant="card" />
            ) : null}
            <CatalogImageEditor
              uri={vehicle.portrait}
              name={vehicle.name}
              portraitFit={vehicle.portraitFit}
              portraitOffset={vehicle.portraitOffset}
              onChange={onSetPortrait}
              onDragStateChange={setCropDragging}
              testID={`vehicle-photo-${vehicle.id}`}
            />
            {vehicle.description ? <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{vehicle.description}</Text> : null}
            <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, overflow: 'hidden' }}>
              {detailRows.map(([label, value]) => (
                <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingHorizontal: 11, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.border }}>
                  <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 11 }}>{label}</Text>
                  <Text style={{ flex: 1, color: colors.foreground, fontSize: 11, textAlign: 'right', fontFamily: 'Inter_600SemiBold' }}>{value}</Text>
                </View>
              ))}
              {nozTankStatus !== null && (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingHorizontal: 11, paddingVertical: 8 }}>
                  <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 11 }}>Nitrous tanks</Text>
                  <Text
                    testID="vehicle-nitrous-tanks-status"
                    accessibilityLabel={`Nitrous tanks: ${nozTankStatus.toLowerCase()}`}
                    style={{ flex: 1, color: nozTankStatus === 'Available' ? colors.primary : colors.mutedForeground, fontSize: 11, textAlign: 'right', fontFamily: 'Inter_600SemiBold' }}
                  >
                    {nozTankStatus}
                  </Text>
                </View>
              )}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>DAMAGE RESISTANCES</Text>
              {resistanceRows.map(([label, value]) => (
                <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.card, borderRadius: 6, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ color: colors.foreground, fontSize: 11 }}>{label}</Text>
                  <Text style={{ color: colors.foreground, fontSize: 11, fontFamily: 'Inter_700Bold' }}>{value}%</Text>
                </View>
              ))}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>SYSTEMS</Text>
              {performance.systems.map(system => (
                <View key={system.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: colors.card, borderRadius: 6, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ flex: 1, color: colors.foreground, fontSize: 11 }}>{system.name}</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>{system.maxHp} HP</Text>
                </View>
              ))}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>MOUNTED WEAPONS</Text>
              {vehicle.mountedWeapons.length
                ? vehicle.mountedWeapons.map((weapon, index) => (
                  <Text key={`${index}-${weapon}`} style={{ color: colors.foreground, fontSize: 11, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: colors.card, borderRadius: 6, borderWidth: 1, borderColor: colors.border }}>{weapon}</Text>
                ))
                : <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>No mounted weapons</Text>}
            </View>
            {vehicle.enhancements.length > 0 && (
              <View style={{ gap: 5 }}>
                <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>ENHANCEMENTS</Text>
                {vehicle.enhancements.map((value, index) => <Text key={`${index}-${value}`} style={{ color: colors.foreground, fontSize: 11 }}>• {value}</Text>)}
                {vehicleUpgradePlayNotes(vehicle).map((value, index) => <Text key={`upgrade-effect-${index}`} style={{ color: colors.primary, fontSize: 10 }}>EFFECT: {value}</Text>)}
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{vehiclePerformanceSummary(vehicle)}</Text>
              </View>
            )}
            {vehicle.notes.length > 0 && (
              <View style={{ gap: 5 }}>
                <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>NOTES</Text>
                {vehicle.notes.map((value, index) => <Text key={`${index}-${value}`} style={{ color: colors.mutedForeground, fontSize: 11 }}>• {value}</Text>)}
              </View>
            )}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8 }}>
            {onEdit && <TouchableOpacity testID="vehicle-details-edit" onPress={onEdit} style={{ paddingHorizontal: 12, justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>EDIT</Text>
            </TouchableOpacity>}
            <TouchableOpacity testID="vehicle-details-copy" onPress={onCopy} style={{ paddingHorizontal: 12, justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CUSTOMIZE COPY</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="vehicle-catalog-spawn" onPress={onSpawn} style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: colors.radius, backgroundColor: colors.primary }}>
              <Feather name="plus" size={15} color={colors.primaryForeground} />
              <Text style={{ color: colors.primaryForeground, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 0.8 }}>SPAWN</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Equipment Screen ─────────────────────────────────────────────────────────
type EquipmentAllCustomFilterKey = 'ammo' | 'traps' | 'tools' | 'vehicles';

function EquipmentAllCustomFilter({ kind, selected, onSelect }: {
  kind: EquipmentAllCustomFilterKey;
  selected: 'all' | 'custom';
  onSelect: (filter: 'all' | 'custom') => void;
}) {
  const colors = useColors();
  const labels: Record<EquipmentAllCustomFilterKey, string> = {
    ammo: 'Ammunition',
    traps: 'Trap',
    tools: 'Tool',
    vehicles: 'Vehicle',
  };
  return (
    <ScrollableTabStrip
      accessibilityLabel={`${labels[kind]} filters`}
      colors={colors}
      contentContainerStyle={{ flexDirection: 'row', gap: 6, paddingVertical: 2 }}
    >
      {(['all', 'custom'] as const).map(filter => {
        const active = selected === filter;
        return (
          <TouchableOpacity
            key={filter}
            testID={`equipment-${kind}-filter-${filter}`}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: active ? colors.primary : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
            onPress={() => onSelect(filter)}
          >
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: active ? colors.primaryForeground : colors.mutedForeground }}>
              {filter === 'all' ? 'All' : 'Custom'}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollableTabStrip>
  );
}

export default function EquipmentScreen({ testVehicleProfiles = [] }: {
  testVehicleProfiles?: readonly VehicleProfile[];
} = {}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const mobileWebLandscape = useMobileWebLandscape();
  const {
    customWeapons, customArmor, customAmmo, allAmmo, ammoWeightProfiles, setAmmoWeightProfile, ammoWeightEnabled, customConsumables, customTools, customVehicles, allVehicles,
    campaignChemTags,
    characters,
    tacticalBoard, updateTacticalBoard,
    vehicleCatalogPortraits, vehicleCatalogPortraitSettings, setVehicleCatalogPortrait,
    addCharacter,
    addCustomWeapon, updateCustomWeapon, deleteCustomWeapon,
    addCustomArmor, updateCustomArmor, deleteCustomArmor,
    addCustomAmmo, updateCustomAmmo, deleteCustomAmmo,
    addCustomConsumable, updateCustomConsumable, deleteCustomConsumable,
    addCustomTool, updateCustomTool, deleteCustomTool,
    addCustomVehicle, updateCustomVehicle, deleteCustomVehicle,
  } = useApp();
  const [tab, setTab] = useState<'weapons' | 'traps' | 'armor' | 'ammo' | 'consumables' | 'tools' | 'vehicles'>('weapons');
  const [showWeaponForm, setShowWeaponForm] = useState(false);
  const [initialWeaponCategory, setInitialWeaponCategory] = useState<WeaponCategory | undefined>();
  const [showArmorForm, setShowArmorForm] = useState(false);
  const [showAmmoForm, setShowAmmoForm] = useState(false);
  const [showConsumableForm, setShowConsumableForm] = useState(false);
  const [showToolForm, setShowToolForm] = useState(false);
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [editingTrapArtwork, setEditingTrapArtwork] = useState<Weapon | null>(null);
  const [vehicleDetails, setVehicleDetails] = useState<VehicleProfile | null>(null);
  const [editingWeapon, setEditingWeapon] = useState<Weapon | null>(null);
  const [editingArmor, setEditingArmor] = useState<Armor | null>(null);
  const [editingAmmo, setEditingAmmo] = useState<AmmoType | null>(null);
  const [editingConsumable, setEditingConsumable] = useState<CustomConsumable | null>(null);
  const [editingTool, setEditingTool] = useState<CustomToolProfile | null>(null);
  const [editingVehicle, setEditingVehicle] = useState<VehicleProfile | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<WeaponCategory | 'all' | 'custom'>('all');
  const manualFiltersApplied = useRef(false);
  const [armorFilter, setArmorFilter] = useState<'all' | 'custom'>('all');
  const [ammoFilter, setAmmoFilter] = useState<'all' | 'custom'>('all');
  const [consumableFilter, setConsumableFilter] = useState<'all' | 'custom'>('all');
  const [trapFilter, setTrapFilter] = useState<'all' | 'custom'>('all');
  const [toolFilter, setToolFilter] = useState<'all' | 'custom'>('all');
  const [vehicleFilter, setVehicleFilter] = useState<'all' | 'custom'>('all');
  const saveTrapArtwork = useCallback((weaponId: string, artwork: TrapArtworkOverride) => {
    updateTacticalBoard(board => ({
      ...board,
      trapArtworkOverrides: {
        ...(board.trapArtworkOverrides ?? {}),
        [weaponId]: artwork,
      },
    }));
  }, [updateTacticalBoard]);
  const consumableRows: EquipmentConsumableRow[] = [
    ...CHEMS.map(chem => ({
      id: chem.id,
      name: chem.name,
      category: 'chem' as const,
      value: chem.value ?? null,
      description: chem.description,
      effectText: chem.stages.map(stage =>
        `${stage.label}: ${stage.notes ?? 'See stage details'} (${stage.durationText})`,
      ).join('\n'),
      isCustom: false,
    })),
    ...ALCOHOL_CONSUMABLES.map(alcohol => ({
      id: alcohol.id,
      name: alcohol.name,
      category: 'drink' as const,
      value: null,
      description: alcohol.description,
      effectText: 'Activates the Drunk condition only. The manual gives no universal duration or stat modifiers.',
      isCustom: false,
    })),
    ...customConsumables.map(consumable => ({
      ...consumable,
      value: consumable.value,
      isCustom: true,
    })),
  ];
  const catalogVehicles = [...testVehicleProfiles, ...allVehicles].map(vehicle => ({
    ...vehicle,
    portrait: vehicle.isCustom
      ? vehicle.portrait
      : vehicleCatalogPortraits[vehicle.id] ?? vehicle.portrait,
    portraitFit: vehicle.isCustom
      ? vehicle.portraitFit
      : vehicleCatalogPortraitSettings[vehicle.id]?.portraitFit ?? vehicle.portraitFit,
    portraitOffset: vehicle.isCustom
      ? vehicle.portraitOffset
      : vehicleCatalogPortraitSettings[vehicle.id]?.portraitOffset ?? vehicle.portraitOffset,
  }));
  const selectedVehicle = vehicleDetails
    ? catalogVehicles.find(vehicle => vehicle.id === vehicleDetails.id) ?? vehicleDetails
    : null;
  const { manualTab, manualCategory, manualSearch } = useLocalSearchParams<{
    manualTab?: string;
    manualCategory?: string;
    manualSearch?: string;
  }>();

  useFocusEffect(useCallback(() => () => {
    if (!manualFiltersApplied.current) return;

    manualFiltersApplied.current = false;
    setSearch('');
    setCategoryFilter('all');
    setTab('weapons');
  }, []));

  useEffect(() => {
    if (!manualTab) return;

    if (manualTab === 'weapons' || manualTab === 'traps' || manualTab === 'armor' || manualTab === 'ammo' || manualTab === 'consumables' || manualTab === 'tools') {
      manualFiltersApplied.current = true;
      const weaponTrapsLink = manualTab === 'weapons' && manualCategory === 'minesTraps';
      setTab(weaponTrapsLink ? 'traps' : manualTab);
      setSearch(typeof manualSearch === 'string' ? manualSearch : '');
      if (weaponTrapsLink) setCategoryFilter('all');
      if (
        manualTab === 'weapons'
        && manualCategory !== 'minesTraps'
        && (manualCategory === 'all' || WEAPON_CATEGORY_ORDER.includes(manualCategory as WeaponCategory))
      ) {
        setCategoryFilter(manualCategory as WeaponCategory | 'all');
      }
    }

    router.setParams({ manualTab: '', manualCategory: '', manualSearch: '' });
  }, [manualCategory, manualSearch, manualTab]);

  const openNewWeapon = () => { setEditingWeapon(null); setInitialWeaponCategory(undefined); setShowWeaponForm(true); };
  const openNewTrap = () => { setEditingWeapon(null); setInitialWeaponCategory('minesTraps'); setShowWeaponForm(true); };
  const openNewArmor = () => { setEditingArmor(null); setShowArmorForm(true); };
  const openNewAmmo = () => { setEditingAmmo(null); setShowAmmoForm(true); };
  const openNewConsumable = () => { setEditingConsumable(null); setShowConsumableForm(true); };
  const openNewTool = () => { setEditingTool(null); setShowToolForm(true); };
  const openNewVehicle = () => {
    setEditingVehicle({
      id: genId(), name: '', category: 'car', description: '', isCustom: true,
      topSpeedKph: null, accelerationKphPerRound: null, brakingKphPerRound: null,
      turningRadiusMeters: null, rangeKm: null, passengers: '', carryingWeightLb: '',
      fuelCharges: null, armorClass: 0,
      damageResistance: { normal: 0, laser: 0, fire: 0, plasma: 0, explosion: 0 },
      systems: [{ id: 'structure', name: 'Structure', kind: 'structure', currentHp: 100, maxHp: 100 }],
      mountedWeapons: [], enhancements: [], notes: [], terrainPilotModifier: 0, inMotion: true,
    });
    setShowVehicleForm(true);
  };
  const openEditWeapon = (w: Weapon) => { setEditingWeapon(w); setInitialWeaponCategory(undefined); setShowWeaponForm(true); };
  const openEditArmor = (a: Armor) => { setEditingArmor(a); setShowArmorForm(true); };
  const openEditAmmo = (ammo: AmmoType) => { setEditingAmmo(ammo); setShowAmmoForm(true); };
  const openEditConsumable = (consumable: CustomConsumable) => { setEditingConsumable(consumable); setShowConsumableForm(true); };
  const openEditTool = (tool: CustomToolProfile) => { setEditingTool(tool); setShowToolForm(true); };
  const openEditVehicle = (vehicle: VehicleProfile) => { setEditingVehicle(vehicle); setShowVehicleForm(true); };
  const spawnSelectedVehicle = () => {
    if (!selectedVehicle) return;
    addCharacter(spawnVehicleCharacter(selectedVehicle, genId()));
    setVehicleDetails(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };
  // Duplicate: open the creator pre-filled from an existing weapon/armor as a NEW custom.
  const openCopyWeapon = (w: Weapon) => { setEditingWeapon({ ...w, id: genId(), name: `${w.name} (Copy)`, isCustom: true }); setInitialWeaponCategory(undefined); setShowWeaponForm(true); };
  const openCopyArmor = (a: Armor) => { setEditingArmor({ ...a, id: genId(), name: `${a.name} (Copy)`, isCustom: true }); setShowArmorForm(true); };
  const openCopyAmmo = (ammo: AmmoType) => {
    setEditingAmmo({
      ...ammo,
      id: genId(),
      name: `${ammo.name} (Copy)`,
      isCustom: true,
      components: (ammo.components ?? [{
        id: genId(), label: 'Damage', type: 'normal' as const,
        dmgDieCount: ammo.dmgDieCount, dmgDie: ammo.dmgDie, dmgBonus: ammo.dmgBonus,
      }]).map(component => ({ ...component, id: genId() })),
    });
    setShowAmmoForm(true);
  };
  const openCopyConsumable = (consumable: EquipmentConsumableRow) => {
    setEditingConsumable({
      id: genId(),
      name: `${consumable.name} (Copy)`,
      category: consumable.category,
      value: consumable.value ?? 0,
      description: consumable.description,
      effectText: consumable.effectText,
      isCustom: true,
    });
    setShowConsumableForm(true);
  };
  const openCopyVehicle = (vehicle: VehicleProfile) => {
    const builtInCatalogId = vehicle.builtInCatalogId ?? builtInVehicleCatalogId(vehicle);
    setEditingVehicle({
      ...vehicle,
      id: genId(),
      name: `${vehicle.name} (Copy)`,
      isCustom: true,
      ...(builtInCatalogId ? { builtInCatalogId } : {}),
      systems: vehicle.systems.map(system => ({ ...system, id: genId(), currentHp: system.maxHp })),
    });
    setShowVehicleForm(true);
  };
  const confirmDelete = (name: string, onDelete: () => void) => {
    // React Native Web does not implement Alert.alert action buttons.
    if (Platform.OS === 'web') {
      void localizedConfirm(`Delete ${name}?`).then(confirmed => { if (confirmed) onDelete(); });
      return;
    }
    Alert.alert('Delete', `Delete ${name}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);
  };
  const confirmDeleteCustomChem = (chem: CustomConsumable) => {
    const matchingTags = campaignChemTags.filter(tag => tag.chemIds.includes(chem.id));
    if (matchingTags.length === 0) {
      confirmDelete(chem.name, () => deleteCustomConsumable(chem.id));
      return;
    }

    requestCustomChemDeletionConfirmation({
      platform: Platform.OS === 'web' ? 'web' : 'native',
      title: 'Delete',
      message: buildCustomChemDeletionMessage(chem.name, matchingTags),
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      confirmWeb: localizedConfirm,
      showNativeAlert: (title, alertMessage, buttons) => Alert.alert(title, alertMessage, buttons),
      onConfirm: () => deleteCustomConsumable(chem.id),
    });
  };

  const allWeapons = [...BUILT_IN_WEAPONS, ...customWeapons];
  const allArmor = [...BUILT_IN_ARMOR, ...customArmor];
  const confirmDeleteAmmo = (ammo: AmmoType) => {
    const usage = getCustomAmmoReferenceUsage(ammo.id, allWeapons, characters);
    if (usage.weaponCount === 0 && usage.savedSelectionCount === 0 && usage.reserveRounds === 0) {
      deleteCustomAmmo(ammo.id);
      return;
    }

    const message = `Deleting this round will remove it from any custom weapons that list it as compatible, reset any saved character ammo selections that use it, and discard ${usage.loadedRounds} loaded rounds and ${usage.reserveRounds} carried reserve rounds. Continue?`;
    const onDelete = () => deleteCustomAmmo(ammo.id);
    requestCustomAmmoDeletionConfirmation({
      platform: Platform.OS === 'web' ? 'web' : 'native',
      title: 'Delete',
      message,
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      confirmWeb: localizedConfirm,
      showNativeAlert: (title, alertMessage, buttons) => Alert.alert(title, alertMessage, buttons),
      onConfirm: onDelete,
    });
  };

  const filteredWeapons = allWeapons.filter(w =>
    w.category !== 'minesTraps' &&
    (!search || w.name.toLowerCase().includes(search.toLowerCase())) &&
    (categoryFilter === 'all' || (categoryFilter === 'custom' ? !!w.isCustom : w.category === categoryFilter))
  );
  const filteredTraps = allWeapons.filter(w =>
    w.category === 'minesTraps'
    && (trapFilter === 'all' || !!w.isCustom)
    && (!search || w.name.toLowerCase().includes(search.toLowerCase())));
  const filteredArmor = allArmor.filter(a =>
    (!search || a.name.toLowerCase().includes(search.toLowerCase()))
    && (armorFilter === 'all' || !!a.isCustom)
  );
  const filteredAmmo = allAmmo.filter(ammo =>
    (ammoFilter === 'all' || !!ammo.isCustom)
    && (!search || ammo.name.toLowerCase().includes(search.toLowerCase())));
  const filteredConsumables = consumableRows.filter(consumable =>
    (consumableFilter === 'all' || consumable.isCustom)
    && (!search || `${consumable.name} ${consumable.category} ${consumable.description} ${consumable.effectText}`
      .toLowerCase().includes(search.toLowerCase())));
  const filteredVehicles = catalogVehicles.filter(vehicle =>
    (vehicleFilter === 'all' || !!vehicle.isCustom)
    && (!search || `${vehicle.name} ${vehicle.description} ${vehicle.category} ${vehicle.mountedWeapons.join(' ')}`
      .toLowerCase().includes(search.toLowerCase())));
  useBuiltInVehicleTopArtLoading([
    ...filteredVehicles.map(vehicle => builtInVehicleArtId(vehicle)),
    builtInVehicleArtId(selectedVehicle ?? undefined),
  ]);
  const filteredTools: ToolProfile[] = [...BUILT_IN_TOOLS, ...customTools].filter(item =>
    (toolFilter === 'all' || !!item.isCustom)
    && (!search || `${item.name} ${item.description ?? ''} ${item.behavior?.kind === 'skillBonus'
      ? CHARACTER_SKILL_LABELS[item.behavior.skill]
      : item.behavior?.kind === 'automaticSuccess' ? CHARACTER_SKILL_LABELS[item.behavior.skill] : ''}`
      .toLowerCase().includes(search.toLowerCase())));
  const equipmentTabs = [
    { key: 'weapons', label: `WEAPONS (${filteredWeapons.length})` },
    { key: 'armor', label: `ARMOR (${filteredArmor.length})` },
    { key: 'ammo', label: `AMMO (${filteredAmmo.length})` },
    { key: 'consumables', label: `CONSUMABLES (${filteredConsumables.length})` },
    { key: 'traps', label: `TRAPS (${filteredTraps.length})` },
    { key: 'tools', label: `TOOLS (${filteredTools.length})` },
    { key: 'vehicles', label: `VEHICLES (${filteredVehicles.length})` },
  ] as const;

  return (
    <View testID="landscape-screen-equipment" style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'web' ? (mobileWebLandscape ? 8 : 67) : 0 }}>
      {/* Header */}
      <View style={{ padding: mobileWebLandscape ? 8 : 16, gap: mobileWebLandscape ? 5 : 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: mobileWebLandscape ? 18 : 22, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>EQUIPMENT</Text>
          <TouchableOpacity
            testID={tab === 'armor' ? 'open-custom-armor' : tab === 'weapons' ? 'open-custom-weapon' : undefined}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.primary, borderRadius: colors.radius }}
            onPress={() => {
              if (tab === 'weapons') openNewWeapon();
              else if (tab === 'traps') openNewTrap();
              else if (tab === 'armor') openNewArmor();
              else if (tab === 'ammo') openNewAmmo();
              else if (tab === 'consumables') openNewConsumable();
              else if (tab === 'tools') openNewTool();
              else openNewVehicle();
            }}
          >
            <Feather name="plus" size={14} color={colors.primaryForeground} />
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>
              {tab === 'weapons' ? 'CUSTOM WEAPON' : tab === 'traps' ? 'CUSTOM TRAP' : tab === 'armor' ? 'CUSTOM ARMOR' : tab === 'ammo' ? 'CUSTOM AMMO' : tab === 'consumables' ? 'CUSTOM CONSUMABLE' : tab === 'tools' ? 'CUSTOM TOOL' : 'CUSTOM VEHICLE'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Search */}
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, gap: 8 }}>
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput
            testID="equipment-search-input"
            style={{ flex: 1, paddingVertical: mobileWebLandscape ? 5 : 8, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}
            placeholder="Search…" placeholderTextColor={colors.mutedForeground}
            value={search} onChangeText={setSearch}
          />
          {search ? <TouchableOpacity onPress={() => setSearch('')}><Feather name="x" size={16} color={colors.mutedForeground} /></TouchableOpacity> : null}
        </View>

        {/* Tab bar */}
        <ScrollableTabStrip accessibilityLabel="Equipment categories" colors={colors} contentContainerStyle={{ flexDirection: 'row', gap: 8 }}>
          {equipmentTabs.map(item => (
            <AppTourTarget
              key={item.key}
              id={`equipment.tab.${item.key}`}
            >
              <TouchableOpacity
                testID={`equipment-tab-${item.key}`}
                accessibilityRole="button"
                accessibilityState={{ selected: tab === item.key }}
                style={{ flexShrink: 0, paddingHorizontal: 14, paddingVertical: mobileWebLandscape ? 6 : 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: tab === item.key ? colors.primary : colors.secondary, borderWidth: 1, borderColor: tab === item.key ? colors.primary : colors.border }}
                onPress={() => setTab(item.key)}
              >
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: tab === item.key ? colors.primaryForeground : colors.mutedForeground }}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            </AppTourTarget>
          ))}
        </ScrollableTabStrip>

        {/* Category filter chips (weapons only) */}
        {tab === 'weapons' && (
          <ScrollableTabStrip
            accessibilityLabel="Weapon types"
            colors={colors}
            contentContainerStyle={{ flexDirection: 'row', gap: 6, paddingVertical: 2 }}
          >
            {(['all', ...WEAPON_CATEGORY_ORDER.filter(category => category !== 'minesTraps'), 'custom'] as const).map(cat => {
              const active = categoryFilter === cat;
              const label = cat === 'all' ? 'All' : cat === 'custom' ? 'Custom' : WEAPON_CATEGORY_LABELS[cat];
              return (
                <TouchableOpacity
                  key={cat}
                  testID={`equipment-weapon-filter-${cat}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: active ? colors.primary : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
                  onPress={() => setCategoryFilter(cat)}
                >
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: active ? colors.primaryForeground : colors.mutedForeground }}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollableTabStrip>
        )}
        {tab === 'armor' && (
          <ScrollableTabStrip
            accessibilityLabel="Armor filters"
            colors={colors}
            contentContainerStyle={{ flexDirection: 'row', gap: 6, paddingVertical: 2 }}
          >
            {(['all', 'custom'] as const).map(filter => {
              const active = armorFilter === filter;
              return (
                <TouchableOpacity
                  key={filter}
                  testID={`equipment-armor-filter-${filter}`}
                  style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: active ? colors.primary : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
                  onPress={() => setArmorFilter(filter)}
                >
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: active ? colors.primaryForeground : colors.mutedForeground }}>
                    {filter === 'all' ? 'All' : 'Custom'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollableTabStrip>
        )}
        {tab === 'consumables' && (
          <ScrollableTabStrip
            accessibilityLabel="Consumable filters"
            colors={colors}
            contentContainerStyle={{ flexDirection: 'row', gap: 6, paddingVertical: 2 }}
          >
            {(['all', 'custom'] as const).map(filter => {
              const active = consumableFilter === filter;
              return (
                <TouchableOpacity
                  key={filter}
                  testID={`equipment-consumable-filter-${filter}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: active ? colors.primary : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
                  onPress={() => setConsumableFilter(filter)}
                >
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: active ? colors.primaryForeground : colors.mutedForeground }}>
                    {filter === 'all' ? 'All' : 'Custom'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollableTabStrip>
        )}
        {tab === 'ammo' && (
          <EquipmentAllCustomFilter kind="ammo" selected={ammoFilter} onSelect={setAmmoFilter} />
        )}
        {tab === 'traps' && (
          <EquipmentAllCustomFilter kind="traps" selected={trapFilter} onSelect={setTrapFilter} />
        )}
        {tab === 'tools' && (
          <EquipmentAllCustomFilter kind="tools" selected={toolFilter} onSelect={setToolFilter} />
        )}
        {tab === 'vehicles' && (
          <EquipmentAllCustomFilter kind="vehicles" selected={vehicleFilter} onSelect={setVehicleFilter} />
        )}
      </View>

      {/* List */}
      {tab === 'weapons' ? (
        <MouseDraggableFlatList
          data={filteredWeapons}
          keyExtractor={w => w.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
          renderItem={({ item }) => (
            <WeaponRow
              weapon={item}
              onCopy={() => openCopyWeapon(item)}
              onEdit={item.isCustom ? () => openEditWeapon(item) : undefined}
              onDelete={item.isCustom
                ? () => confirmDelete(item.name, () => deleteCustomWeapon(item.id))
                : undefined}
            />
          )}
        />
      ) : tab === 'traps' ? (
        <MouseDraggableFlatList
          data={filteredTraps}
          keyExtractor={weapon => weapon.id}
          contentContainerStyle={{ paddingTop: 2, paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={(
            <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              Browse built-in mines and traps or create a custom trap. Configure custom blast zones and damage in its profile.
            </Text>
          )}
          renderItem={({ item }) => (
            <WeaponRow
              weapon={item}
              trapArtwork={tacticalBoard.trapArtworkOverrides?.[item.id]}
              onEditTrapArtwork={() => setEditingTrapArtwork(item)}
              onCopy={() => openCopyWeapon(item)}
              onEdit={item.isCustom ? () => openEditWeapon(item) : undefined}
              onDelete={item.isCustom ? () => confirmDelete(item.name, () => deleteCustomWeapon(item.id)) : undefined}
            />
          )}
        />
      ) : tab === 'armor' ? (
        <MouseDraggableFlatList
          data={filteredArmor}
          keyExtractor={a => a.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
          renderItem={({ item }) => (
            <ArmorRow
              armor={item}
              onCopy={() => openCopyArmor(item)}
              onEdit={item.isCustom ? () => openEditArmor(item) : undefined}
              onDelete={item.isCustom
                ? () => confirmDelete(item.name, () => deleteCustomArmor(item.id))
                : undefined}
            />
          )}
        />
      ) : tab === 'ammo' ? (
        <MouseDraggableFlatList
          data={filteredAmmo}
          keyExtractor={ammo => ammo.id}
          contentContainerStyle={{ paddingTop: 2, paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={(
            <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              Built-in and reusable custom ammunition. Custom components resolve independently in combat.
            </Text>
          )}
          renderItem={({ item }) => (
            <AmmoRow
              ammo={item}
              weightEnabled={ammoWeightEnabled}
              weightProfile={ammoWeightProfiles[item.id]}
              onWeightProfileChange={profile => setAmmoWeightProfile(item.id, profile)}
              onCopy={() => openCopyAmmo(item)}
              onEdit={item.isCustom ? () => openEditAmmo(item) : undefined}
              onDelete={item.isCustom ? () => confirmDeleteAmmo(item) : undefined}
            />
          )}
        />
      ) : tab === 'consumables' ? (
        <MouseDraggableFlatList
          data={filteredConsumables}
          keyExtractor={consumable => consumable.id}
          contentContainerStyle={{ paddingTop: 2, paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={(
            <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              Built-in chems and alcohol, plus campaign-specific consumables. Custom effect notes are reference-only.
            </Text>
          )}
          renderItem={({ item }) => (
            <ConsumableRow
              consumable={item}
              onCopy={() => openCopyConsumable(item)}
              onEdit={item.isCustom ? () => openEditConsumable(item as CustomConsumable) : undefined}
              onDelete={item.isCustom
                ? () => item.category === 'chem'
                  ? confirmDeleteCustomChem(item as CustomConsumable)
                  : confirmDelete(item.name, () => deleteCustomConsumable(item.id))
                : undefined}
            />
          )}
        />
      ) : tab === 'tools' ? (
        <MouseDraggableFlatList
          data={filteredTools}
          keyExtractor={item => item.id}
          contentContainerStyle={{ paddingTop: 2, paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={(
            <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              Pre-made tool effects are automated only where the manual states an exact rule. Custom tools can add a carried skill bonus or grant automatic skill success with tracked uses.
            </Text>
          )}
          renderItem={({ item }) => (
            <View style={{ marginHorizontal: 12, marginBottom: 7, padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{item.name}</Text>
                {item.isCustom && (
                  <>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${item.name}`} onPress={() => openEditTool(item as CustomToolProfile)} style={{ padding: 5 }}>
                      <Feather name="edit-2" size={14} color={colors.primary} />
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete ${item.name}`} onPress={() => confirmDelete(item.name, () => deleteCustomTool(item.id))} style={{ padding: 5 }}>
                      <Feather name="trash-2" size={14} color={colors.destructive} />
                    </TouchableOpacity>
                  </>
                )}
              </View>
                <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                  Manual weight: {item.weight === undefined ? 'not listed' : `${item.weight} lb`}
                </Text>
                {item.behavior?.kind === 'skillBonus' ? (
                  <Text style={{ fontSize: 10, color: colors.primary }}>
                    {CHARACTER_SKILL_LABELS[item.behavior.skill]} +{item.behavior.bonus}% while carried
                  </Text>
                ) : item.behavior?.kind === 'automaticSuccess' ? (
                  <Text style={{ fontSize: 10, color: colors.primary }}>
                    Automatic {CHARACTER_SKILL_LABELS[item.behavior.skill]} success · {item.behavior.usesPerItem === null ? 'infinite uses' : `${item.behavior.usesPerItem} uses per item`}
                  </Text>
                ) : null}
            </View>
          )}
        />
      ) : (
        <MouseDraggableFlatList
          data={filteredVehicles}
          keyExtractor={vehicle => vehicle.id}
          contentContainerStyle={{ paddingTop: 2, paddingBottom: insets.bottom + 80 }}
          ListHeaderComponent={(
            <Text style={{ marginHorizontal: 16, marginBottom: 10, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              Manual vehicle profiles track separate system HP, including each tire or tread. Built-in AC is 0 because the manual does not list model-specific values.
            </Text>
          )}
          renderItem={({ item }) => (
            <VehicleRow
              vehicle={item}
              onView={() => setVehicleDetails(item)}
              onCopy={() => openCopyVehicle(item)}
              onEdit={item.isCustom ? () => openEditVehicle(item) : undefined}
              onDelete={item.isCustom ? () => confirmDelete(item.name, () => deleteCustomVehicle(item.id)) : undefined}
            />
          )}
        />
      )}

      <WeaponFormModal
        visible={showWeaponForm}
        editWeapon={editingWeapon}
        initialCategory={initialWeaponCategory}
        onClose={() => { setShowWeaponForm(false); setEditingWeapon(null); setInitialWeaponCategory(undefined); }}
        onSave={w => {
          if (customWeapons.some(x => x.id === w.id)) updateCustomWeapon(w);
          else addCustomWeapon(w);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <ArmorFormModal
        visible={showArmorForm}
        editArmor={editingArmor}
        onClose={() => { setShowArmorForm(false); setEditingArmor(null); }}
        onSave={a => {
          if (customArmor.some(x => x.id === a.id)) updateCustomArmor(a);
          else addCustomArmor(a);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <AmmoFormModal
        visible={showAmmoForm}
        editAmmo={editingAmmo}
        catalog={allAmmo}
        onClose={() => { setShowAmmoForm(false); setEditingAmmo(null); }}
        onSave={ammo => {
          if (customAmmo.some(candidate => candidate.id === ammo.id)) updateCustomAmmo(ammo);
          else addCustomAmmo(ammo);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <ConsumableFormModal
        visible={showConsumableForm}
        editConsumable={editingConsumable}
        catalog={customConsumables}
        onClose={() => { setShowConsumableForm(false); setEditingConsumable(null); }}
        onSave={consumable => {
          if (customConsumables.some(existing => existing.id === consumable.id)) updateCustomConsumable(consumable);
          else addCustomConsumable(consumable);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <CustomToolFormModal
        visible={showToolForm}
        editTool={editingTool}
        catalog={customTools}
        onClose={() => { setShowToolForm(false); setEditingTool(null); }}
        onSave={tool => {
          if (customTools.some(existing => existing.id === tool.id)) updateCustomTool(tool);
          else addCustomTool(tool);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <VehicleDetailsModal
        vehicle={selectedVehicle}
        onClose={() => setVehicleDetails(null)}
        onSpawn={spawnSelectedVehicle}
        onCopy={() => {
          if (!selectedVehicle) return;
          const copy = selectedVehicle;
          setVehicleDetails(null);
          openCopyVehicle(copy);
        }}
        onSetPortrait={selection => {
          if (!selectedVehicle) return;
          if (selectedVehicle.isCustom) {
            updateCustomVehicle({
              ...selectedVehicle,
              ...selection,
              portraitFit: selection.portrait ? selection.portraitFit : undefined,
              portraitOffset: selection.portrait ? selection.portraitOffset : undefined,
            });
          } else {
            setVehicleCatalogPortrait(selectedVehicle.id, selection);
          }
        }}
        onEdit={selectedVehicle?.isCustom ? () => {
          const vehicleToEdit = selectedVehicle;
          setVehicleDetails(null);
          openEditVehicle(vehicleToEdit);
        } : undefined}
      />
      <VehicleFormModal
        visible={showVehicleForm}
        initial={editingVehicle}
        title={editingVehicle?.isCustom ? 'CUSTOM VEHICLE' : 'VEHICLE DETAILS'}
        weaponOptions={allWeapons}
        onClose={() => { setShowVehicleForm(false); setEditingVehicle(null); }}
        onSave={vehicle => {
          if (customVehicles.some(existing => existing.id === vehicle.id)) updateCustomVehicle(vehicle);
          else addCustomVehicle(vehicle);
          setShowVehicleForm(false);
          setEditingVehicle(null);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      {editingTrapArtwork ? (
        <TrapTokenArtworkModal
          key={editingTrapArtwork.id}
          weapon={editingTrapArtwork}
          board={tacticalBoard as TacticalBoard}
          artwork={tacticalBoard.trapArtworkOverrides?.[editingTrapArtwork.id]}
          onClose={() => setEditingTrapArtwork(null)}
          onSave={artwork => {
            saveTrapArtwork(editingTrapArtwork.id, artwork);
            setEditingTrapArtwork(null);
          }}
        />
      ) : null}
    </View>
  );
}
