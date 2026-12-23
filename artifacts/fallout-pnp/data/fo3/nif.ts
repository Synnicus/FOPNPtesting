/**
 * Gamebryo NIF / KF reader for Fallout 3 and New Vegas (version 20.2.0.7, user version 11).
 * Block layouts follow the public nif.xml documentation as summarized in the NVForever spec
 * notes. Block sizes in the header let this reader skip every block type it does not need.
 */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // w, x, y, z (NIF order)
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface NifTransform { translation: Vec3; rotation: Mat3; scale: number }

export interface NifNode {
  kind: 'node';
  name: string;
  transform: NifTransform;
  children: number[];
  properties: number[];
}

export interface NifShape {
  kind: 'shape';
  name: string;
  transform: NifTransform;
  properties: number[];
  data: number;
  skinInstance: number;
}

export interface NifGeometryData {
  kind: 'geometry';
  vertices: Float32Array;
  normals: Float32Array | null;
  uvs: Float32Array | null;
  colors: Float32Array | null;
  indices: Uint32Array;
  triangleCountBeforePartition: number;
  partitionFallbackTriangles: number;
}

export interface NifShaderProperty { kind: 'shader'; textureSet: number }
export interface NifTextureSet { kind: 'textures'; textures: string[] }
export interface NifAlphaProperty { kind: 'alpha'; flags: number; threshold: number }
export interface NifSkinInstance {
  kind: 'skinInstance';
  data: number;
  partition: number;
  skeletonRoot: number;
  bones: number[];
  /** BSDismemberSkinInstance body-part flags and body-part IDs, in file order. */
  dismembermentPartitions?: { flags: number; bodyPart: number }[];
}
export interface NifSkinData {
  kind: 'skinData';
  skinTransform: NifTransform;
  bones: { transform: NifTransform; weights: { index: number; weight: number }[] }[];
}
export interface NifSkinPartition {
  kind: 'skinPartition';
  partitions: {
    bones: number[];
    vertexMap: number[] | null;
    weightsPerVertex: number;
    vertexWeights: Float32Array | null;
    boneIndices: Uint8Array | null;
    triangles?: Uint32Array;
    strips?: Uint32Array[];
  }[];
}

export interface KeyGroup<T> { type: number; keys: { time: number; value: T }[] }
export interface NifTransformData {
  kind: 'transformData';
  rotationType: number;
  rotations: KeyGroup<Quat>;
  eulerRotations: KeyGroup<number>[] | null;
  translations: KeyGroup<Vec3>;
  scales: KeyGroup<number>;
}
export interface NifTransformInterpolator {
  kind: 'transformInterpolator';
  translation: Vec3;
  rotation: Quat;
  scale: number;
  data: number;
}
export interface NifBSplineInterpolator {
  kind: 'bsplineInterpolator';
  translation: Vec3;
  rotation: Quat;
  scale: number;
  start: number;
  stop: number;
  splineData: number;
  basisData: number;
  handles: { translation: number; rotation: number; scale: number };
  compression: { translation: [number, number]; rotation: [number, number]; scale: [number, number] };
}
export interface NifBSplineData { kind: 'bsplineData'; floatPoints: Float32Array; compactPoints: Int16Array }
export interface NifBSplineBasis { kind: 'bsplineBasis'; controlPoints: number }
export interface NifTextKeys { kind: 'textKeys'; keys: { time: number; text: string }[] }
export interface NifControlledBlock { interpolator: number; nodeName: string }
export interface NifControllerSequence {
  kind: 'sequence';
  name: string;
  controlledBlocks: NifControlledBlock[];
  textKeys: number;
  cycleType: number;
  frequency: number;
  start: number;
  stop: number;
}

/** Havok collision block: links to child blocks and/or raw collision points (Havok units). */
export interface NifHavok { kind: 'havok'; refs: number[]; points: Float32Array | null }

export type NifBlockData =
  | NifNode | NifShape | NifGeometryData | NifShaderProperty | NifTextureSet | NifAlphaProperty
  | NifSkinInstance | NifSkinData | NifSkinPartition | NifTransformData | NifTransformInterpolator | NifBSplineInterpolator
  | NifBSplineData | NifBSplineBasis | NifTextKeys | NifControllerSequence | NifHavok;

export interface NifBlock { index: number; type: string; data: NifBlockData | null }

