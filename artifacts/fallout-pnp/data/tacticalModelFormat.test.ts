import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import UPNG from 'upng-js';
import {
  base64ToBytes,
  bytesToBase64,
  inspectGlbTextures,
  ModelFormatError,
  sanitizedGlbArrayBuffer,
  validateModelBytes,
} from '../components/tactical/modelFormat.ts';
import { decodeKtx2WithBasis } from '../components/tactical/basisKtx2.ts';
import { createTacticalBoard, isTacticalBoard } from './tacticalBoard.ts';

function makeGlb(value: Record<string, unknown>, binary = new Uint8Array([1, 2, 3, 4])) {
  const json = new TextEncoder().encode(JSON.stringify(value));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const paddedJson = new Uint8Array(jsonLength).fill(0x20);
  paddedJson.set(json);
  const binLength = Math.ceil(binary.length / 4) * 4;
  const buffer = new ArrayBuffer(12 + 8 + jsonLength + 8 + binLength);
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, buffer.byteLength, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
  bytes.set(paddedJson, 20);
  const binOffset = 20 + jsonLength;
  view.setUint32(binOffset, binLength, true); view.setUint32(binOffset + 4, 0x004e4942, true);
  bytes.set(binary, binOffset + 8);
  return new Uint8Array(buffer);
}

const smallGlbJson = () => ({
  asset: { version: '2.0' },
  buffers: [{ byteLength: 4 }],
  bufferViews: [{ buffer: 0, byteLength: 4 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 0.4, 0.3, 1], baseColorTexture: { index: 0 } } }],
  images: [{ bufferView: 0, mimeType: 'image/png' }],
  textures: [{ source: 0 }],
});

function binaryStl(triangles: number) {
  const bytes = new Uint8Array(84 + triangles * 50);
  new DataView(bytes.buffer).setUint32(80, triangles, true);
  return bytes;
}

test('base64 encoding round-trips arbitrary model bytes', () => {
  const bytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
});

test('accepts binary STL models above the former triangle limit', () => {
  assert.doesNotThrow(() => validateModelBytes(binaryStl(2), 'stl'));
  assert.doesNotThrow(() => validateModelBytes(binaryStl(25_001), 'stl'));
});

