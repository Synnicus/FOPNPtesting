import assert from 'node:assert/strict';
import test from 'node:test';
import { footprintCells } from './collision.ts';

test('footprint rounds to whole cells within board limits', () => {
  assert.deepEqual(footprintCells({ width: 6.1, length: 2.9 }, 1.5), { width: 4, length: 2 });
  assert.deepEqual(footprintCells({ width: 0.1, length: 500 }, 1.5), { width: 1, length: 20 });
});