export interface NifFile {
  version: number;
  bsVersion: number;
  blocks: NifBlock[];
  roots: number[];
}

const MAX_BLOCKS = 200_000;
const MAX_ARRAY = 4_000_000;
const NODE_TYPES = new Set([
  'NiNode', 'BSFadeNode', 'BSMultiBoundNode', 'BSValueNode', 'NiBillboardNode', 'BSOrderedNode',
  'BSRangeNode', 'BSBlastNode', 'BSDamageStage', 'BSDebrisNode', 'NiSwitchNode', 'NiLODNode',
]);
const SHAPE_TYPES = new Set(['NiTriShape', 'NiTriStrips', 'BSSegmentedTriShape']);

class Reader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  readonly end: number;
  pos = 0;
  constructor(bytes: Uint8Array, start = 0, end = bytes.length) {
    this.bytes = bytes;
    this.end = end;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = start;
  }
  private need(count: number) {
    if (this.pos + count > this.end) throw new Error('NIF data ended unexpectedly.');
  }
  u8() { this.need(1); return this.view.getUint8(this.pos++); }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16() { this.need(2); const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i32() { this.need(4); const v = this.view.getInt32(this.pos, true); this.pos += 4; return v; }
  f32() { this.need(4); const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v; }
  skip(count: number) { this.need(count); this.pos += count; }
  count(): number {
    const n = this.u32();
    if (n > MAX_ARRAY) throw new Error('NIF array is implausibly large.');
    return n;
  }
  string(length: number): string {
    this.need(length);
    let out = '';
    for (let i = 0; i < length; i++) out += String.fromCharCode(this.bytes[this.pos + i]);
    this.pos += length;
    return out;
  }
  vec3(): Vec3 { return [this.f32(), this.f32(), this.f32()]; }
  quat(): Quat { return [this.f32(), this.f32(), this.f32(), this.f32()]; }
  mat3(): Mat3 { return [this.f32(), this.f32(), this.f32(), this.f32(), this.f32(), this.f32(), this.f32(), this.f32(), this.f32()]; }
  refs(): number[] {
    const n = this.count();
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.i32());
    return out;
  }
}

interface Context { strings: string[]; bsVersion: number }

function str(r: Reader, ctx: Context): string {
  const index = r.u32();
  return index === 0xffffffff ? '' : ctx.strings[index] ?? '';
}

function readAvObject(r: Reader, ctx: Context) {
  const name = str(r, ctx);
  r.refs(); // extra data
  r.i32(); // controller
  if (ctx.bsVersion > 26) r.u32(); else r.u16();
  const translation = r.vec3();
  const rotation = r.mat3();
  const scale = r.f32();
  const properties = r.refs();
  r.i32(); // collision object
  return { name, transform: { translation, rotation, scale }, properties };
}

function readKeyGroup<T>(r: Reader, read: (type: number) => T, valueStride: (type: number) => number): KeyGroup<T> {
  const count = r.count();
  if (count === 0) return { type: 1, keys: [] };
  const type = r.u32();
  const keys: { time: number; value: T }[] = [];
  for (let i = 0; i < count; i++) {
    const time = r.f32();
    const value = read(type);
    r.skip(valueStride(type));
    keys.push({ time, value });
  }
  return { type, keys };
}

function readVecKeys(r: Reader): KeyGroup<Vec3> {
  return readKeyGroup(r, () => r.vec3(), type => (type === 2 ? 24 : type === 3 ? 12 : 0));
}
function readFloatKeys(r: Reader): KeyGroup<number> {
  return readKeyGroup(r, () => r.f32(), type => (type === 2 ? 8 : type === 3 ? 12 : 0));
}

function triangulateStrip(strip: ArrayLike<number>): number[] {
  const triangles: number[] = [];
  for (let i = 2; i < strip.length; i++) {
    const a = strip[i - 2], b = strip[i - 1], c = strip[i];
    if (a === b || b === c || a === c) continue;
    if (i % 2 === 0) triangles.push(a, b, c); else triangles.push(b, a, c);
  }
  return triangles;
}

