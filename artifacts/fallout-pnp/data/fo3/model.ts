import * as THREE from 'three';
import { DDSLoader } from 'three/examples/jsm/loaders/DDSLoader.js';
import {
  blockData, shapeDiffuseTexture,
  type Mat3, type NifSkinPartition, type NifTransform,
} from './nif.ts';
import { readFo3AssetSource, type Fo3ResolvedAsset } from './library.ts';
import { getCachedFo3Asset, putCachedFo3Asset } from '../../components/tactical/fo3AssetCache.ts';
import type { Fo3NifAssetDiagnostic } from './diagnostics.ts';
import { parseCachedFo3Nif } from './cachedNif.ts';

/** Gamebryo units are roughly 1.4 cm; the normal model root converts Z-up to Y-up and metres. */
export const FO3_UNIT_SCALE = 0.01428;

/**
 * NIF stores Matrix33 values row-by-row; Matrix4.fromArray expects column-major data.
 * Transpose the rotation while expanding it so points keep their original bind-pose position.
 */
export function nifTransformToMatrix4(transform: NifTransform): THREE.Matrix4 {
  const r = transform.rotation as Mat3;
  const scale = transform.scale;
  return new THREE.Matrix4().fromArray([
    r[0] * scale, r[3] * scale, r[6] * scale, 0,
    r[1] * scale, r[4] * scale, r[7] * scale, 0,
    r[2] * scale, r[5] * scale, r[8] * scale, 0,
    transform.translation[0], transform.translation[1], transform.translation[2], 1,
  ]);
}

/** The NIF skin-to-bone transform is an inverse bind in the skin's root-parent space. */
export function makeNifBoneInverse(skinToBone: THREE.Matrix4, bindSpace: THREE.Matrix4): THREE.Matrix4 {
  return skinToBone.clone().multiply(bindSpace.clone().invert());
}

export function buildSkinAttributes(
  vertexCount: number,
  boneWeights: readonly { weights: readonly { index: number; weight: number }[] }[],
): { indices: Uint16Array; weights: Float32Array } | null {
  if (!Number.isInteger(vertexCount) || vertexCount <= 0 || boneWeights.length > 0xffff) return null;
  const influences = Array.from({ length: vertexCount }, () => [] as Array<{ bone: number; weight: number }>);
  for (let bone = 0; bone < boneWeights.length; bone++) {
    for (const { index, weight } of boneWeights[bone].weights) {
      if (!Number.isInteger(index) || index < 0 || index >= vertexCount || !Number.isFinite(weight) || weight < 0) {
        return null;
      }
      if (weight > 0) influences[index].push({ bone, weight });
    }
  }

  const indices = new Uint16Array(vertexCount * 4);
  const weights = new Float32Array(vertexCount * 4);
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const top = influences[vertex].sort((a, b) => b.weight - a.weight).slice(0, 4);
    const total = top.reduce((sum, influence) => sum + influence.weight, 0);
    if (!(total > 0) || !Number.isFinite(total)) return null;
    for (let slot = 0; slot < top.length; slot++) {
      indices[vertex * 4 + slot] = top[slot].bone;
      weights[vertex * 4 + slot] = top[slot].weight / total;
    }
  }
  return { indices, weights };
}

export function buildPartitionSkinAttributes(
  vertexCount: number,
  boneCount: number,
  partition: NifSkinPartition | null,
): { indices: Uint16Array; weights: Float32Array } | null {
  if (!partition || boneCount <= 0) return null;
  const byBone = Array.from({ length: boneCount }, () => ({ weights: [] as Array<{ index: number; weight: number }> }));
  const covered = new Uint8Array(vertexCount);
  let hasWeights = false;
  for (const part of partition.partitions) {
    if (!part.vertexWeights || !part.boneIndices) continue;
    const localCount = part.vertexWeights.length;
    if (localCount !== part.boneIndices.length || part.weightsPerVertex <= 0) return null;
    const localVertexCount = localCount / part.weightsPerVertex;
    if (!Number.isInteger(localVertexCount)
      || (part.vertexMap !== null && part.vertexMap.length !== localVertexCount)) return null;
    for (let localVertex = 0; localVertex < localVertexCount; localVertex++) {
      const vertex = part.vertexMap?.[localVertex] ?? localVertex;
      if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount) return null;
      if (covered[vertex]) continue;
      const found: Array<{ bone: number; weight: number }> = [];
      for (let slot = 0; slot < part.weightsPerVertex; slot++) {
        const offset = localVertex * part.weightsPerVertex + slot;
        const weight = part.vertexWeights[offset];
        const localBone = part.boneIndices[offset];
        if (!Number.isFinite(weight) || weight < 0) return null;
        if (weight === 0) continue;
        const bone = part.bones[localBone];
        if (!Number.isInteger(bone) || bone < 0 || bone >= boneCount) return null;
        found.push({ bone, weight });
      }
      if (found.length > 0) {
        found.forEach(({ bone, weight }) => byBone[bone].weights.push({ index: vertex, weight }));
        covered[vertex] = 1;
        hasWeights = true;
      }
    }
  }
  return hasWeights ? buildSkinAttributes(vertexCount, byBone) : null;
}

