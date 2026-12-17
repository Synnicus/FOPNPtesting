import { unzlibSync } from 'fflate';

/** Reads the subset of Fallout3.esm / FalloutNV.esm records needed for presets and appearance. */

export type Fo3RecordType = 'NPC_' | 'CREA' | 'RACE' | 'HAIR' | 'HDPT' | 'ARMO' | 'ARMA' | 'WEAP' | 'EYES' | 'STAT' | 'ACTI' | 'FURN' | 'FLST';

export const FO3_RECORD_TYPES: readonly Fo3RecordType[] = [
  'NPC_', 'CREA', 'RACE', 'HAIR', 'HDPT', 'ARMO', 'ARMA', 'WEAP', 'EYES', 'STAT', 'ACTI', 'FURN', 'FLST',
];

export type Fo3ModelGender = 'male' | 'female';
export interface Fo3RaceModelPart {
  section: 'head' | 'body';
  gender: Fo3ModelGender;
  index: number;
  model: string;
}

export interface Fo3Record {
  type: Fo3RecordType;
  formId: number;
  /** Plugin file the record came from (later plugins override earlier ones). */
  plugin: string;
  editorId: string;
  name: string;
  /** Primary model (MODL) / male biped model. */
  model?: string;
  /** Alternate models: MOD2 male world, MOD3 female biped, MOD4 female world. */
  model2?: string;
  model3?: string;
  model4?: string;
  /** NPC_: race, hair, eyes form IDs and packed hair colour. */
  race?: number;
  hair?: number;
  eyes?: number;
  hairColor?: number;
  /** NPC_ inventory items (CNTO) and CREA/NPC_ animation lists. */
  items?: number[];
  /** FLST members referenced by biped model lists. */
  formIds?: number[];
  nifz?: string[];
  kffz?: string[];
  /** RACE: model files indexed by head/body part and male/female section. */
  raceModels?: Fo3RaceModelPart[];
  /** ARMO: BIPL FormID of a FLST containing ARMA addon records. */
  bipedModelList?: number;
  /** ARMA/ARMO: FNV biped flags (BMDT). */
  bipedFlags?: number;
  /** WEAP: animation type (DNAM byte 0). */
  weaponAnimType?: number;
}

export interface Fo3Plugin {
  name: string;
  records: Fo3Record[];
}

const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('latin1') : null;
const FLAG_COMPRESSED = 0x00040000;
const MAX_RECORD_SIZE = 64 * 1024 * 1024;

function tag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function zstring(bytes: Uint8Array): string {
  let end = bytes.length;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0) { end = i; break; }
  const slice = bytes.subarray(0, end);
  if (decoder) return decoder.decode(slice);
  let out = '';
  for (const byte of slice) out += String.fromCharCode(byte);
  return out;
}

function zstringList(bytes: Uint8Array): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) {
      if (i > start) out.push(zstring(bytes.subarray(start, i)));
      start = i + 1;
    }
  }
  return out;
}

