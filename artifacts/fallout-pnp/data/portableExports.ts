import {
  isBoardImage, isCharacterBoardAppearance, isObstacleLibrary, isTacticalBoard, isTacticalMapCollection, obstacleLibraryReferencesValidInCampaign,
  type ObstacleLibrary, type TacticalBoard, type TacticalMap,
} from './tacticalBoard.ts';
import type {
  Armor,
  BestiaryTemplate,
  Character,
  CombatLogEntry,
  FactionReputation,
  KarmaLogEntry,
  InitiativeEntry,
  VehicleProfile,
  VehicleWeaponSlot,
  VehicleRepairRecord,
  Weapon,
  CampaignRaceTag,
  CampaignChemTag,
  CampaignRuleTag,
  CampaignStatusDefinition,
  CustomRaceDefinition,
  CustomPerkDefinition,
  CustomWeaponMod,
  CustomConsumable,
  CustomToolProfile,
  CustomCombatVoiceProfile,
  CustomCombatWeaponSoundProfile,
  CatalogPortraitSettings,
  CampaignCurrency,
  CampaignMerchantShop,
  CampaignLootBatch,
  PortableCampaignStateFields,
} from '../context/types.ts';
import { isKarmaLogEntry, MAX_KARMA, MIN_KARMA } from './karma.ts';
import { isValidCharacterCaps } from './campaignCaps.ts';
import { isFactionReputationList } from './factionReputation.ts';
import type { CampaignVisualTheme } from './campaignOptions.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from './vehicleWeapons.ts';
import {
  isValidGhoulRadiationHealingRemainder,
  type GhoulRadiationHealingOption,
} from './radiation.ts';
import { isRadioStationRecord } from './radioStations.ts';
import type { RadioStation } from './radioStations.ts';
import type { CampaignMap, CampaignTable } from '../context/types.ts';
import { isEncounterPreset, type EncounterPreset } from './encounterPresets.ts';
import { validCampaignMap, validCampaignTable } from './campaignTools.ts';
import { getCampaignCurrencies, normalizeCampaignCurrencies } from './currencies.ts';
import { isValidCampaignMerchantShops } from './campaignCommerce.ts';
import { BUILT_IN_ARMOR } from './armor.ts';
import { CHEMS, ALCOHOL_CONSUMABLES } from './chems.ts';
import { BUILT_IN_TOOLS } from './tools.ts';
import {
  isValidAreaProfileRangeOverrides,
  normalizeAreaProfileRangeOverrides,
  type AreaProfileRangeOverrides,
} from './areaEffects.ts';
import {
  normalizeCustomPerkTagLabels,
  normalizeCustomWeaponModTagLabels,
  recoverMissingCustomGearTagLabels,
  validateCustomPerk,
  validateCustomWeaponMod,
} from './customRules.ts';
import { validateCustomRace } from './races.ts';
import { isCustomConsumableRecord } from './consumables.ts';
import { isCampaignStatusDefinition, isCharacterAddictionList } from './conditions.ts';
import { isCustomToolProfile } from './tools.ts';
import { isCustomCombatVoiceProfile, isCustomCombatVoiceProfileCollection } from './combatVoiceProfiles.ts';
import {
  isCustomCombatWeaponSoundProfile,
  isCustomCombatWeaponSoundProfileCollection,
} from './combatWeaponSoundProfiles.ts';
import { AMMO_TYPES, sanitizeAmmoWeightProfiles, validateCustomAmmo, type AmmoType, type AmmoWeightProfile } from './ammo.ts';
import {
  MAX_VEHICLE_BOARD_FOOTPRINT_SIZE,
  MIN_VEHICLE_BOARD_FOOTPRINT_SIZE,
  normalizePendingVehicleTreadCrashes,
  vehicleWeaponSlotsFromNames,
  type VehicleTreadCrashEvent,
} from './vehicles.ts';
import {
  isCatalogImageDataUri,
  normalizeCatalogPortraitMap,
  normalizeCatalogPortraitSettingsMap,
} from './catalogImages.ts';
import { isInjuryLocation, isInjurySeverity } from './injuries.ts';
import { isFo3VehicleModel } from './fo3/vehicleModels.ts';

export const PORTABLE_EXPORT_FORMAT = 'fallout-pnp-portable';
export const PORTABLE_EXPORT_VERSION = 1;
export const MAX_PORTRAIT_BYTES = 5 * 1024 * 1024;
export const MAX_CAMPAIGN_PORTRAIT_BYTES = 25 * 1024 * 1024;
export const PORTABLE_FILE_SIZE_WARNING_THRESHOLD_BYTES = 96 * 1024 * 1024;

export function portableFileNeedsSizeWarning(sizeBytesOrTextLength: number): boolean {
  return Number.isFinite(sizeBytesOrTextLength)
    && sizeBytesOrTextLength > PORTABLE_FILE_SIZE_WARNING_THRESHOLD_BYTES;
}
const SUPPORTED_PORTRAIT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export interface CampaignStateSnapshot extends PortableCampaignStateFields {
  tacticalBoard?: TacticalBoard;
  tacticalMaps?: TacticalMap[];
  activeTacticalMapId?: string;
  obstacleLibrary?: ObstacleLibrary;
  campaignName?: string;
  /** Elapsed campaign time, in integer minutes from the campaign start. */
  campaignElapsedMinutes?: number;
  /** Resolve piloted vehicle movement during the assigned driver's initiative turn. */
  vehicleMovesOnDriverTurn?: boolean;
  radioStations?: RadioStation[];
  activeRadioStationId?: string | null;
  characters: Character[];
  customWeapons: Weapon[];
  customArmor: Armor[];
  customAmmo?: AmmoType[];
  ammoWeightProfiles?: Record<string, AmmoWeightProfile>;
  customWeaponMods?: CustomWeaponMod[];
  customPerks?: CustomPerkDefinition[];
  deletedCustomPerks?: CustomPerkDefinition[];
  customCombatVoiceProfiles?: CustomCombatVoiceProfile[];
  customCombatWeaponSoundProfiles?: CustomCombatWeaponSoundProfile[];
  campaignRuleTags?: CampaignRuleTag[];
  campaignChemTags?: CampaignChemTag[];
  campaignStatuses?: CampaignStatusDefinition[];
  customRaces?: CustomRaceDefinition[];
  campaignRaceTags?: CampaignRaceTag[];
  customVehicles?: VehicleProfile[];
  customConsumables?: CustomConsumable[];
  customTools?: CustomToolProfile[];
  lootTables?: CampaignTable[];
  lootTablesInitialized?: boolean;
  customCurrencies?: CampaignCurrency[];
  merchantShops?: CampaignMerchantShop[];
  pendingLoot?: CampaignLootBatch[];
  lootedEnemyIds?: string[];
  encounterTables?: CampaignTable[];
  campaignMaps?: CampaignMap[];
  encounterPresets?: EncounterPreset[];
  /** Per-campaign GM-defined blast ranges for area profiles missing manual distances. */
  areaProfileRangeOverrides?: AreaProfileRangeOverrides;
  /** Campaign-local photos for catalog entries; values are validated data URIs. */
  bestiaryPortraits?: Record<string, string>;
  vehicleCatalogPortraits?: Record<string, string>;
  bestiaryPortraitSettings?: Record<string, CatalogPortraitSettings>;
  vehicleCatalogPortraitSettings?: Record<string, CatalogPortraitSettings>;
  customBestiaryTemplates: BestiaryTemplate[];
  builtInBestiaryOverrides?: BestiaryTemplate[];
  removedBuiltInBestiaryTemplateIds?: string[];
  initiativeEntries: InitiativeEntry[];
  combatLogEntries?: CombatLogEntry[];
  pendingVehicleTreadCrashes?: VehicleTreadCrashEvent[];
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  areaAttackReceipt?: unknown;
  conditionSemanticsV2?: boolean;
  hardcoreRadiationRules?: boolean;
  missingExplosiveBlastZoneHouseRule?: boolean;
  mutantGhoulRadiationRules?: boolean;
  ghoulRadiationHealingOption?: GhoulRadiationHealingOption;
  visualTheme?: CampaignVisualTheme;
  systemSoundsEnabled?: boolean;
  combatSoundsEnabled?: boolean;
  combatVoiceVolume?: number;
  combatEffectsVolume?: number;
  /** Legacy combined volume, migrated into both current combat audio channels. */
  combatSoundsVolume?: number;
  musicEnabled?: boolean;
  musicVolume?: number;
  /** Legacy import alias retained so older campaign files remain compatible. */
  fallout3RadiationDebuffs?: boolean;
}

export type PortablePortraitAsset =
  | {
  kind: 'character-portrait';
  characterId: string;
  mimeType: string;
  base64: string;
}
  | {
  kind: 'vehicle-portrait';
  vehicleId: string;
  mimeType: string;
  base64: string;
};
export type CharacterPortraitAsset = Extract<PortablePortraitAsset, { kind: 'character-portrait' }>;
export type VehiclePortraitAsset = Extract<PortablePortraitAsset, { kind: 'vehicle-portrait' }>;

export interface PortableCampaignBundle {
  format: typeof PORTABLE_EXPORT_FORMAT;
  version: typeof PORTABLE_EXPORT_VERSION;
  kind: 'campaign';
  state: CampaignStateSnapshot;
  assets: PortablePortraitAsset[];
}

export interface PortableCharacterBundle {
  format: typeof PORTABLE_EXPORT_FORMAT;
  version: typeof PORTABLE_EXPORT_VERSION;
  kind: 'character';
  /** Custom condition IDs resolve against the destination campaign's catalog; definitions are not transferred. */
  character: Character;
  customWeapons: Weapon[];
  customArmor: Armor[];
  customAmmo?: AmmoType[];
  /** Included only for custom sounds assigned to linked custom weapons. */
  customCombatWeaponSoundProfiles?: CustomCombatWeaponSoundProfile[];
  campaignRaceTags?: CampaignRaceTag[];
  assets: PortablePortraitAsset[];
}

export interface PortableEquipmentBundle {
  format: typeof PORTABLE_EXPORT_FORMAT;
  version: typeof PORTABLE_EXPORT_VERSION;
  kind: 'equipment';
  equipmentType: 'weapon' | 'armor';
  item: Weapon | Armor;
  /** Included only when a custom weapon references a campaign-local sound. */
  customCombatWeaponSoundProfile?: CustomCombatWeaponSoundProfile;
}

export interface PortableVehicleBundle {
  format: typeof PORTABLE_EXPORT_FORMAT;
  version: typeof PORTABLE_EXPORT_VERSION;
  kind: 'vehicle';
  vehicle: VehicleProfile;
  customWeapons: Weapon[];
  assets: VehiclePortraitAsset[];
}

export type PortableBundle =
  | PortableCampaignBundle
  | PortableCharacterBundle
  | PortableEquipmentBundle
  | PortableVehicleBundle;

export type IndividualFileParseResult =
  | { ok: true; kind: 'character'; bundle: PortableCharacterBundle; ignoredAssets: number }
  | { ok: true; kind: 'equipment'; bundle: PortableEquipmentBundle }
  | { ok: true; kind: 'vehicle'; bundle: PortableVehicleBundle; ignoredAssets: number }
  | { ok: false; error: string };

export interface CampaignRestoreProgress {
  stage: 'portraits' | 'commit';
  completed: number;
  total: number;
}

export interface CampaignPortraitRestoreFailure {
  kind: 'character' | 'vehicle';
  name: string;
}

export function campaignPortraitRestoreFailureMessage(
  failures: readonly CampaignPortraitRestoreFailure[],
): string {
  const count = failures.length;
  const records = failures.map(({ kind, name }) => `• ${kind === 'character' ? 'Character' : 'Vehicle'}: ${name}`);
  return [
    `${count} campaign portrait${count === 1 ? '' : 's'} could not be restored:`,
    ...records,
    'The current campaign was kept.',
  ].join('\n');
}

const yieldToUi = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export type CampaignParseResult =
  | { ok: true; source: 'portable'; bundle: PortableCampaignBundle; ignoredAssets: number }
  | { ok: true; source: 'legacy'; state: CampaignStateSnapshot }
  | { ok: false; error: string };

