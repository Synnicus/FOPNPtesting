import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkReplicaData, ReplicaTransferAssembler, REPLICA_TRANSFER_CHUNK_CHARS, replicaJsonUtf8Size,
} from './replicaTransfer.ts';

test('replica JSON size counts multibyte characters as UTF-8', () => {
  assert.equal(replicaJsonUtf8Size({ name: 'Vault' }), 16);
  assert.equal(replicaJsonUtf8Size({ name: '外' }), 14);
});

test('campaign copy transfer reassembles out-of-order chunks', () => {
  const source = `${'a'.repeat(11_000)}${'b'.repeat(11_000)}last`;
  const chunks = chunkReplicaData('reload-1', source);
  assert.ok(chunks.length > 1);
  const receiver = new ReplicaTransferAssembler();
  let result = { status: 'partial' as const, received: 0, count: chunks.length };
  for (const chunk of [...chunks].reverse()) result = receiver.accept(chunk) as typeof result;
  assert.deepEqual(result, { status: 'complete', data: source });
});

test('campaign copy transfer rejects inconsistent or oversized chunks', () => {
  const receiver = new ReplicaTransferAssembler();
  const first = chunkReplicaData('join-1', 'complete-later')[0];
  assert.equal(receiver.accept({ ...first, count: first.count + 1 }).status, 'partial');
  assert.equal(receiver.accept(first).status, 'rejected');
  assert.equal(new ReplicaTransferAssembler().accept({
    ...first, data: 'x'.repeat(REPLICA_TRANSFER_CHUNK_CHARS + 1),
  }).status, 'rejected');
});

test('campaign-copy packets stay under 12,000 UTF-8 bytes with Unicode and escaped text', () => {
  const source = JSON.stringify({
    localizedNames: ['外', '🌵', '日本語', 'مكتبة', 'русский'].map(word => word.repeat(600)),
    escapedNotes: '\u0000\u0001\n\\'.repeat(800),
  });
  const chunks = chunkReplicaData('unicode-transfer', source);
  const receiver = new ReplicaTransferAssembler();
  let restored = '';
  for (const chunk of [...chunks].reverse()) {
    assert.ok(replicaJsonUtf8Size(chunk) <= 12_000);
    const result = receiver.accept(chunk);
    if (result.status === 'complete') restored = result.data;
  }
  assert.equal(restored, source);
});
