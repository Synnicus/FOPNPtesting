const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface GlbTextureReport {
  supportedTextureCount: number;
  omittedTextureCount: number;
  unsupportedTextureFormats: string[];
}

export type ModelFormatErrorCode =
  | 'invalid-base64' | 'invalid-glb' | 'unsupported-glb'
  | 'invalid-stl' | 'missing-geometry';

export class ModelFormatError extends Error {
  readonly code: ModelFormatErrorCode;
  constructor(code: ModelFormatErrorCode) { super(code); this.code = code; }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    result += BASE64[a >> 2] + BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)]
      + (b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)])
      + (c === undefined ? '=' : BASE64[c & 63]);
  }
  return result;
}

export function base64ToBytes(source: string): Uint8Array {
  const clean = source.replace(/\s/g, '').replace(/=+$/, '');
  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64.length; i++) lookup[BASE64.charCodeAt(i)] = i;
  const bytes = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let out = 0, buffer = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i), value = code < 128 ? lookup[code] : -1;
    if (value < 0) throw new ModelFormatError('invalid-base64');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (out < bytes.length) bytes[out++] = (buffer >> bits) & 255;
    }
  }
  return bytes.subarray(0, out);
}

function textFromBytes(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return text;
}

export function decodeModelDataUri(uri: string): Uint8Array {
  const comma = uri.indexOf(',');
  if (comma < 0) throw new ModelFormatError('invalid-base64');
  return base64ToBytes(uri.slice(comma + 1));
}

interface ParsedGlb { value: Record<string, any>; bin?: Uint8Array }

function parseGlb(bytes: Uint8Array): ParsedGlb {
  if (bytes.length < 20 || textFromBytes(bytes.subarray(0, 4)) !== 'glTF') throw new ModelFormatError('invalid-glb');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.length) throw new ModelFormatError('unsupported-glb');
  let cursor = 12, json: Record<string, any> | null = null, bin: Uint8Array | undefined;
  while (cursor + 8 <= bytes.length) {
    const length = view.getUint32(cursor, true), type = view.getUint32(cursor + 4, true);
    cursor += 8;
    if (length > bytes.length - cursor) throw new ModelFormatError('invalid-glb');
    const chunk = bytes.subarray(cursor, cursor + length);
    if (type === 0x4e4f534a && json === null) {
      try { json = JSON.parse(textFromBytes(chunk).replace(/\0+$/g, '').trim()) as Record<string, any>; }
      catch { throw new ModelFormatError('invalid-glb'); }
    } else if (type === 0x004e4942 && !bin) bin = chunk;
    else throw new ModelFormatError('unsupported-glb');
    cursor += length;
  }
  if (cursor !== bytes.length || !json || json.asset?.version !== '2.0') throw new ModelFormatError('unsupported-glb');
  return { value: json, bin };
}

function glbTriangleCount(json: Record<string, any>): number {
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  let count = 0;
  for (const mesh of Array.isArray(json.meshes) ? json.meshes : []) {
    for (const primitive of Array.isArray(mesh.primitives) ? mesh.primitives : []) {
      const position = accessors[primitive.attributes?.POSITION];
      const indices = primitive.indices === undefined ? undefined : accessors[primitive.indices];
      if (!position || !Number.isInteger(position.count) || position.count < 3) throw new ModelFormatError('missing-geometry');
      const vertexCount = indices?.count ?? position.count;
      count += (primitive.mode ?? 4) === 4 ? Math.floor(vertexCount / 3) : Math.max(0, vertexCount - 2);
    }
  }
  return count;
}

const TEXTURE_SLOTS = [
  ['pbrMetallicRoughness', 'baseColorTexture'],
  ['pbrMetallicRoughness', 'metallicRoughnessTexture'],
  [null, 'normalTexture'],
  [null, 'occlusionTexture'],
  [null, 'emissiveTexture'],
] as const;

function imageBytes(image: Record<string, any>, bin: Uint8Array | undefined, bufferViews: any[]): Uint8Array | null {
  if (typeof image.uri === 'string') {
    const match = image.uri.match(/^data:(image\/[^;,]+);base64,([a-z0-9+/]+={0,2})$/i);
    if (!match || (image.mimeType && match[1].toLowerCase() !== String(image.mimeType).toLowerCase())) return null;
    try { return base64ToBytes(match[2]); } catch { return null; }
  }
  if (!bin || !Number.isInteger(image.bufferView) || image.bufferView < 0) return null;
  const view = bufferViews[image.bufferView];
  if (!view || (view.buffer ?? 0) !== 0 || !Number.isInteger(view.byteOffset ?? 0)
    || !Number.isInteger(view.byteLength) || view.byteOffset < 0 || view.byteLength < 1
    || view.byteOffset + view.byteLength > bin.length) return null;
  return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
}

