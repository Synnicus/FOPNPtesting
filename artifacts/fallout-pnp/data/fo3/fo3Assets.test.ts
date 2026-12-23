import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync, zlibSync } from 'fflate';
import { bufferSource, normalizeAssetPath, openBsa } from './bsa.ts';
import { buildRecordIndex, fo3RecordModelPaths, parseEsm, searchRecords } from './esm.ts';
import { blockData, evalBSpline, parseKf, parseNif, shapeDiffuseTexture } from './nif.ts';
import { buildNifModel } from './model.ts';
import { fo3FileSignature } from './library.ts';
import { fo3AssetCacheKey } from '../../components/tactical/fo3AssetCache.ts';

class Writer {
  parts: number[] = [];
  u8(v: number) { this.parts.push(v & 255); return this; }
  u16(v: number) { return this.u8(v).u8(v >> 8); }
  u32(v: number) { return this.u16(v & 0xffff).u16(v >>> 16); }
  i32(v: number) { return this.u32(v >>> 0); }
  f32(v: number) { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); for (let i = 0; i < 4; i++) this.u8(b.getUint8(i)); return this; }
  str(s: string) { for (const c of s) this.u8(c.charCodeAt(0)); return this; }
  zstr(s: string) { return this.str(s).u8(0); }
  bytes(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.u8(b[i]); return this; }
  get length() { return this.parts.length; }
  done() { return Uint8Array.from(this.parts); }
}

function buildBsa(files: { folder: string; name: string; data: Uint8Array; compress: boolean }[]) {
  const folders = [...new Set(files.map(f => f.folder))];
  const fileNames = files.map(f => `${f.name}\0`).join('');
  const blobs = files.map(f => {
    if (!f.compress) return f.data;
    const w = new Writer().u32(f.data.length);
    return w.bytes(zlibSync(f.data)).done();
  });
  const folderNameTotal = folders.reduce((n, f) => n + f.length + 1, 0);
  const headerSize = 36 + folders.length * 16;
  const blocksSize = folderNameTotal + folders.length + files.length * 16;
  let dataOffset = headerSize + blocksSize + fileNames.length;
  const w = new Writer().str('BSA\0').u32(104).u32(36).u32(0x3).u32(folders.length).u32(files.length)
    .u32(folderNameTotal).u32(fileNames.length).u32(0);
  let blockCursor = headerSize + fileNames.length;
  for (const folder of folders) {
    const count = files.filter(f => f.folder === folder).length;
    w.u32(0).u32(0).u32(count).u32(blockCursor);
    blockCursor += folder.length + 2 + count * 16;
  }
  const order: number[] = [];
  for (const folder of folders) {
    w.u8(folder.length + 1).zstr(folder);
    files.forEach((f, i) => {
      if (f.folder !== folder) return;
      order.push(i);
      const stored = blobs[i].length | (f.compress ? 0x40000000 : 0);
      w.u32(0).u32(0).u32(stored).u32(dataOffset);
      dataOffset += blobs[i].length;
    });
  }
  // Default flag is uncompressed; bit 30 flips it for compressed files.
  w.str(order.map(i => `${files[i].name}\0`).join(''));
  for (const i of order) w.bytes(blobs[i]);
  return w.done();
}

test('BSA reader finds, inflates and normalizes paths', async () => {
  const a = new TextEncoder().encode('plain bytes');
  const b = new TextEncoder().encode('compressed content '.repeat(20));
  const archive = buildBsa([
    { folder: 'meshes\\creatures', name: 'a.nif', data: a, compress: false },
    { folder: 'meshes\\creatures', name: 'b.kf', data: b, compress: true },
  ]);
  const bsa = await openBsa('test.bsa', bufferSource(archive));
  assert.equal(bsa.files.size, 2);
  assert.deepEqual([...await bsa.read('Meshes/Creatures/A.NIF')], [...a]);
  assert.deepEqual([...await bsa.read('meshes\\creatures\\b.kf')], [...b]);
  await assert.rejects(() => bsa.read('missing.nif'));
  assert.equal(normalizeAssetPath('/Meshes/X.NIF'), 'meshes\\x.nif');
});

test('BSA reader rejects bad magic and truncated files', async () => {
  await assert.rejects(() => openBsa('x', bufferSource(new Uint8Array(40))));
  await assert.rejects(() => openBsa('x', bufferSource(new Uint8Array(10))));
});