export function campaignImportReviewMessage(
  state: CampaignStateSnapshot,
  campaignName = state.campaignName,
): string {
  const name = campaignName?.trim() || 'Unnamed campaign';
  const equipmentCount = (state.customWeapons?.length ?? 0)
    + (state.customArmor?.length ?? 0)
    + (state.customVehicles?.length ?? 0)
    + (state.customAmmo?.length ?? 0)
    + (state.customConsumables?.length ?? 0);
  const npcCount = state.characters.filter(character => character.type === 'npc').length;
  return [
    `Campaign: ${name}`,
    `Characters: ${state.characters.length}`,
    `Custom NPCs: ${npcCount}`,
    `Equipment: ${equipmentCount}`,
    `Maps: ${state.campaignMaps?.length ?? 0}`,
    '',
    'Replacing will discard unsaved changes in the current campaign.',
  ].join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCampaignLootBatch(value: unknown): value is CampaignLootBatch {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id
    || typeof value.sourceName !== 'string' || value.sourceName.length > 120
    || typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)
    || !Array.isArray(value.drops) || value.drops.length > 500) return false;
  const dropIds = new Set<string>();
  return value.drops.every(drop => {
    if (!isRecord(drop)
      || typeof drop.id !== 'string' || !drop.id || dropIds.has(drop.id)
      || typeof drop.sourceCharacterId !== 'string' || !drop.sourceCharacterId
      || typeof drop.sourceName !== 'string' || drop.sourceName.length > 120
      || !['weapon', 'armor', 'ammo', 'consumable', 'tool', 'currency', 'caps'].includes(String(drop.itemType))
      || typeof drop.name !== 'string' || !drop.name || drop.name.length > 120
      || typeof drop.quantity !== 'number' || !Number.isInteger(drop.quantity) || drop.quantity < 1 || drop.quantity > 1_000_000
      || (drop.itemId !== undefined && (typeof drop.itemId !== 'string' || drop.itemId.length > 128))
      || (drop.currencyId !== undefined && (typeof drop.currencyId !== 'string' || drop.currencyId.length > 128))
      || (drop.conditionPercent !== undefined
        && (typeof drop.conditionPercent !== 'number' || !Number.isInteger(drop.conditionPercent)
          || drop.conditionPercent < 0 || drop.conditionPercent > 100))
      || (drop.claimedByCharacterId !== undefined
        && (typeof drop.claimedByCharacterId !== 'string' || drop.claimedByCharacterId.length > 128))) return false;
    dropIds.add(drop.id);
    return true;
  });
}

function portableMerchantShopsValid(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.merchantShops === undefined) return true;
  const customCurrencies = normalizeCampaignCurrencies(value.customCurrencies);
  const catalog = {
    weapons: [...BUILT_IN_WEAPONS, ...((Array.isArray(value.customWeapons) ? value.customWeapons : []) as Weapon[])],
    armor: [...BUILT_IN_ARMOR, ...((Array.isArray(value.customArmor) ? value.customArmor : []) as Armor[])],
    ammo: [...AMMO_TYPES, ...((Array.isArray(value.customAmmo) ? value.customAmmo : []) as AmmoType[])],
    consumables: [
      ...CHEMS,
      ...ALCOHOL_CONSUMABLES,
      ...((Array.isArray(value.customConsumables) ? value.customConsumables : []) as CustomConsumable[]),
    ],
    tools: [
      ...BUILT_IN_TOOLS,
      ...((Array.isArray(value.customTools) ? value.customTools : []) as CustomToolProfile[]),
    ],
    currencies: getCampaignCurrencies(customCurrencies),
  };
  return isValidCampaignMerchantShops(value.merchantShops, catalog);
}

function isCustomAmmoCatalog(value: unknown): value is AmmoType[] {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  const catalog: AmmoType[] = [...AMMO_TYPES];
  for (const candidate of value) {
    if (!isRecord(candidate) || candidate.isCustom !== true
      || validateCustomAmmo(candidate as unknown as AmmoType, catalog).length > 0) return false;
    catalog.push(candidate as unknown as AmmoType);
  }
  return true;
}
function sanitizeEquipmentTags(value: unknown): unknown {
  if (!isRecord(value)) return value;
  let equipment = value;
  if ('tags' in equipment && !Array.isArray(equipment.tags)) {
    const { tags: _malformedTags, ...safeEquipment } = equipment;
    equipment = safeEquipment;
  } else if (Array.isArray(equipment.tags)) {
    const validTags = equipment.tags.filter((tag): tag is string => typeof tag === 'string');
    if (validTags.length !== equipment.tags.length) equipment = { ...equipment, tags: validTags };
  }

  if (!('tagLabels' in equipment)) return equipment;
  const labels = isRecord(equipment.tagLabels)
    ? Object.fromEntries(Object.entries(equipment.tagLabels).filter(([tagId, label]) =>
        !!tagId && typeof label === 'string' && !!label.trim()))
    : undefined;
  const { tagLabels: _malformedTagLabels, ...safeEquipment } = equipment;
  return labels && Object.keys(labels).length > 0
    ? { ...safeEquipment, tagLabels: labels }
    : safeEquipment;
}

function sanitizeCampaignState(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const sanitizeBoard = (board: unknown) => isRecord(board) && Array.isArray(board.tokens)
    ? {
        ...board,
        tokens: board.tokens.map(token => {
          if (!isRecord(token) || !('mapIconDataUri' in token) || isBoardImage(token.mapIconDataUri)) return token;
          const { mapIconDataUri: _invalidMapIcon, ...safeToken } = token;
          return safeToken;
        }),
      }
    : board;
  const tacticalBoard = sanitizeBoard(value.tacticalBoard);
  const tacticalMaps = Array.isArray(value.tacticalMaps)
    ? value.tacticalMaps.map(map => isRecord(map) ? { ...map, board: sanitizeBoard(map.board) } : map)
    : value.tacticalMaps;
  return {
    ...value,
    ...(tacticalBoard !== undefined ? { tacticalBoard } : {}),
    ...(tacticalMaps !== undefined ? { tacticalMaps } : {}),
    areaProfileRangeOverrides: normalizeAreaProfileRangeOverrides(value.areaProfileRangeOverrides),
    ...(Array.isArray(value.pendingVehicleTreadCrashes) && Array.isArray(value.characters)
      ? {
          pendingVehicleTreadCrashes: normalizePendingVehicleTreadCrashes(
            value.pendingVehicleTreadCrashes,
            value.characters as Character[],
          ),
        }
      : {}),
    ...(Array.isArray(value.customWeapons)
      ? { customWeapons: value.customWeapons.map(sanitizeEquipmentTags) }
      : {}),
    ...(Array.isArray(value.customArmor)
      ? { customArmor: value.customArmor.map(sanitizeEquipmentTags) }
      : {}),
    ...(Array.isArray(value.customWeaponMods)
      ? {
          customWeaponMods: value.customWeaponMods.map(mod =>
            isRecord(mod) ? normalizeCustomWeaponModTagLabels(mod as unknown as CustomWeaponMod) : mod),
        }
      : {}),
    ...(Array.isArray(value.customPerks)
      ? {
          customPerks: value.customPerks.map(perk =>
            isRecord(perk) ? normalizeCustomPerkTagLabels(perk as unknown as CustomPerkDefinition) : perk),
        }
      : {}),
    ...(Array.isArray(value.deletedCustomPerks)
      ? {
          deletedCustomPerks: value.deletedCustomPerks.map(perk =>
            isRecord(perk) ? normalizeCustomPerkTagLabels(perk as unknown as CustomPerkDefinition) : perk),
        }
      : {}),
  };
}

function isCombatLogEntryRecord(value: unknown): value is CombatLogEntry {
  return isRecord(value)
    && typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.createdAt === 'number'
    && Number.isFinite(value.createdAt)
    && typeof value.text === 'string'
    && value.text.length <= 4000
    && ['attack', 'damage', 'critical', 'action'].includes(String(value.kind))
    && (value.attackerId === undefined || typeof value.attackerId === 'string')
    && (value.defenderId === undefined || typeof value.defenderId === 'string');
}

function isImageMimeType(value: unknown): value is string {
  return typeof value === 'string' && SUPPORTED_PORTRAIT_MIME_TYPES.has(value.toLowerCase());
}