function isKtx2(bytes: Uint8Array): boolean {
  return bytes.length >= 12
    && bytes[0] === 0xab && bytes[1] === 0x4b && bytes[2] === 0x54 && bytes[3] === 0x58
    && bytes[4] === 0x20 && bytes[5] === 0x32 && bytes[6] === 0x30 && bytes[7] === 0xbb
    && bytes[8] === 0x0d && bytes[9] === 0x0a && bytes[10] === 0x1a && bytes[11] === 0x0a;
}

type DecodedKtx2Image = { bytes: Uint8Array; mimeType: 'image/png' };

async function decodeReferencedKtx2Images(
  value: Record<string, any>,
  bin: Uint8Array | undefined,
): Promise<Map<number, DecodedKtx2Image>> {
  const images = Array.isArray(value.images) ? value.images : [];
  const bufferViews = Array.isArray(value.bufferViews) ? value.bufferViews : [];
  const decoded = new Map<number, DecodedKtx2Image>();
  const basisSources = new Set<number>();
  for (const texture of Array.isArray(value.textures) ? value.textures : []) {
    const source = texture?.extensions?.KHR_texture_basisu?.source;
    if (Number.isInteger(source) && source >= 0 && source < images.length) basisSources.add(source);
  }
  if (!basisSources.size) return decoded;

  let decodeKtx2ToPng: (bytes: Uint8Array) => Promise<Uint8Array>;
  try {
    ({ decodeKtx2ToPng } = await import('./basisTextureDecoder'));
  } catch {
    return decoded;
  }
  for (const source of basisSources) {
    const image = images[source];
    const payload = image ? imageBytes(image, bin, bufferViews) : null;
    if (!payload || (image.mimeType !== 'image/ktx2' && !isKtx2(payload))) continue;
    try {
      decoded.set(source, { bytes: await decodeKtx2ToPng(payload), mimeType: 'image/png' });
    } catch {
      // Keep the original image so a texture.source fallback can still be selected.
    }
  }
  return decoded;
}

function imageDimensions(bytes: Uint8Array, mimeType: string): { width: number; height: number } | null {
  if (mimeType === 'image/png') {
    if (bytes.length < 24 || textFromBytes(bytes.subarray(0, 8)) !== '\x89PNG\r\n\x1a\n'
      || textFromBytes(bytes.subarray(12, 16)) !== 'IHDR') return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
  }
  if (mimeType === 'image/webp') {
    if (bytes.length < 30 || textFromBytes(bytes.subarray(0, 4)) !== 'RIFF'
      || textFromBytes(bytes.subarray(8, 12)) !== 'WEBP') return null;
    const chunk = textFromBytes(bytes.subarray(12, 16));
    if (chunk === 'VP8X') {
      return {
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      };
    }
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      return {
        width: 1 + bytes[21] + ((bytes[22] & 0x3f) << 8),
        height: 1 + ((bytes[22] >> 6) & 0x03) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10),
      };
    }
    if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return {
        width: ((bytes[26] << 8) | bytes[27]) & 0x3fff,
        height: ((bytes[28] << 8) | bytes[29]) & 0x3fff,
      };
    }
    return null;
  }
  if (mimeType !== 'image/jpeg' || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let cursor = 2;
  while (cursor + 3 < bytes.length) {
    if (bytes[cursor] !== 0xff) return null;
    while (cursor < bytes.length && bytes[cursor] === 0xff) cursor++;
    if (cursor >= bytes.length) return null;
    const marker = bytes[cursor++];
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (cursor + 2 > bytes.length) return null;
    const length = (bytes[cursor] << 8) | bytes[cursor + 1];
    if (length < 2 || cursor + length > bytes.length) return null;
    if (frameMarkers.has(marker)) {
      if (length < 7) return null;
      return { height: (bytes[cursor + 3] << 8) | bytes[cursor + 4], width: (bytes[cursor + 5] << 8) | bytes[cursor + 6] };
    }
    cursor += length;
  }
  return null;
}

