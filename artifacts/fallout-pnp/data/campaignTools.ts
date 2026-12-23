import type {
  CampaignMap,
  CampaignMapMarkerIcon,
  CampaignTable,
} from '@/context/types';
import { normalizeGoogleMapData } from './googleMyMaps.ts';

export const MAX_CAMPAIGN_MAP_IMAGE_URI_LENGTH = 8_000_000;
export const MAX_CAMPAIGN_MAP_MARKER_ICONS = 24;
export const MAX_CAMPAIGN_MAP_MARKER_ICON_URI_LENGTH = 500_000;
export const MAX_CAMPAIGN_TOOL_ITEMS = 200;
const MAX_TABLE_QUANTITY = 200;

export interface CampaignTableRollResult {
  entryId: string;
  name: string;
  description: string;
  quantity: number;
  itemType?: CampaignTable['entries'][number]['itemType'];
  itemId?: string;
}

export interface CampaignMapExportFile {
  filename: string;
  json: string;
}

export type CampaignMapImportResult =
  | { ok: true; map: CampaignMap }
  | { ok: false; reason: 'file-too-large' | 'invalid-json' | 'unsupported-format' | 'unsupported-version' | 'invalid-map' };

export const MAX_CAMPAIGN_MAP_IMPORT_JSON_LENGTH =
  MAX_CAMPAIGN_MAP_IMAGE_URI_LENGTH
  + 6_000_000
  + MAX_CAMPAIGN_MAP_MARKER_ICONS * MAX_CAMPAIGN_MAP_MARKER_ICON_URI_LENGTH
  + 1_000_000;

export function createCampaignMapExport(map: CampaignMap): CampaignMapExportFile {
  const filename = `${map.name.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'campaign-map'}.json`;
  return {
    filename,
    json: JSON.stringify({ format: 'fallout-pnp-map', version: 1, map }, null, 2),
  };
}

export function parseCampaignMapImport(json: string): CampaignMapImportResult {
  if (json.length > MAX_CAMPAIGN_MAP_IMPORT_JSON_LENGTH) return { ok: false, reason: 'file-too-large' };

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'unsupported-format' };
  }

  const file = value as Record<string, unknown>;
  if (file.format !== 'fallout-pnp-map') return { ok: false, reason: 'unsupported-format' };
  if (file.version !== 1) return { ok: false, reason: 'unsupported-version' };
  if (!validCampaignMap(file.map)) return { ok: false, reason: 'invalid-map' };

  const map = normalizeCampaignMap(file.map);
  return map ? { ok: true, map } : { ok: false, reason: 'invalid-map' };
}

export function findDuplicateCampaignMap(
  importedMap: CampaignMap,
  campaignMaps: readonly CampaignMap[],
): CampaignMap | undefined {
  return campaignMaps.find(map => map.id === importedMap.id);
}

export function createCampaignMapCopy(
  importedMap: CampaignMap,
  name: string,
  copyId: string,
): CampaignMap {
  return { ...importedMap, id: copyId, name: name.trim().slice(0, 120) };
}

export function replaceCampaignMap(
  importedMap: CampaignMap,
  campaignMaps: readonly CampaignMap[],
): CampaignMap[] | undefined {
  const index = campaignMaps.findIndex(map => map.id === importedMap.id);
  if (index < 0) return undefined;
  return campaignMaps.map((map, mapIndex) => mapIndex === index ? importedMap : map);
}

export async function exportCampaignMap(
  map: CampaignMap,
  platform: 'web' | 'native',
  handlers: {
    download: (file: CampaignMapExportFile) => void | Promise<void>;
    share: (file: CampaignMapExportFile) => void | Promise<void>;
  },
): Promise<void> {
  const file = createCampaignMapExport(map);
  await (platform === 'web' ? handlers.download : handlers.share)(file);
}

