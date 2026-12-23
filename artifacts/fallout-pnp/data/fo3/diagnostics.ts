export interface Fo3NifAssetDiagnostic {
  requestedPath: string;
  resolvedPath: string | null;
  archiveName: string | null;
  headerVersion: string | null;
  blockTypes: { type: string; count: number }[];
  verticesBeforePartition: number;
  verticesAfterPartition: number;
  trianglesBeforePartition: number;
  trianglesAfterPartition: number;
  partitionFallbackTriangles: number;
  cacheHit: boolean;
  missingDdsTextures: string[];
  error?: string;
}

export interface Fo3CharacterNifDiagnostic {
  characterId: string;
  characterName: string;
  generation: number;
  generatedAt: string;
  assets: Fo3NifAssetDiagnostic[];
}

const byCharacter = new Map<string, Fo3CharacterNifDiagnostic>();
const listeners = new Set<() => void>();
let latest: Fo3CharacterNifDiagnostic | undefined;

function publish() {
  latest = [...byCharacter.values()].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))[0];
  listeners.forEach(listener => listener());
}

export function getFo3CharacterNifDiagnostic(characterId: string): Fo3CharacterNifDiagnostic | undefined {
  return byCharacter.get(characterId);
}

export function getLatestFo3NifDiagnostic(): Fo3CharacterNifDiagnostic | undefined {
  return latest;
}

export function setFo3CharacterNifDiagnostic(diagnostic: Fo3CharacterNifDiagnostic): void {
  const previous = byCharacter.get(diagnostic.characterId);
  if (previous && previous.generation > diagnostic.generation) return;
  byCharacter.set(diagnostic.characterId, diagnostic);
  publish();
}

export function subscribeFo3NifDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function formatFo3NifDiagnostic(diagnostic: Fo3CharacterNifDiagnostic): string {
  return JSON.stringify(diagnostic, null, 2);
}