function sub(type: string, data: Uint8Array) {
  return new Writer().str(type).u16(data.length).bytes(data).done();
}
function record(type: string, formId: number, subs: Uint8Array[], compressed = false) {
  let body = new Writer();
  subs.forEach(s => body.bytes(s));
  let data = body.done();
  if (compressed) data = new Writer().u32(data.length).bytes(zlibSync(data)).done();
  return new Writer().str(type).u32(data.length).u32(compressed ? 0x40000 : 0).u32(formId).u32(0).u32(0).bytes(data).done();
}
function group(label: string, children: Uint8Array[]) {
  const inner = new Writer();
  children.forEach(c => inner.bytes(c));
  const data = inner.done();
  return new Writer().str('GRUP').u32(24 + data.length).str(label).u32(0).u32(0).u32(0).bytes(data).done();
}

test('ESM reader extracts NPC, creature and gear records and merges overrides', () => {
  const header = record('TES4', 0, [sub('HEDR', new Writer().f32(1).u32(0).u32(0).done())]);
  const npc = record('NPC_', 0x100, [
    sub('EDID', new Writer().zstr('Sunny').done()),
    sub('FULL', new Writer().zstr('Sunny Smiles').done()),
    sub('RNAM', new Writer().u32(0x200).done()),
    sub('HNAM', new Writer().u32(0x300).done()),
    sub('HCLR', Uint8Array.from([255, 128, 0])),
    sub('CNTO', new Writer().u32(0x400).u32(1).done()),
  ], true);
  const crea = record('CREA', 0x101, [
    sub('EDID', new Writer().zstr('Gecko').done()),
    sub('FULL', new Writer().zstr('Gecko').done()),
    sub('NIFZ', new Writer().zstr('gecko.nif').done()),
    sub('MODL', new Writer().zstr('creatures\\gecko\\skeleton.nif').done()),
  ]);
  const weapon = record('WEAP', 0x400, [
    sub('EDID', new Writer().zstr('Pistol').done()),
    sub('FULL', new Writer().zstr('10mm Pistol').done()),
    sub('MODL', new Writer().zstr('weapons\\pistol.nif').done()),
  ]);
  const skipped = record('MISC', 0x999, [sub('EDID', new Writer().zstr('Ignored').done())]);
  const bytes = new Writer().bytes(header)
    .bytes(group('NPC_', [npc]))
    .bytes(group('CREA', [crea]))
    .bytes(group('WEAP', [group('WEAP', [weapon])]))
    .bytes(group('MISC', [skipped])).done();
  const plugin = parseEsm('Test.esm', bytes);
  assert.equal(plugin.records.length, 3);
  const sunny = plugin.records.find(r => r.type === 'NPC_')!;
  assert.equal(sunny.name, 'Sunny Smiles');
  assert.equal(sunny.race, 0x200);
  assert.equal(sunny.hair, 0x300);
  assert.equal(sunny.hairColor, 0xff8000);
  assert.deepEqual(sunny.items, [0x400]);
  assert.deepEqual(plugin.records.find(r => r.type === 'CREA')!.nifz, ['gecko.nif']);

  const override = parseEsm('Update.esm', new Writer().bytes(header).bytes(group('NPC_', [
    record('NPC_', 0x100, [sub('EDID', new Writer().zstr('Sunny').done()), sub('FULL', new Writer().zstr('Sunny Renamed').done())]),
  ])).done());
  const index = buildRecordIndex([plugin, override]);
  assert.equal(index.byFormId.get(0x100)!.name, 'Sunny Renamed');
  assert.equal(searchRecords(index, 'WEAP', 'pistol').length, 1);
  assert.equal(searchRecords(index, 'WEAP', 'nope').length, 0);
  assert.throws(() => parseEsm('bad.esm', new Uint8Array(40)));
});

