import { inflateSync } from 'fflate';

/** Gamebryo BSA v104 (Fallout 3 / New Vegas) archive reader over a random-access source. */

export interface ByteSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface BsaFileEntry {
  path: string;
  size: number;
  offset: number;
  compressed: boolean;
}

export interface BsaArchive {
  name: string;
  files: Map<string, BsaFileEntry>;
  read(path: string): Promise<Uint8Array>;
}

const FLAG_FOLDER_NAMES = 0x1;
const FLAG_FILE_NAMES = 0x2;
const FLAG_COMPRESSED = 0x4;
const FLAG_EMBEDDED_NAMES = 0x100;
const MAX_ENTRIES = 2_000_000;

export function normalizeAssetPath(path: string): string {
  return path.replace(/\//g, '\\').replace(/^\\+/, '').toLowerCase();
}

export function bufferSource(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.byteLength,
    read: async (offset, length) => {
      if (offset < 0 || length < 0 || offset + length > bytes.byteLength) {
        throw new Error('Read outside archive bounds.');
      }
      return bytes.subarray(offset, offset + length);
    },
  };
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

/** Inflate zlib data, tolerating archives that omit the Adler-32 trailer. */
export function inflateBsaBlock(data: Uint8Array, expectedSize: number): Uint8Array {
  if (expectedSize === 0) return new Uint8Array(0);
  if (data.length < 3) throw new Error('Truncated compressed archive block.');
  const out = inflateSync(data.subarray(2), { out: new Uint8Array(expectedSize) });
  if (out.length !== expectedSize) throw new Error('Archive block decompressed to an unexpected size.');
  return out;
}

export async function openBsa(name: string, source: ByteSource): Promise<BsaArchive> {
  if (source.size < 36) throw new Error(`${name} is too small to be a BSA archive.`);
  const header = await source.read(0, 36);
  const hv = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (ascii(header, 0, 4) !== 'BSA\0') throw new Error(`${name} is not a BSA archive.`);
  const version = hv.getUint32(4, true);
  if (version !== 104 && version !== 103) throw new Error(`${name}: unsupported BSA version ${version}.`);
  const flags = hv.getUint32(12, true);
  if (flags & 0x40) throw new Error(`${name}: big-endian (console) archives are not supported.`);
  const folderCount = hv.getUint32(16, true);
  const fileCount = hv.getUint32(20, true);
  const totalFolderNameLength = hv.getUint32(24, true);
  const totalFileNameLength = hv.getUint32(28, true);
  if (folderCount > MAX_ENTRIES || fileCount > MAX_ENTRIES) throw new Error(`${name}: implausible entry count.`);
  const hasFolderNames = (flags & FLAG_FOLDER_NAMES) !== 0;
  const hasFileNames = (flags & FLAG_FILE_NAMES) !== 0;
  if (!hasFolderNames || !hasFileNames) throw new Error(`${name}: archives without stored names are not supported.`);

  const folderRecords = await source.read(36, folderCount * 16);
  const fv = new DataView(folderRecords.buffer, folderRecords.byteOffset, folderRecords.byteLength);
  const blocksStart = 36 + folderCount * 16;
  const blocksLength = totalFolderNameLength + folderCount + fileCount * 16;
  const blocks = await source.read(blocksStart, blocksLength);
  const bv = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  const nameBlockStart = blocksStart + blocksLength;
  const nameBlock = await source.read(nameBlockStart, totalFileNameLength);

  const records: { folder: string; size: number; offset: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < folderCount; i++) {
    const count = fv.getUint32(i * 16 + 8, true);
    const nameLength = blocks[cursor++];
    if (nameLength === 0 || cursor + nameLength + count * 16 > blocks.length) throw new Error(`${name}: corrupt folder block.`);
    const folder = ascii(blocks, cursor, cursor + nameLength - 1);
    cursor += nameLength;
    for (let j = 0; j < count; j++) {
      records.push({ folder, size: bv.getUint32(cursor + 8, true), offset: bv.getUint32(cursor + 12, true) });
      cursor += 16;
    }
  }
  if (records.length !== fileCount) throw new Error(`${name}: file count does not match its records.`);

  const files = new Map<string, BsaFileEntry>();
  let nameCursor = 0;
  for (const record of records) {
    let end = nameCursor;
    while (end < nameBlock.length && nameBlock[end] !== 0) end++;
    if (end >= nameBlock.length) throw new Error(`${name}: corrupt file-name block.`);
    const fileName = ascii(nameBlock, nameCursor, end);
    nameCursor = end + 1;
    const path = normalizeAssetPath(`${record.folder}\\${fileName}`);
    const invert = (record.size & 0x40000000) !== 0;
    files.set(path, {
      path,
      size: record.size & 0x3fffffff,
      offset: record.offset,
      compressed: ((flags & FLAG_COMPRESSED) !== 0) !== invert,
    });
  }

  const embedNames = version === 104 && (flags & FLAG_EMBEDDED_NAMES) !== 0;
  return {
    name,
    files,
    async read(path: string) {
      const entry = files.get(normalizeAssetPath(path));
      if (!entry) throw new Error(`${path} is not in ${name}.`);
      if (entry.offset + entry.size > source.size) throw new Error(`${path}: data lies outside ${name}.`);
      let data = await source.read(entry.offset, entry.size);
      if (embedNames) {
        const skip = 1 + (data[0] ?? 0);
        data = data.subarray(skip);
      }
      if (!entry.compressed) return data;
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      return inflateBsaBlock(data.subarray(4), dv.getUint32(0, true));
    },
  };
}
