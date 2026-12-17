import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const lobby = readFileSync(new URL('../components/MultiplayerLobby.tsx', import.meta.url), 'utf8');
const characterForm = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');

test('multiplayer roster pairs connected users with active player characters only', () => {
  assert.match(lobby, /characters\.filter\(character => character\.type === 'pc' && !character\.inStorage\)/);
  assert.match(lobby, /SESSION PLAYER[\s\S]*?PLAYER CHARACTER/);
  assert.match(lobby, /multiplayer-assign-picker-\$\{peer\.userId\}/);
  assert.match(lobby, /m\.assignCharacter\(assignPeer\.userId, character\.id\)/);
  assert.match(lobby, /placeholder="Search player characters"/);
  assert.doesNotMatch(lobby, /placeholder="Search characters and NPCs"/);
});

test('advancement controls use the shared multiplayer restriction and close open perk tools', () => {
  assert.match(characterForm, /const restrictedPlayer = multiplayer\.playerControlsRestricted/);
  assert.match(characterForm, /character-special-pool-increase"[\s\S]*?disabled=\{restrictedPlayer\}/);
  assert.match(characterForm, /character-special-pool-decrease"[\s\S]*?disabled=\{restrictedPlayer\}/);
  assert.match(characterForm, /character-add-skill-points-input"[\s\S]*?editable=\{!restrictedPlayer\}/);
  assert.match(characterForm, /character-add-skill-points-apply"[\s\S]*?disabled=\{restrictedPlayer\}/);
  assert.match(characterForm, /character-open-custom-perk-manager"[\s\S]*?disabled=\{restrictedPlayer\}/);
  assert.match(characterForm, /if \(!restrictedPlayer\) return;\s*setShowCustomPerkManager\(false\)/);
});
