import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateBoardUpdate, evaluatePlayerAction, playerControlsRestricted, UNRESTRICTED } from './playerPermissions.ts';
import { derivePassphraseRoom, isSignedPassphraseRoomId, normalizePassphrase } from './discordSession.ts';
import { isDeadRelay, selectRelayUrls } from './multiplayerRelays.ts';

const restricted = { restricted: true, selfCharacterId: 'me', activeCharacterId: 'other', combatActive: true };

test('the multiplayer restriction switch blocks player controls but never the host', () => {
  assert.equal(playerControlsRestricted('player', true), true);
  assert.equal(playerControlsRestricted('player', false), false);
  assert.equal(playerControlsRestricted('host', true), false);
  assert.equal(playerControlsRestricted(null, true), false);
});

test('unrestricted state allows everything', () => {
  assert.equal(evaluatePlayerAction(UNRESTRICTED, 'deleteCustomWeapon', ['x']), null);
});

test('restricted players are read-only for GM data and limited to own turn', () => {
  assert.ok(evaluatePlayerAction(restricted, 'addCustomWeapon', []));
  assert.ok(evaluatePlayerAction(restricted, 'updateCharacter', [{ id: 'other' }]) );
  assert.equal(evaluatePlayerAction(restricted, 'updateCharacter', [{ id: 'me' }]), null);
  assert.ok(evaluatePlayerAction(restricted, 'spendAP', ['me', 1]));
  assert.equal(evaluatePlayerAction({ ...restricted, activeCharacterId: 'me' }, 'spendAP', ['me', 1]), null);
  assert.ok(evaluatePlayerAction({ ...restricted, activeCharacterId: 'me' }, 'moveTacticalToken', ['other']));
});

test('board updates may only touch the player’s own token', () => {
  const a = { tokens: [{ characterId: 'me', q: 0, r: 0 }, { characterId: 'o', q: 1, r: 1 }] };
  const own = { tokens: [{ characterId: 'me', q: 1, r: 0 }, a.tokens[1]] };
  const other = { tokens: [a.tokens[0], { characterId: 'o', q: 2, r: 2 }] };
  const turn = { ...restricted, activeCharacterId: 'me' };
  assert.equal(evaluateBoardUpdate(turn, a, own), null);
  assert.ok(evaluateBoardUpdate(turn, a, other));
  assert.ok(evaluateBoardUpdate(restricted, a, own));
});

test('passphrase rooms are deterministic and normalized', async () => {
  assert.equal(normalizePassphrase('  Vault   13 '), 'vault 13');
  const one = await derivePassphraseRoom('Vault-13');
  const two = await derivePassphraseRoom(' vault-13 ');
  assert.deepEqual(one, two);
  assert.notEqual(one.roomName, (await derivePassphraseRoom('vault-14')).roomName);
  assert.ok(isSignedPassphraseRoomId(`${one.roomName}~${'a'.repeat(22)}`, one.roomName));
  assert.equal(isSignedPassphraseRoomId(`other~${'a'.repeat(22)}`, one.roomName), false);
});

test('dead relays are removed', () => {
  assert.ok(isDeadRelay('wss://soloco.nl'));
  assert.deepEqual(selectRelayUrls(['wss://soloco.nl', 'wss://relay.masize.com', 'wss://a.io']), ['wss://a.io']);
});
