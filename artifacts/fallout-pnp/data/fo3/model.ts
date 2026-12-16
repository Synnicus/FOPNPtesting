import * as THREE from 'three';
import { DDSLoader } from 'three/examples/jsm/loaders/DDSLoader.js';
import { blockData, parseNif, shapeDiffuseTexture, type Mat3, type NifFile, type NifTransform } from './nif.ts';
import { readFo3Asset } from './library.ts';

/** Gamebryo units are roughly 1.4 cm; the root group converts Z-up to Y-up and to metres. */
export const FO3_UNIT_SCALE = 0.01428;

function matrix(transform: NifTransform): THREE.Matrix4 {
  const r = transform.rotation as Mat3;
  const m = new THREE.Matrix4();
  m.set(
    r[0] * transform.scale, r[1] * transform.scale, r[2] * transform.scale, transform.translation[0],
    r[3] * transform.scale, r[4] * transform.scale, r[5] * transform.scale, transform.translation[1],
    r[6] * transform.scale, r[7] * transform.scale, r[8] * transform.scale, transform.translation[2],
    0, 0, 0, 1,
  );
  return m;
}

function applyTransform(object: THREE.Object3D, transform: NifTransform) {
  matrix(transform).decompose(object.position, object.quaternion, object.scale);
}

const textureCache = new Map<string, Promise<THREE.Texture | null>>();

export function loadFo3Texture(path: string): Promise<THREE.Texture | null> {
  const key = path.toLowerCase();
  let pending = textureCache.get(key);
  if (!pending) {
    const full = /^textures[\\/]/i.test(path) ? path : `textures\\${path}`;
    pending = readFo3Asset(full).then(bytes => {
      const copy = bytes.slice().buffer;
      const dds = new DDSLoader().parse(copy, true);
      const texture = new THREE.CompressedTexture(
        dds.mipmaps as unknown as THREE.CompressedTextureMipmap[], dds.width, dds.height,
        dds.format as THREE.CompressedPixelFormat,
      );
      texture.minFilter = dds.mipmapCount === 1 ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.needsUpdate = true;
      return texture;
    }).catch(() => null);
    textureCache.set(key, pending);
  }
  return pending;
}

export interface Fo3BuiltModel {
  /** Y-up, metre-scale group. */
  root: THREE.Group;
  /** Bones/nodes by NIF node name, for animation targeting and equipment attachment. */
  nodes: Map<string, THREE.Object3D>;
  skinned: THREE.SkinnedMesh[];
  /** Local bounding box height in metres. */
  height: number;
  dispose(): void;
}

export interface BuildOptions {
  /** Nodes created by an earlier skeleton NIF, reused so body parts bind to the same bones. */
  sharedNodes?: Map<string, THREE.Object3D>;
  textureOverrides?: Record<string, string>;
  tint?: THREE.ColorRepresentation;
}

export async function buildNifModel(bytes: Uint8Array, options: BuildOptions = {}): Promise<Fo3BuiltModel> {
  const file: NifFile = parseNif(bytes);
  const nodes = options.sharedNodes ?? new Map<string, THREE.Object3D>();
  const objects = new Map<number, THREE.Object3D>();
  const skinned: THREE.SkinnedMesh[] = [];
  const pendingSkins: { mesh: THREE.SkinnedMesh; instance: number }[] = [];
  const texturePromises: Promise<void>[] = [];
  const root = new THREE.Group();
  const content = new THREE.Group();
  content.rotation.x = -Math.PI / 2;
  content.scale.setScalar(FO3_UNIT_SCALE);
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
          if (!texture) return;
          material.map = texture;
          material.color.set(options.tint ?? 0xffffff);
          material.needsUpdate = true;
        }));
      }
      const skin = blockData(file, data.skinInstance, 'skinInstance');
      let mesh: THREE.Mesh;
      if (skin) {
        const skinData = blockData(file, skin.data, 'skinData');
        if (skinData) {
          const count = geometry.vertices.length / 3;
          const indices = new Uint16Array(count * 4);
          const weights = new Float32Array(count * 4);
          const used = new Uint8Array(count);
          skinData.bones.forEach((bone, boneIndex) => {
            for (const { index: vertex, weight } of bone.weights) {
              if (vertex >= count || used[vertex] >= 4) continue;
              const slot = vertex * 4 + used[vertex]++;
              indices[slot] = boneIndex;
              weights[slot] = weight;
            }
          });
          g.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
          g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
          const skinnedMesh = new THREE.SkinnedMesh(g, material);
          pendingSkins.push({ mesh: skinnedMesh, instance: data.skinInstance });
          skinned.push(skinnedMesh);
          mesh = skinnedMesh;
        } else mesh = new THREE.Mesh(g, material);
      } else mesh = new THREE.Mesh(g, material);
      mesh.name = data.name;
      mesh.frustumCulled = false;
      if (!skin) applyTransform(mesh, data.transform);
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
  for (const { mesh, instance } of pendingSkins) {
    const skin = blockData(file, instance, 'skinInstance');
    const skinData = skin && blockData(file, skin.data, 'skinData');
    if (!skin || !skinData) continue;
    const bones: THREE.Bone[] = [];
    const inverses: THREE.Matrix4[] = [];
    skin.bones.forEach((boneRef, i) => {
      const bone = objects.get(boneRef) as THREE.Bone | undefined
        ?? nodes.get((file.blocks[boneRef]?.data as { name?: string } | null)?.name ?? '') as THREE.Bone | undefined;
      if (!bone) return;
      bones.push(bone);
      // NiSkinData stores the skin-to-bone transform, which is the bone's inverse bind matrix.
      inverses.push(matrix(skinData.bones[i].transform));
    });
    if (bones.length === skinData.bones.length) {
      mesh.bind(new THREE.Skeleton(bones, inverses), matrix(skinData.skinTransform).invert());
      content.add(mesh);
    }
  }
  await Promise.all(texturePromises);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const height = Number.isFinite(box.max.y - box.min.y) ? box.max.y - box.min.y : 0;
  return {
    root, nodes, skinned, height,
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
