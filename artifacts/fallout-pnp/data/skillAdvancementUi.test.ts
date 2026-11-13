import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const nativeFlowSource = readFileSync(new URL('../e2e/character-actions-native.yaml', import.meta.url), 'utf8');

test('native character flow preserves a purchased skill increase across a SPECIAL edit and restart', () => {
  assert.match(characterSource, /testID=\{`character-skill-\$\{sk\}-details`\}/);

  const restartStart = nativeFlowSource.indexOf('# Cold app restart');
  const skillEditStart = nativeFlowSource.indexOf('# Buy one Small Guns point');
  assert.ok(skillEditStart >= 0, 'native flow creates and edits a skill-test character');
  assert.ok(restartStart > skillEditStart, 'native flow checks the skill after a cold restart');

  const skillEditFlow = nativeFlowSource.slice(skillEditStart, restartStart);
  assert.match(skillEditFlow, /inputText: \$\{TEST_NAME\}-Skill[\s\S]*?character-skill-smallGuns-details[\s\S]*?text: "Base 25"[\s\S]*?character-skill-smallGuns-increase[\s\S]*?text: "Base 25 \+1 pts"[\s\S]*?text: "26%"[\s\S]*?character-special-agility-increase[\s\S]*?character-special-agility-effective[\s\S]*?text: "6"[\s\S]*?text: "Base 29 \+1 pts"[\s\S]*?text: "30%"[\s\S]*?character-save/);

  const restartFlow = nativeFlowSource.slice(restartStart);
  assert.match(restartFlow, /- stopApp\s*- launchApp[\s\S]*?scrollUntilVisible:[\s\S]*?element: \$\{TEST_NAME\}-Skill[\s\S]*?tapOn: \$\{TEST_NAME\}-Skill[\s\S]*?character-special-agility-effective[\s\S]*?text: "6"[\s\S]*?character-skill-smallGuns-details[\s\S]*?text: "Base 29 \+1 pts"[\s\S]*?character-skill-smallGuns-effective[\s\S]*?text: "30%"/);
});
