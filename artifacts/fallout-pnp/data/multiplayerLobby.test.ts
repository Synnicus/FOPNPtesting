import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const lobby = readFileSync(new URL('../components/MultiplayerLobby.tsx', import.meta.url), 'utf8');
const multiplayerContext = readFileSync(new URL('../context/MultiplayerContext.tsx', import.meta.url), 'utf8');
const characterForm = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');

test('multiplayer roster pairs connected users with active player characters only', () => {
  assert.match(lobby, /characters\.filter\(character => character\.type === 'pc' && !character\.inStorage\)/);
  assert.match(lobby, /SESSION PLAYER[\s\S]*?PLAYER CHARACTER/);
  assert.match(lobby, /multiplayer-assign-picker-\$\{peer\.userId\}/);
  assert.match(lobby, /m\.assignCharacter\(assignPeer\.userId, character\.id\)/);
  assert.match(lobby, /placeholder="Search player characters"/);
  assert.doesNotMatch(lobby, /placeholder="Search characters and NPCs"/);
});

test('Discord Activity invite and rich presence are wired to SDK readiness and campaign state', () => {
  assert.match(lobby, /m\.discordReady \? \([\s\S]*?testID="discord-invite-party"[\s\S]*?m\.openDiscordInvite\(\)/);
  assert.match(lobby, /testID="discord-activity-error"[\s\S]*?m\.discordActivityError/);
  assert.match(multiplayerContext, /discordCommandsRef\.current = sdk\.commands/);
  assert.match(multiplayerContext, /publishDiscordActivityPresence\(commands, app\.campaignName, app\.currentRound\)/);
  assert.match(multiplayerContext, /clearDiscordActivityPresence\(commands\)/);
  assert.match(multiplayerContext, /discordInviteError \?\? discordPresenceError/);
});

test('GM can push campaign copies and see each connected player status', () => {
  assert.match(lobby, /m\.role === 'host'[\s\S]*?testID="multiplayer-push-campaign"[\s\S]*?m\.pushCampaignCopy\(\)/);
  assert.match(lobby, /SESSION PLAYER[\s\S]*?PLAYER CHARACTER[\s\S]*?STATUS/);
  assert.match(lobby, /m\.playerCampaignCopyStatuses\[peer\.userId\]/);
  assert.match(lobby, /waiting for campaign files/);
  assert.match(multiplayerContext, /replicaPushAction\.onMessage/);
  assert.match(multiplayerContext, /replicaStatusAction\.onMessage/);
  assert.match(multiplayerContext, /replicaStatusAction\.send\(\{ status: 'received', revision:/);
});

test('campaign files auto-send on join and on a waiting, failed, or desynced status', () => {
  assert.match(multiplayerContext, /room\.onPeerJoin\(peer => \{[\s\S]*?replicaPushAction\.send\(\{ refresh: true \}, \{ target: peer\.peerId \}\)/);
  assert.match(multiplayerContext, /message\.status === 'received'[\s\S]*?replicaPushAction\.send\(\{ refresh: true \}, \{ target: ctx\.peerId \}\)/);
  assert.match(multiplayerContext, /const retryDelay = Math\.min\(30_000, 4_000 \* 2 \*\* Math\.min\(attempts, 3\)\)/);
  assert.match(multiplayerContext, /pendingReplicaAckRef[\s\S]*?replicaPushActionRef\.current\?\.send\(\{ refresh: true \}/);
});

test('players choose an unassigned character or privately request it when restricted', () => {
  assert.match(lobby, /playerCharacters\.filter\(character => !assignedCharacterIds\.has\(character\.id\)/);
  assert.match(lobby, /testID="multiplayer-self-assign-picker"/);
  assert.match(lobby, /if \(m\.restrictPlayers\) \{[\s\S]*?sendDMMessage\(`\$\{m\.displayName \|\| 'Player'\} is requesting to be assigned to \$\{character\.name\}\.`\)[\s\S]*?\} else \{[\s\S]*?requestCharacterAssignment\(character\.id\)/);
  assert.match(multiplayerContext, /if \(restrictPlayersRef\.current\) \{\s*return reportIntent\(ctx\.peerId, \{ id: intent\.id, ok: false, message: 'The GM requires character assignment requests through private messages\.'/);
  assert.match(multiplayerContext, /Object\.values\(assignmentsRef\.current\)\.includes\(intent\.characterId\)/);
});

test('the GM receives detailed campaign state while players receive the compact snapshot', () => {
  const gmSnapshotStart = lobby.indexOf("{m.role === 'host' && m.snapshot && (");
  const playerSnapshotParent = lobby.indexOf("{m.role === 'player' && (");
  const playerSnapshotStart = lobby.indexOf('{m.snapshot && (', playerSnapshotParent);
  const gmSnapshot = lobby.slice(gmSnapshotStart, playerSnapshotParent);
  const playerSnapshot = lobby.slice(playerSnapshotStart);

  assert.ok(gmSnapshotStart >= 0 && playerSnapshotParent > gmSnapshotStart && playerSnapshotStart > playerSnapshotParent);
  assert.match(gmSnapshot, /m\.snapshot\.characters\.slice\(0, 12\)/);
  assert.match(gmSnapshot, /m\.snapshot\.initiative\.slice\(0, 12\)/);
  assert.match(playerSnapshot, /m\.snapshot\.characters\.length/);
  assert.doesNotMatch(playerSnapshot, /m\.snapshot\.initiative\.slice/);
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