function decodedBase64Bytes(base64: string): number | null {
  if (base64.length === 0 || base64.length % 4 !== 0) return null;
  if (!/^[a-z0-9+/]*={0,2}$/i.test(base64)) return null;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

function characterForBundle(character: Character): Character {
  const { portrait: _localPortrait, ...portableCharacter } = character;
  return character.vehicle?.portrait
    ? { ...portableCharacter, vehicle: { ...character.vehicle, portrait: undefined } }
    : portableCharacter;
}

function vehicleForBundle(vehicle: VehicleProfile): VehicleProfile {
  const { portrait: _localPortrait, ...portableVehicle } = vehicle;
  return portableVehicle;
}

export function parsePortraitDataUri(uri: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(uri);
  if (!match) return null;
  const base64 = match[2].replace(/\s+/g, '');
  return base64 ? { mimeType: match[1].toLowerCase(), base64 } : null;
}

export async function readPortablePortraitAsset<T extends PortablePortraitAsset>(
  ownerId: string,
  uri: string | undefined,
  createAsset: (ownerId: string, mimeType: string, base64: string) => T | null,
  readLocalPortrait: (uri: string) => Promise<{ mimeType: string; base64: string } | null>,
): Promise<T | null> {
  if (!uri) return null;
  const embedded = parsePortraitDataUri(uri);
  if (embedded) return createAsset(ownerId, embedded.mimeType, embedded.base64);

  try {
    const local = await readLocalPortrait(uri);
    return local ? createAsset(ownerId, local.mimeType, local.base64) : null;
  } catch {
    return null;
  }
}

export function portraitAsset(
  characterId: string,
  mimeType: string,
  base64: string,
): CharacterPortraitAsset | null {
  const normalizedBase64 = base64.replace(/\s+/g, '');
  const byteLength = decodedBase64Bytes(normalizedBase64);
  if (
    !characterId
    || characterId.length > 128
    || !isImageMimeType(mimeType)
    || byteLength === null
    || byteLength > MAX_PORTRAIT_BYTES
  ) return null;
  return {
    kind: 'character-portrait',
    characterId,
    mimeType: mimeType.toLowerCase(),
    base64: normalizedBase64,
  };
}

export function vehiclePortraitAsset(
  vehicleId: string,
  mimeType: string,
  base64: string,
): VehiclePortraitAsset | null {
  const normalizedBase64 = base64.replace(/\s+/g, '');
  const byteLength = decodedBase64Bytes(normalizedBase64);
  if (
    !vehicleId
    || vehicleId.length > 128
    || !isImageMimeType(mimeType)
    || byteLength === null
    || byteLength > MAX_PORTRAIT_BYTES
  ) return null;
  return {
    kind: 'vehicle-portrait',
    vehicleId,
    mimeType: mimeType.toLowerCase(),
    base64: normalizedBase64,
  };
}

export function portraitDataUri(asset: PortablePortraitAsset): string {
  return `data:${asset.mimeType};base64,${asset.base64}`;
}

export function createCampaignBundle(
  state: CampaignStateSnapshot,
  assets: readonly PortablePortraitAsset[],
): PortableCampaignBundle {
  const characterIds = new Set(state.characters.map(character => character.id));
  const vehicleIds = new Set((state.customVehicles ?? []).map(vehicle => vehicle.id));
  const bestiaryPortraits = normalizeCatalogPortraitMap({
    ...Object.fromEntries([
      ...(state.customBestiaryTemplates ?? []),
      ...(state.builtInBestiaryOverrides ?? []),
    ]
      .filter(template => isCatalogImageDataUri(template.portrait))
      .map(template => [template.id, template.portrait!])),
    ...(state.bestiaryPortraits ?? {}),
  });
  const embeddedIds = new Set<string>();
  let totalBytes = 0;
  const validAssets: PortablePortraitAsset[] = [];
  for (const asset of assets) {
    const bytes = decodedBase64Bytes(asset.base64);
    if (
      (asset.kind === 'character-portrait'
        ? !characterIds.has(asset.characterId) || embeddedIds.has(`character:${asset.characterId}`)
        : !vehicleIds.has(asset.vehicleId) || embeddedIds.has(`vehicle:${asset.vehicleId}`))
      || !isImageMimeType(asset.mimeType)
      || bytes === null
      || bytes > MAX_PORTRAIT_BYTES
      || totalBytes + bytes > MAX_CAMPAIGN_PORTRAIT_BYTES
    ) continue;
    validAssets.push(asset);
    embeddedIds.add(asset.kind === 'character-portrait' ? `character:${asset.characterId}` : `vehicle:${asset.vehicleId}`);
    totalBytes += bytes;
  }
  return {
    format: PORTABLE_EXPORT_FORMAT,
    version: PORTABLE_EXPORT_VERSION,
    kind: 'campaign',
    state: {
      ...(() => {
        const { fallout3RadiationDebuffs: _legacy, ...portableState } = state;
        return {
          ...portableState,
          customAmmo: state.customAmmo ?? [],
          ...(state.ammoWeightProfiles !== undefined
            ? { ammoWeightProfiles: sanitizeAmmoWeightProfiles(state.ammoWeightProfiles) }
            : {}),
          pendingVehicleTreadCrashes: normalizePendingVehicleTreadCrashes(
            state.pendingVehicleTreadCrashes,
            state.characters,
          ),
          hardcoreRadiationRules: state.hardcoreRadiationRules !== undefined
            ? state.hardcoreRadiationRules
            : state.fallout3RadiationDebuffs === true,
        };
      })(),
      characters: state.characters.map(character =>
        characterForBundle(character)),
      areaProfileRangeOverrides: normalizeAreaProfileRangeOverrides(state.areaProfileRangeOverrides),
      customVehicles: (state.customVehicles ?? []).map(vehicleForBundle),
      customBestiaryTemplates: state.customBestiaryTemplates.map(({ portrait: _portrait, ...template }) => template),
      builtInBestiaryOverrides: (state.builtInBestiaryOverrides ?? [])
        .map(({ portrait: _portrait, ...template }) => template),
      bestiaryPortraits,
      vehicleCatalogPortraits: normalizeCatalogPortraitMap(state.vehicleCatalogPortraits),
      bestiaryPortraitSettings: normalizeCatalogPortraitSettingsMap(state.bestiaryPortraitSettings),
      vehicleCatalogPortraitSettings: normalizeCatalogPortraitSettingsMap(state.vehicleCatalogPortraitSettings),
    },
    assets: validAssets,
  };
}

function referencedCustomEquipment(
  character: Character,
  customWeapons: readonly Weapon[],
  customArmor: readonly Armor[],
): { customWeapons: Weapon[]; customArmor: Armor[] } {
  const weaponIds = new Set([
    character.equippedWeaponId,
    character.leftHandWeaponId,
    character.rightHandWeaponId,
    ...(character.inventoryWeaponIds ?? []),
    ...(character.weaponAmmoStates ?? []).map(state => state.weaponId),
  ].filter((id): id is string => !!id));
  const armorIds = new Set([
    character.equippedBodyArmorId,
    character.equippedHelmetId,
    ...(character.armorConditionStates ?? []).map(state => state.armorId),
  ].filter((id): id is string => !!id));

  return {
    customWeapons: customWeapons.filter(weapon => weaponIds.has(weapon.id)),
    customArmor: customArmor.filter(armor => armorIds.has(armor.id)),
  };
}

export function createCharacterBundle(
  character: Character,
  customWeapons: readonly Weapon[],
  customArmor: readonly Armor[],
  asset?: PortablePortraitAsset | null,
  campaignRaceTags: readonly CampaignRaceTag[] = [],
  customAmmo: readonly AmmoType[] = [],
  customCombatWeaponSoundProfiles: readonly CustomCombatWeaponSoundProfile[] = [],
): PortableCharacterBundle {
  const validAsset = asset?.kind === 'character-portrait'
    && asset.characterId === character.id
    && isImageMimeType(asset.mimeType)
    && decodedBase64Bytes(asset.base64) !== null
    ? asset
    : null;
  const dependencies = referencedCustomEquipment(character, customWeapons, customArmor);
  const linkedWeaponSoundProfileIds = new Set(
    dependencies.customWeapons
      .map(weapon => weapon.combatSoundProfileId)
      .filter((id): id is string => !!id),
  );
  const linkedSoundProfiles = customCombatWeaponSoundProfiles
    .filter(profile => linkedWeaponSoundProfileIds.has(profile.id));
  const selectedAmmoIds = new Set((character.weaponAmmoStates ?? [])
    .map(state => state.ammoTypeId)
    .filter((id): id is string => !!id));
  for (const item of character.inventoryItems ?? []) {
    if (item.category === 'ammo') selectedAmmoIds.add(item.itemId);
  }
  return {
    format: PORTABLE_EXPORT_FORMAT,
    version: PORTABLE_EXPORT_VERSION,
    kind: 'character',
    character: characterForBundle(character),
    ...dependencies,
    customAmmo: customAmmo.filter(ammo => ammo.isCustom && selectedAmmoIds.has(ammo.id)),
    customCombatWeaponSoundProfiles: isCustomCombatWeaponSoundProfileCollection(linkedSoundProfiles)
      ? linkedSoundProfiles
      : [],
    campaignRaceTags: campaignRaceTags.filter(tag => (character.raceTags ?? []).includes(tag.id)),
    assets: validAsset ? [validAsset] : [],
  };
}

export function createEquipmentBundle(
  equipmentType: 'weapon' | 'armor',
  item: Weapon | Armor,
  customCombatWeaponSoundProfile?: CustomCombatWeaponSoundProfile,
): PortableEquipmentBundle {
  const includesSoundProfile = equipmentType === 'weapon'
    && !!customCombatWeaponSoundProfile
    && customCombatWeaponSoundProfile.id === (item as Weapon).combatSoundProfileId
    && isCustomCombatWeaponSoundProfile(customCombatWeaponSoundProfile);
  return {
    format: PORTABLE_EXPORT_FORMAT,
    version: PORTABLE_EXPORT_VERSION,
    kind: 'equipment',
    equipmentType,
    item,
    ...(includesSoundProfile ? { customCombatWeaponSoundProfile } : {}),
  };
}

export function createVehicleBundle(
  vehicle: VehicleProfile,
  customWeapons: readonly Weapon[] = [],
  asset?: VehiclePortraitAsset | null,
): PortableVehicleBundle {
  const validAsset = asset?.kind === 'vehicle-portrait'
    && asset.vehicleId === vehicle.id
    && isImageMimeType(asset.mimeType)
    && decodedBase64Bytes(asset.base64) !== null
    ? asset
    : null;
  const weaponIds = new Set((vehicle.weaponSlots ?? [])
    .map(slot => slot.weaponId)
    .filter((weaponId): weaponId is string => !!weaponId));
  return {
    format: PORTABLE_EXPORT_FORMAT,
    version: PORTABLE_EXPORT_VERSION,
    kind: 'vehicle',
    vehicle: vehicleForBundle(vehicle),
    customWeapons: customWeapons.filter(weapon => weapon.isCustom && weaponIds.has(weapon.id)),
    assets: validAsset ? [validAsset] : [],
  };
}

export type ImportConflictChoice = 'replace' | 'keep' | 'cancel';

export interface OtherVehicleWeaponReference {
  weaponId: string;
  weaponName: string;
  vehicleLabels: string[];
}

export function findOtherVehicleWeaponReferences({
  importedVehicleId,
  importedWeapons,
  characters,
  customVehicles,
}: {
  importedVehicleId: string;
  importedWeapons: readonly Weapon[];
  characters: readonly Character[];
  customVehicles: readonly VehicleProfile[];
}): OtherVehicleWeaponReference[] {
  const referencedIds = new Set(importedWeapons.map(weapon => weapon.id));
  const labelsByWeaponId = new Map<string, Set<string>>();
  const addVehicleReferences = (vehicle: VehicleProfile, label: string) => {
    const mounts = vehicle.weaponSlots ?? vehicleWeaponSlotsFromNames(vehicle.mountedWeapons ?? []);
    for (const mount of mounts) {
      if (!mount.weaponId || !referencedIds.has(mount.weaponId)) continue;
      const labels = labelsByWeaponId.get(mount.weaponId) ?? new Set<string>();
      labels.add(label);
      labelsByWeaponId.set(mount.weaponId, labels);
    }
  };

  for (const vehicle of customVehicles) {
    if (vehicle.id !== importedVehicleId) addVehicleReferences(vehicle, vehicle.name);
  }
  for (const character of characters) {
    if (character.vehicle) {
      addVehicleReferences(character.vehicle, `${character.name} — ${character.vehicle.name}`);
    }
  }

  return importedWeapons.flatMap(weapon => {
    const vehicleLabels = labelsByWeaponId.get(weapon.id);
    return vehicleLabels?.size
      ? [{ weaponId: weapon.id, weaponName: weapon.name, vehicleLabels: [...vehicleLabels] }]
      : [];
  });
}

export type VehicleImportResolution =
  | { kind: 'cancel' }
  | { kind: 'keep' }
  | {
    kind: 'import';
    vehicle: VehicleProfile;
    weaponsToAdd: Weapon[];
    weaponsToReplace: Weapon[];
  };

export function resolveVehicleImportChoices({
  vehicle,
  customWeapons: importedWeapons,
  existingVehicle,
  existingWeapons,
  vehicleChoice,
  weaponChoice,
}: {
  vehicle: VehicleProfile;
  customWeapons: readonly Weapon[];
  existingVehicle?: VehicleProfile;
  existingWeapons: readonly Weapon[];
  vehicleChoice: ImportConflictChoice;
  weaponChoice: ImportConflictChoice;
}): VehicleImportResolution {
  if (existingVehicle && vehicleChoice === 'cancel') return { kind: 'cancel' };
  if (existingVehicle && vehicleChoice === 'keep') return { kind: 'keep' };
  if (weaponChoice === 'cancel') return { kind: 'cancel' };

  const existingWeaponIds = new Set(existingWeapons.map(weapon => weapon.id));
  const weaponsToAdd = importedWeapons.filter(weapon => !existingWeaponIds.has(weapon.id));
  const weaponsToReplace = weaponChoice === 'replace'
    ? importedWeapons.filter(weapon => existingWeaponIds.has(weapon.id))
    : [];

  return {
    kind: 'import',
    vehicle: {
      ...vehicle,
      boardHexWidth: vehicle.boardHexWidth,
      boardHexLength: vehicle.boardHexLength,
    },
    weaponsToAdd,
    weaponsToReplace,
  };
}

const BUILT_IN_VEHICLE_EXPORT_WEAPON_IDS = new Set(
  [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS].map(weapon => weapon.id),
);

export function findBuiltInWeaponConflictsForVehicleImport(
  importedWeapons: readonly Weapon[],
  existingWeapons: readonly Weapon[],
): Weapon[] {
  const builtInWeaponIds = new Set([
    ...BUILT_IN_VEHICLE_EXPORT_WEAPON_IDS,
    ...existingWeapons.filter(weapon => !weapon.isCustom).map(weapon => weapon.id),
  ]);
  return importedWeapons.filter(weapon => builtInWeaponIds.has(weapon.id));
}

export function missingCustomWeaponMountsForVehicleExport(
  vehicle: VehicleProfile,
  customWeapons: readonly Weapon[],
): VehicleWeaponSlot[] {
  const availableCustomWeaponIds = new Set(
    customWeapons.filter(weapon => weapon.isCustom).map(weapon => weapon.id),
  );
  const mounts = vehicle.weaponSlots ?? vehicleWeaponSlotsFromNames(vehicle.mountedWeapons ?? []);
  return mounts.filter(slot =>
    !!slot.weaponId
    && !BUILT_IN_VEHICLE_EXPORT_WEAPON_IDS.has(slot.weaponId)
    && !availableCustomWeaponIds.has(slot.weaponId),
  );
}

export interface MissingCampaignVehicleWeaponMounts {
  vehicleId: string;
  vehicleName: string;
  characterName?: string;
  mounts: VehicleWeaponSlot[];
}

export function missingCustomWeaponMountsForCampaignExport(
  state: Pick<CampaignStateSnapshot, 'characters' | 'customVehicles' | 'customWeapons'>,
): MissingCampaignVehicleWeaponMounts[] {
  const missingMounts: MissingCampaignVehicleWeaponMounts[] = [];
  const customWeapons = state.customWeapons ?? [];

  for (const vehicle of state.customVehicles ?? []) {
    const mounts = missingCustomWeaponMountsForVehicleExport(vehicle, customWeapons);
    if (mounts.length > 0) {
      missingMounts.push({
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        mounts,
      });
    }
  }

  for (const character of state.characters) {
    if (!character.vehicle) continue;
    const mounts = missingCustomWeaponMountsForVehicleExport(character.vehicle, customWeapons);
    if (mounts.length > 0) {
      missingMounts.push({
        vehicleId: character.vehicle.id,
        vehicleName: character.vehicle.name,
        characterName: character.name,
        mounts,
      });
    }
  }

  return missingMounts;
}

function isCampaignState(value: unknown): value is CampaignStateSnapshot {
  if (!isRecord(value)) return false;
  return Array.isArray(value.characters)
    && hasValidVehicleCrewMountAssignments(value.characters)
    && value.characters.every(character => !isRecord(character)
      || character.injuries === undefined
      || (Array.isArray(character.injuries)
        && character.injuries.every(injury => isRecord(injury) && isSkillPenalty(injury.skillPenalty))))
    && (value.tacticalBoard === undefined || isTacticalBoard(value.tacticalBoard))
    && (value.obstacleLibrary === undefined || isObstacleLibrary(value.obstacleLibrary))
    && (value.tacticalMaps === undefined || isTacticalMapCollection(value.tacticalMaps))
    && obstacleLibraryReferencesValidInCampaign(value.tacticalBoard, value.tacticalMaps, value.obstacleLibrary)
    && (value.activeTacticalMapId === undefined
      || typeof value.activeTacticalMapId === 'string'
        && value.tacticalMaps !== undefined
        && isTacticalMapCollection(value.tacticalMaps)
        && value.tacticalMaps.some(map => map.id === value.activeTacticalMapId))
    && (value.combatLogEntries === undefined
      || Array.isArray(value.combatLogEntries) && value.combatLogEntries.every(isCombatLogEntryRecord))
    && (value.ammoWeightProfiles === undefined
      || isRecord(value.ammoWeightProfiles)
        && Object.keys(sanitizeAmmoWeightProfiles(value.ammoWeightProfiles)).length === Object.keys(value.ammoWeightProfiles).length)
    && Array.isArray(value.customWeapons ?? [])
    && Array.isArray(value.customArmor ?? [])
    && isCustomAmmoCatalog(value.customAmmo)
    && (value.customCombatWeaponSoundProfiles === undefined
      || isCustomCombatWeaponSoundProfileCollection(value.customCombatWeaponSoundProfiles))
    && (value.customConsumables === undefined
      || (Array.isArray(value.customConsumables)
        && value.customConsumables.every(isCustomConsumableRecord)
        && hasUniqueIds(value.customConsumables as CustomConsumable[])))
     && (value.customTools === undefined
       || (Array.isArray(value.customTools)
         && value.customTools.every(isCustomToolProfile)
         && hasUniqueIds(value.customTools as CustomToolProfile[])))
    && (value.customVehicles === undefined
      || (Array.isArray(value.customVehicles)
        && value.customVehicles.every(isVehicleProfileRecord)
        && hasUniqueIds(value.customVehicles as VehicleProfile[])))
    && (value.lootTables === undefined
      || (Array.isArray(value.lootTables) && value.lootTables.every(validCampaignTable)))
     && (value.lootTablesInitialized === undefined || typeof value.lootTablesInitialized === 'boolean')
     && (value.customCurrencies === undefined
       || (Array.isArray(value.customCurrencies)
         && JSON.stringify(normalizeCampaignCurrencies(value.customCurrencies)) === JSON.stringify(value.customCurrencies)))
     && portableMerchantShopsValid(value)
     && (value.pendingLoot === undefined
       || (Array.isArray(value.pendingLoot) && value.pendingLoot.length <= 100
         && value.pendingLoot.every(isCampaignLootBatch)))
     && (value.lootedEnemyIds === undefined
       || (isStringArray(value.lootedEnemyIds) && new Set(value.lootedEnemyIds).size === value.lootedEnemyIds.length))
    && (value.encounterTables === undefined
      || (Array.isArray(value.encounterTables) && value.encounterTables.every(validCampaignTable)))
    && (value.campaignMaps === undefined
      || (Array.isArray(value.campaignMaps) && value.campaignMaps.every(validCampaignMap)))
    && (value.encounterPresets === undefined
      || (Array.isArray(value.encounterPresets)
        && value.encounterPresets.every(isEncounterPreset)
        && hasUniqueIds(value.encounterPresets)))
    && (value.visualTheme === undefined || value.visualTheme === 'western' || value.visualTheme === 'eastern')
     && (value.campaignElapsedMinutes === undefined
       || (isFiniteNumber(value.campaignElapsedMinutes)
         && Number.isInteger(value.campaignElapsedMinutes)
         && value.campaignElapsedMinutes >= 0))
     && (value.vehicleMovesOnDriverTurn === undefined || typeof value.vehicleMovesOnDriverTurn === 'boolean')
    && (value.systemSoundsEnabled === undefined || typeof value.systemSoundsEnabled === 'boolean')
    && (value.combatSoundsEnabled === undefined || typeof value.combatSoundsEnabled === 'boolean')
    && (value.combatVoiceVolume === undefined
      || (typeof value.combatVoiceVolume === 'number' && Number.isFinite(value.combatVoiceVolume) && value.combatVoiceVolume >= 0 && value.combatVoiceVolume <= 1))
    && (value.combatEffectsVolume === undefined
      || (typeof value.combatEffectsVolume === 'number' && Number.isFinite(value.combatEffectsVolume) && value.combatEffectsVolume >= 0 && value.combatEffectsVolume <= 1))
    && (value.combatSoundsVolume === undefined
      || (typeof value.combatSoundsVolume === 'number' && Number.isFinite(value.combatSoundsVolume) && value.combatSoundsVolume >= 0 && value.combatSoundsVolume <= 1))
    && (value.musicEnabled === undefined || typeof value.musicEnabled === 'boolean')
    && (value.musicVolume === undefined
      || (typeof value.musicVolume === 'number' && Number.isFinite(value.musicVolume) && value.musicVolume >= 0 && value.musicVolume <= 1))
    && (value.radioStations === undefined
      || (Array.isArray(value.radioStations)
        && value.radioStations.every(isRadioStationRecord)
        && hasUniqueIds(value.radioStations as RadioStation[])))
    && (value.activeRadioStationId === undefined
      || value.activeRadioStationId === null
      || (typeof value.activeRadioStationId === 'string'
        && (!Array.isArray(value.radioStations)
          || value.radioStations.some(station => isRadioStationRecord(station) && station.id === value.activeRadioStationId))))
    && (value.mutantGhoulRadiationRules === undefined || typeof value.mutantGhoulRadiationRules === 'boolean')
    && (value.missingExplosiveBlastZoneHouseRule === undefined
      || typeof value.missingExplosiveBlastZoneHouseRule === 'boolean')
    && (value.ghoulRadiationHealingOption === undefined
      || value.ghoulRadiationHealingOption === 1
      || value.ghoulRadiationHealingOption === 2
      || value.ghoulRadiationHealingOption === 3
      || value.ghoulRadiationHealingOption === 4);
}

const SPECIAL_KEYS = [
  'strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck',
] as const;
const SKILL_KEYS = [
  'smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing',
  'firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair',
  'speech', 'barter', 'gambling', 'outdoorsman', 'pilot',
] as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasFiniteNumbers(value: unknown, keys: readonly string[]): boolean {
  return isRecord(value) && keys.every(key => isFiniteNumber(value[key]));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isTagLabelRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(label =>
    typeof label === 'string' && !!label.trim());
}

function isSkillPenalty(value: unknown): boolean {
  return isRecord(value)
    && Object.entries(value).every(([skill, penalty]) =>
      SKILL_KEYS.includes(skill as typeof SKILL_KEYS[number]) && isFiniteNumber(penalty));
}

function hasValidKarmaData(value: Record<string, unknown>): boolean {
  const hasKarma = value.karma !== undefined;
  const karma = value.karma;
  if (hasKarma && (
    typeof karma !== 'number'
    || !Number.isSafeInteger(karma)
    || karma < MIN_KARMA
    || karma > MAX_KARMA
  )) return false;

  if (value.karmaLog === undefined) return true;
  if (!Array.isArray(value.karmaLog)) return false;
  const entries: unknown[] = value.karmaLog;
  if (!entries.every(isKarmaLogEntry)) return false;
  const validEntries = entries as KarmaLogEntry[];
  if (new Set(validEntries.map(entry => entry.id)).size !== validEntries.length) return false;

  const historyTotal = validEntries.reduce((total, entry) => total + entry.change, 0);
  if (historyTotal < MIN_KARMA || historyTotal > MAX_KARMA) return false;
  return !hasKarma || historyTotal === karma;
}

function hasValidFactionReputationData(value: Record<string, unknown>): boolean {
  if (value.factionReputations === undefined) return true;
  const reputations = value.factionReputations as FactionReputation[];
  if (!isFactionReputationList(reputations)) return false;
  return new Set(reputations.map(faction => faction.name.trim().toLowerCase())).size === reputations.length;
}

function isVehicleProfileRecord(value: unknown): value is VehicleProfile {
  if (!isRecord(value) || !isRecord(value.damageResistance) || !Array.isArray(value.systems)) return false;
  const numericOrNull = (field: unknown) => field === null || isFiniteNumber(field);
  const isVehicleRepairRecord = (record: unknown): record is VehicleRepairRecord =>
    isRecord(record)
    && typeof record.id === 'string' && record.id.length > 0 && record.id.length <= 128
    && typeof record.systemId === 'string' && typeof record.systemName === 'string'
    && typeof record.mechanicCharacterId === 'string' && typeof record.mechanicName === 'string'
    && isFiniteNumber(record.repairSkill) && record.repairSkill >= 0 && record.repairSkill <= 100
    && Number.isInteger(record.checkRoll) && isFiniteNumber(record.checkRoll)
    && (record.automaticSuccess === true
      ? record.checkRoll === 0
      : (record.automaticSuccess === undefined || record.automaticSuccess === false)
        && record.checkRoll >= 1 && record.checkRoll <= 100)
    && (record.automaticSuccessToolName === undefined
      || typeof record.automaticSuccessToolName === 'string' && record.automaticSuccessToolName.length <= 120)
    && typeof record.succeeded === 'boolean'
    && Array.isArray(record.repairDice) && record.repairDice.every(die => Number.isInteger(die) && isFiniteNumber(die) && die >= 1 && die <= 10)
    && (record.succeeded ? record.repairDice.length === 3 : record.repairDice.length === 0)
    && isFiniteNumber(record.rolledRepairHp) && record.rolledRepairHp >= 0
    && isFiniteNumber(record.restoredHp) && record.restoredHp >= 0
    && typeof record.createdAt === 'string';
  return typeof value.id === 'string'
    && value.id.length > 0 && value.id.length <= 128
    && typeof value.name === 'string'
    && typeof value.description === 'string'
    && typeof value.category === 'string'
    && (value.combatSoundProfileId === undefined
      || typeof value.combatSoundProfileId === 'string'
        && ['car', 'truck', 'motorcycle', 'boat', 'aircraft', 'apc', 'tank', 'trailer', 'artillery']
          .includes(value.combatSoundProfileId))
    && isFiniteNumber(value.armorClass)
    && (value.boardHexWidth === undefined
      || Number.isInteger(value.boardHexWidth)
        && isFiniteNumber(value.boardHexWidth)
        && value.boardHexWidth >= MIN_VEHICLE_BOARD_FOOTPRINT_SIZE
        && value.boardHexWidth <= MAX_VEHICLE_BOARD_FOOTPRINT_SIZE)
    && (value.boardHexLength === undefined
      || Number.isInteger(value.boardHexLength)
        && isFiniteNumber(value.boardHexLength)
        && value.boardHexLength >= MIN_VEHICLE_BOARD_FOOTPRINT_SIZE
        && value.boardHexLength <= MAX_VEHICLE_BOARD_FOOTPRINT_SIZE)
    && typeof value.passengers === 'string'
    && typeof value.carryingWeightLb === 'string'
    && ['topSpeedKph', 'accelerationKphPerRound', 'brakingKphPerRound', 'turningRadiusMeters', 'rangeKm', 'fuelCharges']
      .every(field => numericOrNull(value[field]))
    && hasFiniteNumbers(value.damageResistance, ['normal', 'laser', 'fire', 'plasma', 'explosion'])
    && value.systems.every(system => isRecord(system)
      && typeof system.id === 'string' && typeof system.name === 'string'
      && typeof system.kind === 'string' && isFiniteNumber(system.currentHp)
      && isFiniteNumber(system.maxHp) && system.maxHp > 0
      && system.currentHp >= 0 && system.currentHp <= system.maxHp)
    && (value.weaponSlots === undefined || isVehicleWeaponSlots(value.weaponSlots))
    && isStringArray(value.mountedWeapons)
    && isStringArray(value.enhancements)
    && (value.nitrousTanksAvailable === undefined || typeof value.nitrousTanksAvailable === 'boolean')
    && isStringArray(value.notes)
    && isFiniteNumber(value.terrainPilotModifier)
    && typeof value.inMotion === 'boolean'
    && (value.repairHistory === undefined || Array.isArray(value.repairHistory) && value.repairHistory.every(isVehicleRepairRecord))
    && (value.portrait === undefined || typeof value.portrait === 'string')
    && (value.fo3VehicleModel === undefined || isFo3VehicleModel(value.fo3VehicleModel));
}

function isVehicleWeaponSlots(value: unknown): value is NonNullable<VehicleProfile['weaponSlots']> {
  if (!Array.isArray(value)
    || !value.every(slot => isRecord(slot)
      && typeof slot.id === 'string' && slot.id.length > 0
      && typeof slot.name === 'string'
      && Number.isInteger(slot.quantity) && isFiniteNumber(slot.quantity)
      && slot.quantity >= 1 && slot.quantity <= 99
      && (slot.weaponId === undefined || typeof slot.weaponId === 'string'))) {
    return false;
  }
  return hasUniqueIds(value as { id: string }[]);
}

function hasValidVehicleCrewMountAssignments(characters: readonly unknown[]): boolean {
  return characters.every(character => {
    if (!isRecord(character)
      || !isRecord(character.vehicle)
      || !isRecord(character.vehicleCrew)
      || !Array.isArray(character.vehicleCrew.gunnerWeaponSlotIds)
      || !character.vehicleCrew.gunnerWeaponSlotIds.every(id => typeof id === 'string')) {
      return true;
    }

    const mounts = Array.isArray(character.vehicle.weaponSlots)
      ? character.vehicle.weaponSlots
      : Array.isArray(character.vehicle.mountedWeapons)
        ? vehicleWeaponSlotsFromNames(character.vehicle.mountedWeapons.filter(
            (name): name is string => typeof name === 'string',
          ))
        : [];
    const mountIds = new Set(mounts.flatMap(mount =>
      isRecord(mount) && typeof mount.id === 'string' ? [mount.id] : [],
    ));
    return character.vehicleCrew.gunnerWeaponSlotIds.every(id => mountIds.has(id));
  });
}

const VALID_COMBAT_WEAPON_SOUND_PROFILE_IDS = new Set([
  'akRifle', 'assaultRifle', 'battleRifle', 'huntingRifle', 'sniperRifle',
  'lightPistol', 'heavyPistol', 'revolver', 'smg', 'pumpShotgun', 'automaticShotgun',
  'heavyMachineGun', 'minigun', 'grenadeLauncher', 'mortar', 'rocketLauncher',
  'flamethrower', 'laserPistol', 'laserRifle', 'plasmaPistol', 'plasmaRifle',
  'pulseEnergy', 'gaussEnergy', 'specialEnergy', 'heavyEnergy', 'primitiveProjectile',
  'airGun', 'waterJet', 'blade', 'blunt', 'unarmed', 'natural', 'laser', 'blast', 'throw',
]);

function isCharacterRecord(value: unknown): value is Character {
  if (!isRecord(value)) return false;
  const numericFields = [
    'level', 'xp', 'maxHp', 'currentHp', 'armorClass', 'tempAC', 'maxAP', 'currentAP',
    'sequence', 'unspentSkillPoints', 'radiationResistance', 'gasResistance',
    'electricityResistance', 'knockOutRoundsLeft',
  ];
  const positionValid = value.position === 'standing'
    || value.position === 'crouching'
    || value.position === 'prone';
  return typeof value.id === 'string'
    && value.id.length > 0
    && value.id.length <= 128
    && typeof value.name === 'string'
    && (value.gender === undefined || value.gender === 'male' || value.gender === 'female' || value.gender === 'nonbinary')
    && (value.type === 'pc' || value.type === 'npc')
    && (value.combatSoundProfileId === undefined
      || typeof value.combatSoundProfileId === 'string'
        && value.combatSoundProfileId.length > 0 && value.combatSoundProfileId.length <= 128)
    && (value.wearingGasMask === undefined || typeof value.wearingGasMask === 'boolean')
    && typeof value.race === 'string'
    && (value.customRaceId === undefined
      || typeof value.customRaceId === 'string' && value.customRaceId.length <= 128)
    && (value.customRaceProfile === undefined
      || validateCustomRace(value.customRaceProfile)
        && value.race === 'customRace'
        && (value.customRaceId === undefined || value.customRaceProfile.id === value.customRaceId))
    && (value.raceTags === undefined || isStringArray(value.raceTags))
    && (value.raceNaturalWeaponIds === undefined || isStringArray(value.raceNaturalWeaponIds))
    && (value.boardAppearance === undefined || isCharacterBoardAppearance(value.boardAppearance))
    && hasValidKarmaData(value)
    && hasValidFactionReputationData(value)
    && (value.caps === undefined || isValidCharacterCaps(value.caps))
    && numericFields.every(field => isFiniteNumber(value[field]))
    && (value.accumulatedRadiation === undefined
      || (isFiniteNumber(value.accumulatedRadiation)
        && Number.isInteger(value.accumulatedRadiation)
        && value.accumulatedRadiation >= 0
        && value.accumulatedRadiation <= 1000))
    && (value.ghoulRadiationHealingRemainder === undefined
      || isValidGhoulRadiationHealingRemainder(value.ghoulRadiationHealingRemainder))
    && hasFiniteNumbers(value.special, SPECIAL_KEYS)
    && hasFiniteNumbers(value.skills, SKILL_KEYS)
    && isStringArray(value.taggedSkills)
    && Array.isArray(value.perks)
    && value.perks.every(perk => isRecord(perk)
      && typeof perk.perkId === 'string'
      && isFiniteNumber(perk.rank))
    && Array.isArray(value.weaponAmmoStates)
    && value.weaponAmmoStates.every(ammo => isRecord(ammo)
      && typeof ammo.weaponId === 'string'
      && isFiniteNumber(ammo.currentAmmo)
      && isFiniteNumber(ammo.conditionBoxes))
    && (value.armorConditionStates === undefined || (Array.isArray(value.armorConditionStates)
      && value.armorConditionStates.every(state => isRecord(state)
        && typeof state.armorId === 'string' && state.armorId.length > 0
        && isFiniteNumber(state.hitSegments) && Number.isInteger(state.hitSegments)
        && state.hitSegments >= 0 && state.hitSegments <= 50)
      && new Set(value.armorConditionStates.map(state => (state as Record<string, unknown>).armorId)).size === value.armorConditionStates.length))
    && Array.isArray(value.injuries)
    && value.injuries.every(injury => isRecord(injury)
      && typeof injury.id === 'string'
      && isInjuryLocation(injury.location)
      && isInjurySeverity(injury.severity)
      && typeof injury.description === 'string'
      && isFiniteNumber(injury.toHitPenalty)
      && isSkillPenalty(injury.skillPenalty)
      && isFiniteNumber(injury.movementPenalty)
      && (injury.source === undefined || typeof injury.source === 'string')
      && typeof injury.isActive === 'boolean')
    && new Set(value.injuries.map(injury => (injury as Record<string, unknown>).id)).size === value.injuries.length
    && typeof value.isKnockedOut === 'boolean'
    && (value.vehicle === undefined || isVehicleProfileRecord(value.vehicle))
    && (value.vehicleCrew === undefined || isRecord(value.vehicleCrew)
      && (value.vehicleCrew.pilotCharacterId === undefined || typeof value.vehicleCrew.pilotCharacterId === 'string')
      && (value.vehicleCrew.gunnerCharacterId === undefined || typeof value.vehicleCrew.gunnerCharacterId === 'string')
      && (value.vehicleCrew.gunnerWeaponSlotIds === undefined
        || isStringArray(value.vehicleCrew.gunnerWeaponSlotIds)
        && value.vehicleCrew.gunnerWeaponSlotIds.length <= 100)
      && (value.vehicleCrew.passengerCharacterIds === undefined
        || isRecord(value.vehicleCrew.passengerCharacterIds)
        && Object.entries(value.vehicleCrew.passengerCharacterIds).length <= 100
        && Object.entries(value.vehicleCrew.passengerCharacterIds).every(([seat, id]) =>
          /^\d{1,3}$/.test(seat) && Number(seat) > 0 && typeof id === 'string' && id.length <= 128)))
    && isStringArray(value.conditions)
    && (value.addictions === undefined || isCharacterAddictionList(value.addictions))
    && positionValid
    && (value.effects === undefined || Array.isArray(value.effects))
    && (value.inventoryWeaponIds === undefined || isStringArray(value.inventoryWeaponIds))
    && (value.inventoryWeaponCounts === undefined || (isRecord(value.inventoryWeaponCounts)
      && Object.values(value.inventoryWeaponCounts).every(count =>
        isFiniteNumber(count) && Number.isInteger(count) && count >= 1 && count <= 1_000_000)))
    && (value.inventoryWeaponPriceOverrides === undefined || (isRecord(value.inventoryWeaponPriceOverrides)
      && Object.entries(value.inventoryWeaponPriceOverrides).every(([weaponId, price]) =>
        typeof weaponId === 'string' && weaponId.length > 0
        && Number.isSafeInteger(price) && (price as number) >= 0 && (price as number) <= 1_000_000_000)))
    && (value.inventoryItems === undefined || (Array.isArray(value.inventoryItems)
      && value.inventoryItems.every(item => isRecord(item)
        && ['armor', 'ammo', 'tool', 'consumable', 'currency'].includes(String(item.category))
        && typeof item.itemId === 'string' && item.itemId.length > 0
        && isFiniteNumber(item.quantity) && Number.isInteger(item.quantity)
        && item.quantity >= 1 && item.quantity <= 1_000_000
         && (item.priceCapsOverride === undefined
            || (isFiniteNumber(item.priceCapsOverride) && Number.isSafeInteger(item.priceCapsOverride)
              && item.priceCapsOverride >= 0 && item.priceCapsOverride <= 1_000_000_000))
        && (item.weightPerUnit === undefined || (isFiniteNumber(item.weightPerUnit) && item.weightPerUnit >= 0))
        && (item.weightPerBox === undefined || (isFiniteNumber(item.weightPerBox) && item.weightPerBox >= 0))
        && (item.unitsPerBox === undefined || (isFiniteNumber(item.unitsPerBox) && Number.isInteger(item.unitsPerBox) && item.unitsPerBox >= 1))
        && (item.toolUsesRemaining === undefined
          || (isFiniteNumber(item.toolUsesRemaining) && Number.isInteger(item.toolUsesRemaining)
            && item.toolUsesRemaining >= 0 && item.toolUsesRemaining <= 1_000_000_000))
        && (item.ammoWeightMode === undefined || item.ammoWeightMode === 'round' || item.ammoWeightMode === 'box'))))
    && (value.npcAmmoProvisionedWeaponIds === undefined || isStringArray(value.npcAmmoProvisionedWeaponIds))
    && (value.areaEffects === undefined || Array.isArray(value.areaEffects));
}

function isWeaponRecord(value: unknown): value is Weapon {
  if (!isRecord(value)) return false;
  const numericFields = [
    'damageDieCount', 'damageDie', 'damageBonus', 'burstLimit', 'magazineSize',
    'weight', 'minStr', 'rangeNormal', 'knockdownChance',
  ];
  return typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.name === 'string'
    && typeof value.category === 'string'
    && typeof value.damageType === 'string'
    && typeof value.skill === 'string'
    && (value.combatSoundProfileId === undefined
      || typeof value.combatSoundProfileId === 'string'
        && value.combatSoundProfileId.length > 0 && value.combatSoundProfileId.length <= 128)
    && numericFields.every(field => isFiniteNumber(value[field]))
    && (value.value === undefined || isFiniteNumber(value.value) && Number.isSafeInteger(value.value)
      && value.value >= 0 && value.value <= 1_000_000_000)
    && typeof value.isDoubleShot === 'boolean'
    && typeof value.isCustom === 'boolean'
    && (value.emp === undefined || typeof value.emp === 'boolean')
    && (value.apSingle === undefined || value.apSingle === null || isFiniteNumber(value.apSingle))
    && (value.apTargeted === undefined || value.apTargeted === null || isFiniteNumber(value.apTargeted))
    && (value.apBurst === undefined || value.apBurst === null || isFiniteNumber(value.apBurst))
    && (value.attackModes === undefined || isRecord(value.attackModes)
      && typeof value.attackModes.single === 'boolean'
      && typeof value.attackModes.targeted === 'boolean'
      && typeof value.attackModes.burst === 'boolean')
    && isStringArray(value.mods)
    && (value.tags === undefined || isStringArray(value.tags))
    && (value.tagLabels === undefined || isTagLabelRecord(value.tagLabels))
    && (value.compatibleAmmo === undefined || isStringArray(value.compatibleAmmo))
    && (value.hasBlastRadius === undefined || typeof value.hasBlastRadius === 'boolean');
}

function isArmorRecord(value: unknown): value is Armor {
  if (!isRecord(value)) return false;
  const numericFields = [
    'dtNormal', 'dtLaser', 'dtFire', 'dtPlasma', 'dtExplosion',
    'drNormal', 'drLaser', 'drFire', 'drPlasma', 'drExplosion',
    'acBonus', 'weight',
  ];
  return typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.name === 'string'
    && (value.slot === 'body' || value.slot === 'helmet')
    && numericFields.every(field => isFiniteNumber(value[field]))
    && (value.value === undefined || isFiniteNumber(value.value) && Number.isSafeInteger(value.value)
      && value.value >= 0 && value.value <= 1_000_000_000)
    && typeof value.isCustom === 'boolean'
    && (value.tags === undefined || isStringArray(value.tags))
    && (value.tagLabels === undefined || isTagLabelRecord(value.tagLabels));
}

export function isBestiaryTemplateRecord(value: unknown): value is BestiaryTemplate {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.name === 'string'
    && typeof value.category === 'string'
    && (value.combatSoundProfileId === undefined
      || typeof value.combatSoundProfileId === 'string'
        && value.combatSoundProfileId.length > 0 && value.combatSoundProfileId.length <= 128)
    && (value.defaultLootTableId === undefined
      || value.defaultLootTableId === 'loot-raiders'
      || value.defaultLootTableId === 'loot-super-mutants'
      || value.defaultLootTableId === 'loot-ghouls')
    && (value.raceTags === undefined || isStringArray(value.raceTags))
    && hasFiniteNumbers(value.special, SPECIAL_KEYS)
    && hasFiniteNumbers(value.skills, SKILL_KEYS)
    && (value.portrait === undefined || isCatalogImageDataUri(value.portrait))
    && ['maxHp', 'armorClass', 'maxAP', 'sequence', 'radiationResistance', 'gasResistance', 'electricityResistance']
      .every(field => isFiniteNumber(value[field]));
}

function isInitiativeRecord(value: unknown): value is InitiativeEntry {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.name === 'string'
    && ['initiative', 'sequence', 'currentAP', 'maxAP', 'currentHp', 'maxHp', 'armorClass', 'tempAC']
      .every(field => isFiniteNumber(value[field]))
    && (value.position === 'standing' || value.position === 'crouching' || value.position === 'prone')
    && typeof value.hasActed === 'boolean'
    && typeof value.isActive === 'boolean';
}

function hasUniqueIds(items: readonly { id: string }[]): boolean {
  return new Set(items.map(item => item.id)).size === items.length;
}

function isCatalogPortraitMap(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || Object.keys(value).length > 500) return false;
  return Object.entries(value).every(([id, uri]) =>
    id.length > 0 && id.length <= 128 && isCatalogImageDataUri(uri));
}