function readTransformData(r: Reader): NifTransformData {
  const rotationCount = r.count();
  let rotationType = 1;
  const rotations: KeyGroup<Quat> = { type: 1, keys: [] };
  let eulerRotations: KeyGroup<number>[] | null = null;
  if (rotationCount > 0) {
    rotationType = r.u32();
    rotations.type = rotationType;
    if (rotationType === 4) {
      eulerRotations = [readFloatKeys(r), readFloatKeys(r), readFloatKeys(r)];
    } else {
      for (let i = 0; i < rotationCount; i++) {
        const time = r.f32();
        const value = r.quat();
        if (rotationType === 3) r.skip(12);
        rotations.keys.push({ time, value });
      }
    }
  }
  return {
    kind: 'transformData', rotationType, rotations, eulerRotations,
    translations: readVecKeys(r), scales: readFloatKeys(r),
  };
}

function readGeometryData(r: Reader, ctx: Context, strips: boolean): NifGeometryData {
  r.i32(); // group id
  const vertexCount = r.u16();
  r.skip(2);
  const hasVertices = r.u8() !== 0;
  const vertices = new Float32Array(hasVertices ? vertexCount * 3 : 0);
  for (let i = 0; i < vertices.length; i++) vertices[i] = r.f32();
  const dataFlags = r.u16();
  const hasNormals = r.u8() !== 0;
  const normals = hasNormals ? new Float32Array(vertexCount * 3) : null;
  if (normals) {
    for (let i = 0; i < normals.length; i++) normals[i] = r.f32();
    if (dataFlags & 4096) r.skip(vertexCount * 24);
  }
  r.skip(16); // bounding sphere
  const hasColors = r.u8() !== 0;
  const colors = hasColors ? new Float32Array(vertexCount * 4) : null;
  if (colors) for (let i = 0; i < colors.length; i++) colors[i] = r.f32();
  const uvSetCount = ctx.bsVersion > 0 ? dataFlags & 1 : dataFlags & 63;
  let uvs: Float32Array | null = null;
  for (let set = 0; set < uvSetCount; set++) {
    const values = new Float32Array(vertexCount * 2);
    for (let i = 0; i < values.length; i++) values[i] = r.f32();
    if (set === 0) uvs = values;
  }
  r.u16(); // consistency
  r.i32(); // additional data
  const triangleCount = r.u16();
  let indices: Uint32Array;
  if (!strips) {
    r.u32();
    const hasTriangles = r.u8() !== 0;
    indices = new Uint32Array(hasTriangles ? triangleCount * 3 : 0);
    for (let i = 0; i < indices.length; i++) indices[i] = r.u16();
  } else {
    const stripCount = r.u16();
    const lengths: number[] = [];
    for (let i = 0; i < stripCount; i++) lengths.push(r.u16());
    const hasPoints = r.u8() !== 0;
    const out: number[] = [];
    if (hasPoints) {
      for (const length of lengths) {
        const strip: number[] = [];
        for (let i = 0; i < length; i++) strip.push(r.u16());
        out.push(...triangulateStrip(strip));
      }
    }
    indices = Uint32Array.from(out);
  }
  for (const index of indices) {
    if (index >= vertexCount) throw new Error('NIF triangle index is outside the vertex list.');
  }
  return {
    kind: 'geometry',
    vertices,
    normals,
    uvs,
    colors,
    indices,
    triangleCountBeforePartition: indices.length / 3,
    partitionFallbackTriangles: 0,
  };
}

function readTransform(r: Reader): NifTransform {
  const rotation = r.mat3();
  const translation = r.vec3();
  return { rotation, translation, scale: r.f32() };
}

function readHavok(type: string, r: Reader): NifHavok | null {
  switch (type) {
    case 'bhkCollisionObject': { r.i32(); r.u16(); return { kind: 'havok', refs: [r.i32()], points: null }; }
    case 'bhkRigidBody':
    case 'bhkRigidBodyT':
    case 'bhkMoppBvTreeShape':
    case 'bhkTransformShape':
    case 'bhkConvexTransformShape':
      return { kind: 'havok', refs: [r.i32()], points: null };
    case 'bhkListShape': return { kind: 'havok', refs: r.refs(), points: null };
    case 'bhkBoxShape': {
      r.skip(16);
      const [x, y, z] = r.vec3();
      const corners: number[] = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(sx * x, sy * y, sz * z);
      return { kind: 'havok', refs: [], points: new Float32Array(corners) };
    }
    case 'bhkConvexVerticesShape': {
      r.skip(32);
      const count = r.u32();
      if (count > MAX_ARRAY) throw new Error('Implausible collision vertex count.');
      const points = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        points[i * 3] = r.f32(); points[i * 3 + 1] = r.f32(); points[i * 3 + 2] = r.f32(); r.f32();
      }
      return { kind: 'havok', refs: [], points };
    }
    case 'bhkPackedNiTriStripsShape': {
      const subShapes = r.u16();
      r.skip(subShapes * 12 + 52);
      return { kind: 'havok', refs: [r.i32()], points: null };
    }
    case 'hkPackedNiTriStripsData': {
      const triangles = r.u32();
      r.skip(triangles * 20);
      const count = r.u32();
      if (count > MAX_ARRAY) throw new Error('Implausible collision vertex count.');
      if (r.u8() !== 0) throw new Error('Compressed collision vertices are not supported.');
      const points = new Float32Array(count * 3);
      for (let i = 0; i < count * 3; i++) points[i] = r.f32();
      return { kind: 'havok', refs: [], points };
    }
    default: return null;
  }
}

