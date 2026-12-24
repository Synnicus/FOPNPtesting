import { zipSync } from 'fflate';

export interface SpreadsheetRow {
  source: string;
  [field: string]: unknown;
}

/** Adapt catalog records so all marketable item exports share one price column. */
export function createSpreadsheetRow(
  source: string,
  record: object,
  hasCapsPrice = false,
): SpreadsheetRow {
  const fields = { ...(record as Record<string, unknown>) };
  if (hasCapsPrice) {
    fields['Price (Caps)'] = fields.value;
    delete fields.value;
  }
  return { source, ...fields };
}

export interface CampaignSpreadsheetCatalogs {
  weapons: readonly SpreadsheetRow[];
  armor: readonly SpreadsheetRow[];
  ammunition: readonly SpreadsheetRow[];
  chemsAndConsumables: readonly SpreadsheetRow[];
  perksAndTraits: readonly SpreadsheetRow[];
  bestiaryAndNpcs: readonly SpreadsheetRow[];
  vehicles: readonly SpreadsheetRow[];
}

export interface SpreadsheetFile {
  id: keyof CampaignSpreadsheetCatalogs;
  filename: string;
  titleKey: string;
  csv: string;
  rowCount: number;
}

export const SPREADSHEET_GROUPS: ReadonlyArray<{
  id: keyof CampaignSpreadsheetCatalogs;
  filename: string;
  titleKey: string;
}> = [
  { id: 'weapons', filename: 'weapons.csv', titleKey: 'WEAPONS' },
  { id: 'armor', filename: 'armor.csv', titleKey: 'ARMOR' },
  { id: 'ammunition', filename: 'ammunition.csv', titleKey: 'AMMUNITION' },
  { id: 'chemsAndConsumables', filename: 'chems-consumables.csv', titleKey: 'CHEMS & CONSUMABLES' },
  { id: 'perksAndTraits', filename: 'perks-traits.csv', titleKey: 'PERKS & TRAITS' },
  { id: 'bestiaryAndNpcs', filename: 'bestiary-npcs.csv', titleKey: 'BESTIARY & NPCS' },
  { id: 'vehicles', filename: 'vehicles.csv', titleKey: 'VEHICLES' },
];

const OMIT_ASSET_FIELDS = new Set([
  'portrait',
  'portraitDataUri',
  'portraitFit',
  'portraitOffset',
  'portraitData',
  'image',
  'imageData',
  'imageDataUri',
  'photoUri',
  'avatarUri',
  'thumbnailDataUri',
]);

function cleanValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanValue);
  if (!value || typeof value !== 'object') return value;
  const cleaned: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (OMIT_ASSET_FIELDS.has(key)) continue;
    cleaned[key] = cleanValue(child);
  }
  return cleaned;
}

function stringifyCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(cleanValue(value));
}

function escapeCsvCell(value: unknown): string {
  let text = stringifyCell(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function recordFields(rows: readonly SpreadsheetRow[]): string[] {
  const allFields = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key === 'source' || OMIT_ASSET_FIELDS.has(key)) continue;
      allFields.add(key);
    }
  }
  const ordered = [...allFields].sort((left, right) => left.localeCompare(right));
  const prioritized = ['id', 'name'].filter(key => allFields.has(key));
  return ['Source', ...prioritized, ...ordered.filter(key => !prioritized.includes(key))];
}

/** Create a UTF-8 RFC-4180 CSV with CRLF records and escaped nested values. */
export function createSpreadsheetCsv(rows: readonly SpreadsheetRow[]): string {
  const fields = recordFields(rows);
  const lines = [
    fields.map(escapeCsvCell).join(','),
    ...rows.map(row => fields.map(field =>
      field === 'Source' ? escapeCsvCell(row.source) : escapeCsvCell(row[field]),
    ).join(',')),
  ];
  return lines.join('\r\n');
}

export function createCampaignSpreadsheetFiles(catalogs: CampaignSpreadsheetCatalogs): SpreadsheetFile[] {
  return SPREADSHEET_GROUPS.map(group => {
    const rows = catalogs[group.id];
    return {
      ...group,
      csv: createSpreadsheetCsv(rows),
      rowCount: rows.length,
    };
  });
}

/** Package all seven CSV exports into one portable ZIP archive. */
export function createSpreadsheetArchive(files: readonly SpreadsheetFile[]): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  const encoder = new TextEncoder();
  for (const file of files) archive[file.filename] = encoder.encode(file.csv);
  return zipSync(archive, { level: 6 });
}
