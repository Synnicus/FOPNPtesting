import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDiscordUrlMappings,
  createRoomCode,
  detectDiscordActivityContext,
  makeDiscordRoomId,
  makeRoomShareUrl,
  normalizeRoomCode,
  parseSessionInvite,
  shouldInitializeDiscordSdk,
} from './discordSession.ts';

test('Discord Activity detection requires web, iframe, frame_id, and instance_id', () => {
  const search = '?frame_id=frame-1&instance_id=instance-2';
  assert.deepEqual(detectDiscordActivityContext({ platform: 'web', search, isIframe: true }), {
    isActivityFrame: true, frameId: 'frame-1', instanceId: 'instance-2',
  });
  assert.equal(detectDiscordActivityContext({ platform: 'ios', search, isIframe: true }).isActivityFrame, false);
  assert.equal(detectDiscordActivityContext({ platform: 'web', search, isIframe: false }).isActivityFrame, false);
  assert.equal(detectDiscordActivityContext({ platform: 'web', search: '?frame_id=x', isIframe: true }).isActivityFrame, false);
  assert.equal(detectDiscordActivityContext({ platform: 'web', search: '?instance_id=x', isIframe: true }).isActivityFrame, false);
  assert.equal(shouldInitializeDiscordSdk({ platform: 'web', search, isIframe: true }), false);
  assert.equal(shouldInitializeDiscordSdk({ platform: 'web', search, isIframe: true, clientId: '  ' }), false);
  assert.equal(shouldInitializeDiscordSdk({ platform: 'web', search, isIframe: true, clientId: '123' }), true);
});

test('Activity room IDs and manual room codes are normalized consistently', () => {
  assert.equal(makeDiscordRoomId(' instance '), 'activity-instance');
  assert.equal(normalizeRoomCode('ab-cd 123'), 'ABCD123');
  assert.equal(makeRoomShareUrl('https://example.test/game?x=1', 'ab-cd'), 'https://example.test/game?x=1&room=ABCD');
  const invite = 'manual-ABCD2345EFGHJK~a1b2c3d4e5f6g7h8i9j0kl';
  assert.equal(parseSessionInvite(invite)?.password, 'ABCD2345EFGHJK');
  assert.equal(parseSessionInvite(invite)?.roomId, invite);
  assert.equal(parseSessionInvite('manual-ABCD2345EFGHJK~bad'), null);
  const activityInvite = 'activity-123e4567-e89b-12d3-a456-426614174000~a1b2c3d4e5f6g7h8i9j0kl';
  assert.equal(parseSessionInvite(activityInvite)?.password, '123e4567-e89b-12d3-a456-426614174000');
  assert.equal(new URL(makeRoomShareUrl('https://example.test/game', activityInvite)).searchParams.get('room'), activityInvite);
});

test('manual room codes use a cryptographic random source and avoid ambiguous characters', () => {
  const cryptoApi = { getRandomValues: (array: Uint8Array) => { array.fill(0); return array; } } as unknown as Pick<Crypto, 'getRandomValues'>;
  const code = createRoomCode(cryptoApi);
  assert.equal(code.length, 14);
  assert.match(code, /^[2-9A-HJ-NP-Z]+$/);
});

test('Discord URL mappings cover each unique relay host and the API host', () => {
  assert.deepEqual(
    buildDiscordUrlMappings(['wss://a.example/x', 'wss://a.example/y', 'wss://b.example', 'bad'], 'api.example.com'),
    [
      { prefix: '/relay0', target: 'a.example' },
      { prefix: '/relay1', target: 'b.example' },
      { prefix: '/api-host', target: 'api.example.com' },
    ],
  );
  assert.deepEqual(buildDiscordUrlMappings([], null), []);
});