function parseBlock(type: string, r: Reader, ctx: Context): NifBlockData | null {
  if (NODE_TYPES.has(type)) {
    const base = readAvObject(r, ctx);
    return { kind: 'node', ...base, children: r.refs() };
  }
  if (SHAPE_TYPES.has(type)) {
    const base = readAvObject(r, ctx);
    const data = r.i32();
    const skinInstance = r.i32();
    return { kind: 'shape', ...base, data, skinInstance };
  }
  const havok = readHavok(type, r);
  if (havok) return havok;
  switch (type) {
    case 'NiTriShapeData': return readGeometryData(r, ctx, false);
    case 'NiTriStripsData': return readGeometryData(r, ctx, true);
    case 'BSShaderPPLightingProperty':
    case 'Lighting30ShaderProperty': {
      str(r, ctx); r.refs(); r.i32(); // NiObjectNET
      r.u16(); r.u32(); r.u32(); r.u32(); r.f32(); // shade flags, shader type, flags, flags2, env scale
      r.u32(); // clamp mode
      return { kind: 'shader', textureSet: r.i32() };
    }
    case 'BSShaderTextureSet': {
      const count = r.count();
      const textures: string[] = [];
      for (let i = 0; i < count; i++) textures.push(r.string(r.count()));
      return { kind: 'textures', textures };
    }
    case 'NiAlphaProperty': {
      str(r, ctx); r.refs(); r.i32();
      return { kind: 'alpha', flags: r.u16(), threshold: r.u8() };
    }
    case 'NiSkinInstance': {
      const data = r.i32();
      const partition = r.i32();
      const skeletonRoot = r.i32();
      return { kind: 'skinInstance', data, partition, skeletonRoot, bones: r.refs() };
    }
    case 'BSDismemberSkinInstance': {
      const data = r.i32();
      const partition = r.i32();
      const skeletonRoot = r.i32();
      const bones = r.refs();
      const count = r.count();
      const dismembermentPartitions = Array.from({ length: count }, () => ({
        flags: r.u16(),
        bodyPart: r.u16(),
      }));
      return { kind: 'skinInstance', data, partition, skeletonRoot, bones, dismembermentPartitions };
    }
    case 'NiSkinData': {
      const skinTransform = readTransform(r);
      const count = r.count();
      const hasWeights = r.u8() !== 0;
      const bones: NifSkinData['bones'] = [];
      for (let i = 0; i < count; i++) {
        const transform = readTransform(r);
        r.skip(16);
        const vertexCount = r.u16();
        const weights: { index: number; weight: number }[] = [];
        if (hasWeights) for (let j = 0; j < vertexCount; j++) weights.push({ index: r.u16(), weight: r.f32() });
        bones.push({ transform, weights });
      }
      return { kind: 'skinData', skinTransform, bones };
    }
    case 'NiSkinPartition': {
      const count = r.count();
      const partitions: NifSkinPartition['partitions'] = [];
      for (let i = 0; i < count; i++) {
        const vertexCount = r.u16();
        const triangleCount = r.u16();
        const boneCount = r.u16();
        const stripCount = r.u16();
        const weightsPerVertex = r.u16();
        if (vertexCount * Math.max(1, weightsPerVertex) > MAX_ARRAY) {
          throw new Error('Implausible NIF skin partition vertex-weight count.');
        }
        const bones: number[] = [];
        for (let j = 0; j < boneCount; j++) bones.push(r.u16());
        const vertexMap = r.u8() !== 0
          ? Array.from({ length: vertexCount }, () => r.u16())
          : null;
        const vertexWeights = r.u8() !== 0
          ? Float32Array.from({ length: vertexCount * weightsPerVertex }, () => r.f32())
          : null;
        const stripLengths = Array.from({ length: stripCount }, () => r.u16());
        const strips: Uint32Array[] = [];
        const triangles: number[] = [];
        if (r.u8() !== 0) {
          if (stripCount > 0) {
            for (const length of stripLengths) {
              const strip = Uint32Array.from({ length }, () => r.u16());
              strips.push(strip);
              triangles.push(...triangulateStrip(strip));
            }
          } else {
            for (let j = 0; j < triangleCount * 3; j++) triangles.push(r.u16());
          }
        }
        const boneIndices = r.u8() !== 0
          ? Uint8Array.from({ length: vertexCount * weightsPerVertex }, () => r.u8())
          : null;
        partitions.push({
          bones, vertexMap, weightsPerVertex, vertexWeights, boneIndices,
          triangles: Uint32Array.from(triangles), strips,
        });
      }
      return { kind: 'skinPartition', partitions };
    }
    case 'NiTransformData':
    case 'NiKeyframeData':
      return readTransformData(r);
    case 'NiTransformInterpolator':
      return { kind: 'transformInterpolator', translation: r.vec3(), rotation: r.quat(), scale: r.f32(), data: r.i32() };
    case 'NiBSplineCompTransformInterpolator':
    case 'NiBSplineTransformInterpolator': {
      const start = r.f32(), stop = r.f32(), splineData = r.i32(), basisData = r.i32();
      const translation = r.vec3(), rotation = r.quat(), scale = r.f32();
      const handles = { translation: r.u32(), rotation: r.u32(), scale: r.u32() };
      const comp = type === 'NiBSplineCompTransformInterpolator';
      const compression = {
        translation: (comp ? [r.f32(), r.f32()] : [0, 1]) as [number, number],
        rotation: (comp ? [r.f32(), r.f32()] : [0, 1]) as [number, number],
        scale: (comp ? [r.f32(), r.f32()] : [0, 1]) as [number, number],
      };
      return { kind: 'bsplineInterpolator', translation, rotation, scale, start, stop, splineData, basisData, handles, compression };
    }
    case 'NiBSplineData': {
      const floatCount = r.count();
      const floatPoints = new Float32Array(floatCount);
      for (let i = 0; i < floatCount; i++) floatPoints[i] = r.f32();
      const compactCount = r.count();
      const compactPoints = new Int16Array(compactCount);
      for (let i = 0; i < compactCount; i++) compactPoints[i] = r.i16();
      return { kind: 'bsplineData', floatPoints, compactPoints };
    }
    case 'NiBSplineBasisData': return { kind: 'bsplineBasis', controlPoints: r.u32() };
    case 'NiTextKeyExtraData': {
      str(r, ctx);
      const count = r.count();
      const keys: { time: number; text: string }[] = [];
      for (let i = 0; i < count; i++) {
        if (i === 0) r.u32(); // key type, present once when there are keys
        keys.push({ time: r.f32(), text: str(r, ctx) });
      }
      return { kind: 'textKeys', keys };
    }
    case 'NiControllerSequence': {
      const name = str(r, ctx);
      const count = r.count();
      r.u32(); // array grow-by
      const controlledBlocks: NifControlledBlock[] = [];
      for (let i = 0; i < count; i++) {
        const interpolator = r.i32();
        r.i32(); // controller
        r.u8(); // priority
        const nodeName = str(r, ctx);
        str(r, ctx); str(r, ctx); str(r, ctx); str(r, ctx);
        controlledBlocks.push({ interpolator, nodeName });
      }
      r.f32(); // weight
      const textKeys = r.i32();
      const cycleType = r.u32();
      const frequency = r.f32();
      const start = r.f32();
      const stop = r.f32();
      return { kind: 'sequence', name, controlledBlocks, textKeys, cycleType, frequency, start, stop };
    }
    default: return null;
  }
}

