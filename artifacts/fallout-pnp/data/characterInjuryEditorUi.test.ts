import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');
const injurySectionStart = characters.indexOf('>INJURIES</Text>');
const injurySectionEnd = characters.indexOf('ACTIVE COMBAT EFFECTS', injurySectionStart);
const injurySection = characters.slice(injurySectionStart, injurySectionEnd);

test('empty injury list collapses while the add-injury control stays available', () => {
  assert.ok(injurySectionStart >= 0);
  assert.match(injurySection, /ADD INJURY/);
  assert.match(injurySection, /char\.injuries\.length > 0 && char\.injuries\.map/);
  assert.doesNotMatch(injurySection, /No injuries/);
});