function isCatalogPortraitSettingsMap(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || Object.keys(value).length > 500) return false;
  return Object.entries(value).every(([id, settings]) => {
    if (id.length === 0 || id.length > 128 || !isRecord(settings)
      || !['cover', 'contain'].includes(String(settings.portraitFit))
      || !isRecord(settings.portraitOffset)) return false;
    const { x, y } = settings.portraitOffset;
    return [x, y].every(coordinate =>
      typeof coordinate === 'number' && Number.isFinite(coordinate)
      && coordinate >= 0 && coordinate <= 1);
  });
}

function isCompletePortableCampaignState(value: unknown): value is CampaignStateSnapshot {
  if (!isRecord(value)
    || (value.tacticalBoard !== undefined && !isTacticalBoard(value.tacticalBoard))
    || (value.obstacleLibrary !== undefined && !isObstacleLibrary(value.obstacleLibrary))
    || (value.tacticalMaps !== undefined && !isTacticalMapCollection(value.tacticalMaps))
    || (value.campaignElapsedMinutes !== undefined
      && (!isFiniteNumber(value.campaignElapsedMinutes)
        || !Number.isInteger(value.campaignElapsedMinutes)
        || value.campaignElapsedMinutes < 0))
    || (value.vehicleMovesOnDriverTurn !== undefined && typeof value.vehicleMovesOnDriverTurn !== 'boolean')
    || !obstacleLibraryReferencesValidInCampaign(value.tacticalBoard, value.tacticalMaps, value.obstacleLibrary)
    || (value.activeTacticalMapId !== undefined
      && (typeof value.activeTacticalMapId !== 'string'
        || value.tacticalMaps === undefined
        || !isTacticalMapCollection(value.tacticalMaps)
        || !value.tacticalMaps.some(map => map.id === value.activeTacticalMapId)))
    || !Array.isArray(value.characters)
    || !Array.isArray(value.customWeapons)
    || !Array.isArray(value.customArmor)
    || !isCustomAmmoCatalog(value.customAmmo)
    || (value.ammoWeightProfiles !== undefined
      && (!isRecord(value.ammoWeightProfiles)
        || Object.keys(sanitizeAmmoWeightProfiles(value.ammoWeightProfiles)).length !== Object.keys(value.ammoWeightProfiles).length))
    || (value.customVehicles !== undefined && !Array.isArray(value.customVehicles))
    || (value.customConsumables !== undefined && !Array.isArray(value.customConsumables))
    || (value.customTools !== undefined && !Array.isArray(value.customTools))
    || (value.lootTables !== undefined && !Array.isArray(value.lootTables))
    || (value.lootTablesInitialized !== undefined && typeof value.lootTablesInitialized !== 'boolean')
    || (value.customCurrencies !== undefined
      && (!Array.isArray(value.customCurrencies)
        || JSON.stringify(normalizeCampaignCurrencies(value.customCurrencies)) !== JSON.stringify(value.customCurrencies)))
    || !portableMerchantShopsValid(value)
    || (value.pendingLoot !== undefined
      && (!Array.isArray(value.pendingLoot) || value.pendingLoot.length > 100 || !value.pendingLoot.every(isCampaignLootBatch)))
    || (value.lootedEnemyIds !== undefined
      && (!isStringArray(value.lootedEnemyIds) || new Set(value.lootedEnemyIds).size !== value.lootedEnemyIds.length))
    || (value.encounterTables !== undefined && !Array.isArray(value.encounterTables))
    || (value.campaignMaps !== undefined && !Array.isArray(value.campaignMaps))
    || (value.encounterPresets !== undefined
      && (!Array.isArray(value.encounterPresets)
        || !value.encounterPresets.every(isEncounterPreset)))
    || (value.radioStations !== undefined && !Array.isArray(value.radioStations))
    || (value.combatLogEntries !== undefined
      && (!Array.isArray(value.combatLogEntries) || !value.combatLogEntries.every(isCombatLogEntryRecord)))
    || (value.pendingVehicleTreadCrashes !== undefined
      && !Array.isArray(value.pendingVehicleTreadCrashes))
    || !isValidAreaProfileRangeOverrides(value.areaProfileRangeOverrides)
    || !isCatalogPortraitMap(value.bestiaryPortraits)
    || !isCatalogPortraitMap(value.vehicleCatalogPortraits)
    || !isCatalogPortraitSettingsMap(value.bestiaryPortraitSettings)
    || !isCatalogPortraitSettingsMap(value.vehicleCatalogPortraitSettings)
    || !Array.isArray(value.customBestiaryTemplates)
    || (value.builtInBestiaryOverrides !== undefined && !Array.isArray(value.builtInBestiaryOverrides))
    || (value.removedBuiltInBestiaryTemplateIds !== undefined && !isStringArray(value.removedBuiltInBestiaryTemplateIds))
    || (value.customWeaponMods !== undefined && !Array.isArray(value.customWeaponMods))
    || (value.customPerks !== undefined && !Array.isArray(value.customPerks))
    || (value.deletedCustomPerks !== undefined && !Array.isArray(value.deletedCustomPerks))
    || (value.customCombatVoiceProfiles !== undefined
      && !isCustomCombatVoiceProfileCollection(value.customCombatVoiceProfiles))
    || (value.customCombatWeaponSoundProfiles !== undefined
      && !isCustomCombatWeaponSoundProfileCollection(value.customCombatWeaponSoundProfiles))
    || (value.campaignRuleTags !== undefined && !Array.isArray(value.campaignRuleTags))
    || (value.campaignChemTags !== undefined && !Array.isArray(value.campaignChemTags))
    || (value.campaignStatuses !== undefined && !Array.isArray(value.campaignStatuses))
    || (value.customRaces !== undefined && !Array.isArray(value.customRaces))
    || (value.campaignRaceTags !== undefined && !Array.isArray(value.campaignRaceTags))
    || !Array.isArray(value.initiativeEntries)) return false;
  if (!value.characters.every(isCharacterRecord)
    || !hasValidVehicleCrewMountAssignments(value.characters)
    || !value.customWeapons.every(isWeaponRecord)
    || !value.customArmor.every(isArmorRecord)
    || !((value.customVehicles ?? []) as unknown[]).every(isVehicleProfileRecord)
    || !((value.customConsumables ?? []) as unknown[]).every(isCustomConsumableRecord)
    || !((value.customTools ?? []) as unknown[]).every(isCustomToolProfile)
    || !((value.lootTables ?? []) as unknown[]).every(validCampaignTable)
    || !((value.encounterTables ?? []) as unknown[]).every(validCampaignTable)
    || !((value.campaignMaps ?? []) as unknown[]).every(validCampaignMap)
    || !((value.encounterPresets ?? []) as unknown[]).every(isEncounterPreset)
    || !((value.radioStations ?? []) as unknown[]).every(isRadioStationRecord)
    || !value.customBestiaryTemplates.every(isBestiaryTemplateRecord)
    || !((value.builtInBestiaryOverrides ?? []) as unknown[]).every(isBestiaryTemplateRecord)
    || !((value.customWeaponMods ?? []) as unknown[]).every(validateCustomWeaponMod)
    || !((value.customPerks ?? []) as unknown[]).every(validateCustomPerk)
    || !((value.deletedCustomPerks ?? []) as unknown[]).every(validateCustomPerk)
    || !((value.customCombatVoiceProfiles ?? []) as unknown[]).every(isCustomCombatVoiceProfile)
    || !((value.customCombatWeaponSoundProfiles ?? []) as unknown[])
      .every(isCustomCombatWeaponSoundProfile)
    || !((value.customRaces ?? []) as unknown[]).every(validateCustomRace)
    || !((value.campaignRaceTags ?? []) as unknown[]).every(tag => isRecord(tag)
      && typeof tag.id === 'string' && !!tag.id
      && typeof tag.label === 'string' && !!tag.label.trim())
    || !((value.campaignRuleTags ?? []) as unknown[]).every(tag => {
      if (!isRecord(tag)) return false;
      return typeof tag.id === 'string' && typeof tag.label === 'string'
        && ['weapon', 'armor', 'both'].includes(tag.appliesTo as string)
        && (tag.description === undefined || typeof tag.description === 'string')
        && (tag.retired === undefined || typeof tag.retired === 'boolean');
    })
    || !((value.campaignChemTags ?? []) as unknown[]).every(tag => isRecord(tag)
      && typeof tag.id === 'string' && !!tag.id.trim()
      && typeof tag.label === 'string' && !!tag.label.trim()
      && isStringArray(tag.chemIds)
      && (tag.chemLabels === undefined || isTagLabelRecord(tag.chemLabels))
      && (tag.retired === undefined || typeof tag.retired === 'boolean'))
    || !((value.campaignStatuses ?? []) as unknown[]).every(isCampaignStatusDefinition)
    || !value.initiativeEntries.every(isInitiativeRecord)) return false;
  return hasUniqueIds(value.characters)
    && hasUniqueIds(value.customWeapons)
    && hasUniqueIds(value.customArmor)
    && hasUniqueIds((value.customVehicles ?? []) as VehicleProfile[])
    && hasUniqueIds((value.customConsumables ?? []) as CustomConsumable[])
    && hasUniqueIds((value.customTools ?? []) as CustomToolProfile[])
    && hasUniqueIds((value.customCurrencies ?? []) as CampaignCurrency[])
    && hasUniqueIds((value.merchantShops ?? []) as CampaignMerchantShop[])
    && hasUniqueIds((value.lootTables ?? []) as CampaignTable[])
    && hasUniqueIds((value.encounterTables ?? []) as CampaignTable[])
    && hasUniqueIds((value.campaignMaps ?? []) as CampaignMap[])
    && hasUniqueIds((value.encounterPresets ?? []) as EncounterPreset[])
    && hasUniqueIds((value.radioStations ?? []) as RadioStation[])
    && hasUniqueIds(value.customBestiaryTemplates)
    && hasUniqueIds((value.builtInBestiaryOverrides ?? []) as BestiaryTemplate[])
    && new Set(value.removedBuiltInBestiaryTemplateIds ?? []).size === (value.removedBuiltInBestiaryTemplateIds ?? []).length
    && hasUniqueIds((value.customWeaponMods ?? []) as CustomWeaponMod[])
    && hasUniqueIds((value.customPerks ?? []) as CustomPerkDefinition[])
    && hasUniqueIds((value.deletedCustomPerks ?? []) as CustomPerkDefinition[])
    && new Set([
      ...((value.customPerks ?? []) as CustomPerkDefinition[]).map(perk => perk.id),
      ...((value.deletedCustomPerks ?? []) as CustomPerkDefinition[]).map(perk => perk.id),
    ]).size === ((value.customPerks ?? []) as CustomPerkDefinition[]).length
      + ((value.deletedCustomPerks ?? []) as CustomPerkDefinition[]).length
    && hasUniqueIds((value.customCombatVoiceProfiles ?? []) as CustomCombatVoiceProfile[])
    && hasUniqueIds((value.customCombatWeaponSoundProfiles ?? []) as CustomCombatWeaponSoundProfile[])
    && hasUniqueIds((value.campaignRuleTags ?? []) as CampaignRuleTag[])
    && hasUniqueIds((value.campaignChemTags ?? []) as CampaignChemTag[])
    && hasUniqueIds((value.campaignStatuses ?? []) as CampaignStatusDefinition[])
    && hasUniqueIds((value.customRaces ?? []) as CustomRaceDefinition[])
    && hasUniqueIds((value.campaignRaceTags ?? []) as CampaignRaceTag[])
    && hasUniqueIds(value.initiativeEntries)
    && isFiniteNumber(value.currentRound)
    && typeof value.combatActive === 'boolean'
    && (value.activeEntryId === null || typeof value.activeEntryId === 'string')
    && (value.visualTheme === undefined || value.visualTheme === 'western' || value.visualTheme === 'eastern')
    && (value.systemSoundsEnabled === undefined || typeof value.systemSoundsEnabled === 'boolean')
    && (value.combatSoundsEnabled === undefined || typeof value.combatSoundsEnabled === 'boolean')
    && (value.combatVoiceVolume === undefined
      || (typeof value.combatVoiceVolume === 'number' && Number.isFinite(value.combatVoiceVolume) && value.combatVoiceVolume >= 0 && value.combatVoiceVolume <= 1))
    && (value.combatEffectsVolume === undefined
      || (typeof value.combatEffectsVolume === 'number' && Number.isFinite(value.combatEffectsVolume) && value.combatEffectsVolume >= 0 && value.combatEffectsVolume <= 1))
    && (value.combatSoundsVolume === undefined
      || (typeof value.combatSoundsVolume === 'number' && Number.isFinite(value.combatSoundsVolume) && value.combatSoundsVolume >= 0 && value.combatSoundsVolume <= 1))
    && (value.musicEnabled === undefined || typeof value.musicEnabled === 'boolean')
    && (value.musicVolume === undefined
      || (typeof value.musicVolume === 'number' && Number.isFinite(value.musicVolume) && value.musicVolume >= 0 && value.musicVolume <= 1))
    && (value.radioStations === undefined
      || (Array.isArray(value.radioStations)
        && value.radioStations.every(isRadioStationRecord)))
    && (value.activeRadioStationId === undefined
      || value.activeRadioStationId === null
      || (typeof value.activeRadioStationId === 'string'
        && (!Array.isArray(value.radioStations)
          || value.radioStations.some(station => isRadioStationRecord(station) && station.id === value.activeRadioStationId))))
    && (value.mutantGhoulRadiationRules === undefined || typeof value.mutantGhoulRadiationRules === 'boolean')
    && (value.missingExplosiveBlastZoneHouseRule === undefined
      || typeof value.missingExplosiveBlastZoneHouseRule === 'boolean')
    && (value.ghoulRadiationHealingOption === undefined
      || value.ghoulRadiationHealingOption === 1
      || value.ghoulRadiationHealingOption === 2
      || value.ghoulRadiationHealingOption === 3
      || value.ghoulRadiationHealingOption === 4);
}