function readRecordBody(type: Fo3RecordType, formId: number, plugin: string, body: Uint8Array): Fo3Record {
  const record: Fo3Record = { type, formId, plugin, editorId: '', name: '' };
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let cursor = 0;
  let extendedSize: number | null = null;
  let raceSection: Fo3RaceModelPart['section'] | null = null;
  let raceGender: Fo3ModelGender | null = null;
  let racePartIndex: number | null = null;
  while (cursor + 6 <= body.length) {
    const sub = tag(body, cursor);
    let size = dv.getUint16(cursor + 4, true);
    cursor += 6;
    if (sub === 'XXXX') {
      extendedSize = dv.getUint32(cursor, true);
      cursor += size;
      continue;
    }
    if (extendedSize !== null) { size = extendedSize; extendedSize = null; }
    if (cursor + size > body.length) break;
    const data = body.subarray(cursor, cursor + size);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    switch (sub) {
      case 'EDID': record.editorId = zstring(data); break;
      case 'FULL': if (!record.name) record.name = zstring(data); break;
      case 'MODL': {
        const model = zstring(data);
        if (record.model === undefined) record.model = model;
        if (type === 'RACE' && raceSection && raceGender && racePartIndex !== null && model) {
          (record.raceModels ??= []).push({ section: raceSection, gender: raceGender, index: racePartIndex, model });
        }
        break;
      }
      case 'MOD2': record.model2 = zstring(data); break;
      case 'MOD3': record.model3 = zstring(data); break;
      case 'MOD4': record.model4 = zstring(data); break;
      case 'NAM0':
        if (type === 'RACE') { raceSection = 'head'; raceGender = null; racePartIndex = null; }
        break;
      case 'NAM1':
        if (type === 'RACE') { raceSection = 'body'; raceGender = null; racePartIndex = null; }
        break;
      case 'MNAM':
        if (type === 'RACE' && raceSection) { raceGender = 'male'; racePartIndex = null; }
        break;
      case 'FNAM':
        if (type === 'RACE' && raceSection) { raceGender = 'female'; racePartIndex = null; }
        break;
      case 'INDX':
        if (type === 'RACE' && raceSection && raceGender && size >= 4) racePartIndex = view.getUint32(0, true);
        break;
      case 'BIPL':
        if (type === 'ARMO' && size >= 4) record.bipedModelList = view.getUint32(0, true);
        break;
      case 'LNAM':
        if (type === 'FLST') {
          for (let offset = 0; offset + 4 <= size; offset += 4) {
            (record.formIds ??= []).push(view.getUint32(offset, true));
          }
        }
        break;
      case 'RNAM': if (type === 'NPC_' && size >= 4) record.race = view.getUint32(0, true); break;
      case 'HNAM': if (type === 'NPC_' && size >= 4) record.hair = view.getUint32(0, true); break;
      case 'ENAM': if (type === 'NPC_' && size >= 4) record.eyes = view.getUint32(0, true); break;
      case 'HCLR':
        if (type === 'NPC_' && size >= 3) record.hairColor = (data[0] << 16) | (data[1] << 8) | data[2];
        break;
      case 'CNTO':
        if (size >= 4) (record.items ??= []).push(view.getUint32(0, true));
        break;
      case 'NIFZ': record.nifz = zstringList(data); break;
      case 'KFFZ': record.kffz = zstringList(data); break;
      case 'BMDT': if (size >= 4) record.bipedFlags = view.getUint32(0, true); break;
      case 'DNAM': if (type === 'WEAP' && size >= 1) record.weaponAnimType = data[0]; break;
      default: break;
    }
    if (type === 'RACE' && (sub === 'HNAM' || sub === 'ENAM')) {
      raceSection = null;
      raceGender = null;
      racePartIndex = null;
    }
    cursor += size;
  }
  return record;
}

