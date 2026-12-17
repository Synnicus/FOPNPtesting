import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkReplicaData, ReplicaTransferAssembler, replicaJsonUtf8Size } from './replicaTransfer.ts';

test('replica JSON size counts multibyte characters as UTF-8', () => {
  assert.equal(replicaJsonUtf8Size({ name: 'Vault' }), 16);
  assert.equal(replicaJsonUtf8Size({ name: '外' }), 14);
});

test('campaign copy transfer reassembles out-of-order chunks', () => {
  const source = `${'a'.repeat(8_000)}${'b'.repeat(8_000)}last`;
  const chunks = chunkReplicaData('reload-1', source);
  const receiver = new ReplicaTransferAssembler();
  assert.equal(receiver.accept(chunks[1]).status, 'partial');
  assert.equal(receiver.accept(chunks[1]).status, 'partial');
  assert.equal(receiver.accept(chunks[0]).status, 'partial');
  assert.deepEqual(receiver.accept(chunks[2]), { status: 'complete', data: source });
});

test('campaign copy transfer rejects inconsistent or oversized chunks', () => {
  const receiver = new ReplicaTransferAssembler();
  const first = chunkReplicaData('join-1', 'complete-later')[0];
  assert.equal(receiver.accept({ ...first, count: first.count + 1 }).status, 'rejected');
  assert.equal(receiver.accept({ ...first, data: 'x'.repeat(8_001) }).status, 'rejected');
});