test('accepts GLB geometry above the former triangle limit', () => {
  const vertexCount = 75_003;
  const binary = new Uint8Array(vertexCount * 12);
  const glb = makeGlb({
    asset: { version: '2.0' },
    buffers: [{ byteLength: binary.length }],
    bufferViews: [{ buffer: 0, byteLength: binary.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  }, binary);
  assert.doesNotThrow(() => validateModelBytes(glb, 'glb'));
});

test('accepts valid ASCII STL but rejects incomplete triangle data', () => {
  const valid = new TextEncoder().encode('solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test');
  assert.doesNotThrow(() => validateModelBytes(valid, 'stl'));
  const invalid = new TextEncoder().encode('solid test\nfacet normal 0 0 1\nendsolid test');
  assert.throws(() => validateModelBytes(invalid, 'stl'), (error: unknown) =>
    error instanceof ModelFormatError && error.code === 'invalid-stl');
});

test('retains supported embedded artwork textures in the sanitized GLB', () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  png.set([0x49, 0x48, 0x44, 0x52], 12);
  new DataView(png.buffer).setUint32(16, 1, false);
  new DataView(png.buffer).setUint32(20, 1, false);
  const json = {
    ...smallGlbJson(),
    buffers: [{ byteLength: png.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: png.length }],
    images: [{ bufferView: 0, mimeType: 'image/png' }],
  };
  const bytes = makeGlb(json, png);
  assert.doesNotThrow(() => validateModelBytes(bytes, 'glb'));
  assert.deepEqual(inspectGlbTextures(bytes), {
    supportedTextureCount: 1, omittedTextureCount: 0, unsupportedTextureFormats: [],
  });
  const sanitized = new Uint8Array(sanitizedGlbArrayBuffer(bytes));
  const jsonLength = new DataView(sanitized.buffer).getUint32(12, true);
  const sanitizedJson = JSON.parse(new TextDecoder().decode(sanitized.subarray(20, 20 + jsonLength)).trim());
  assert.equal(sanitizedJson.asset.version, '2.0');
  assert.deepEqual(sanitizedJson.materials[0].pbrMetallicRoughness.baseColorTexture, { index: 0 });
  assert.deepEqual(sanitizedJson.images, [{
    mimeType: 'image/png',
    uri: `data:image/png;base64,${bytesToBase64(png)}`,
  }]);
  assert.deepEqual(sanitizedJson.textures, [{ source: 0 }]);

  const dataUriGlb = makeGlb({
    ...smallGlbJson(),
    images: [{ uri: `data:image/png;base64,${bytesToBase64(png)}` }],
  });
  assert.deepEqual(inspectGlbTextures(dataUriGlb), {
    supportedTextureCount: 1, omittedTextureCount: 0, unsupportedTextureFormats: [],
  });
});

test('retains embedded WebP textures referenced by EXT_texture_webp', () => {
  const webp = base64ToBytes('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==');
  const json = {
    ...smallGlbJson(),
    buffers: [{ byteLength: webp.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: webp.length }],
    images: [{ bufferView: 0, mimeType: 'image/webp' }],
    textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
    extensionsUsed: ['EXT_texture_webp'],
    extensionsRequired: ['EXT_texture_webp'],
  };
  const bytes = makeGlb(json, Uint8Array.from(webp));
  assert.doesNotThrow(() => validateModelBytes(bytes, 'glb'));
  assert.deepEqual(inspectGlbTextures(bytes), {
    supportedTextureCount: 1, omittedTextureCount: 0, unsupportedTextureFormats: [],
  });
  const sanitized = new Uint8Array(sanitizedGlbArrayBuffer(bytes));
  const jsonLength = new DataView(sanitized.buffer).getUint32(12, true);
  const sanitizedJson = JSON.parse(new TextDecoder().decode(sanitized.subarray(20, 20 + jsonLength)).trim());
  assert.equal(sanitizedJson.materials[0].pbrMetallicRoughness.baseColorTexture.index, 0);
  assert.deepEqual(sanitizedJson.images, [{
    mimeType: 'image/webp',
    uri: `data:image/webp;base64,${bytesToBase64(webp)}`,
  }]);
  assert.deepEqual(sanitizedJson.textures[0].extensions.EXT_texture_webp, { source: 0 });
  assert.deepEqual(sanitizedJson.extensionsUsed, ['EXT_texture_webp']);
  assert.deepEqual(sanitizedJson.extensionsRequired, ['EXT_texture_webp']);
});

test('reports KTX2/Basis textures clearly when no supported fallback image exists', () => {
  const ktx2 = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 1, 2, 3, 4]);
  const bytes = makeGlb({
    ...smallGlbJson(),
    buffers: [{ byteLength: ktx2.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: ktx2.length }],
    images: [{ bufferView: 0, mimeType: 'image/ktx2' }],
    textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
    extensionsUsed: ['KHR_texture_basisu'],
    extensionsRequired: ['KHR_texture_basisu'],
  }, ktx2);
  assert.deepEqual(inspectGlbTextures(bytes), {
    supportedTextureCount: 0,
    omittedTextureCount: 1,
    unsupportedTextureFormats: ['KTX2 / Basis (KHR_texture_basisu)'],
  });
});

test('keeps a supported texture.source fallback when the KTX2 image is unsupported', () => {
  const ktx2 = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  png.set([0x49, 0x48, 0x44, 0x52], 12);
  new DataView(png.buffer).setUint32(16, 1, false);
  new DataView(png.buffer).setUint32(20, 1, false);
  const binary = new Uint8Array(ktx2.length + png.length);
  binary.set(ktx2);
  binary.set(png, ktx2.length);
  const bytes = makeGlb({
    ...smallGlbJson(),
    buffers: [{ byteLength: binary.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: ktx2.length },
      { buffer: 0, byteOffset: ktx2.length, byteLength: png.length },
    ],
    images: [
      { bufferView: 0, mimeType: 'image/ktx2' },
      { bufferView: 1, mimeType: 'image/png' },
    ],
    textures: [{ source: 1, extensions: { KHR_texture_basisu: { source: 0 } } }],
  }, binary);

  assert.deepEqual(inspectGlbTextures(bytes), {
    supportedTextureCount: 1,
    omittedTextureCount: 0,
    unsupportedTextureFormats: ['KTX2 / Basis (KHR_texture_basisu)'],
  });
  const sanitized = new Uint8Array(sanitizedGlbArrayBuffer(bytes));
  const jsonLength = new DataView(sanitized.buffer).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(sanitized.subarray(20, 20 + jsonLength)).trim());
  assert.deepEqual(json.images, [{
    mimeType: 'image/png',
    uri: `data:image/png;base64,${bytesToBase64(png)}`,
  }]);
  assert.deepEqual(json.textures, [{ source: 0 }]);
});

