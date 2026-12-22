import type { Fo3RecordIndex } from './esm.ts';
import type { Fo3VehicleModel } from '../../context/types.ts';

export interface Fo3VehicleMeshChoice {
  formId?: number;
  meshPath: string;
  displayName: string;
}

const VEHICLE_TERMS = /\b(vehicle|car|truck|motorcycle|motorbike|vertibird|bus|taxi|sedan|wagon|wreck|junk|trailer|truck|boat|plane|buggy|jeep|van)\b/i;

export function normalizeFo3MeshPath(model: string): string {
  const normalized = model.replace(/\//g, '\\').replace(/^\\+/, '');
  return /^meshes\\/i.test(normalized) ? normalized : `meshes\\${normalized}`;
}

export function isFo3VehicleModel(value: unknown): value is Fo3VehicleModel {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const model = value as Partial<Fo3VehicleModel>;
  return (model.formId === undefined || Number.isInteger(model.formId) && model.formId > 0)
    && typeof model.meshPath === 'string'
    && /^meshes[\\/].+\.nif$/i.test(model.meshPath)
    && model.meshPath.length <= 512
    && typeof model.displayName === 'string'
    && model.displayName.trim().length > 0
    && model.displayName.length <= 160
    && typeof model.scale === 'number' && Number.isFinite(model.scale) && model.scale >= 0.05 && model.scale <= 20
    && typeof model.rotationOffset === 'number' && Number.isFinite(model.rotationOffset)
    && model.rotationOffset >= -360 && model.rotationOffset <= 360;
}

/** Search vehicle-like plugin records and all archived meshes without exposing file contents. */
export function searchFo3VehicleMeshes(
  index: Fo3RecordIndex | null,
  archivedMeshPaths: readonly string[],
  query: string,
  limit = 100,
): Fo3VehicleMeshChoice[] {
  const needle = query.trim().toLowerCase();
  const choices: Fo3VehicleMeshChoice[] = [];
  const seen = new Set<string>();
  const matches = (name: string, path: string) => needle
    ? `${name} ${path}`.toLowerCase().includes(needle)
    : VEHICLE_TERMS.test(`${name} ${path}`);
  const add = (choice: Fo3VehicleMeshChoice) => {
    const key = choice.meshPath.toLowerCase();
    if (!key.endsWith('.nif') || seen.has(key) || choices.length >= limit) return;
    seen.add(key);
    choices.push(choice);
  };

  if (index) {
    for (const type of ['STAT', 'ACTI', 'FURN'] as const) {
      for (const record of index.byType.get(type) ?? []) {
        if (!record.model) continue;
        const meshPath = normalizeFo3MeshPath(record.model);
        const displayName = record.name || record.editorId || meshPath.split('\\').at(-1) || 'FO3/FNV mesh';
        if (!matches(`${displayName} ${record.editorId}`, meshPath)) continue;
        add({ formId: record.formId, meshPath, displayName });
      }
    }
  }

  for (const rawPath of archivedMeshPaths) {
    if (choices.length >= limit) break;
    const meshPath = normalizeFo3MeshPath(rawPath);
    const fileName = meshPath.split('\\').at(-1) ?? meshPath;
    const displayName = fileName.replace(/\.nif$/i, '').replace(/[_-]+/g, ' ');
    if (matches(displayName, meshPath)) add({ meshPath, displayName });
  }
  return choices;
}
