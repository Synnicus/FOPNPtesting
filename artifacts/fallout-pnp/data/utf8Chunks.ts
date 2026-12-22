export const MAX_MULTIPLAYER_PACKET_BYTES = 12_000;
const INITIAL_CHUNK_CODE_UNITS = 11_000;
const WORST_CASE_INDEX = 99_999;
const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function utf8ByteLength(value: string): number {
  if (utf8Encoder) return utf8Encoder.encode(value).length;
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff
      && index + 1 < value.length
      && value.charCodeAt(index + 1) >= 0xdc00
      && value.charCodeAt(index + 1) <= 0xdfff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

export function jsonUtf8ByteLength(value: unknown): number {
  return utf8ByteLength(JSON.stringify(value) ?? '');
}

/**
 * Split text into packets whose complete JSON envelopes fit the byte limit.
 * The probe uses the largest realistic index/count fields, so final packets
 * cannot grow past the measured size when their actual indexes are substituted.
 */
export function splitJsonStringToPackets<T>(
  data: string,
  makePacket: (index: number, count: number, slice: string) => T,
  maxBytes = MAX_MULTIPLAYER_PACKET_BYTES,
): T[] {
  const slices: string[] = [];
  let offset = 0;
  while (offset < data.length || slices.length === 0) {
    let size = Math.min(data.length - offset, INITIAL_CHUNK_CODE_UNITS);
    for (;;) {
      let end = Math.min(data.length, offset + size);
      if (end < data.length && data.charCodeAt(end - 1) >= 0xd800 && data.charCodeAt(end - 1) <= 0xdbff) {
        end = end - offset > 1 ? end - 1 : Math.min(data.length, offset + 2);
      }
      const slice = data.slice(offset, end);
      if (jsonUtf8ByteLength(makePacket(WORST_CASE_INDEX, WORST_CASE_INDEX, slice)) <= maxBytes) {
        slices.push(slice);
        offset = end;
        break;
      }
      if (size <= 1) throw new Error('The multiplayer packet envelope exceeds the byte limit.');
      size = Math.max(1, Math.floor(size * 0.8));
    }
  }

  const packets = slices.map((slice, index) => makePacket(index, slices.length, slice));
  if (packets.some(packet => jsonUtf8ByteLength(packet) > maxBytes)) {
    throw new Error('A multiplayer packet exceeded the UTF-8 byte limit.');
  }
  return packets;
}