test('decodes an embedded Basis KTX2 image to a browser and Expo-ready PNG', async () => {
  const fixture = 'q0tUWCAyMLsNChoKAAAAAAEAAAAEAAAABAAAAAAAAAAAAAAAAQAAAAEAAAABAAAAaAAAACwAAACUAAAAJAAAALgAAAAAAAAAggAAAAAAAAA6AQAAAAAAAAEAAAAAAAAAAAAAAAAAAAAsAAAAAAAAAAIAKACjAQIAAwMAAAgAAAAAAAAAAAA/AAAAAAAAAAAA/////x8AAABLVFh3cml0ZXIAQmFzaXMgVW5pdmVyc2FsIDIuNTAAAAEAAQAqAAAABQAAACsAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAABwAQAAAAAAAAiA5gBAAAAAACCcJ8KACYAAAAAAAAQBMAMAAAAAAAAEmhUVVVVBQDBRAAAAAAAAPJfLQCYAAAAAAAAQAgAEwACAAAAAIgBwAQAAAAAAAACCAAA';
  Object.assign(globalThis, {
    __dirname: process.cwd(),
    require: createRequire(import.meta.url),
  });
  const [{ default: BASIS }, wasmBytes] = await Promise.all([
    import('../components/tactical/assets/basis_transcoder.mjs'),
    readFile('components/tactical/assets/basis_transcoder.wasm'),
  ]);
  const basis = await BASIS({ wasmBinary: new Uint8Array(wasmBytes as Uint8Array) });
  basis.initializeBasis();
  const png = await decodeKtx2WithBasis(basis, base64ToBytes(fixture));
  const pngBuffer = new ArrayBuffer(png.byteLength);
  new Uint8Array(pngBuffer).set(png);
  const decoded = UPNG.decode(pngBuffer);
  const pixels = new Uint8Array(UPNG.toRGBA8(decoded)[0]);
  assert.equal(decoded.width, 4);
  assert.equal(decoded.height, 4);
  assert.equal(pixels.length, 4 * 4 * 4);
  assert.ok(Math.abs(pixels[0] - 200) <= 5);
  assert.ok(Math.abs(pixels[1] - 30) <= 5);
  assert.ok(Math.abs(pixels[2] - 80) <= 5);
  assert.equal(pixels[3], 255);
});