export function parseNif(bytes: Uint8Array): NifFile {
  const r = new Reader(bytes);
  let lineEnd = 0;
  while (lineEnd < Math.min(bytes.length, 80) && bytes[lineEnd] !== 0x0a) lineEnd++;
  const line = r.string(lineEnd);
  r.skip(1);
  if (!line.startsWith('Gamebryo File Format, Version 20.2.0.7')) {
    throw new Error('Only Fallout 3 / New Vegas NIF files (version 20.2.0.7) are supported.');
  }
  const version = r.u32();
  if (version !== 0x14020007) throw new Error('Unexpected NIF version.');
  if (r.u8() !== 1) throw new Error('Big-endian NIF files are not supported.');
  r.u32(); // user version
  const blockCount = r.u32();
  if (blockCount > MAX_BLOCKS) throw new Error('NIF block count is implausible.');
  const bsVersion = r.u32();
  for (let i = 0; i < 3; i++) r.skip(r.u8()); // author, process script, export script
  const typeCount = r.u16();
  const typeNames: string[] = [];
  for (let i = 0; i < typeCount; i++) typeNames.push(r.string(r.count()));
  const blockTypes: number[] = [];
  for (let i = 0; i < blockCount; i++) blockTypes.push(r.u16() & 0x7fff);
  const blockSizes: number[] = [];
  for (let i = 0; i < blockCount; i++) blockSizes.push(r.u32());
  const stringCount = r.count();
  r.u32();
  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) strings.push(r.string(r.count()));
  const groups = r.count();
  r.skip(groups * 4);

  const ctx: Context = { strings, bsVersion };
  const blocks: NifBlock[] = [];
  for (let i = 0; i < blockCount; i++) {
    const type = typeNames[blockTypes[i]];
    if (type === undefined) throw new Error('NIF block has an unknown type index.');
    const start = r.pos;
    const size = blockSizes[i];
    if (start + size > bytes.length) throw new Error('NIF block extends past the end of the file.');
    let data: NifBlockData | null = null;
    try {
      data = parseBlock(type, new Reader(bytes, start, start + size), ctx);
    } catch {
      data = null; // A block this reader mis-decodes is skipped; the file stays usable.
    }
    blocks.push({ index: i, type, data });
    r.pos = start + size;
  }
  const rootCount = r.count();
  const roots: number[] = [];
  for (let i = 0; i < rootCount; i++) roots.push(r.i32());
  const file: NifFile = { version, bsVersion, blocks, roots };
  for (const block of blocks) {
    if (block.data?.kind !== 'shape' || block.data.skinInstance < 0) continue;
    const geometry = blockData(file, block.data.data, 'geometry');
    const skin = blockData(file, block.data.skinInstance, 'skinInstance');
    const partition = skin && blockData(file, skin.partition, 'skinPartition');
    if (!geometry || !skin || !partition || geometry.vertices.length === 0 || geometry.indices.length > 0) continue;
    const fallback: number[] = [];
    for (const part of partition.partitions) {
      for (const localIndex of part.triangles ?? []) {
        const vertexIndex = part.vertexMap?.[localIndex] ?? localIndex;
        if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= geometry.vertices.length / 3) {
          fallback.length = 0;
          break;
        }
        fallback.push(vertexIndex);
      }
      if (fallback.length === 0 && (part.triangles?.length ?? 0) > 0) break;
    }
    if (fallback.length > 0) {
      geometry.indices = Uint32Array.from(fallback);
      geometry.partitionFallbackTriangles = fallback.length / 3;
    }
  }
  return file;
}