function uniqueModelPaths(paths: (string | undefined)[]): string[] {
  const seen = new Set<string>();
  return paths.filter((path): path is string => {
    if (!path) return false;
    const key = path.toLowerCase().replace(/\//g, '\\');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Resolve a record's renderable biped NIFs without choosing a world/inventory model. */
export function fo3RecordModelPaths(
  index: Fo3RecordIndex | null | undefined,
  record: Fo3Record | undefined,
  gender: Fo3ModelGender = 'male',
): string[] {
  if (!record) return [];
  if (record.type === 'RACE') {
    const raceParts = record.raceModels
      ?.filter(part => part.gender === gender)
      .map(part => part.model) ?? [];
    return uniqueModelPaths(raceParts.length ? raceParts : [record.model]);
  }

  const directModel = gender === 'female'
    ? record.model3 ?? record.model
    : record.model ?? record.model3;
  const paths = [directModel];
  if (record.type === 'ARMO' && record.bipedModelList !== undefined) {
    const list = index?.byFormId.get(record.bipedModelList);
    for (const formId of list?.formIds ?? []) {
      const addon = index?.byFormId.get(formId);
      if (addon?.type !== 'ARMA') continue;
      paths.push(gender === 'female' ? addon.model3 ?? addon.model : addon.model ?? addon.model3);
    }
  }
  return uniqueModelPaths(paths);
}

/** Match built-in body families to their canonical Fallout RACE record where possible. */
export function fo3RaceRecordForKey(index: Fo3RecordIndex | null | undefined, raceKey: string): Fo3Record | undefined {
  const editorIds: Record<string, string[]> = {
    human: ['humanrace'],
    ghoul: ['ghoulrace'],
    halfMutant: ['humanrace'],
    superMutant: ['supermutantrace', 'supermutant'],
    nightkin: ['nightkinrace', 'nightkin'],
    feralGhoul: ['feralghoulrace', 'ghoulferalrace'],
  };
  const accepted = editorIds[raceKey];
  if (!accepted) return undefined;
  return (index?.byType.get('RACE') ?? [])
    .find(record => accepted.includes(record.editorId.toLowerCase().replace(/[^a-z]/g, '')));
}

/** Parse the interesting records of one plugin; every other record is skipped by its size field. */
export function parseEsm(plugin: string, bytes: Uint8Array): Fo3Plugin {
  if (bytes.length < 24 || tag(bytes, 0) !== 'TES4') throw new Error(`${plugin} is not a Fallout plugin (missing TES4 header).`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const wanted = new Set<string>(FO3_RECORD_TYPES);
  const records: Fo3Record[] = [];

  const walk = (start: number, end: number) => {
    let cursor = start;
    while (cursor + 24 <= end) {
      const type = tag(bytes, cursor);
      const size = dv.getUint32(cursor + 4, true);
      if (type === 'GRUP') {
        if (size < 24 || cursor + size > end) throw new Error(`${plugin}: corrupt group at ${cursor}.`);
        walk(cursor + 24, cursor + size);
        cursor += size;
        continue;
      }
      if (size > MAX_RECORD_SIZE || cursor + 24 + size > end) throw new Error(`${plugin}: corrupt record at ${cursor}.`);
      if (wanted.has(type)) {
        const flags = dv.getUint32(cursor + 8, true);
        const formId = dv.getUint32(cursor + 12, true);
        let body = bytes.subarray(cursor + 24, cursor + 24 + size);
        if (flags & FLAG_COMPRESSED) {
          const expected = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0, true);
          if (expected > MAX_RECORD_SIZE) throw new Error(`${plugin}: oversized compressed record.`);
          body = unzlibSync(body.subarray(4), { out: new Uint8Array(expected) });
        }
        records.push(readRecordBody(type as Fo3RecordType, formId, plugin, body));
      }
      cursor += 24 + size;
    }
  };

  const headerSize = dv.getUint32(4, true);
  walk(24 + headerSize, bytes.length);
  return { name: plugin, records };
}

export interface Fo3RecordIndex {
  byType: Map<Fo3RecordType, Fo3Record[]>;
  byFormId: Map<number, Fo3Record>;
}

/** Merge plugins in load order; a later plugin's record replaces an earlier one with the same ID. */
export function buildRecordIndex(plugins: readonly Fo3Plugin[]): Fo3RecordIndex {
  const byFormId = new Map<number, Fo3Record>();
  for (const plugin of plugins) {
    for (const record of plugin.records) {
      // Form IDs are plugin-local in the top byte; keep the low 24 bits plus a plugin key.
      byFormId.set(record.formId, record);
    }
  }
  const byType = new Map<Fo3RecordType, Fo3Record[]>();
  for (const record of byFormId.values()) {
    const list = byType.get(record.type) ?? [];
    list.push(record);
    byType.set(record.type, list);
  }
  for (const list of byType.values()) {
    list.sort((a, b) => (a.name || a.editorId).localeCompare(b.name || b.editorId));
  }
  return { byType, byFormId };
}

export function searchRecords(
  index: Fo3RecordIndex,
  type: Fo3RecordType,
  query: string,
  limit = 60,
): Fo3Record[] {
  const needle = query.trim().toLowerCase();
  const list = index.byType.get(type) ?? [];
  const matches = needle
    ? list.filter(record => (record.name || record.editorId).toLowerCase().includes(needle)
      || record.editorId.toLowerCase().includes(needle))
    : list;
  return matches.filter(record => record.name || record.editorId).slice(0, limit);
}
