import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const nativeFlowSource = readFileSync(new URL('../e2e/character-actions-native.yaml', import.meta.url), 'utf8');

test('character perk controls expose stable IDs for rank and point assertions', () => {
  assert.match(characterSource, /valueTestID="character-perk-points-remaining"/);
  assert.match(characterSource, /testID=\{`character-active-perk-rank-\$\{cp\.perkId\}`\}/);
  assert.match(characterSource, /testID=\{`character-refund-perk-rank-\$\{cp\.perkId\}`\}/);
  assert.match(characterSource, /testID=\{`character-refund-all-perk-ranks-\$\{cp\.perkId\}`\}/);
});

test('native character flow confirms a one-rank refund and a full refund', () => {
  const refundFlow = nativeFlowSource.slice(
    nativeFlowSource.indexOf('# The separate rank control refunds one point;'),
    nativeFlowSource.indexOf('# Cancel preserves HP;', nativeFlowSource.indexOf('# The separate rank control refunds one point;')),
  );

  for (const assertion of [
    'character-active-perk-rank-earlier_sequence',
    'text: "Rank 3/3"',
    'text: "0"',
    'character-refund-perk-rank-earlier_sequence',
    'Remove 1 rank of Earlier Sequence and refund 1 perk point?',
    'text: "Rank 2/3"',
    'text: "1"',
    'character-refund-all-perk-ranks-earlier_sequence',
    'Remove 2 ranks of Earlier Sequence and refund 2 perk points?',
    'character-active-perk-earlier_sequence',
    'text: "3"',
    'character-perk-option-explorer',
    'character-active-perk-rank-explorer',
    'text: "Rank 1/1"',
    'character-refund-all-perk-ranks-explorer',
    'Remove 1 rank of Explorer and refund 1 perk point?',
    'character-active-perk-explorer',
    'text: "2"',
    'text: "3"',
  ]) {
    assert.ok(refundFlow.includes(assertion), `native refund flow checks ${assertion}`);
  }
});