function isCompletePortableCharacterBundle(value: unknown): value is PortableCharacterBundle {
  if (!isRecord(value)
    || !isCharacterRecord(value.character)
    || !Array.isArray(value.customWeapons)
    || !Array.isArray(value.customArmor)
    || (value.customCombatWeaponSoundProfiles !== undefined
      && !isCustomCombatWeaponSoundProfileCollection(value.customCombatWeaponSoundProfiles))
    || (value.campaignRaceTags !== undefined && !Array.isArray(value.campaignRaceTags))
    || !Array.isArray(value.assets)) return false;
  return value.customWeapons.every(item => isWeaponRecord(item) && item.isCustom)
    && value.customArmor.every(item => isArmorRecord(item) && item.isCustom)
    && ((value.customCombatWeaponSoundProfiles ?? []) as CustomCombatWeaponSoundProfile[])
      .every(profile => (value.customWeapons as unknown[]).some((weapon: unknown) =>
        isRecord(weapon) && weapon.combatSoundProfileId === profile.id))
    && (value.customAmmo === undefined || isCustomAmmoCatalog(value.customAmmo))
    && hasUniqueIds(value.customWeapons)
    && hasUniqueIds(value.customArmor)
    && ((value.campaignRaceTags ?? []) as unknown[]).every(tag => isRecord(tag)
      && typeof tag.id === 'string' && !!tag.id
      && typeof tag.label === 'string' && !!tag.label.trim())
    && hasUniqueIds((value.campaignRaceTags ?? []) as CampaignRaceTag[]);
}