test('ESM resolves RACE head/body parts and gender-specific armor plus ARMA add-ons', () => {
  const header = record('TES4', 0, [sub('HEDR', new Writer().f32(1).u32(0).u32(0).done())]);
  const race = record('RACE', 0x200, [
    sub('EDID', new Writer().zstr('HumanRace').done()),
    sub('NAM0', new Uint8Array()),
    sub('MNAM', new Uint8Array()),
    sub('INDX', new Writer().u32(0).done()),
    sub('MODL', new Writer().zstr('characters\\_male\\headhuman.nif').done()),
    sub('FNAM', new Uint8Array()),
    sub('INDX', new Writer().u32(0).done()),
    sub('MODL', new Writer().zstr('characters\\_female\\headhuman.nif').done()),
    sub('NAM1', new Uint8Array()),
    sub('MNAM', new Uint8Array()),
    sub('INDX', new Writer().u32(0).done()),
    sub('MODL', new Writer().zstr('characters\\_male\\upperbody.nif').done()),
    sub('FNAM', new Uint8Array()),
    sub('INDX', new Writer().u32(0).done()),
    sub('MODL', new Writer().zstr('characters\\_female\\upperbody.nif').done()),
    sub('HNAM', new Uint8Array()),
  ]);
  const armor = record('ARMO', 0x400, [
    sub('EDID', new Writer().zstr('TestArmor').done()),
    sub('BMDT', new Writer().u32(0x4).done()),
    sub('MODL', new Writer().zstr('armor\\test_m.nif').done()),
    sub('MOD3', new Writer().zstr('armor\\test_f.nif').done()),
    sub('BIPL', new Writer().u32(0x500).done()),
  ]);
  const modelList = record('FLST', 0x500, [
    sub('LNAM', new Writer().u32(0x600).done()),
  ]);
  const addon = record('ARMA', 0x600, [
    sub('EDID', new Writer().zstr('TestArmorAddon').done()),
    sub('MODL', new Writer().zstr('armor\\addon_m.nif').done()),
    sub('MOD3', new Writer().zstr('armor\\addon_f.nif').done()),
  ]);
  const plugin = parseEsm('FalloutNV.esm', new Writer().bytes(header).bytes(race).bytes(armor).bytes(modelList).bytes(addon).done());
  const index = buildRecordIndex([plugin]);
  const raceRecord = index.byFormId.get(0x200)!;
  assert.deepEqual(fo3RecordModelPaths(index, raceRecord, 'male'), [
    'characters\\_male\\headhuman.nif',
    'characters\\_male\\upperbody.nif',
  ]);
  assert.deepEqual(fo3RecordModelPaths(index, raceRecord, 'female'), [
    'characters\\_female\\headhuman.nif',
    'characters\\_female\\upperbody.nif',
  ]);
  assert.deepEqual(fo3RecordModelPaths(index, index.byFormId.get(0x400), 'male'), [
    'armor\\test_m.nif',
    'armor\\addon_m.nif',
  ]);
  assert.deepEqual(fo3RecordModelPaths(index, index.byFormId.get(0x400), 'female'), [
    'armor\\test_f.nif',
    'armor\\addon_f.nif',
  ]);
});

function nifFile(blocks: { type: string; data: Uint8Array }[], strings: string[], roots = [0]) {
  const types = [...new Set(blocks.map(b => b.type))];
  const w = new Writer().str('Gamebryo File Format, Version 20.2.0.7\n').u32(0x14020007).u8(1).u32(11).u32(blocks.length)
    .u32(34).u8(1).u8(0).u8(1).u8(0).u8(1).u8(0).u16(types.length);
  types.forEach(t => w.u32(t.length).str(t));
  blocks.forEach(b => w.u16(types.indexOf(b.type)));
  blocks.forEach(b => w.u32(b.data.length));
  w.u32(strings.length).u32(Math.max(0, ...strings.map(s => s.length)));
  strings.forEach(s => w.u32(s.length).str(s));
  w.u32(0);
  blocks.forEach(b => w.bytes(b.data));
  w.u32(roots.length);
  roots.forEach(r => w.i32(r));
  return w.done();
}

function avObject(w: Writer, nameIndex: number, tx = 0) {
  w.u32(nameIndex).u32(0).i32(-1).u32(0).f32(tx).f32(0).f32(0)
    .f32(1).f32(0).f32(0).f32(0).f32(1).f32(0).f32(0).f32(0).f32(1).f32(1).u32(0).i32(-1);
  return w;
}