function prepareGlbTextures(
  value: Record<string, any>,
  bin: Uint8Array | undefined,
  decodedKtx2Images?: Map<number, DecodedKtx2Image>,
) {
  const images = Array.isArray(value.images) ? value.images : [];
  const textures = Array.isArray(value.textures) ? value.textures : [];
  const bufferViews = Array.isArray(value.bufferViews) ? value.bufferViews : [];
  const referenced = new Set<number>();
  let omittedTextureCount = 0;
  const unsupportedTextureFormats = new Set<string>();

  for (const material of Array.isArray(value.materials) ? value.materials : []) {
    for (const [parentKey, slotKey] of TEXTURE_SLOTS) {
      const parent = parentKey ? material[parentKey] : material;
      const textureInfo = parent?.[slotKey];
      if (textureInfo === undefined) continue;
      const textureIndex = textureInfo?.index;
      if (!Number.isInteger(textureIndex) || textureIndex < 0 || textureIndex >= textures.length) {
        delete parent[slotKey];
        omittedTextureCount++;
      } else referenced.add(textureIndex);
    }
  }

  const textureIndexMap = new Map<number, number>();
  const imageIndexMap = new Map<number, number>();
  const safeTextures: any[] = [];
  const safeImages: any[] = [];
  for (const oldTextureIndex of referenced) {
    const texture = textures[oldTextureIndex];
    const webpSource = texture?.extensions?.EXT_texture_webp?.source;
    const basisSource = texture?.extensions?.KHR_texture_basisu?.source;
    const imageIndices = [...new Set([webpSource, basisSource, texture?.source].filter(
      (index): index is number => Number.isInteger(index) && index >= 0,
    ))];
    let imageIndex: number | undefined;
    let image: Record<string, any> | undefined;
    let payload: Uint8Array | null = null;
    let mimeType: string | undefined;
    for (const candidateIndex of imageIndices) {
      const candidateImage = images[candidateIndex];
      const decoded = decodedKtx2Images?.get(candidateIndex);
      const candidatePayload = decoded?.bytes ?? (candidateImage ? imageBytes(candidateImage, bin, bufferViews) : null);
      const candidateMimeType = decoded?.mimeType ?? candidateImage?.mimeType?.toLowerCase()
        ?? (typeof candidateImage?.uri === 'string'
          ? candidateImage.uri.match(/^data:(image\/[^;,]+);/i)?.[1].toLowerCase()
          : undefined);
      const dimensions = candidatePayload && candidateMimeType
        ? imageDimensions(candidatePayload, candidateMimeType)
        : null;
      const candidateSupported = !!candidatePayload
        && (candidateMimeType === 'image/png' || candidateMimeType === 'image/jpeg' || candidateMimeType === 'image/webp')
        && !!dimensions && dimensions.width > 0 && dimensions.height > 0
        && Number.isFinite(dimensions.width) && Number.isFinite(dimensions.height);
      if (candidateSupported) {
        imageIndex = candidateIndex;
        image = decoded
          ? {
            ...candidateImage,
            mimeType: decoded.mimeType,
            uri: `data:${decoded.mimeType};base64,${bytesToBase64(decoded.bytes)}`,
            bufferView: undefined,
          }
          : candidateImage;
        payload = candidatePayload;
        mimeType = candidateMimeType;
        break;
      }
      const unsupportedName = candidateImage?.mimeType?.toLowerCase()
        ?? (candidateIndex === basisSource ? 'KTX2 / Basis (KHR_texture_basisu)' : undefined)
        ?? (typeof candidateImage?.uri === 'string'
          ? candidateImage.uri.match(/^data:([^;,]+)/i)?.[1].toLowerCase()
          : undefined);
      if (unsupportedName) {
        unsupportedTextureFormats.add(unsupportedName === 'image/ktx2'
          ? 'KTX2 / Basis (KHR_texture_basisu)'
          : unsupportedName);
      } else if (texture?.extensions?.KHR_texture_basisu) {
        unsupportedTextureFormats.add('KTX2 / Basis (KHR_texture_basisu)');
      } else {
        unsupportedTextureFormats.add('unknown image format or invalid image data');
      }
    }
    if (imageIndex === undefined || !image || !payload || !mimeType) {
      omittedTextureCount++;
      continue;
    }

    let mappedImageIndex = imageIndexMap.get(imageIndex);
    if (mappedImageIndex === undefined) {
      mappedImageIndex = safeImages.length;
      imageIndexMap.set(imageIndex, mappedImageIndex);
      const safeImage = { ...image };
      if (typeof safeImage.uri !== 'string') {
        safeImage.uri = `data:${mimeType};base64,${bytesToBase64(payload)}`;
        delete safeImage.bufferView;
      }
      safeImages.push(safeImage);
    }
    const safeTexture = { ...texture, source: mappedImageIndex };
    if (webpSource === imageIndex) {
      safeTexture.extensions = {
        ...safeTexture.extensions,
        EXT_texture_webp: { ...safeTexture.extensions.EXT_texture_webp, source: mappedImageIndex },
      };
    } else if (safeTexture.extensions) {
      const { EXT_texture_webp: _webp, KHR_texture_basisu: _basis, ...otherExtensions } = safeTexture.extensions;
      safeTexture.extensions = Object.keys(otherExtensions).length ? otherExtensions : undefined;
    }
    if (!Number.isInteger(safeTexture.sampler) || safeTexture.sampler < 0
      || safeTexture.sampler >= (Array.isArray(value.samplers) ? value.samplers.length : 0)) {
      delete safeTexture.sampler;
    }
    textureIndexMap.set(oldTextureIndex, safeTextures.length);
    safeTextures.push(safeTexture);
  }

  for (const material of Array.isArray(value.materials) ? value.materials : []) {
    for (const [parentKey, slotKey] of TEXTURE_SLOTS) {
      const parent = parentKey ? material[parentKey] : material;
      const textureInfo = parent?.[slotKey];
      if (!textureInfo) continue;
      const mappedIndex = textureIndexMap.get(textureInfo.index);
      if (mappedIndex === undefined) delete parent[slotKey];
      else textureInfo.index = mappedIndex;
    }
  }

  value.images = safeImages;
  value.textures = safeTextures;
  if (!safeImages.length) delete value.images;
  if (!safeTextures.length) delete value.textures;
  if (safeTextures.some(texture => texture.extensions?.EXT_texture_webp)) {
    value.extensionsUsed = ['EXT_texture_webp'];
    if (value.extensionsRequired?.includes('EXT_texture_webp')) value.extensionsRequired = ['EXT_texture_webp'];
    else delete value.extensionsRequired;
  } else {
    delete value.extensionsUsed;
    delete value.extensionsRequired;
  }
  return {
    supportedTextureCount: safeImages.length,
    omittedTextureCount,
    unsupportedTextureFormats: [...unsupportedTextureFormats].sort(),
  } satisfies GlbTextureReport;
}

