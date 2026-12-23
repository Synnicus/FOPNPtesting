import { getCachedFo3Asset, putCachedFo3Asset } from '../../components/tactical/fo3AssetCache.ts';
import { parseNif, type NifFile } from './nif.ts';

interface AssetCacheSource {
  archiveName: string;
  archiveSignature: string;
  internalPath: string;
}

export async function parseCachedFo3Nif(
  bytes: Uint8Array,
  source?: AssetCacheSource,
): Promise<{ file: NifFile; cacheHit: boolean }> {
  if (!source) return { file: parseNif(bytes), cacheHit: false };
  const cachePath = `${source.archiveName}:${source.internalPath}`;
  const cached = await getCachedFo3Asset<NifFile>('nif-geometry', source.archiveSignature, cachePath);
  if (cached && Array.isArray(cached.blocks) && Array.isArray(cached.roots)) {
    return { file: cached, cacheHit: true };
  }
  const file = parseNif(bytes);
  await putCachedFo3Asset('nif-geometry', source.archiveSignature, cachePath, file);
  return { file, cacheHit: false };
}