function triShapeData(partitionFallback = false) {
  const vertices = partitionFallback
    ? [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]
    : [0, 0, 0, 1, 0, 0, 0, 1, 0];
  const triangles = partitionFallback ? [] : [0, 1, 2];
  const uvs = partitionFallback ? [0, 0, 1, 0, 0, 1, 1, 1] : [0, 0, 1, 0, 0, 1];
  const w = new Writer().i32(0).u16(vertices.length / 3).u8(0).u8(0).u8(1);
  vertices.forEach(v => w.f32(v));
  w.u16(1).u8(0).f32(0).f32(0).f32(0).f32(1).u8(0);
  uvs.forEach(v => w.f32(v));
  w.u16(0).i32(-1).u16(triangles.length / 3).u32(triangles.length).u8(triangles.length ? 1 : 0);
  triangles.forEach(index => w.u16(index));
  w.u16(0);
  return w.done();
}

function triStripsData(empty = false) {
  const w = new Writer().i32(0).u16(4).u16(0).u8(1);
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0].forEach(v => w.f32(v));
  w.u16(0).u8(0); // no normals
  [0, 0, 0, 1].forEach(v => w.f32(v)); // bounds
  w.u8(0).u16(0).i32(-1); // colors, consistency, additional data
  if (empty) w.u16(0).u16(0).u8(0);
  else {
    w.u16(2).u16(1).u16(4).u8(1);
    [0, 1, 2, 3].forEach(index => w.u16(index));
  }
  return w.done();
}

function nifTransform(w: Writer) {
  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1].forEach(value => w.f32(value));
}

function skinDataForFourVertices() {
  const skinData = new Writer();
  nifTransform(skinData);
  skinData.u32(1).u8(1);
  nifTransform(skinData);
  for (let i = 0; i < 16; i++) skinData.u8(0);
  skinData.u16(4);
  for (let vertex = 0; vertex < 4; vertex++) skinData.u16(vertex).f32(1);
  return skinData.done();
}

function skinPartitionData(useStrip: boolean, vertexMap = [0, 1, 2, 3]) {
  const stripCount = useStrip ? 1 : 0;
  const w = new Writer().u32(1).u16(4).u16(2).u16(1).u16(stripCount).u16(1);
  w.u16(0); // partition bone table
  w.u8(1);
  vertexMap.forEach(vertex => w.u16(vertex));
  w.u8(1);
  for (let i = 0; i < 4; i++) w.f32(1);
  if (useStrip) w.u16(4);
  w.u8(1); // faces present
  (useStrip ? [0, 1, 2, 3] : [0, 1, 2, 2, 1, 3]).forEach(index => w.u16(index));
  w.u8(1);
  for (let i = 0; i < 4; i++) w.u8(0);
  return w.done();
}

function skinnedNifWithPartition(useStrips: boolean, vertexMap?: number[]) {
  const root = avObject(new Writer(), 0).u32(2).i32(1).i32(2);
  const shape = avObject(new Writer(), 1).i32(3).i32(4);
  const bone = avObject(new Writer(), 2).u32(0);
  const skinInstance = new Writer().i32(5).i32(6).i32(0).u32(1).i32(2).done();
  return nifFile([
    { type: 'NiNode', data: root.done() },
    { type: useStrips ? 'NiTriStrips' : 'NiTriShape', data: shape.done() },
    { type: 'NiNode', data: bone.done() },
    { type: useStrips ? 'NiTriStripsData' : 'NiTriShapeData', data: useStrips ? triStripsData(true) : triShapeData(true) },
    { type: 'NiSkinInstance', data: skinInstance },
    { type: 'NiSkinData', data: skinDataForFourVertices() },
    { type: 'NiSkinPartition', data: skinPartitionData(useStrips, vertexMap) },
  ], ['Root', 'Body', 'Bip01']);
}