function isCompletePortableEquipmentBundle(value: unknown): value is PortableEquipmentBundle {
  if (!isRecord(value)
    || (value.equipmentType !== 'weapon' && value.equipmentType !== 'armor')
    || !isRecord(value.item)
    || value.item.isCustom !== true) return false;
  const soundProfile = value.customCombatWeaponSoundProfile;
  if (soundProfile !== undefined
    && (value.equipmentType !== 'weapon'
      || !isCustomCombatWeaponSoundProfile(soundProfile)
      || !isCustomCombatWeaponSoundProfileCollection([soundProfile])
      || soundProfile.id !== value.item.combatSoundProfileId)) return false;
  return value.equipmentType === 'weapon'
    ? isWeaponRecord(value.item)
    : isArmorRecord(value.item);
}

function isCompletePortableVehicleBundle(value: unknown): value is PortableVehicleBundle {
  if (!isRecord(value)
    || value.kind !== 'vehicle'
    || !isVehicleProfileRecord(value.vehicle)
    || value.vehicle.isCustom !== true
    || !Array.isArray(value.assets)) return false;
  const customWeapons = value.customWeapons;
  return (customWeapons === undefined
      || Array.isArray(customWeapons)
        && customWeapons.every(item => isWeaponRecord(item) && item.isCustom)
        && hasUniqueIds(customWeapons));
}

