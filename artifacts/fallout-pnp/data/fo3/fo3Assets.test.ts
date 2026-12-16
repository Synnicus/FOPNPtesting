import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync, zlibSync } from 'fflate';
import { bufferSource, normalizeAssetPath, openBsa } from './bsa.ts';
import { buildRecordIndex, parseEsm, searchRecords } from './esm.ts';
import { blockData, evalBSpline, parseKf, parseNif, shapeDiffuseTexture } from './nif.ts';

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

function triShapeData() {
  const w = new Writer().i32(0).u16(3).u8(0).u8(0).u8(1);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach(v => w.f32(v));
  w.u16(1).u8(0).f32(0).f32(0).f32(0).f32(1).u8(0);
  [0, 0, 1, 0, 0, 1].forEach(v => w.f32(v));
  w.u16(0).i32(-1).u16(1).u32(3).u8(1).u16(0).u16(1).u16(2).u16(0);
  return w.done();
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