test('NIF reader builds nodes, shapes, geometry and texture lookups', () => {
  const root = avObject(new Writer(), 0);
  root.u32(1).i32(1).u32(0);
  const shape = avObject(new Writer(), 1, 5);
  // Replace the property list: one property reference (the shader).
  const shapeBytes = new Writer();
  shapeBytes.u32(1).u32(0).i32(-1).u32(0).f32(5).f32(0).f32(0)
    .f32(1).f32(0).f32(0).f32(0).f32(1).f32(0).f32(0).f32(0).f32(1).f32(1).u32(1).i32(2).i32(-1)
    .i32(3).i32(-1).u32(0).u32(0).i32(-1).u8(0);
  void shape;
  const shader = new Writer().u32(0xffffffff).u32(0).i32(-1).u16(0).u32(0).u32(0).u32(0).f32(1).u32(0).i32(4).done();
  const textureSet = new Writer().u32(1).u32(18).str('textures\\a\\body_d.dds').done();
  const bytes = nifFile([
    { type: 'NiNode', data: root.done() },
    { type: 'NiTriShape', data: shapeBytes.done() },
    { type: 'BSShaderPPLightingProperty', data: shader },
    { type: 'NiTriShapeData', data: triShapeData() },
    { type: 'BSShaderTextureSet', data: textureSet },
  ], ['Root', 'Body']);
  const file = parseNif(bytes);
  assert.equal(file.blocks.length, 5);
  const rootNode = blockData(file, 0, 'node')!;
  assert.equal(rootNode.name, 'Root');
  assert.deepEqual(rootNode.children, [1]);
  const shapeBlock = blockData(file, 1, 'shape')!;
  assert.equal(shapeBlock.name, 'Body');
  assert.equal(shapeBlock.transform.translation[0], 5);
  assert.equal(blockData(file, shapeBlock.data, 'geometry')?.indices.length, 3);
  assert.equal(shapeDiffuseTexture(file, shapeBlock), 'textures\\a\\body_d.dds'.slice(0, 18));
  assert.throws(() => parseNif(new Uint8Array(100)));
});

test('NiTriStrips and BSDismember skin build correctly and missing bones fall back to static skin space', async () => {
  const makeBytes = (boneRef: number) => {
    const root = avObject(new Writer(), 0).u32(2).i32(1).i32(2);
    const shape = avObject(new Writer(), 1).i32(3).i32(4);
    const bone = avObject(new Writer(), 2).u32(0);
    const skinInstance = new Writer().i32(5).i32(-1).i32(0).u32(1).i32(boneRef)
      .u32(1).u16(0x0101).u16(1).done();
    const skinData = new Writer();
    nifTransform(skinData);
    skinData.u32(1).u8(1);
    nifTransform(skinData);
    for (let i = 0; i < 16; i++) skinData.u8(0);
    skinData.u16(4);
    for (let vertex = 0; vertex < 4; vertex++) skinData.u16(vertex).f32(1);
    return nifFile([
      { type: 'NiNode', data: root.done() },
      { type: 'NiTriStrips', data: shape.done() },
      { type: 'NiNode', data: bone.done() },
      { type: 'NiTriStripsData', data: triStripsData() },
      { type: 'BSDismemberSkinInstance', data: skinInstance },
      { type: 'NiSkinData', data: skinData.done() },
    ], ['Root', 'Body', 'Bip01 R Hand']);
  };
  const bytes = makeBytes(2);
  const file = parseNif(bytes);
  const parsedInstance = blockData(file, 4, 'skinInstance')!;
  assert.deepEqual(parsedInstance.dismembermentPartitions, [{ flags: 0x0101, bodyPart: 1 }]);
  assert.deepEqual(Array.from(blockData(file, 3, 'geometry')!.indices), [0, 1, 2, 2, 1, 3]);

  const built = await buildNifModel(bytes, { coordinateSpace: 'gamebryo' });
  assert.equal(built.skinned.length, 1);
  assert.equal(built.skinned[0].frustumCulled, false);
  assert.deepEqual(Array.from(built.skinned[0].geometry.index!.array), [0, 1, 2, 2, 1, 3]);
  built.dispose();

  const missingBone = await buildNifModel(makeBytes(99), { coordinateSpace: 'gamebryo' });
  assert.equal(missingBone.skinned.length, 0);
  const fallback = missingBone.root.getObjectByName('Body') as { isMesh?: boolean; isSkinnedMesh?: boolean; frustumCulled: boolean } | undefined;
  assert.equal(fallback?.isMesh, true);
  assert.notEqual(fallback?.isSkinnedMesh, true);
  assert.equal(fallback?.frustumCulled, false);
  missingBone.dispose();
});

