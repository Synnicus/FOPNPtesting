import assert from 'node:assert/strict';
import test from 'node:test';
import { jsonUtf8ByteLength, splitJsonStringToPackets, utf8ByteLength } from './utf8Chunks.ts';

test('UTF-8 packet splitting measures complete envelopes and keeps surrogate pairs intact', () => {
  const source = '🌵a'.repeat(250);
  const packets = splitJsonStringToPackets(
    source,
    (i, n, d) => ({ i, n, d }),
    32,
  );
  assert.equal(packets.map(packet => packet.d).join(''), source);
  assert.ok(packets.every(packet => jsonUtf8ByteLength(packet) <= 32));
  assert.equal(utf8ByteLength('外🌵'), 7);
  for (const packet of packets) {
    const { d } = packet;
    for (let index = 0; index < d.length; index += 1) {
      const code = d.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff) {
        assert.ok(index + 1 < d.length);
        assert.ok(d.charCodeAt(index + 1) >= 0xdc00 && d.charCodeAt(index + 1) <= 0xdfff);
        index += 1;
      } else {
        assert.ok(code < 0xdc00 || code > 0xdfff);
      }
    }
  }
});