export function blockData<T extends NifBlockData['kind']>(
  file: NifFile,
  index: number,
  kind: T,
): Extract<NifBlockData, { kind: T }> | null {
  const block = file.blocks[index];
  return block?.data?.kind === kind ? block.data as Extract<NifBlockData, { kind: T }> : null;
}

/** Diffuse texture path of a shape, from its BSShader property's texture set. */
export function shapeDiffuseTexture(file: NifFile, shape: NifShape): string | null {
  for (const property of shape.properties) {
    const shader = blockData(file, property, 'shader');
    if (!shader) continue;
    const set = blockData(file, shader.textureSet, 'textures');
    if (set?.textures[0]) return set.textures[0];
  }
  return null;
}

export interface SequenceTrack {
  node: string;
  times: number[];
  translations: Vec3[] | null;
  rotations: Quat[] | null;
  scales: number[] | null;
}

export interface KfSequence {
  name: string;
  duration: number;
  /** 0 loop, 1 reverse, 2 clamp. */
  cycleType: number;
  tracks: SequenceTrack[];
  textKeys: { time: number; text: string }[];
}

function normalizeQuat(q: Quat): Quat {
  const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

function slerp(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  if (dot > 0.9995) {
    return normalizeQuat([0, 1, 2, 3].map(i => a[i] + (sign * b[i] - a[i]) * t) as Quat);
  }
  const theta = Math.acos(Math.min(1, dot));
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  return [0, 1, 2, 3].map(i => wa * a[i] + wb * sign * b[i]) as Quat;
}

export function eulerToQuat(x: number, y: number, z: number): Quat {
  const cx = Math.cos(x / 2), sx = Math.sin(x / 2);
  const cy = Math.cos(y / 2), sy = Math.sin(y / 2);
  const cz = Math.cos(z / 2), sz = Math.sin(z / 2);
  // NIF Euler keys apply X, then Y, then Z (matrix = Rz * Ry * Rx).
  return [
    cx * cy * cz + sx * sy * sz,
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
  ];
}

/** Cubic open-uniform B-spline evaluation over `dim`-component control points. */
export function evalBSpline(points: Float32Array, dim: number, u: number): number[] {
  const n = points.length / dim;
  const out = new Array<number>(dim).fill(0);
  if (n === 0) return out;
  if (n === 1) return Array.from(points.subarray(0, dim));
  const x01 = Math.min(1, Math.max(0, u));
  if (n < 4) {
    // Lower-degree fallback (degree n - 1) via repeated linear blends.
    let level: number[][] = [];
    for (let i = 0; i < n; i++) level.push(Array.from(points.subarray(i * dim, (i + 1) * dim)));
    while (level.length > 1) {
      level = level.slice(1).map((p, i) => p.map((v, c) => level[i][c] * (1 - x01) + v * x01));
    }
    return level[0];
  }
  const maxKnot = n - 3;
  const x = x01 * maxKnot;
  const knot = (i: number) => (i <= 3 ? 0 : i >= n ? maxKnot : i - 3);
  const s = Math.min(n - 1, 3 + (x >= 1 ? Math.floor(x) : 0));
  const base = s - 3;
  const weights = (lo: number, hi: number) => {
    const denom = hi - lo;
    const alpha = denom > 0 ? (x - lo) / denom : 0;
    return [1 - alpha, alpha];
  };
  const k = [s - 2, s - 1, s, s + 1, s + 2, s + 3].map(knot);
  const steps = [
    weights(k[2], k[5]), weights(k[1], k[4]), weights(k[0], k[3]),
    weights(k[2], k[4]), weights(k[1], k[3]), weights(k[2], k[3]),
  ];
  for (let c = 0; c < dim; c++) {
    const p0 = points[base * dim + c];
    let p1 = points[(base + 1) * dim + c];
    let p2 = points[(base + 2) * dim + c];
    let p3 = points[(base + 3) * dim + c];
    p3 = steps[0][0] * p2 + steps[0][1] * p3;
    p2 = steps[1][0] * p1 + steps[1][1] * p2;
    p1 = steps[2][0] * p0 + steps[2][1] * p1;
    p3 = steps[3][0] * p2 + steps[3][1] * p3;
    p2 = steps[4][0] * p1 + steps[4][1] * p2;
    out[c] = steps[5][0] * p2 + steps[5][1] * p3;
  }
  return out;
}

const SPLINE_SAMPLE_RATE = 30;

function trackFromBSpline(file: NifFile, node: string, it: NifBSplineInterpolator): SequenceTrack | null {
  const spline = blockData(file, it.splineData, 'bsplineData');
  const basis = blockData(file, it.basisData, 'bsplineBasis');
  if (!spline || !basis) return null;
  const channel = (handle: number, dim: number, [offset, half]: [number, number]): Float32Array | null => {
    if (handle === 0xffff || handle === 0xffffffff) return null;
    const end = handle + basis.controlPoints * dim;
    if (spline.compactPoints.length >= end && spline.compactPoints.length > 0 && (half !== 0 || offset !== 0)) {
      const out = new Float32Array(basis.controlPoints * dim);
      for (let i = 0; i < out.length; i++) out[i] = offset + (spline.compactPoints[handle + i] / 32767) * half;
      return out;
    }
    if (spline.floatPoints.length >= end) return spline.floatPoints.slice(handle, end);
    return null;
  };
  const t = channel(it.handles.translation, 3, it.compression.translation);
  const q = channel(it.handles.rotation, 4, it.compression.rotation);
  const s = channel(it.handles.scale, 1, it.compression.scale);
  if (!t && !q && !s) return null;
  const duration = Math.max(1e-3, it.stop - it.start);
  const samples = Math.max(2, Math.ceil(duration * SPLINE_SAMPLE_RATE) + 1);
  const times: number[] = [];
  const translations: Vec3[] | null = t ? [] : null;
  const rotations: Quat[] | null = q ? [] : null;
  const scales: number[] | null = s ? [] : null;
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    times.push(it.start + u * duration);
    if (t && translations) translations.push(evalBSpline(t, 3, u) as Vec3);
    if (q && rotations) rotations.push(normalizeQuat(evalBSpline(q, 4, u) as Quat));
    if (s && scales) scales.push(evalBSpline(s, 1, u)[0]);
  }
  return { node, times, translations, rotations, scales };
}