test('NiSkinPartition restores missing NiTriShapeData triangles and reports before/after counts', async () => {
  const file = parseNif(skinnedNifWithPartition(false));
  const geometry = blockData(file, 3, 'geometry')!;
  assert.equal(geometry.triangleCountBeforePartition, 0);
  assert.equal(geometry.partitionFallbackTriangles, 2);
  assert.deepEqual(Array.from(geometry.indices), [0, 1, 2, 2, 1, 3]);

  const built = await buildNifModel(skinnedNifWithPartition(false));
  assert.equal(built.diagnostic.verticesBeforePartition, 4);
  assert.equal(built.diagnostic.verticesAfterPartition, 4);
  assert.equal(built.diagnostic.trianglesBeforePartition, 0);
  assert.equal(built.diagnostic.trianglesAfterPartition, 2);
  assert.equal(built.diagnostic.partitionFallbackTriangles, 2);
  built.dispose();
});

test('NiSkinPartition strip fallback remaps local vertices through its vertex map', () => {
  const file = parseNif(skinnedNifWithPartition(true, [2, 0, 3, 1]));
  const geometry = blockData(file, 3, 'geometry')!;
  assert.equal(geometry.triangleCountBeforePartition, 0);
  assert.deepEqual(Array.from(geometry.indices), [2, 0, 3, 3, 0, 1]);
});

test('FO3 cache keys normalize internal paths and separate kinds and archive signatures', () => {
  assert.equal(
    fo3AssetCacheKey('nif-geometry', 'archive-a', 'Meshes/Characters/Head.NIF'),
    fo3AssetCacheKey('nif-geometry', 'archive-a', 'meshes\\characters\\head.nif'),
  );
  assert.notEqual(
    fo3AssetCacheKey('nif-geometry', 'archive-a', 'meshes\\characters\\head.nif'),
    fo3AssetCacheKey('dds-texture', 'archive-a', 'meshes\\characters\\head.nif'),
  );
  assert.notEqual(
    fo3AssetCacheKey('nif-geometry', 'archive-a', 'meshes\\characters\\head.nif'),
    fo3AssetCacheKey('nif-geometry', 'archive-b', 'meshes\\characters\\head.nif'),
  );
});

test('FO3 file signatures are stable and notice sampled archive-content changes', async () => {
  const original = new Uint8Array(40_000);
  const changed = original.slice();
  changed[20_000] = 1;
  const first = await fo3FileSignature('Fallout3.esm', new Blob([original]));
  const same = await fo3FileSignature('Fallout3.esm', new Blob([original]));
  const edited = await fo3FileSignature('Fallout3.esm', new Blob([changed]));
  assert.equal(first, same);
  assert.notEqual(first, edited);
});

test('KF reader converts keyframe and B-spline sequences', () => {
  const keyData = new Writer()
    .u32(2).u32(1).f32(0).f32(1).f32(0).f32(0).f32(0).f32(1).f32(1).f32(0).f32(0).f32(0)
    .u32(2).u32(1).f32(0).f32(0).f32(0).f32(0).f32(1).f32(2).f32(0).f32(0)
    .u32(0).done();
  const interp = new Writer().f32(0).f32(0).f32(0).f32(1).f32(0).f32(0).f32(0).f32(1).i32(2).done();
  const seq = new Writer().u32(0).u32(1).u32(1).i32(1).i32(-1).u8(0).u32(1).u32(0xffffffff).u32(0xffffffff).u32(0xffffffff).u32(0xffffffff)
    .f32(1).i32(-1).u32(0).f32(1).f32(0).f32(1).done();
  const parsed = parseKf(nifFile([
    { type: 'NiControllerSequence', data: seq },
    { type: 'NiTransformInterpolator', data: interp },
    { type: 'NiTransformData', data: keyData },
  ], ['Idle', 'Bip01']));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Idle');
  assert.equal(parsed[0].tracks.length, 1);
  assert.equal(parsed[0].tracks[0].node, 'Bip01');
  assert.deepEqual(parsed[0].tracks[0].times, [0, 1]);
  assert.equal(parsed[0].tracks[0].translations![1][0], 2);
});

test('B-spline evaluation hits its end points and stays inside the control hull', () => {
  const points = Float32Array.from([0, 1, 2, 3, 4, 5]);
  assert.equal(evalBSpline(points, 1, 0)[0], 0);
  assert.ok(Math.abs(evalBSpline(points, 1, 1)[0] - 5) < 1e-6);
  const mid = evalBSpline(points, 1, 0.5)[0];
  assert.ok(mid > 0 && mid < 5);
  assert.deepEqual(evalBSpline(Float32Array.from([7, 8]), 2, 0.3), [7, 8]);
  void deflateSync;
});