function isPortablePortraitAsset(value: unknown): value is PortablePortraitAsset {
  const bytes = isRecord(value) && typeof value.base64 === 'string'
    ? decodedBase64Bytes(value.base64)
    : null;
  return isRecord(value)
    && (value.kind === 'character-portrait'
      ? typeof value.characterId === 'string' && value.characterId.length > 0
      : value.kind === 'vehicle-portrait'
        ? typeof value.vehicleId === 'string' && value.vehicleId.length > 0
        : false)
    && isImageMimeType(value.mimeType)
    && typeof value.base64 === 'string'
    && bytes !== null
    && bytes <= MAX_PORTRAIT_BYTES;
}

function parseIndividualFileValue(parsed: unknown): IndividualFileParseResult {
  if (!isRecord(parsed)
    || parsed.format !== PORTABLE_EXPORT_FORMAT
    || parsed.version !== PORTABLE_EXPORT_VERSION) {
    return { ok: false, error: 'The selected file is not an individual Fallout PnP export.' };
  }

  if (parsed.kind === 'character') {
    const sanitized = {
      ...parsed,
      customWeapons: Array.isArray(parsed.customWeapons)
        ? parsed.customWeapons.map(sanitizeEquipmentTags)
        : parsed.customWeapons,
      customArmor: Array.isArray(parsed.customArmor)
        ? parsed.customArmor.map(sanitizeEquipmentTags)
        : parsed.customArmor,
    };
    if (!isCompletePortableCharacterBundle(sanitized)) {
      return { ok: false, error: 'The character export is incomplete or damaged.' };
    }
    const validAssets: PortablePortraitAsset[] = [];
    let ignoredAssets = 0;
    for (const candidate of sanitized.assets) {
      if (
        !isPortablePortraitAsset(candidate)
        || candidate.kind !== 'character-portrait'
        || candidate.characterId !== sanitized.character.id
        || validAssets.length > 0
      ) {
        ignoredAssets += 1;
        continue;
      }
      validAssets.push(candidate);
    }
    return {
      ok: true,
      kind: 'character',
      ignoredAssets,
      bundle: {
        format: PORTABLE_EXPORT_FORMAT,
        version: PORTABLE_EXPORT_VERSION,
        kind: 'character',
        character: characterForBundle(sanitized.character),
        customWeapons: sanitized.customWeapons,
        customArmor: sanitized.customArmor,
        customAmmo: Array.isArray(sanitized.customAmmo) ? sanitized.customAmmo as AmmoType[] : [],
        customCombatWeaponSoundProfiles: Array.isArray(sanitized.customCombatWeaponSoundProfiles)
          ? sanitized.customCombatWeaponSoundProfiles as CustomCombatWeaponSoundProfile[]
          : [],
        campaignRaceTags: sanitized.campaignRaceTags ?? [],
        assets: validAssets,
      },
    };
  }

  if (parsed.kind === 'equipment') {
    const sanitized = {
      ...parsed,
      item: sanitizeEquipmentTags(parsed.item),
    };
    if (!isCompletePortableEquipmentBundle(sanitized)) {
      return { ok: false, error: 'The equipment export is incomplete, damaged, or not custom equipment.' };
    }
    return {
      ok: true,
      kind: 'equipment',
      bundle: {
        format: PORTABLE_EXPORT_FORMAT,
        version: PORTABLE_EXPORT_VERSION,
        kind: 'equipment',
        equipmentType: sanitized.equipmentType,
        item: sanitized.item,
        ...(sanitized.customCombatWeaponSoundProfile
          ? { customCombatWeaponSoundProfile: sanitized.customCombatWeaponSoundProfile }
          : {}),
      },
    };
  }

  if (parsed.kind === 'vehicle') {
    const sanitized = {
      ...parsed,
      customWeapons: Array.isArray(parsed.customWeapons)
        ? parsed.customWeapons.map(sanitizeEquipmentTags)
        : parsed.customWeapons,
    };
    if (!isCompletePortableVehicleBundle(sanitized)) {
      return { ok: false, error: 'The vehicle export is incomplete, damaged, or not a custom vehicle.' };
    }
    const validAssets: VehiclePortraitAsset[] = [];
    let ignoredAssets = 0;
    for (const candidate of sanitized.assets) {
      if (
        !isPortablePortraitAsset(candidate)
        || candidate.kind !== 'vehicle-portrait'
        || candidate.vehicleId !== sanitized.vehicle.id
        || validAssets.length > 0
      ) {
        ignoredAssets += 1;
        continue;
      }
      validAssets.push(candidate);
    }
    return {
      ok: true,
      kind: 'vehicle',
      ignoredAssets,
      bundle: {
        format: PORTABLE_EXPORT_FORMAT,
        version: PORTABLE_EXPORT_VERSION,
        kind: 'vehicle',
        vehicle: vehicleForBundle(sanitized.vehicle),
        customWeapons: sanitized.customWeapons ?? [],
        assets: validAssets,
      },
    };
  }

  return { ok: false, error: 'The selected file is not an individual Fallout PnP export.' };
}

export function parseIndividualFile(json: string): IndividualFileParseResult {
  try {
    return parseIndividualFileValue(JSON.parse(json));
  } catch {
    return { ok: false, error: 'The selected file is not valid JSON.' };
  }
}