function trackFromKeys(file: NifFile, node: string, it: NifTransformInterpolator): SequenceTrack | null {
  const data = blockData(file, it.data, 'transformData');
  if (!data) return null;
  const timeSet = new Set<number>();
  data.translations.keys.forEach(key => timeSet.add(key.time));
  data.scales.keys.forEach(key => timeSet.add(key.time));
  if (data.eulerRotations) data.eulerRotations.forEach(group => group.keys.forEach(key => timeSet.add(key.time)));
  else data.rotations.keys.forEach(key => timeSet.add(key.time));
  const times = [...timeSet].sort((a, b) => a - b);
  if (times.length === 0) return null;
  const sample = <T,>(keys: { time: number; value: T }[], time: number, mix: (a: T, b: T, t: number) => T): T | null => {
    if (keys.length === 0) return null;
    if (time <= keys[0].time) return keys[0].value;
    for (let i = 1; i < keys.length; i++) {
      if (time <= keys[i].time) {
        const span = keys[i].time - keys[i - 1].time;
        return span > 0 ? mix(keys[i - 1].value, keys[i].value, (time - keys[i - 1].time) / span) : keys[i].value;
      }
    }
    return keys[keys.length - 1].value;
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const translations = data.translations.keys.length
    ? times.map(time => sample(data.translations.keys, time, (a, b, t): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)])!)
    : null;
  const scales = data.scales.keys.length ? times.map(time => sample(data.scales.keys, time, lerp)!) : null;
  let rotations: Quat[] | null = null;
  if (data.eulerRotations) {
    const [gx, gy, gz] = data.eulerRotations;
    if (gx.keys.length || gy.keys.length || gz.keys.length) {
      rotations = times.map(time => eulerToQuat(
        sample(gx.keys, time, lerp) ?? 0, sample(gy.keys, time, lerp) ?? 0, sample(gz.keys, time, lerp) ?? 0,
      ));
    }
  } else if (data.rotations.keys.length) {
    rotations = times.map(time => normalizeQuat(sample(data.rotations.keys, time, slerp)!));
  }
  return { node, times, translations, rotations, scales };
}