test('retains large and high-resolution embedded textures without a count limit', () => {
  const png = (width: number, height: number, length = 24) => {
    const bytes = new Uint8Array(length);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    new DataView(bytes.buffer).setUint32(16, width, false);
    new DataView(bytes.buffer).setUint32(20, height, false);
    return bytes;
  };
  const imageBytes = [
    png(1, 1),
    png(1025, 1),
    png(1, 1, 512 * 1024 + 1),
    new Uint8Array([1, 2, 3, 4]),
    png(1, 1),
    png(1, 1),
    png(1, 1),
    png(1, 1),
  ];
  const json = {
    ...smallGlbJson(),
    buffers: [{ byteLength: imageBytes.reduce((sum, bytes) => sum + bytes.length, 0) }],
    bufferViews: imageBytes.map((bytes, index) => ({
      buffer: 0,
      byteOffset: imageBytes.slice(0, index).reduce((sum, prior) => sum + prior.length, 0),
      byteLength: bytes.length,
    })),
    images: imageBytes.map((_, index) => ({ bufferView: index, mimeType: index === 3 ? 'image/webp' : 'image/png' })),
    textures: imageBytes.map((_, source) => ({ source })),
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      ...imageBytes.slice(1).map((_, index) => ({ pbrMetallicRoughness: { baseColorTexture: { index: index + 1 } } }))],
  };
  const bytes = makeGlb(json, Uint8Array.from(imageBytes.flatMap(value => [...value])));
  assert.deepEqual(inspectGlbTextures(bytes), {
    supportedTextureCount: 7,
    omittedTextureCount: 1,
    unsupportedTextureFormats: ['image/webp'],
  });
  const sanitized = new Uint8Array(sanitizedGlbArrayBuffer(bytes));
  const jsonLength = new DataView(sanitized.buffer).getUint32(12, true);
  const sanitizedJson = JSON.parse(new TextDecoder().decode(sanitized.subarray(20, 20 + jsonLength)).trim());
  assert.equal(sanitizedJson.images.length, 7);
  assert.equal(sanitizedJson.materials[0].pbrMetallicRoughness.baseColorTexture.index, 0);
  assert.equal(sanitizedJson.materials[1].pbrMetallicRoughness.baseColorTexture.index, 1);
  assert.equal(sanitizedJson.materials[2].pbrMetallicRoughness.baseColorTexture.index, 2);
  assert.equal(sanitizedJson.materials[3].pbrMetallicRoughness.baseColorTexture, undefined,
    'unsupported WebP data remains omitted rather than being misrepresented as PNG');
  assert.equal(sanitizedJson.materials[4].pbrMetallicRoughness.baseColorTexture.index, 3);
  assert.equal(sanitizedJson.materials[7].pbrMetallicRoughness.baseColorTexture.index, 6);
});

test('rejects external resources and malformed headers but accepts large valid models', () => {
  const external = makeGlb({ ...smallGlbJson(), images: [{ uri: 'https://example.invalid/image.png' }] });
  assert.throws(() => validateModelBytes(external, 'glb'), (error: unknown) =>
    error instanceof ModelFormatError && error.code === 'unsupported-glb');
  assert.throws(() => validateModelBytes(new Uint8Array([1, 2, 3]), 'glb'), (error: unknown) =>
    error instanceof ModelFormatError && error.code === 'invalid-glb');
  const triangle = 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet';
  const largeAsciiStl = new TextEncoder().encode(`solid large\n${'comment '.repeat(200_000)}\n${triangle}\nendsolid large`);
  assert.ok(largeAsciiStl.length > 1_500_000);
  assert.doesNotThrow(() => validateModelBytes(largeAsciiStl, 'stl'));
});

test('stores large STL board models as portable optional campaign-board fields', () => {
  const board = createTacticalBoard();
  const triangle = 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet';
  const largeStl = new TextEncoder().encode(`solid large\n${'comment '.repeat(200_000)}\n${triangle}\nendsolid large`);
  const glb = bytesToBase64(largeStl);
  board.tokens.push({
    characterId: 'portable-token', q: 2, r: 3, width: 1, length: 1, facing: 0, speedKph: 0,
    modelDataUri: `data:model/stl;base64,${glb}`, modelFormat: 'stl', modelName: 'custom standee', modelScale: 1.2,
  });
  assert.ok(board.tokens[0].modelDataUri!.length > 2_100_000);
  assert.equal(isTacticalBoard(board), true);
  const invalid = structuredClone(board);
  invalid.tokens[0].modelFormat = 'glb';
  assert.equal(isTacticalBoard(invalid), false);
  const oversized = structuredClone(board);
  oversized.tokens[0].modelScale = 9;
  assert.equal(isTacticalBoard(oversized), false);
  const beyondImageBudget = createTacticalBoard();
  beyondImageBudget.tokens.push({
    characterId: 'large-model-token', q: 2, r: 3, width: 1, length: 1, facing: 0, speedKph: 0,
    modelDataUri: `data:model/stl;base64,${'A'.repeat(24_000_000)}`,
    modelFormat: 'stl',
  });
  assert.ok(beyondImageBudget.tokens[0].modelDataUri!.length > 18_000_000);
  assert.equal(isTacticalBoard(beyondImageBudget), true);
});