function parseCampaignFileValue(parsed: unknown): CampaignParseResult {
  if (!isRecord(parsed)) {
    return { ok: false, error: 'The selected file does not contain campaign data.' };
  }

  if (parsed.format !== PORTABLE_EXPORT_FORMAT) {
    const legacyState = sanitizeCampaignState(parsed);
    return isCampaignState(legacyState)
      ? { ok: true, source: 'legacy', state: legacyState }
      : { ok: false, error: 'The selected file is not a campaign export.' };
  }
  if (parsed.version !== PORTABLE_EXPORT_VERSION) {
    return { ok: false, error: `Campaign export version ${String(parsed.version)} is not supported.` };
  }
  if (parsed.kind !== 'campaign') {
    return { ok: false, error: 'Choose a campaign export rather than an individual asset file.' };
  }
  const campaignState = sanitizeCampaignState(parsed.state);
  if (!isCompletePortableCampaignState(campaignState) || !Array.isArray(parsed.assets)) {
    return { ok: false, error: 'The campaign export is incomplete or damaged.' };
  }
  const recoveredGear = recoverMissingCustomGearTagLabels(
    campaignState.customWeapons,
    campaignState.customArmor,
    campaignState.customWeaponMods,
    campaignState.customPerks,
    campaignState.deletedCustomPerks,
    campaignState.campaignRuleTags,
  );
  const stateWithRecoveredGear = {
    ...campaignState,
    customWeapons: recoveredGear.weapons,
    customArmor: recoveredGear.armor,
  };

  const characterIds = new Set(campaignState.characters.map(character => character.id));
  const vehicleIds = new Set(((campaignState.customVehicles ?? []) as VehicleProfile[]).map(vehicle => vehicle.id));
  const embeddedAssetIds = new Set<string>();
  const validAssets: PortablePortraitAsset[] = [];
  let ignoredAssets = 0;
  let totalBytes = 0;
  for (const candidate of parsed.assets) {
    if (!isPortablePortraitAsset(candidate)) {
      ignoredAssets += 1;
      continue;
    }
    const isCharacterAsset = candidate.kind === 'character-portrait';
    const id = isCharacterAsset ? candidate.characterId : candidate.vehicleId;
    const assetKey = `${candidate.kind}:${id}`;
    if ((isCharacterAsset ? !characterIds.has(id) : !vehicleIds.has(id)) || embeddedAssetIds.has(assetKey)) {
      ignoredAssets += 1;
      continue;
    }
    const bytes = decodedBase64Bytes(candidate.base64)!;
    if (totalBytes + bytes > MAX_CAMPAIGN_PORTRAIT_BYTES) {
      return { ok: false, error: 'The campaign contains too much portrait data to import safely.' };
    }
    validAssets.push(candidate);
    embeddedAssetIds.add(assetKey);
    totalBytes += bytes;
  }

  return {
    ok: true,
    source: 'portable',
    bundle: {
      format: PORTABLE_EXPORT_FORMAT,
      version: PORTABLE_EXPORT_VERSION,
      kind: 'campaign',
      state: {
        ...stateWithRecoveredGear,
        ...(campaignState.ammoWeightProfiles !== undefined
          ? { ammoWeightProfiles: sanitizeAmmoWeightProfiles(campaignState.ammoWeightProfiles) }
          : {}),
        characters: campaignState.characters.map(character => characterForBundle(character)),
        customVehicles: (campaignState.customVehicles ?? []).map(vehicleForBundle),
      },
      assets: validAssets,
    },
    ignoredAssets,
  };
}

export function parseCampaignFile(json: string): CampaignParseResult {
  try {
    return parseCampaignFileValue(JSON.parse(json));
  } catch {
    return { ok: false, error: 'The selected file is not valid JSON.' };
  }
}

const LARGE_CAMPAIGN_PARSE_WORKER_THRESHOLD = 256 * 1024;

function parseJsonInBrowserWorker(json: string): Promise<unknown> | null {
  if (typeof window === 'undefined'
    || typeof Worker === 'undefined'
    || typeof Blob === 'undefined'
    || typeof URL === 'undefined'
    || typeof URL.createObjectURL !== 'function') return null;

  const workerSource = `
    self.onmessage = event => {
      try {
        self.postMessage({ ok: true, value: JSON.parse(event.data) });
      } catch {
        self.postMessage({ ok: false });
      }
    };
  `;
  const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  let worker: Worker;
  try {
    worker = new Worker(workerUrl);
  } catch {
    URL.revokeObjectURL(workerUrl);
    return null;
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
    };
    worker.onmessage = event => {
      cleanup();
      if (event.data?.ok) resolve(event.data.value);
      else reject(new SyntaxError('Invalid JSON'));
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Campaign parsing worker failed.'));
    };
    try {
      worker.postMessage(json);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

async function parseJsonForLargeFile(
  json: string,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  if (json.length >= LARGE_CAMPAIGN_PARSE_WORKER_THRESHOLD) {
    const workerParse = parseJsonInBrowserWorker(json);
    if (workerParse) {
      try {
        return { ok: true, value: await workerParse };
      } catch (error) {
        if (error instanceof SyntaxError) return { ok: false };
      }
    }
  }
  try {
    return { ok: true, value: JSON.parse(json) };
  } catch {
    return { ok: false };
  }
}

export async function parseIndividualFileAsync(json: string): Promise<IndividualFileParseResult> {
  const parsed = await parseJsonForLargeFile(json);
  if (!parsed.ok) return { ok: false, error: 'The selected file is not valid JSON.' };
  await yieldToUi();
  try {
    return parseIndividualFileValue(parsed.value);
  } catch {
    return { ok: false, error: 'The selected file is not an individual Fallout PnP export.' };
  }
}

export async function parseCampaignFileAsync(
  json: string,
  onProgress?: (message: string) => void,
): Promise<CampaignParseResult> {
  onProgress?.('Checking campaign file…');
  if (json.length >= LARGE_CAMPAIGN_PARSE_WORKER_THRESHOLD && typeof Worker !== 'undefined') {
    onProgress?.('Reading large campaign file…');
  }
  const jsonParse = await parseJsonForLargeFile(json);
  if (!jsonParse.ok) return { ok: false, error: 'The selected file is not valid JSON.' };

  onProgress?.('Checking campaign structure…');
  await yieldToUi();
  try {
    return parseCampaignFileValue(jsonParse.value);
  } catch {
    return { ok: false, error: 'The selected file is not a campaign export.' };
  }
}

export async function withParsedCampaignFile<TResult>(
  json: string,
  commit: (parsed: Extract<CampaignParseResult, { ok: true }>) => TResult | Promise<TResult>,
  onProgress?: (message: string) => void,
): Promise<{ ok: false; error: string } | { ok: true; result: TResult }> {
  const parsed = await parseCampaignFileAsync(json, onProgress);
  if (!parsed.ok) return parsed;
  return { ok: true, result: await commit(parsed) };
}

export async function withParsedIndividualFile<TResult>(
  json: string,
  commit: (parsed: Extract<IndividualFileParseResult, { ok: true }>) => TResult | Promise<TResult>,
): Promise<{ ok: false; error: string } | { ok: true; result: TResult }> {
  const parsed = await parseIndividualFileAsync(json);
  if (!parsed.ok) return parsed;
  return { ok: true, result: await commit(parsed) };
}

export async function restoreCharacterPortrait(
  bundle: PortableCharacterBundle,
  materialize: (asset: PortablePortraitAsset) => Promise<string>,
): Promise<{ character: Character; restored: number; failed: number }> {
  const asset = bundle.assets[0];
  if (!asset || asset.kind !== 'character-portrait') return { character: bundle.character, restored: 0, failed: 0 };
  try {
    const portrait = await materialize(asset);
    if (!portrait) throw new Error('Portrait materializer returned an empty URI');
    return {
      character: {
        ...bundle.character,
        portrait,
        ...(bundle.character.vehicle ? { vehicle: { ...bundle.character.vehicle, portrait } } : {}),
      },
      restored: 1,
      failed: 0,
    };
  } catch {
    return { character: bundle.character, restored: 0, failed: 1 };
  }
}

export async function restoreVehiclePortrait(
  bundle: PortableVehicleBundle,
  materialize: (asset: PortablePortraitAsset) => Promise<string>,
): Promise<{ vehicle: VehicleProfile; restored: number; failed: number }> {
  const asset = bundle.assets[0];
  if (!asset || asset.kind !== 'vehicle-portrait') return { vehicle: bundle.vehicle, restored: 0, failed: 0 };
  try {
    const portrait = await materialize(asset);
    if (!portrait) throw new Error('Portrait materializer returned an empty URI');
    return { vehicle: { ...bundle.vehicle, portrait }, restored: 1, failed: 0 };
  } catch {
    return { vehicle: bundle.vehicle, restored: 0, failed: 1 };
  }
}

export async function restoreCampaignPortraits(
  bundle: PortableCampaignBundle,
  materialize: (asset: PortablePortraitAsset) => Promise<string>,
  onProgress?: (progress: CampaignRestoreProgress) => void,
): Promise<{
  state: CampaignStateSnapshot;
  restored: number;
  failed: number;
  failures: CampaignPortraitRestoreFailure[];
}> {
  const assetsByCharacter = new Map<string, PortablePortraitAsset>();
  const assetsByVehicle = new Map<string, PortablePortraitAsset>();
  for (const asset of bundle.assets) {
    if (asset.kind === 'character-portrait') {
      if (!assetsByCharacter.has(asset.characterId)) assetsByCharacter.set(asset.characterId, asset);
    } else if (!assetsByVehicle.has(asset.vehicleId)) {
      assetsByVehicle.set(asset.vehicleId, asset);
    }
  }

  let restored = 0;
  let failed = 0;
  const failures: CampaignPortraitRestoreFailure[] = [];
  const total = bundle.assets.length;
  let completed = 0;
  const characters: Character[] = [];
  for (const character of bundle.state.characters) {
    const asset = assetsByCharacter.get(character.id);
    if (!asset) {
      characters.push(character);
      continue;
    }
    if (onProgress) {
      onProgress({ stage: 'portraits', completed, total });
      await yieldToUi();
    }
    try {
      const portrait = await materialize(asset);
      if (!portrait) throw new Error('Portrait materializer returned an empty URI');
      restored += 1;
      characters.push({
        ...character,
        portrait,
        ...(character.vehicle ? { vehicle: { ...character.vehicle, portrait } } : {}),
      });
    } catch {
      failed += 1;
      failures.push({ kind: 'character', name: character.name.trim() || 'Unnamed character' });
      characters.push(character);
    }
    completed += 1;
    onProgress?.({ stage: 'portraits', completed, total });
  }

  const customVehicles: VehicleProfile[] = [];
  for (const vehicle of bundle.state.customVehicles ?? []) {
    const asset = assetsByVehicle.get(vehicle.id);
    if (!asset) {
      customVehicles.push(vehicle);
      continue;
    }
    if (onProgress) {
      onProgress({ stage: 'portraits', completed, total });
      await yieldToUi();
    }
    try {
      const portrait = await materialize(asset);
      if (!portrait) throw new Error('Portrait materializer returned an empty URI');
      restored += 1;
      customVehicles.push({ ...vehicle, portrait });
    } catch {
      failed += 1;
      failures.push({ kind: 'vehicle', name: vehicle.name.trim() || 'Unnamed vehicle' });
      customVehicles.push(vehicle);
    }
    completed += 1;
    onProgress?.({ stage: 'portraits', completed, total });
  }

  return {
    state: { ...bundle.state, characters, customVehicles },
    restored,
    failed,
    failures,
  };
}

export async function restoreAndCommitCampaign<T extends { ok: boolean }>(
  bundle: PortableCampaignBundle,
  materialize: (asset: PortablePortraitAsset) => Promise<string>,
  commit: (state: CampaignStateSnapshot) => Promise<T>,
  cleanup: () => void,
  restoreFailure: (failures: readonly CampaignPortraitRestoreFailure[]) => T,
  onProgress?: (progress: CampaignRestoreProgress) => void,
  options: { allowPartialRestore?: boolean } = {},
): Promise<{
  restoration: Awaited<ReturnType<typeof restoreCampaignPortraits>>;
  result: T;
}> {
  const restoration = await restoreCampaignPortraits(bundle, materialize, onProgress);
  if (restoration.failed > 0 && !options.allowPartialRestore) {
    cleanup();
    return { restoration, result: restoreFailure(restoration.failures) };
  }

  let result: T;
  try {
    onProgress?.({ stage: 'commit', completed: restoration.restored, total: bundle.assets.length });
    if (onProgress) await yieldToUi();
    result = await commit(restoration.state);
  } catch (error) {
    cleanup();
    throw error;
  }
  if (!result.ok) cleanup();
  return { restoration, result };
}