/** Convert the controller sequences in a KF file into per-node transform tracks. */
export function parseKf(bytes: Uint8Array): KfSequence[] {
  const file = parseNif(bytes);
  const sequences: KfSequence[] = [];
  for (const block of file.blocks) {
    if (block.data?.kind !== 'sequence') continue;
    const sequence = block.data;
    const tracks: SequenceTrack[] = [];
    for (const controlled of sequence.controlledBlocks) {
      if (!controlled.nodeName || controlled.interpolator < 0) continue;
      const interpolator = file.blocks[controlled.interpolator]?.data;
      let track: SequenceTrack | null = null;
      if (interpolator?.kind === 'transformInterpolator') track = trackFromKeys(file, controlled.nodeName, interpolator);
      else if (interpolator?.kind === 'bsplineInterpolator') track = trackFromBSpline(file, controlled.nodeName, interpolator);
      if (track) tracks.push(track);
    }
    const textKeys = blockData(file, sequence.textKeys, 'textKeys')?.keys ?? [];
    sequences.push({
      name: sequence.name,
      duration: Math.max(0, sequence.stop - sequence.start),
      cycleType: sequence.cycleType,
      tracks: tracks.map(track => ({ ...track, times: track.times.map(time => time - sequence.start) })),
      textKeys: textKeys.map(key => ({ ...key, time: key.time - sequence.start })),
    });
  }
  return sequences;
}