export function normalizeCampaignTable(value: unknown): CampaignTable | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const table = value as Partial<CampaignTable>;
  if (typeof table.id !== 'string' || !table.id || typeof table.name !== 'string') return null;
  const entries = Array.isArray(table.entries) ? table.entries.slice(0, MAX_CAMPAIGN_TOOL_ITEMS) : [];
  const rollCountMin = normalizePositiveInteger(table.rollCountMin, 1);
  const rollCountMax = Math.max(rollCountMin, normalizePositiveInteger(table.rollCountMax, rollCountMin));
  return {
    id: table.id.slice(0, 128),
    name: table.name.slice(0, 120),
    description: typeof table.description === 'string' ? table.description.slice(0, 2000) : '',
    rollCountMin,
    rollCountMax,
    ...(table.lootSettings && typeof table.lootSettings === 'object' ? {
      lootSettings: normalizeLootSettings(table.lootSettings),
    } : {}),
    entries: entries.flatMap((entry, index) => {
      if (!entry || typeof entry !== 'object') return [];
      const item = entry as CampaignTable['entries'][number];
      if (typeof item.id !== 'string' || typeof item.name !== 'string') return [];
      const itemType = ['weapon', 'armor', 'ammo', 'consumable', 'tool', 'currency', 'caps'].includes(item.itemType ?? '')
        ? item.itemType
        : undefined;
      const quantityLimit = itemType === 'caps' ? 1_000_000 : MAX_TABLE_QUANTITY;
      const quantityMin = normalizePositiveInteger(item.quantityMin, 1, quantityLimit);
      return [{
        id: item.id.slice(0, 128) || `entry-${index}`,
        name: item.name.slice(0, 120),
        description: typeof item.description === 'string' ? item.description.slice(0, 2000) : '',
        weight: typeof item.weight === 'number' && Number.isFinite(item.weight)
          ? Math.min(1_000_000, Math.max(1, Math.floor(item.weight)))
          : 1,
        quantityMin,
        quantityMax: Math.max(quantityMin, normalizePositiveInteger(item.quantityMax, quantityMin, quantityLimit)),
        ...(itemType ? { itemType } : {}),
        ...(typeof item.itemId === 'string' && item.itemId.length <= 128 ? { itemId: item.itemId } : {}),
      }];
    }),
  };
}

function normalizePositiveInteger(value: unknown, fallback: number, maximum = MAX_TABLE_QUANTITY): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(1, Math.floor(value)))
    : fallback;
}

function normalizeLootSettings(value: NonNullable<CampaignTable['lootSettings']>): NonNullable<CampaignTable['lootSettings']> {
  const minCondition = normalizePositiveInteger(value.conditionMinPercent, 25, 100);
  const maxCondition = Math.max(minCondition, normalizePositiveInteger(value.conditionMaxPercent, 85, 100));
  const capsMin = normalizeNonNegativeInteger(value.capsMin, 0, 1_000_000);
  const capsMax = Math.max(capsMin, normalizeNonNegativeInteger(value.capsMax, capsMin, 1_000_000));
  const ammoMin = normalizePositiveInteger(value.matchingAmmoQuantityMin, 1, MAX_TABLE_QUANTITY);
  const ammoMax = Math.max(ammoMin, normalizePositiveInteger(value.matchingAmmoQuantityMax, 6, MAX_TABLE_QUANTITY));
  return {
    includeWornGear: value.includeWornGear === true,
    conditionMinPercent: minCondition,
    conditionMaxPercent: maxCondition,
    includeMatchingAmmo: value.includeMatchingAmmo === true,
    matchingAmmoQuantityMin: ammoMin,
    matchingAmmoQuantityMax: ammoMax,
    capsMin,
    capsMax,
    ...(Array.isArray(value.linkedBestiaryTemplateIds)
      ? { linkedBestiaryTemplateIds: [...new Set(value.linkedBestiaryTemplateIds
        .filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128)
        .slice(0, 500))] }
      : {}),
  };
}

function normalizeNonNegativeInteger(value: unknown, fallback: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(0, Math.floor(value)))
    : fallback;
}

function randomFraction(random: () => number): number {
  const value = random();
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(0.999999999999, value))
    : 0;
}