function coordinateTransform(): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeRotationX(-Math.PI / 2)
    .multiply(new THREE.Matrix4().makeScale(FO3_UNIT_SCALE, FO3_UNIT_SCALE, FO3_UNIT_SCALE));
}

function isFiniteTransform(transform: NifTransform): boolean {
  return [...transform.rotation, ...transform.translation, transform.scale].every(Number.isFinite)
    && Math.abs(transform.scale) > 1e-8;
}

function applyTransform(object: THREE.Object3D, transform: NifTransform) {
  nifTransformToMatrix4(transform).decompose(object.position, object.quaternion, object.scale);
}

const textureCache = new Map<string, Promise<THREE.Texture | null>>();

export function clearFo3ModelTextureCache(): void {
  textureCache.clear();
}

interface CachedDdsPayload {
  width: number;
  height: number;
  format: number;
  mipmapCount: number;
  mipmaps: { data: Uint8Array; width: number; height: number }[];
}

export function loadFo3Texture(path: string): Promise<THREE.Texture | null> {
  const full = /^textures[\\/]/i.test(path) ? path : `textures\\${path}`;
  return readFo3AssetSource(full).then(source => {
    const key = `${source.archiveSignature}:${source.internalPath.toLowerCase()}`;
    let pending = textureCache.get(key);
    if (!pending) {
      pending = loadCachedDds(source).catch(() => null);
      textureCache.set(key, pending);
    }
    return pending;
  }).catch(() => null);
}