export function inspectGlbTextures(bytes: Uint8Array): GlbTextureReport {
  const { value, bin } = parseGlb(bytes);
  return prepareGlbTextures(value, bin);
}

export async function inspectGlbTexturesAsync(bytes: Uint8Array): Promise<GlbTextureReport> {
  const { value, bin } = parseGlb(bytes);
  const decodedKtx2Images = await decodeReferencedKtx2Images(value, bin);
  return prepareGlbTextures(value, bin, decodedKtx2Images);
}

function encodeGlb(value: Record<string, any>, bin: Uint8Array | undefined): ArrayBuffer {
  const rawJson = new TextEncoder().encode(JSON.stringify(value));
  const jsonLength = Math.ceil(rawJson.length / 4) * 4;
  const paddedJson = new Uint8Array(jsonLength).fill(0x20);
  paddedJson.set(rawJson);
  const binLength = bin ? Math.ceil(bin.length / 4) * 4 : 0;
  const total = 12 + 8 + jsonLength + (binLength ? 8 + binLength : 0);
  const result = new ArrayBuffer(total);
  const view = new DataView(result), target = new Uint8Array(result);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true); target.set(paddedJson, 20);
  if (bin && binLength) {
    const offset = 20 + jsonLength;
    view.setUint32(offset, binLength, true); view.setUint32(offset + 4, 0x004e4942, true); target.set(bin, offset + 8);
  }
  return result;
}

