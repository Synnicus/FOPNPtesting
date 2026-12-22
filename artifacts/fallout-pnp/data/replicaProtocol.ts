import { REPLICA_KEYS, stripDataUris } from './replicaState.ts';

const ID_COLLECTIONS = new Set([
  'characters',
  'initiativeEntries',
  'combatLogEntries',
  'pendingCombatSkillActions',
  'radioStations',
  'customWeapons',
  'customArmor',
  'customAmmo',
  'customConsumables',
  'customTools',
  'customVehicles',
  'customBestiaryTemplates',
  'builtInBestiaryOverrides',
  'customWeaponMods',
  'customPerks',
  'customCombatVoiceProfiles',
  'customCombatWeaponSoundProfiles',
  'customRaces',
  'campaignRaceTags',
  'campaignRuleTags',
  'campaignChemTags',
  'campaignStatuses',
  'lootTables',
  'encounterTables',
  'encounterPresets',
  'campaignMaps',
]);

const KEYED_RECORDS = new Set([
  'ammoWeightProfiles',
  'bestiaryPortraits',
  'vehicleCatalogPortraits',
  'bestiaryPortraitSettings',
  'vehicleCatalogPortraitSettings',
  'areaProfileRangeOverrides',
]);

type ReplicaJsonValue = null | string | number | boolean | ReplicaJsonValue[] | { [key: string]: ReplicaJsonValue };

export interface ReplicaCollectionChange {
  upsert: Array<Record<string, ReplicaJsonValue>>;
  remove: string[];
}

export interface ReplicaRecordChange {
  upsert: Record<string, ReplicaJsonValue>;
  remove: string[];
}

export interface ReplicaDelta {
  baseRevision: number;
  revision: number;
  fields?: Record<string, ReplicaJsonValue>;
  collections?: Record<string, ReplicaCollectionChange>;
  records?: Record<string, ReplicaRecordChange>;
  unsetKeys?: string[];
}

export interface ReplicaEnvelope {
  revision: number;
  data: Record<string, unknown>;
}

export function isReplicaEnvelope(value: unknown): value is ReplicaEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const envelope = value as Partial<ReplicaEnvelope>;
  return Number.isSafeInteger(envelope.revision) && (envelope.revision ?? -1) >= 0
    && !!envelope.data && typeof envelope.data === 'object' && !Array.isArray(envelope.data);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isIdRecord(value: unknown): value is Record<string, unknown> & { id: string } {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).id === 'string';
}

function isKeyedRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Diff a campaign snapshot into changed records and fields, never resending unchanged collections. */
export function computeReplicaDelta(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  baseRevision: number,
): ReplicaDelta | null {
  const delta: ReplicaDelta = { baseRevision, revision: baseRevision + 1 };
  const fields: Record<string, ReplicaJsonValue> = {};
  const collections: Record<string, ReplicaCollectionChange> = {};
  const records: Record<string, ReplicaRecordChange> = {};
  const unsetKeys: string[] = [];

  for (const key of REPLICA_KEYS) {
    const before = previous[key];
    const after = next[key];
    if (after === undefined) {
      if (before !== undefined) unsetKeys.push(key);
      continue;
    }
    if (before === undefined) {
      fields[key] = after as ReplicaJsonValue;
      continue;
    }
    if (sameJson(before, after)) continue;

    if (ID_COLLECTIONS.has(key) && Array.isArray(before) && Array.isArray(after)
      && before.every(isIdRecord) && after.every(isIdRecord)) {
      const oldById = new Map(before.map(item => [item.id, item]));
      const newById = new Map(after.map(item => [item.id, item]));
      const upsert = after.filter(item => !oldById.has(item.id) || !sameJson(oldById.get(item.id), item));
      const remove = before.filter(item => !newById.has(item.id)).map(item => item.id);
      if (upsert.length || remove.length) {
        collections[key] = { upsert: stripDataUris(upsert) as Array<Record<string, ReplicaJsonValue>>, remove };
      }
    } else if (KEYED_RECORDS.has(key) && isKeyedRecord(before) && isKeyedRecord(after)) {
      const upsert: Record<string, ReplicaJsonValue> = {};
      const remove: string[] = [];
      for (const [recordKey, value] of Object.entries(after)) {
        if (!Object.hasOwn(before, recordKey) || !sameJson(before[recordKey], value)) {
          upsert[recordKey] = value as ReplicaJsonValue;
        }
      }
      for (const recordKey of Object.keys(before)) {
        if (!Object.hasOwn(after, recordKey)) remove.push(recordKey);
      }
      if (Object.keys(upsert).length || remove.length) {
        records[key] = { upsert: stripDataUris(upsert) as Record<string, ReplicaJsonValue>, remove };
      }
    } else {
      fields[key] = after as ReplicaJsonValue;
    }
  }

  if (Object.keys(fields).length) delta.fields = stripDataUris(fields) as Record<string, ReplicaJsonValue>;
  if (Object.keys(collections).length) delta.collections = collections;
  if (Object.keys(records).length) delta.records = records;
  if (unsetKeys.length) delta.unsetKeys = unsetKeys;
  return delta.fields || delta.collections || delta.records || delta.unsetKeys ? delta : null;
}