async function loadCachedDds(source: Fo3ResolvedAsset): Promise<THREE.Texture | null> {
  const cachePath = `${source.archiveName}:${source.internalPath}`;
  let payload = await getCachedFo3Asset<CachedDdsPayload>('dds-texture', source.archiveSignature, cachePath);
  if (!payload) {
    const parsed = new DDSLoader().parse(source.bytes.slice().buffer, true);
    if (!(parsed.width > 0) || !(parsed.height > 0) || !parsed.mipmaps.length || typeof parsed.format !== 'number') return null;
    payload = {
      width: parsed.width,
      height: parsed.height,
      format: parsed.format,
      mipmapCount: parsed.mipmapCount,
      mipmaps: parsed.mipmaps.map((mipmap: { data: ArrayLike<number>; width: number; height: number }) => ({
        data: new Uint8Array(mipmap.data),
        width: mipmap.width,
        height: mipmap.height,
      })),
    };
    await putCachedFo3Asset('dds-texture', source.archiveSignature, cachePath, payload);
  }
  const texture = new THREE.CompressedTexture(
    payload.mipmaps.map(mipmap => ({
      data: mipmap.data,
      width: mipmap.width,
      height: mipmap.height,
    })) as unknown as THREE.CompressedTextureMipmap[],
    payload.width,
    payload.height,
    payload.format as THREE.CompressedPixelFormat,
  );
  texture.minFilter = payload.mipmapCount === 1 ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

export interface Fo3BuiltModel {
  /** Y-up, metre-scale by default; raw Gamebryo coordinates when requested. */
  root: THREE.Group;
  /** Bones/nodes by NIF node name, for animation targeting and equipment attachment. */
  nodes: Map<string, THREE.Object3D>;
  skinned: THREE.SkinnedMesh[];
  /** Local bounding-box height in metres by default. */
  height: number;
  diagnostic: Fo3NifAssetDiagnostic;
  /** Recalculate bind matrices after the assembled figure receives its final root transform. */
  rebindSkins(): void;
  dispose(): void;
}

export interface BuildOptions {
  /** Nodes created by an earlier skeleton NIF, reused so body parts bind to the same bones. */
  sharedNodes?: Map<string, THREE.Object3D>;
  textureOverrides?: Record<string, string>;
  tint?: THREE.ColorRepresentation;
  /** Keep Gamebryo Z-up coordinates raw when a character-level root applies the conversion once. */
  coordinateSpace?: 'y-up' | 'gamebryo';
  assetSource?: Fo3ResolvedAsset;
}

export async function buildNifModel(bytes: Uint8Array, options: BuildOptions = {}): Promise<Fo3BuiltModel> {
  const { file, cacheHit } = await parseCachedFo3Nif(bytes, options.assetSource);
  const nodes = options.sharedNodes ?? new Map<string, THREE.Object3D>();
  const objects = new Map<number, THREE.Object3D>();
  const skinned: THREE.SkinnedMesh[] = [];
  const skinMeshes: THREE.Mesh[] = [];
  const pendingSkins: {
    mesh: THREE.SkinnedMesh;
    instance: number;
    shapeIndex: number;
    skinToBone: THREE.Matrix4[];
    failed?: boolean;
  }[] = [];
  const texturePromises: Promise<void>[] = [];
  const missingDdsTextures = new Set<string>();
  const root = new THREE.Group();
  const content = new THREE.Group();
  const nifToThree = coordinateTransform();
  if (options.coordinateSpace !== 'gamebryo') {
    nifToThree.decompose(content.position, content.quaternion, content.scale);
  }
  root.add(content);

  const make = (index: number, depth: number): THREE.Object3D | null => {
    if (depth > 64) return null;
    const cached = objects.get(index);
    if (cached) return cached;
    const data = file.blocks[index]?.data;
    if (!data) return null;
    if (data.kind === 'node') {
      let bone = nodes.get(data.name);
      if (!bone || !options.sharedNodes) {
        bone = new THREE.Bone();
        bone.name = data.name;
        applyTransform(bone, data.transform);
        nodes.set(data.name, bone);
      }
      objects.set(index, bone);
      for (const child of data.children) {
        const built = make(child, depth + 1);
        if (built && built.parent !== bone) bone.add(built);
      }
      return bone;
    }
    if (data.kind === 'shape') {
      const geometry = blockData(file, data.data, 'geometry');
      if (!geometry || geometry.vertices.length === 0 || geometry.indices.length === 0) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(geometry.vertices, 3));
      if (geometry.normals) g.setAttribute('normal', new THREE.BufferAttribute(geometry.normals, 3));
      if (geometry.uvs) g.setAttribute('uv', new THREE.BufferAttribute(geometry.uvs, 2));
      g.setIndex(new THREE.BufferAttribute(geometry.indices, 1));
      if (!geometry.normals) g.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: options.tint ?? 0xb0b0b0, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide,
      });
      const alphaFlags = data.properties.map(p => blockData(file, p, 'alpha')).find(Boolean);
      if (alphaFlags && (alphaFlags.flags & 0x1 || alphaFlags.flags & 0x200)) {
        material.alphaTest = alphaFlags.threshold / 255 || 0.5;
        material.transparent = false;
      }
      const texturePath = shapeDiffuseTexture(file, data);
      if (texturePath) {
        const resolved = options.textureOverrides?.[texturePath.toLowerCase()] ?? texturePath;
        texturePromises.push(loadFo3Texture(resolved).then(texture => {
          if (!texture) {
            missingDdsTextures.add(resolved);
            return;
          }
          material.map = texture;
          material.color.set(options.tint ?? 0xffffff);
          material.needsUpdate = true;
        }));
      }
      const skin = blockData(file, data.skinInstance, 'skinInstance');
      const skinData = skin && blockData(file, skin.data, 'skinData');
      const partition = skin && blockData(file, skin.partition, 'skinPartition');
      const vertexCount = geometry.vertices.length / 3;
      const attributes = skinData
        ? buildSkinAttributes(vertexCount, skinData.bones)
          ?? buildPartitionSkinAttributes(vertexCount, skinData.bones.length, partition)
        : null;
      let mesh: THREE.Mesh;
      if (skin && skinData && attributes && skinData.bones.length > 0
        && isFiniteTransform(skinData.skinTransform)
        && skinData.bones.every(bone => isFiniteTransform(bone.transform))
        && skin.bones.length === skinData.bones.length) {
        g.setAttribute('skinIndex', new THREE.BufferAttribute(attributes.indices, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(attributes.weights, 4));
        const skinnedMesh = new THREE.SkinnedMesh(g, material);
        applyTransform(skinnedMesh, skinData.skinTransform);
        pendingSkins.push({
          mesh: skinnedMesh,
          instance: data.skinInstance,
          shapeIndex: index,
          skinToBone: skinData.bones.map(bone => nifTransformToMatrix4(bone.transform)),
        });
        mesh = skinnedMesh;
      } else {
        mesh = new THREE.Mesh(g, material);
        const staticTransform = skinData && isFiniteTransform(skinData.skinTransform)
          ? skinData.skinTransform
          : data.transform;
        applyTransform(mesh, staticTransform);
      }
      mesh.name = data.name;
      mesh.frustumCulled = false;
      if (skin) skinMeshes.push(mesh);
      objects.set(index, mesh);
      return mesh;
    }
    return null;
  };

  for (const rootIndex of file.roots) {
    const built = make(rootIndex, 0);
    if (built) content.add(built);
  }
  // Shapes the roots did not reach (rare) are skipped rather than guessed at.
  const useStaticFallback = (mesh: THREE.SkinnedMesh, shapeIndex: number) => {
    const pending = pendingSkins.find(item => item.mesh === mesh);
    if (pending) pending.failed = true;
    const fallback = new THREE.Mesh(mesh.geometry, mesh.material);
    fallback.name = mesh.name;
    fallback.position.copy(mesh.position);
    fallback.quaternion.copy(mesh.quaternion);
    fallback.scale.copy(mesh.scale);
    fallback.frustumCulled = false;
    mesh.parent?.add(fallback);
    mesh.removeFromParent();
    const skinMeshIndex = skinMeshes.indexOf(mesh);
    if (skinMeshIndex >= 0) skinMeshes[skinMeshIndex] = fallback;
    const skinnedIndex = skinned.indexOf(mesh);
    if (skinnedIndex >= 0) skinned.splice(skinnedIndex, 1);
    objects.set(shapeIndex, fallback);
  };
  const rebindSkins = () => {
    root.updateWorldMatrix(true, true);
    for (const mesh of skinMeshes) content.add(mesh);
    for (const pending of pendingSkins) {
      if (pending.failed) continue;
      const skin = blockData(file, pending.instance, 'skinInstance');
      const bones = skin?.bones.map(boneRef => {
        const candidate = objects.get(boneRef)
          ?? nodes.get((file.blocks[boneRef]?.data as { name?: string } | null)?.name ?? '');
        return candidate instanceof THREE.Bone ? candidate : null;
      });
      const bindSpace = content.matrixWorld;
      if (!bones?.length || bones.some(bone => bone === null)
        || bones.length !== pending.skinToBone.length || !bindSpace) {
        useStaticFallback(pending.mesh, pending.shapeIndex);
        continue;
      }
      for (const bone of bones) bone!.updateWorldMatrix(true, false);
      const inverses = pending.skinToBone.map(skinToBone => makeNifBoneInverse(skinToBone, bindSpace));
      const skeleton = new THREE.Skeleton(bones as THREE.Bone[], inverses);
      pending.mesh.bindMode = THREE.DetachedBindMode;
      pending.mesh.bind(skeleton, bindSpace);
      if (!skinned.includes(pending.mesh)) skinned.push(pending.mesh);
    }
  };
  rebindSkins();
  await Promise.all(texturePromises);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const height = Number.isFinite(box.max.y - box.min.y) ? box.max.y - box.min.y : 0;
  const geometryBlocks = file.blocks.filter(block => block.data?.kind === 'geometry');
  const blockCounts = new Map<string, number>();
  for (const block of file.blocks) blockCounts.set(block.type, (blockCounts.get(block.type) ?? 0) + 1);
  const headerVersion = [
    (file.version >>> 24) & 0xff,
    (file.version >>> 16) & 0xff,
    (file.version >>> 8) & 0xff,
    file.version & 0xff,
  ].join('.');
  const diagnostic: Fo3NifAssetDiagnostic = {
    requestedPath: options.assetSource?.internalPath ?? '',
    resolvedPath: options.assetSource ? `${options.assetSource.archiveName}:${options.assetSource.internalPath}` : null,
    archiveName: options.assetSource?.archiveName ?? null,
    headerVersion: `${headerVersion} (0x${file.version.toString(16).padStart(8, '0')})`,
    blockTypes: [...blockCounts].map(([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type)),
    verticesBeforePartition: geometryBlocks.reduce((sum, block) => sum + (block.data?.kind === 'geometry' ? block.data.vertices.length / 3 : 0), 0),
    verticesAfterPartition: geometryBlocks.reduce((sum, block) => sum + (block.data?.kind === 'geometry' ? block.data.vertices.length / 3 : 0), 0),
    trianglesBeforePartition: geometryBlocks.reduce((sum, block) => sum + (block.data?.kind === 'geometry' ? block.data.triangleCountBeforePartition : 0), 0),
    trianglesAfterPartition: geometryBlocks.reduce((sum, block) => sum + (block.data?.kind === 'geometry' ? block.data.indices.length / 3 : 0), 0),
    partitionFallbackTriangles: geometryBlocks.reduce((sum, block) => sum + (block.data?.kind === 'geometry' ? block.data.partitionFallbackTriangles : 0), 0),
    cacheHit,
    missingDdsTextures: [...missingDdsTextures].sort(),
  };
  return {
    root, nodes, skinned, height, diagnostic, rebindSkins,
    dispose() {
      root.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | undefined;
        if (mat) mat.dispose();
      });
    },
  };
}

/** Wireframe overlay of bounding boxes for the collision debug view. */
export function buildCollisionBounds(model: THREE.Object3D): THREE.Box3Helper {
  const box = new THREE.Box3().setFromObject(model);
  return new THREE.Box3Helper(box, new THREE.Color(0xff3030));
}