/** Replace decodable embedded Basis images without disturbing unsupported images or GLB geometry. */
export async function normalizeGlbKtx2Textures(bytes: Uint8Array): Promise<Uint8Array> {
  const { value, bin } = parseGlb(bytes);
  const decodedKtx2Images = await decodeReferencedKtx2Images(value, bin);
  if (!decodedKtx2Images.size) return bytes;

  for (const [imageIndex, decoded] of decodedKtx2Images) {
    const image = value.images[imageIndex];
    image.uri = `data:${decoded.mimeType};base64,${bytesToBase64(decoded.bytes)}`;
    image.mimeType = decoded.mimeType;
    delete image.bufferView;
  }
  for (const texture of value.textures ?? []) {
    const basis = texture?.extensions?.KHR_texture_basisu;
    if (!basis || !decodedKtx2Images.has(basis.source)) continue;
    texture.source = basis.source;
    const { KHR_texture_basisu: _basis, ...otherExtensions } = texture.extensions;
    texture.extensions = Object.keys(otherExtensions).length ? otherExtensions : undefined;
  }
  if (!(value.textures ?? []).some((texture: any) => texture?.extensions?.KHR_texture_basisu)) {
    if (Array.isArray(value.extensionsUsed)) {
      value.extensionsUsed = value.extensionsUsed.filter((extension: string) => extension !== 'KHR_texture_basisu');
      if (!value.extensionsUsed.length) delete value.extensionsUsed;
    }
    if (Array.isArray(value.extensionsRequired)) {
      value.extensionsRequired = value.extensionsRequired.filter((extension: string) => extension !== 'KHR_texture_basisu');
      if (!value.extensionsRequired.length) delete value.extensionsRequired;
    }
  }
  return new Uint8Array(encodeGlb(value, bin));
}

export function validateModelBytes(bytes: Uint8Array, format: 'glb' | 'stl'): void {
  if (format === 'stl') {
    if (bytes.length < 15) throw new ModelFormatError('invalid-stl');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const binaryTriangles = bytes.length >= 84 ? view.getUint32(80, true) : 0;
    const isBinary = binaryTriangles > 0 && bytes.length === 84 + binaryTriangles * 50;
    let triangles = 0;
    if (isBinary) triangles = binaryTriangles;
    else {
      const source = textFromBytes(bytes);
      if (!/^\s*solid(?:\s|$)/i.test(source) || !/endsolid\b/i.test(source)) throw new ModelFormatError('invalid-stl');
      triangles = (source.match(/\bfacet\s+normal\b/gi) ?? []).length;
      if (!triangles || (source.match(/\bvertex\s+[-+\d.eE]+/gi) ?? []).length !== triangles * 3) throw new ModelFormatError('invalid-stl');
    }
    return;
  }

  const { value, bin } = parseGlb(bytes);
  if ((value.nodes?.length ?? 0) > 512 || (value.meshes?.length ?? 0) > 256 || (value.materials?.length ?? 0) > 128
    || value.extensionsRequired?.some((x: string) => x === 'KHR_draco_mesh_compression' || x === 'EXT_meshopt_compression')) {
    throw new ModelFormatError('unsupported-glb');
  }
  if (!Array.isArray(value.buffers) || value.buffers.length !== 1 || value.buffers[0].uri
    || !bin || !Number.isInteger(value.buffers[0].byteLength) || value.buffers[0].byteLength > bin.length
    || (value.images !== undefined && !Array.isArray(value.images))
    || (value.textures !== undefined && !Array.isArray(value.textures))
    || (value.bufferViews !== undefined && (!Array.isArray(value.bufferViews)
      || value.bufferViews.some((entry: unknown) => !entry || typeof entry !== 'object' || Array.isArray(entry))))
    || (value.materials !== undefined && (!Array.isArray(value.materials)
      || value.materials.some((entry: unknown) => !entry || typeof entry !== 'object' || Array.isArray(entry))))
    || (value.images ?? []).some((entry: unknown) => !entry || typeof entry !== 'object' || Array.isArray(entry))
    || (value.textures ?? []).some((entry: unknown) => !entry || typeof entry !== 'object' || Array.isArray(entry))
    || (value.images ?? []).some((image: { uri?: string }) => image.uri && !image.uri.startsWith('data:'))) {
    throw new ModelFormatError('unsupported-glb');
  }
  const triangles = glbTriangleCount(value);
  if (!triangles) throw new ModelFormatError('missing-geometry');
}

export function sanitizedGlbArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const { value, bin } = parseGlb(bytes);
  prepareGlbTextures(value, bin);
  for (const material of value.materials ?? []) {
    delete material.extensions;
  }
  return encodeGlb(value, bin);
}

export async function sanitizedGlbArrayBufferAsync(bytes: Uint8Array): Promise<ArrayBuffer> {
  const { value, bin } = parseGlb(bytes);
  const decodedKtx2Images = await decodeReferencedKtx2Images(value, bin);
  prepareGlbTextures(value, bin, decodedKtx2Images);
  for (const material of value.materials ?? []) delete material.extensions;
  return encodeGlb(value, bin);
}