export type ReplicaDeltaResult =
  | { ok: true; envelope: ReplicaEnvelope }
  | { ok: false; reason: 'invalid' | 'gap' | 'stale' };

/** Applies only the next revision; a gap must recover from a full host snapshot. */
export function applyReplicaDelta(current: ReplicaEnvelope, delta: ReplicaDelta): ReplicaDeltaResult {
  if (!Number.isSafeInteger(delta.baseRevision) || !Number.isSafeInteger(delta.revision)
    || delta.revision !== delta.baseRevision + 1
    || (delta.fields !== undefined && (!delta.fields || typeof delta.fields !== 'object' || Array.isArray(delta.fields)
      || Object.keys(delta.fields).some(key => !(REPLICA_KEYS as readonly string[]).includes(key))))
    || (delta.collections !== undefined && (!delta.collections || typeof delta.collections !== 'object' || Array.isArray(delta.collections)))
    || (delta.records !== undefined && (!delta.records || typeof delta.records !== 'object' || Array.isArray(delta.records)))
    || (delta.unsetKeys !== undefined && (!Array.isArray(delta.unsetKeys)
      || !delta.unsetKeys.every(key => typeof key === 'string' && (REPLICA_KEYS as readonly string[]).includes(key))))) {
    return { ok: false, reason: 'invalid' };
  }
  if (delta.revision <= current.revision) return { ok: false, reason: 'stale' };
  if (delta.baseRevision !== current.revision) return { ok: false, reason: 'gap' };

  const data = { ...current.data, ...(delta.fields ?? {}) };
  for (const [key, change] of Object.entries(delta.collections ?? {})) {
    if (!ID_COLLECTIONS.has(key) || !Array.isArray(change?.upsert) || !Array.isArray(change?.remove)
      || !change.upsert.every(isIdRecord) || !change.remove.every(id => typeof id === 'string')) {
      return { ok: false, reason: 'invalid' };
    }
    const existing = Array.isArray(data[key]) ? data[key] as Record<string, unknown>[] : [];
    const upserts = new Map(change.upsert.map(item => [item.id, item]));
    const removed = new Set(change.remove);
    data[key] = [
      ...existing.filter(item => !removed.has(String(item.id)) && !upserts.has(String(item.id))),
      ...change.upsert,
    ];
  }
  for (const [key, change] of Object.entries(delta.records ?? {})) {
    if (!KEYED_RECORDS.has(key) || !isKeyedRecord(change?.upsert) || !Array.isArray(change?.remove)
      || !change.remove.every(recordKey => typeof recordKey === 'string')) {
      return { ok: false, reason: 'invalid' };
    }
    const existing = isKeyedRecord(data[key]) ? data[key] as Record<string, unknown> : {};
    const next = { ...existing };
    for (const recordKey of change.remove) delete next[recordKey];
    data[key] = { ...next, ...change.upsert };
  }
  for (const key of delta.unsetKeys ?? []) {
    if (!(REPLICA_KEYS as readonly string[]).includes(key)) return { ok: false, reason: 'invalid' };
    delete data[key];
  }
  return { ok: true, envelope: { revision: delta.revision, data } };
}
