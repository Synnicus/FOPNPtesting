import * as THREE from 'three';
import { extractCollisionBoundsFromNif, type Fo3CollisionBounds } from '../../data/fo3/collision.ts';
import { hasFo3Asset, readFo3AssetSource } from '../../data/fo3/library.ts';
import { buildNifModel } from '../../data/fo3/model.ts';
import { parseCachedFo3Nif } from '../../data/fo3/cachedNif.ts';

const boundsCache = new Map<string, Fo3CollisionBounds | null>();

export async function fo3CollisionBounds(path: string): Promise<Fo3CollisionBounds | null> {
  if (!hasFo3Asset(path)) return null;
  let bounds: Fo3CollisionBounds | null = null;
  let key = path.toLowerCase();
  try {
    const source = await readFo3AssetSource(path);
    key = `${source.archiveSignature}:${source.internalPath}`;
    if (boundsCache.has(key)) return boundsCache.get(key) ?? null;
    const { file } = await parseCachedFo3Nif(source.bytes, source);
    bounds = extractCollisionBoundsFromNif(file);
  } catch { bounds = null; }
  boundsCache.set(key, bounds);
  return bounds;
}

export function clearFo3ObjectCache(): void { boundsCache.clear(); }

export interface Fo3ObjectBuild { root: THREE.Group; collision: THREE.LineSegments | null }

/**
 * Textured mesh for a building/object plus a wireframe of its collision volume.
 * `worldPerMeter` converts meters to board units (CELL / metersPerCell).
 */
export async function buildFo3Object(path: string, worldPerMeter: number): Promise<Fo3ObjectBuild | null> {
  if (!hasFo3Asset(path)) return null;
  const source = await readFo3AssetSource(path);
  const built = await buildNifModel(source.bytes, { assetSource: source });
  const root = new THREE.Group();
  root.add(built.root);
  root.scale.setScalar(worldPerMeter);
  const bounds = await fo3CollisionBounds(path);
  let collision: THREE.LineSegments | null = null;
  if (bounds) {
    // Gamebryo is Z-up: ground-plane x/y become board x/-z once converted to Y-up.
    const box = new THREE.BoxGeometry(bounds.width, bounds.height, bounds.length);
    box.translate(bounds.centerX, bounds.minZ + bounds.height / 2, -bounds.centerY);
    collision = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0xff3030 }),
    );
    box.dispose();
    root.add(collision);
    collision.visible = false;
  }
  return { root, collision };
}