function rollInclusive(min: number, max: number, random: () => number): number {
  if (min >= max) return min;
  return min + Math.floor(randomFraction(random) * (max - min + 1));
}

export function rollEncounterTable(
  table: CampaignTable,
  random: () => number = Math.random,
): CampaignTableRollResult[] {
  if (table.entries.length === 0) return [];
  const selected = table.entries[Math.floor(randomFraction(random) * table.entries.length)];
  return [{ entryId: selected.id, name: selected.name, description: selected.description, quantity: 1 }];
}

export function rollLootTable(
  table: CampaignTable,
  random: () => number = Math.random,
): CampaignTableRollResult[] {
  if (table.entries.length === 0) return [];
  const drawCount = rollInclusive(table.rollCountMin ?? 1, table.rollCountMax ?? 1, random);
  const totalWeight = table.entries.reduce((total, entry) => total + Math.max(1, entry.weight), 0);
  const results: CampaignTableRollResult[] = [];
  for (let draw = 0; draw < drawCount; draw += 1) {
    let remainingWeight = randomFraction(random) * totalWeight;
    const selected = table.entries.find(entry => {
      remainingWeight -= Math.max(1, entry.weight);
      return remainingWeight < 0;
    }) ?? table.entries[table.entries.length - 1];
    results.push({
      entryId: selected.id,
      name: selected.name,
      description: selected.description,
      quantity: rollInclusive(selected.quantityMin ?? 1, selected.quantityMax ?? 1, random),
      ...(selected.itemType ? { itemType: selected.itemType } : {}),
      ...(selected.itemId ? { itemId: selected.itemId } : {}),
    });
  }
  return results;
}

export function normalizeCampaignMap(value: unknown): CampaignMap | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const map = value as Partial<CampaignMap>;
  if (typeof map.id !== 'string' || !map.id || typeof map.name !== 'string') return null;
  const locations = Array.isArray(map.locations) ? map.locations.slice(0, MAX_CAMPAIGN_TOOL_ITEMS) : [];
  const party = Array.isArray(map.party) ? map.party.slice(0, MAX_CAMPAIGN_TOOL_ITEMS) : [];
  const markerIcons = Array.isArray(map.markerIcons)
    ? map.markerIcons.slice(0, MAX_CAMPAIGN_MAP_MARKER_ICONS)
    : [];
  const imageDataUri = typeof map.imageDataUri === 'string'
    && map.imageDataUri.length <= MAX_CAMPAIGN_MAP_IMAGE_URI_LENGTH
    && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(map.imageDataUri)
    ? map.imageDataUri
    : undefined;
  const imageWidth = validMapImageDimension(map.imageWidth) ? map.imageWidth : undefined;
  const imageHeight = validMapImageDimension(map.imageHeight) ? map.imageHeight : undefined;
  return {
    id: map.id.slice(0, 128),
    name: map.name.slice(0, 120),
    description: typeof map.description === 'string' ? map.description.slice(0, 2000) : '',
    tintMarkersToTheme: map.tintMarkersToTheme === true,
    ...(normalizeGoogleMapData(map.googleMap) ? { googleMap: normalizeGoogleMapData(map.googleMap) } : {}),
    imageDataUri,
    ...(imageWidth ? { imageWidth } : {}),
    ...(imageHeight ? { imageHeight } : {}),
    locations: locations.flatMap(location => {
      if (!location || typeof location !== 'object') return [];
      const item = location as CampaignMap['locations'][number];
      if (typeof item.id !== 'string' || typeof item.name !== 'string'
        || !validCoordinate(item.x) || !validCoordinate(item.y)) return [];
      return [{
        id: item.id.slice(0, 128),
        name: item.name.slice(0, 120),
        description: typeof item.description === 'string' ? item.description.slice(0, 2000) : '',
        ...(typeof item.iconId === 'string' && item.iconId ? { iconId: item.iconId.slice(0, 128) } : {}),
        x: item.x,
        y: item.y,
      }];
    }),
    ...(markerIcons.length > 0 ? {
      markerIcons: markerIcons.flatMap(icon => {
        if (!icon || typeof icon !== 'object') return [];
        const item = icon as CampaignMapMarkerIcon;
        if (typeof item.id !== 'string' || !item.id || typeof item.name !== 'string'
          || typeof item.imageDataUri !== 'string'
          || item.imageDataUri.length > MAX_CAMPAIGN_MAP_MARKER_ICON_URI_LENGTH
          || !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(item.imageDataUri)) return [];
        return [{
          id: item.id.slice(0, 128),
          name: item.name.slice(0, 80),
          imageDataUri: item.imageDataUri,
        }];
      }),
    } : {}),
    party: party.flatMap(marker => {
      if (!marker || typeof marker !== 'object') return [];
      const item = marker as CampaignMap['party'][number];
      if (typeof item.characterId !== 'string' || !validCoordinate(item.x) || !validCoordinate(item.y)) return [];
      return [{ characterId: item.characterId.slice(0, 128), x: item.x, y: item.y }];
    }),
  };
}

function validCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validMapImageDimension(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) <= 20_000;
}

export function validCampaignTable(value: unknown): value is CampaignTable {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const raw = value as Partial<CampaignTable>;
  const validRangeValue = (item: unknown) =>
    item === undefined || (Number.isInteger(item) && Number(item) >= 1 && Number(item) <= MAX_TABLE_QUANTITY);
  if (!Array.isArray(raw.entries)
    || raw.entries.some(entry => !entry || typeof entry !== 'object'
      || !Number.isInteger(entry.weight) || entry.weight < 1
      || !validRangeValue(entry.quantityMin) || !validRangeValue(entry.quantityMax)
      || (entry.quantityMin !== undefined && entry.quantityMax !== undefined
        && entry.quantityMin > entry.quantityMax))
    || !validRangeValue(raw.rollCountMin) || !validRangeValue(raw.rollCountMax)
    || (raw.rollCountMin !== undefined && raw.rollCountMax !== undefined
      && raw.rollCountMin > raw.rollCountMax)) return false;
  const normalized = normalizeCampaignTable(value);
  return !!normalized
    && normalized.entries.length === raw.entries.length
    && new Set(normalized.entries.map(entry => entry.id)).size === normalized.entries.length;
}

export function validCampaignMap(value: unknown): value is CampaignMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const raw = value as Partial<CampaignMap>;
  if (raw.imageDataUri !== undefined
    && (typeof raw.imageDataUri !== 'string'
      || raw.imageDataUri.length > MAX_CAMPAIGN_MAP_IMAGE_URI_LENGTH
      || !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(raw.imageDataUri))) return false;
  if ((raw.imageWidth !== undefined && !validMapImageDimension(raw.imageWidth))
    || (raw.imageHeight !== undefined && !validMapImageDimension(raw.imageHeight))
    || (raw.tintMarkersToTheme !== undefined && typeof raw.tintMarkersToTheme !== 'boolean')
    || (raw.markerIcons !== undefined && !Array.isArray(raw.markerIcons))
    || (raw.locations !== undefined && !Array.isArray(raw.locations))
    || (raw.locations ?? []).some(location => location?.iconId !== undefined
      && (typeof location.iconId !== 'string' || !location.iconId))) return false;
  const normalized = normalizeCampaignMap(value);
  const rawMarkerIcons = (raw.markerIcons ?? []) as NonNullable<CampaignMap['markerIcons']>;
  return !!normalized
    && Array.isArray((value as CampaignMap).locations)
    && normalized.locations.length === (value as CampaignMap).locations.length
    && Array.isArray((value as CampaignMap).party)
    && normalized.party.length === (value as CampaignMap).party.length
    && (normalized.markerIcons?.length ?? 0) === rawMarkerIcons.length
    && new Set((normalized.markerIcons ?? []).map(icon => icon.id)).size === rawMarkerIcons.length
    && new Set(normalized.locations.map(location => location.id)).size === normalized.locations.length;
}
