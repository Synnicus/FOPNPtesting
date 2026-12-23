import assert from 'node:assert/strict';
import test from 'node:test';
import { awardCharacterCaps, isValidCharacterCaps, MAX_CHARACTER_CAPS } from './campaignCaps.ts';
import { createDefaultPlayerCharacter } from './playerCharacterEdit.ts';

test('legacy and new characters start at zero Caps, and awards update one balance safely', () => {
  const character = createDefaultPlayerCharacter('caps-player');
  assert.equal(character.caps, 0);
  const awarded = awardCharacterCaps(character, 125);
  assert.equal(awarded?.caps, 125);
  assert.equal(character.caps, 0, 'awarding does not mutate the original character');
  assert.equal(awardCharacterCaps({ ...character, caps: 40 }, 60)?.caps, 100);
});

test('Caps balance validation rejects invalid values and awards cannot overflow the balance cap', () => {
  assert.equal(isValidCharacterCaps(0), true);
  assert.equal(isValidCharacterCaps(MAX_CHARACTER_CAPS), true);
  assert.equal(isValidCharacterCaps(-1), false);
  assert.equal(isValidCharacterCaps(1.5), false);
  assert.equal(isValidCharacterCaps(Number.NaN), false);
  assert.equal(isValidCharacterCaps(MAX_CHARACTER_CAPS + 1), false);
  assert.equal(awardCharacterCaps(createDefaultPlayerCharacter('caps-overflow'), 0), null);
  assert.equal(awardCharacterCaps({ ...createDefaultPlayerCharacter('caps-overflow'), caps: MAX_CHARACTER_CAPS }, 1), null);
});
