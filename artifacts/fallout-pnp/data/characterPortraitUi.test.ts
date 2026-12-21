import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import test from 'node:test';

const source = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const card = source.slice(source.indexOf('function CharacterCard'), source.indexOf('// ─── Character Cards ───'));

test('character cards show race portrait art with responsive framing', () => {
  assert.match(card, /const viewportWidth = useWindowDimensions\(\)\.width/);
  assert.match(card, /defaultRaceCardPortraitFraming\(\s*character\.race,\s*raceTagIds,\s*viewportWidth/);
  assert.match(card, /<RacePortraitCardArt/);
  assert.match(card, /source=\{defaultRacePortrait\(character\.race, raceTagIds\)\}/);
  assert.match(card, /framing=\{portraitFraming\}/);
});
